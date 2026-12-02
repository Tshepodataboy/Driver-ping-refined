import express, { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { randomBytes, randomInt, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
const scrypt = promisify(scryptCallback);
import { db, DbUser } from './db.js';
import { getGeminiClient, isGeminiConfigured, generateGeminiContentWithFallback, Type } from './gemini.js';
import { normalizePlateScanResult } from './plateScan.js';
import { toIncidentArea } from '../utils/incidentArea.js';
import type { AccidentDispatchSummary } from '../types/index.js';
import {
  checkFreeRouteHealth,
  geocodePlaces,
  reverseGeocodePoint,
  snapPointToRoad,
  computeRoute,
  resolveNetworkLocation,
  HazardKind,
} from './freeroute.js';

export const apiRouter = express.Router();

// Use an explicitly configured secret in production, and an ephemeral per-process
// random secret in development when JWT_SECRET is not provided.
const EPHEMERAL_DEV_JWT_SECRET = randomBytes(32).toString('hex');

function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (process.env.NODE_ENV === 'production') {
    if (!secret || secret.trim().length < 32) {
      throw new Error(
        'Startup blocked: JWT_SECRET must be configured with at least 32 characters in production.'
      );
    }
    return secret.trim();
  }

  if (secret && secret.trim().length >= 16) return secret.trim();
  return EPHEMERAL_DEV_JWT_SECRET;
}

const JWT_SECRET = getJwtSecret();

function safeTimingEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

const SAFE_RASTER_DATA_IMAGE_RE =
  /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i;

function sanitizeSafeMediaUrl(
  raw: unknown,
  options: { allowDataImage?: boolean; maxLength?: number } = {}
): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Media URL must be a string.' };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, value: '' };
  }
  const maxLength = options.maxLength ?? 3_500_000;
  if (trimmed.length > maxLength) {
    return { ok: false, error: 'Image is too large. Please choose a smaller photo.' };
  }

  if (options.allowDataImage !== false && SAFE_RASTER_DATA_IMAGE_RE.test(trimmed)) {
    return { ok: true, value: trimmed };
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return { ok: true, value: trimmed };
    }
  } catch {
    // Fall through to invalid error
  }

  return {
    ok: false,
    error: 'Invalid media format. Only http(s) URLs and raster PNG/JPEG/WEBP/GIF images are allowed.',
  };
}

const rateLimitStore = new Map<string, number[]>();

function createRateLimiter(maxRequests: number, windowMs: number, bucket: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${bucket}:${ip}`;
    const now = Date.now();
    const recent = (rateLimitStore.get(key) || []).filter((ts) => now - ts < windowMs);
    if (recent.length >= maxRequests) {
      res.status(429).json({
        error: 'Too many requests. Please wait a moment and try again.',
      });
      return;
    }
    recent.push(now);
    rateLimitStore.set(key, recent);
    if (rateLimitStore.size > 5000) {
      for (const [k, stamps] of rateLimitStore.entries()) {
        if (stamps.every((ts) => now - ts >= windowMs)) {
          rateLimitStore.delete(k);
        }
      }
    }
    next();
  };
}

const authRateLimiter = createRateLimiter(25, 10 * 60_000, 'auth');
const aiRateLimiter = createRateLimiter(30, 10 * 60_000, 'ai');

// Extend Express Request to carry authenticated user
export interface AuthenticatedRequest extends Request {
  user?: DbUser;
}

// Token helper
export function generateToken(user: DbUser): string {
  return jwt.sign(
    {
      sub: user.id,
      phone: user.phone,
      role: user.role,
    },
    JWT_SECRET,
    { expiresIn: '30d' }
  );
}

export function verifyToken(token: string): { sub: string; role: string; phone: string } | null {
  try {
    return jwt.verify(token, JWT_SECRET) as { sub: string; role: string; phone: string };
  } catch {
    return null;
  }
}
// AUTHENTICATION & AUTHORIZATION MIDDLEWARE

/**
 * Strict Authenticate Middleware:
 * Validates cryptographic Bearer token.
 * NEVER trusts spoofed `x-user-id` header!
 * Rejects unauthenticated requests with 401.
 */
export async function authenticateUser(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      error: 'Authentication required. Please sign in or provide a valid Bearer token.',
      requiresLogin: true,
    });
    return;
  }

  const token = authHeader.slice(7).trim();
  const payload = verifyToken(token);
  if (!payload || !payload.sub) {
    res.status(401).json({
      error: 'Invalid or expired session token. Please sign in again.',
      requiresLogin: true,
    });
    return;
  }

  const user = await db.getUserById(payload.sub);
  if (!user) {
    res.status(401).json({ error: 'User account not found.', requiresLogin: true });
    return;
  }

  req.user = user;
  next();
}

/**
 * Optional Authentication:
 * Attaches user if valid Bearer token is provided, without failing if absent.
 */
export async function optionalAuth(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const payload = verifyToken(token);
    if (payload?.sub) {
      const user = await db.getUserById(payload.sub);
      if (user) req.user = user;
    }
  }
  next();
}

/**
 * Admin Role Guard:
 * Strictly verifies authenticated user has role === 'admin'.
 */
export function requireAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({
      error: 'Admin privileges required. Access denied.',
      verifications: [],
      items: [],
      logs: [],
    });
    return;
  }
  next();
}

// License Plate Normalization Helpers
export function normalizePlate(plate: string): string {
  return plate.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}

export function formatDisplayPlate(plate: string): string {
  const trimmed = plate.trim().toUpperCase();
  if (trimmed.includes(' ')) {
    return trimmed;
  }
  const norm = normalizePlate(plate);
  if (norm.length > 5) {
    return `${norm.slice(0, norm.length - 2)} ${norm.slice(norm.length - 2)}`;
  }
  return norm;
}

// 0. DATABASE & HEALTH STATUS
apiRouter.get('/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', uptime: process.uptime() });
});

apiRouter.get('/db-status', async (_req: Request, res: Response) => {
  await db.waitForInit();
  const status = db.getStatus();
  const aiConfigured = isGeminiConfigured();
  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL)?.trim();
  const supabaseAnonKey = (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY)?.trim();
  res.json({
    status: 'ok',
    database: {
      ...status,
      supabaseProjectConfigured: Boolean(supabaseUrl && supabaseAnonKey),
      supabaseAuthConfigured: Boolean(supabaseUrl && supabaseAnonKey),
    },
    ai: {
      configured: aiConfigured,
      engine: 'Gemini Multimodal OCR & Note Assistant',
      model: 'gemini-3.1-flash-lite',
      auditLoggedToSupabase: true,
    },
    instructions: status.connectedToPostgres
      ? 'Connected directly to Supabase PostgreSQL with AI Audit Logging enabled.'
      : 'To connect to your Supabase project, set DATABASE_URL in your .env file.',
  });
});

// 1. AUTHENTICATION & DEMO OTP


// Predefined Hackathon Demo Accounts (prevents arbitrary ID spoofing or admin privilege escalation)
export const ALLOWED_DEMO_ACCOUNT_IDS = new Set([
  'usr_alex_001',   // Verified Vehicle Owner (Alex Morgan)
  'usr_jordan_002', // Driver (Jordan Lee)
  'usr_admin_003',  // Compliance Admin (Admin Role)
]);

export function isDemoRequestUser(user?: Pick<DbUser, 'id'> | null): boolean {
  return Boolean(user?.id && ALLOWED_DEMO_ACCOUNT_IDS.has(user.id));
}

// Request 6-digit OTP (Requires verified generated OTP; never leaks or uses static codes)
apiRouter.post('/auth/request-otp', authRateLimiter, async (req: Request, res: Response) => {
  const { phone } = req.body || {};
  if (!phone || typeof phone !== 'string' || phone.trim().length < 6 || phone.trim().length > 40) {
    return res.status(400).json({ error: 'Valid phone number required' });
  }

  const cleanPhone = phone.trim();
  if (cleanPhone.includes('@')) {
    return res.status(400).json({ error: 'Please use email sign-in for email addresses.' });
  }

  const existingUser = await db.getUserByPhone(cleanPhone);
  if (existingUser?.role === 'admin') {
    return res.status(403).json({ error: 'OTP sign-in is not permitted for administrator accounts.' });
  }

  const code = randomInt(100000, 1000000).toString();
  const expiresAt = new Date(Date.now() + 10 * 60000).toISOString(); // 10 min

  await db.createOtp(cleanPhone, code, expiresAt);

  return res.json({
    success: true,
    message: 'If the number is eligible, a verification code has been issued.',
  });
});

// Verify OTP & Sign In / Register
apiRouter.post('/auth/verify-otp', authRateLimiter, async (req: Request, res: Response) => {
  const { phone, code, fullName } = req.body || {};
  if (typeof phone !== 'string' || typeof code !== 'string' || !phone.trim() || !code.trim()) {
    return res.status(400).json({ error: 'Phone and code are required' });
  }

  const cleanPhone = phone.trim();
  const cleanCode = code.trim();
  if (cleanPhone.includes('@')) {
    return res.status(400).json({ error: 'Please use email sign-in for email addresses.' });
  }

  const otpRecord = await db.getLatestUnverifiedOtp(cleanPhone);
  const notExpired = Boolean(
    otpRecord && new Date(otpRecord.expiresAt).getTime() > Date.now()
  );
  const isValid = Boolean(
    otpRecord && notExpired && safeTimingEqual(String(otpRecord.code), cleanCode)
  );

  if (!isValid || !otpRecord) {
    return res.status(401).json({
      error: 'Invalid or expired verification code.',
    });
  }

  let user = await db.getUserByPhone(cleanPhone);
  if (user?.role === 'admin') {
    return res.status(403).json({ error: 'OTP sign-in is not permitted for administrator accounts.' });
  }

  await db.markOtpVerified(otpRecord.id);

  let isNew = false;
  if (!user) {
    const safeFullName =
      typeof fullName === 'string' && fullName.trim()
        ? fullName.trim().slice(0, 120)
        : `Driver ${cleanPhone.slice(-4)}`;
    user = await db.createUser({
      phone: cleanPhone,
      fullName: safeFullName,
      role: 'user', // New self-registered users are ALWAYS 'user' role, never 'admin'
      plan: 'free',
      smsOptIn: false,
      smsMonthlyCapPence: 500,
    });
    isNew = true;

    await db.createAuditLog({
      actorId: user.id,
      actionType: 'USER_REGISTERED_PHONE',
      targetId: user.id,
      targetType: 'user',
      detailsJson: { phone: cleanPhone, note: 'OTP phone registration' },
    });
  }

  // Issue real cryptographically signed JWT token
  const token = generateToken(user);

  return res.json({
    success: true,
    token,
    user,
    isNew,
  });
});

// Password hashing helpers (scrypt with per-user random salt)
async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  const derived = (await scrypt(password, salt, 64)) as Buffer;
  return `scrypt:${salt}:${derived.toString('hex')}`;
}

async function verifyPassword(password: string, storedHash: string): Promise<{ valid: boolean; needsUpgrade: boolean }> {
  if (!storedHash) return { valid: false, needsUpgrade: false };
  if (storedHash.startsWith('scrypt:')) {
    const parts = storedHash.split(':');
    if (parts.length !== 3) return { valid: false, needsUpgrade: false };
    const [, salt, hexKey] = parts;
    const keyBuf = Buffer.from(hexKey, 'hex');
    const derived = (await scrypt(password, salt, 64)) as Buffer;
    if (keyBuf.length !== derived.length) return { valid: false, needsUpgrade: false };
    return { valid: timingSafeEqual(keyBuf, derived), needsUpgrade: false };
  }
  // Backwards-compatible check for legacy plaintext rows in Supabase; upgrades to scrypt on sign-in
  const matches = safeTimingEqual(storedHash, password);
  return { valid: matches, needsUpgrade: matches };
}

// Email/password authentication delegated to Supabase Auth with PostgreSQL backup.
async function supabaseAuthRequest(path: string, body: Record<string, unknown>) {
  const baseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL)?.trim().replace(/\/$/, '');
  const anonKey = (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY)?.trim();
  if (!baseUrl || !anonKey) {
    throw new Error('Supabase Auth is not configured. Set SUPABASE_URL and SUPABASE_ANON_KEY in the deployment environment.');
  }
  const response = await fetch(`${baseUrl}/auth/v1/${path}`, {
    method: 'POST',
    headers: { apikey: anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  const data = await response.json().catch(() => ({} as any));
  return { response, data };
}

apiRouter.post('/auth/email-login', authRateLimiter, async (req: Request, res: Response) => {
  const { email, password, fullName, defaultPlate, defaultProvinceCode, mode } = req.body || {};
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!/^\S+@\S+\.\S+$/.test(cleanEmail)) return res.status(400).json({ error: 'Enter a valid email address.' });
  if (typeof password !== 'string' || password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  if (mode !== 'signup' && mode !== 'signin') return res.status(400).json({ error: 'Invalid authentication mode.' });

  const baseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL)?.trim().replace(/\/$/, '');
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const anonKey = (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY)?.trim();
  const displayName = typeof fullName === 'string' && fullName.trim() ? fullName.trim() : cleanEmail.split('@')[0];

  try {
    if (mode === 'signup') {
      // 1. Check if user already exists in database
      const existingUser = await db.getUserByPhone(cleanEmail);
      if (existingUser) {
        return res.status(409).json({ error: 'An account with this email already exists. Try signing in.' });
      }

      let supabaseUserId: string | undefined;

      // 2. Register confirmed user in Supabase Auth via Admin API if service key is available
      if (baseUrl && serviceKey) {
        try {
          const adminRes = await fetch(`${baseUrl}/auth/v1/admin/users`, {
            method: 'POST',
            headers: {
              apikey: serviceKey,
              Authorization: `Bearer ${serviceKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              email: cleanEmail,
              password,
              email_confirm: true,
              user_metadata: { full_name: displayName },
            }),
            signal: AbortSignal.timeout(8000),
          });
          const adminData = await adminRes.json().catch(() => ({} as any));
          if (adminRes.ok && adminData?.id) {
            supabaseUserId = adminData.id;
          } else {
            const msg = String(adminData?.msg || adminData?.message || adminData?.error || '').toLowerCase();
            if (msg.includes('already') || msg.includes('registered') || msg.includes('exists') || adminRes.status === 422) {
              return res.status(409).json({ error: 'An account with this email already exists in Supabase. Try signing in.' });
            }
            console.warn('[Auth] Supabase admin create notice:', adminRes.status, adminData);
          }
        } catch (adminErr) {
          console.warn('[Auth] Supabase admin endpoint notice:', adminErr);
        }
      }

      // If Admin API was not used or failed, try public signup (with graceful fallback on rate-limit/timeout)
      if (!supabaseUserId && baseUrl && anonKey) {
        try {
          const { response, data } = await supabaseAuthRequest('signup', {
            email: cleanEmail,
            password,
            data: { full_name: displayName },
          });
          if (response.ok && data?.user?.id) {
            supabaseUserId = data.user.id;
          } else if (response.status === 429) {
            console.info('[Auth] Supabase email rate limit reached; continuing with direct Supabase PostgreSQL user creation.');
          } else {
            const detail = String(data?.msg || data?.message || data?.error_description || data?.error || '').toLowerCase();
            if (detail.includes('already') || detail.includes('registered') || detail.includes('exists')) {
              return res.status(409).json({ error: 'An account with this email already exists in Supabase. Try signing in.' });
            }
          }
        } catch (pubErr: any) {
          if (pubErr?.name === 'TimeoutError' || pubErr?.name === 'AbortError') {
            console.info('[Auth] Supabase public signup request timed out; continuing with direct Supabase PostgreSQL user creation.');
          } else {
            console.warn('[Auth] Supabase public signup notice:', pubErr);
          }
        }
      }

      // 3. Store user record in Supabase PostgreSQL (users table) with salted scrypt password hash
      let user = await db.getUserByPhone(cleanEmail);
      if (!user) {
        const passwordHash = await hashPassword(password);
        user = await db.createUser({
          id: supabaseUserId || undefined,
          phone: cleanEmail,
          fullName: displayName,
          role: 'user',
          plan: 'free',
          defaultPlate: typeof defaultPlate === 'string' ? defaultPlate : undefined,
          defaultProvinceCode: typeof defaultProvinceCode === 'string' ? defaultProvinceCode : undefined,
        });
        await db.setPasswordHash(user.id, passwordHash);
        await db.createAuditLog({
          actorId: user.id,
          actionType: 'USER_REGISTERED_EMAIL',
          targetId: user.id,
          targetType: 'user',
          detailsJson: { email: cleanEmail, provider: supabaseUserId ? 'supabase_auth' : 'supabase_postgres' },
        });
      }

      // 4. Log the user in immediately!
      const token = generateToken(user);
      return res.json({
        success: true,
        token,
        user,
        isNew: true,
        message: 'Account created and signed in successfully.',
      });
    }

    // SIGNIN MODE:
    // 1. Check if user profile exists in database
    let user = await db.getUserByPhone(cleanEmail);
    let userExistsInSupabase = false;

    // 2. Fast local check against scrypt/stored hash if user exists in PostgreSQL
    if (user) {
      const storedHash = await db.getPasswordHash(cleanEmail);
      if (storedHash) {
        const { valid, needsUpgrade } = await verifyPassword(password, storedHash);
        if (valid) {
          if (needsUpgrade) {
            const upgradedHash = await hashPassword(password);
            await db.setPasswordHash(user.id, upgradedHash).catch(() => {});
          }
          const token = generateToken(user);
          return res.json({ success: true, token, user, isNew: false });
        }
      }
    }

    // 3. Check if user exists in Supabase Auth via Admin API if available
    if (!user && baseUrl && serviceKey) {
      try {
        const adminCheckRes = await fetch(`${baseUrl}/auth/v1/admin/users`, {
          method: 'GET',
          headers: {
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
          },
          signal: AbortSignal.timeout(8000),
        });
        const adminCheckData = await adminCheckRes.json().catch(() => ({} as any));
        if (Array.isArray(adminCheckData?.users)) {
          userExistsInSupabase = adminCheckData.users.some(
            (u: any) => u.email?.toLowerCase() === cleanEmail
          );
        }
      } catch (checkErr) {
        console.warn('[Auth] Supabase user exist check notice:', checkErr);
      }
    }

    // 4. Try Supabase Auth password grant
    let supabaseSuccess = false;
    let supabaseUserData: any = null;

    if (baseUrl && anonKey) {
      try {
        const { response, data } = await supabaseAuthRequest('token?grant_type=password', {
          email: cleanEmail,
          password,
        });
        if (response.ok && data?.access_token && data?.user) {
          supabaseSuccess = true;
          supabaseUserData = data.user;
        }
      } catch (authErr) {
        console.warn('[Auth] Supabase password grant check notice:', authErr);
      }
    }

    // 5. Handle successful Supabase Auth sign in
    if (supabaseSuccess && supabaseUserData) {
      let isFirstDriverPingLogin = false;
      if (!user) {
        isFirstDriverPingLogin = true;
        const dName = typeof supabaseUserData.user_metadata?.full_name === 'string'
          ? supabaseUserData.user_metadata.full_name
          : displayName;
        const passwordHash = await hashPassword(password);
        user = await db.createUser({
          id: supabaseUserData.id || undefined,
          phone: cleanEmail,
          fullName: dName,
          role: 'user',
          plan: 'free',
        });
        await db.setPasswordHash(user.id, passwordHash);
      }
      const token = generateToken(user);
      return res.json({ success: true, token, user, isNew: isFirstDriverPingLogin });
    }

    // 6. If authentication failed, inform user specifically whether email doesn't exist or password was incorrect
    const accountExists = Boolean(user || userExistsInSupabase);
    if (!accountExists) {
      return res.status(404).json({
        error: 'No account exists with this email address. Please check your email or sign up for a new account.',
      });
    }

    return res.status(401).json({
      error: 'Incorrect password. Please verify your password and try again.',
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[Auth] Email authentication error:', message);
    return res.status(500).json({ error: 'Authentication failed. Please try again.' });
  }
});

// Demo Account Login (Allows demo persona access)
apiRouter.post('/auth/demo-login', authRateLimiter, optionalAuth, async (req: AuthenticatedRequest, res: Response) => {
  // If the user is currently authenticated with a real (non-demo) account, block switching
  if (req.user && !ALLOWED_DEMO_ACCOUNT_IDS.has(req.user.id)) {
    return res.status(403).json({
      error: 'Account switching is only available for demo accounts. Please sign out first to change accounts.',
    });
  }

  const { userId } = req.body;
  if (!userId || typeof userId !== 'string') {
    return res.status(400).json({ error: 'Demo userId required' });
  }

  const cleanUserId = userId.trim();
  if (!ALLOWED_DEMO_ACCOUNT_IDS.has(cleanUserId)) {
    return res.status(403).json({
      error: 'Access denied: Only predefined demo accounts are permitted for demo sign-in.',
    });
  }

  const user = await db.getUserById(cleanUserId);
  if (!user) {
    return res.status(404).json({ error: 'Predefined demo user not found' });
  }

  const token = generateToken(user);
  return res.json({
    success: true,
    token,
    user,
  });
});

// Get current user profile (Requires valid Bearer token)
apiRouter.get('/auth/me', authenticateUser, (req: AuthenticatedRequest, res: Response) => {
  return res.json({ user: req.user });
});

// Get demo accounts for switcher (Only provided to guests or active demo accounts)
apiRouter.get('/auth/demo-accounts', optionalAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (req.user && !ALLOWED_DEMO_ACCOUNT_IDS.has(req.user.id)) {
    return res.json({ accounts: [] });
  }

  const accounts = await db.getDemoAccounts();
  return res.json({
    accounts: accounts.map((u) => ({
      id: u.id,
      phone: u.phone,
      fullName: u.fullName,
      role: u.role,
      plan: u.plan,
    })),
  });
});

// Update user preferences (SMS, Plan, Default Plate, Phone / Call Number, Name)
apiRouter.patch('/user/preferences', authenticateUser, async (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const { smsOptIn, smsMonthlyCapPence, plan, fullName, phone, defaultPlate, defaultProvinceCode, homeProvince, homeCity } = req.body || {};

  if (homeProvince !== undefined || homeCity !== undefined) {
    if (typeof homeProvince !== 'string' || !homeProvince.trim() || typeof homeCity !== 'string' || !homeCity.trim()) {
      return res.status(400).json({ error: 'Please select both the province and city you live in.' });
    }
  }

  let validatedPhone: string | undefined;
  if (phone !== undefined) {
    if (typeof phone !== 'string' || phone.trim().length < 5 || phone.trim().length > 255) {
      return res.status(400).json({ error: 'Please enter a valid contact phone number.' });
    }
    const cleanPhone = phone.trim();
    if (cleanPhone.includes('@') && cleanPhone.toLowerCase() !== user.phone.toLowerCase()) {
      return res.status(400).json({ error: 'Login email address cannot be reassigned via preferences.' });
    }
    if (cleanPhone.toLowerCase() !== user.phone.toLowerCase()) {
      const existingOwner = await db.getUserByPhone(cleanPhone);
      if (existingOwner && existingOwner.id !== user.id) {
        return res.status(409).json({ error: 'This contact number is already linked to another account.' });
      }
      validatedPhone = cleanPhone;
    }
  }

  const prefUpdates: Partial<DbUser> = {
    smsOptIn: typeof smsOptIn === 'boolean' ? smsOptIn : undefined,
    smsMonthlyCapPence:
      typeof smsMonthlyCapPence === 'number' && Number.isFinite(smsMonthlyCapPence) && smsMonthlyCapPence >= 100 && smsMonthlyCapPence <= 100000
        ? Math.round(smsMonthlyCapPence)
        : undefined,
    plan: plan === 'free' || plan === 'paid_owner' ? plan : undefined,
    fullName: typeof fullName === 'string' && fullName.trim() ? fullName.trim().slice(0, 120) : undefined,
    phone: validatedPhone,
    defaultPlate: typeof defaultPlate === 'string' ? defaultPlate.trim().toUpperCase().slice(0, 30) : undefined,
    defaultProvinceCode: typeof defaultProvinceCode === 'string' ? defaultProvinceCode.trim().toUpperCase().slice(0, 20) : undefined,
    homeProvince: typeof homeProvince === 'string' ? homeProvince.trim().toUpperCase().slice(0, 20) : undefined,
    homeCity: typeof homeCity === 'string' ? homeCity.trim().slice(0, 100) : undefined,
  };

  if (isDemoRequestUser(user)) {
    const simulatedUser: DbUser = {
      ...user,
      ...(prefUpdates.smsOptIn !== undefined ? { smsOptIn: prefUpdates.smsOptIn } : {}),
      ...(prefUpdates.smsMonthlyCapPence !== undefined ? { smsMonthlyCapPence: prefUpdates.smsMonthlyCapPence } : {}),
      ...(prefUpdates.plan !== undefined ? { plan: prefUpdates.plan } : {}),
      ...(prefUpdates.fullName !== undefined ? { fullName: prefUpdates.fullName } : {}),
      ...(prefUpdates.phone !== undefined ? { phone: prefUpdates.phone } : {}),
      ...(prefUpdates.defaultPlate !== undefined ? { defaultPlate: prefUpdates.defaultPlate } : {}),
      ...(prefUpdates.defaultProvinceCode !== undefined ? { defaultProvinceCode: prefUpdates.defaultProvinceCode } : {}),
      ...(prefUpdates.homeProvince !== undefined ? { homeProvince: prefUpdates.homeProvince } : {}),
      ...(prefUpdates.homeCity !== undefined ? { homeCity: prefUpdates.homeCity } : {}),
      updatedAt: new Date().toISOString(),
    };
    return res.json({ success: true, isDemo: true, user: simulatedUser });
  }

  const updated = await db.updateUserPreferences(user.id, prefUpdates);

  if (!updated) {
    return res.status(500).json({ error: 'Failed to update user preferences' });
  }

  return res.json({ success: true, user: updated });
});

// Personal Emergency Contacts ("My Contact")
apiRouter.get('/user/contacts', authenticateUser, async (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const contacts = await db.getEmergencyContacts(user.id);
  return res.json({ contacts });
});

apiRouter.post('/user/contacts', authenticateUser, async (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const { name, phone, relationship } = req.body || {};

  if (typeof name !== 'string' || !name.trim() || name.trim().length > 100) {
    return res.status(400).json({ error: 'Contact name is required (up to 100 characters).' });
  }
  if (typeof phone !== 'string' || !phone.trim() || phone.trim().length > 255) {
    return res.status(400).json({ error: 'Contact phone number or email is required.' });
  }

  const trimmedPhone = phone.trim();
  const digitCount = trimmedPhone.replace(/\D/g, '').length;
  const looksLikeEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedPhone);
  if (!looksLikeEmail && digitCount < 5) {
    return res.status(400).json({ error: 'Please enter a valid phone number or email address.' });
  }

  const cleanName = name.trim().slice(0, 100);
  const cleanRel =
    typeof relationship === 'string' && relationship.trim()
      ? relationship.trim().slice(0, 50)
      : 'Family';

  if (isDemoRequestUser(user)) {
    const contact = {
      id: `demo_ec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      userId: user.id,
      name: cleanName,
      phone: trimmedPhone,
      relationship: cleanRel,
      createdAt: new Date().toISOString(),
    };
    return res.json({ success: true, isDemo: true, contact });
  }

  const contact = await db.createEmergencyContact({
    userId: user.id,
    name: cleanName,
    phone: trimmedPhone,
    relationship: cleanRel,
  });

  await db.createAuditLog({
    actorId: user.id,
    actionType: 'EMERGENCY_CONTACT_ADDED',
    targetId: contact.id,
    targetType: 'emergency_contact',
    detailsJson: { relationship: contact.relationship },
  }).catch(() => {});

  return res.status(201).json({ success: true, contact });
});

apiRouter.delete('/user/contacts/:id', authenticateUser, async (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const contactId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
  if (!contactId) {
    return res.status(400).json({ error: 'Valid contact ID is required.' });
  }

  if (isDemoRequestUser(user)) {
    return res.json({ success: true, isDemo: true, deletedId: contactId });
  }

  const deleted = await db.deleteEmergencyContact(contactId, user.id);
  if (!deleted) {
    return res.status(404).json({ error: 'Emergency contact not found.' });
  }

  await db.createAuditLog({
    actorId: user.id,
    actionType: 'EMERGENCY_CONTACT_REMOVED',
    targetId: contactId,
    targetType: 'emergency_contact',
    detailsJson: {},
  }).catch(() => {});

  return res.json({ success: true, deletedId: contactId });
});

// ============================================================================
// 2. VEHICLE MANAGEMENT
// ============================================================================

// List current authenticated user's registered vehicles
apiRouter.get('/vehicles', authenticateUser, async (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const vehicles = await db.getVehiclesForUser(user.id);
  return res.json({ vehicles });
});

// Register as a driver of a vehicle
apiRouter.post('/vehicles/register', authenticateUser, async (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const { plate, make, model, color } = req.body;

  if (!plate || typeof plate !== 'string') {
    return res.status(400).json({ error: 'Number plate is required' });
  }

  const norm = normalizePlate(plate);
  if (norm.length < 2 || norm.length > 14) {
    return res.status(400).json({ error: 'Invalid number plate format' });
  }

  let vehicle = await db.getVehicleByPlate(norm);

  if (isDemoRequestUser(user)) {
    const now = new Date().toISOString();
    if (vehicle) {
      const existingDriver = await db.getVehicleDriver(vehicle.id, user.id);
      if (existingDriver) {
        return res.status(400).json({
          error: `You are already registered for ${vehicle.plateDisplay} (${existingDriver.status})`,
        });
      }
    }

    const demoVehicle = vehicle || {
      id: `demo_veh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      plateNormalized: norm,
      plateDisplay: formatDisplayPlate(plate),
      make: typeof make === 'string' && make.trim() ? make.trim().slice(0, 50) : 'Vehicle',
      model: typeof model === 'string' ? model.trim().slice(0, 50) : '',
      color: typeof color === 'string' && color.trim() ? color.trim().slice(0, 30) : 'Standard',
      verifiedOwnerId: null,
      createdAt: now,
      updatedAt: now,
    };

    const hasVerifiedOwner = demoVehicle.verifiedOwnerId !== null;
    const status: 'approved' | 'pending_owner_approval' = hasVerifiedOwner
      ? 'pending_owner_approval'
      : 'approved';

    const demoDriverRecord = {
      id: `demo_vd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      vehicleId: demoVehicle.id,
      userId: user.id,
      role: 'driver' as const,
      status,
      requestedAt: now,
      approvedAt: status === 'approved' ? now : null,
    };

    const frontendVehicle = {
      ...demoVehicle,
      userRole: 'driver' as const,
      driverStatus: status,
      isVerifiedOwner: false,
      allDrivers: [
        {
          id: demoDriverRecord.id,
          userId: user.id,
          fullName: user.fullName,
          phone: user.phone,
          role: 'driver' as const,
          status,
          requestedAt: now,
          approvedAt: demoDriverRecord.approvedAt,
        },
      ],
      trustedContacts: [],
      pendingOwnershipVerification: false,
    };

    return res.json({
      success: true,
      isDemo: true,
      vehicle: demoVehicle,
      driverRecord: demoDriverRecord,
      frontendVehicle,
      message: hasVerifiedOwner
        ? `Registration submitted. Since this vehicle has a verified owner, your request is awaiting their approval.`
        : `Successfully registered as driver for ${demoVehicle.plateDisplay}!`,
    });
  }

  // If vehicle doesn't exist, create it
  if (!vehicle) {
    vehicle = await db.createVehicle({
      plateNormalized: norm,
      plateDisplay: formatDisplayPlate(plate),
      make: typeof make === 'string' && make.trim() ? make.trim().slice(0, 50) : 'Vehicle',
      model: typeof model === 'string' ? model.trim().slice(0, 50) : '',
      color: typeof color === 'string' && color.trim() ? color.trim().slice(0, 30) : 'Standard',
    });
  }

  // Check if user is already registered for this vehicle
  const existingDriver = await db.getVehicleDriver(vehicle.id, user.id);
  if (existingDriver) {
    return res.status(400).json({
      error: `You are already registered for ${vehicle.plateDisplay} (${existingDriver.status})`,
    });
  }

  // Rule 5: If vehicle already has a verified owner, new driver must wait for owner's approval
  const hasVerifiedOwner = vehicle.verifiedOwnerId !== null;
  const status: 'approved' | 'pending_owner_approval' = hasVerifiedOwner
    ? 'pending_owner_approval'
    : 'approved';

  const newDriverRecord = await db.addDriverToVehicle({
    vehicleId: vehicle.id,
    userId: user.id,
    role: 'driver',
    status,
  });

  // Audit log
  await db.createAuditLog({
    actorId: user.id,
    actionType: hasVerifiedOwner ? 'DRIVER_REQUESTED_APPROVAL' : 'DRIVER_REGISTERED_VEHICLE',
    targetId: vehicle.id,
    targetType: 'vehicle',
    detailsJson: { plate: vehicle.plateDisplay, status },
  });

  return res.json({
    success: true,
    vehicle,
    driverRecord: newDriverRecord,
    message: hasVerifiedOwner
      ? `Registration submitted. Since this vehicle has a verified owner, your request is awaiting their approval.`
      : `Successfully registered as driver for ${vehicle.plateDisplay}!`,
  });
});

// Submit Proof of Ownership (Rule 4: Paid plan check + Admin review)
apiRouter.post('/vehicles/:id/submit-ownership', authenticateUser, async (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;

  // Server-side plan check: Paying user only
  if (user.plan !== 'paid_owner') {
    return res.status(403).json({
      error: 'A Paid Owner Plan (R49/mo) is required to submit ownership verification documents.',
      requiresUpgrade: true,
    });
  }

  const { id } = req.params;
  const isDemo = isDemoRequestUser(user);
  const isDemoSyntheticVehicle = isDemo && id.startsWith('demo_veh_');
  const vehicle = isDemoSyntheticVehicle ? null : await db.getVehicleById(id);
  if (!isDemoSyntheticVehicle && !vehicle) {
    return res.status(404).json({ error: 'Vehicle not found' });
  }

  const { documentName, documentType, documentUrl } = req.body || {};
  if (typeof documentName !== 'string' || !documentName.trim()) {
    return res.status(400).json({ error: 'Document name and file are required' });
  }

  let safeDocUrl = 'https://images.unsplash.com/photo-1554224155-8d04cb21cd6c?w=400';
  if (documentUrl !== undefined && documentUrl !== null && documentUrl !== '') {
    const urlCheck = sanitizeSafeMediaUrl(documentUrl, { allowDataImage: true });
    if (!urlCheck.ok) {
      return res.status(400).json({ error: urlCheck.error });
    }
    if (urlCheck.value) safeDocUrl = urlCheck.value;
  }

  // Check if there's already a pending verification
  if (vehicle) {
    const existingPending = await db.getPendingVerification(vehicle.id, user.id);
    if (existingPending) {
      return res.status(400).json({ error: 'You already have a document submission pending review.' });
    }
  }

  if (isDemo) {
    const now = new Date().toISOString();
    return res.json({
      success: true,
      isDemo: true,
      verification: {
        id: `demo_verif_${Date.now()}`,
        vehicleId: id,
        userId: user.id,
        documentName: documentName.trim().slice(0, 255),
        documentType: typeof documentType === 'string' && documentType.trim() ? documentType.trim().slice(0, 50) : 'v5c_logbook',
        documentUrl: safeDocUrl,
        status: 'pending',
        adminNotes: null,
        submittedAt: now,
        reviewedAt: null,
        reviewedById: null,
      },
      message: 'Ownership documentation submitted. Our compliance team will review your logbook shortly.',
    });
  }

  const verification = await db.createOwnershipVerification({
    vehicleId: vehicle!.id,
    userId: user.id,
    documentName: documentName.trim().slice(0, 255),
    documentType: typeof documentType === 'string' && documentType.trim() ? documentType.trim().slice(0, 50) : 'v5c_logbook',
    documentUrl: safeDocUrl,
  });

  await db.createAuditLog({
    actorId: user.id,
    actionType: 'OWNERSHIP_DOC_SUBMITTED',
    targetId: vehicle!.id,
    targetType: 'vehicle',
    detailsJson: { documentName: verification.documentName },
  });

  return res.json({
    success: true,
    verification,
    message: 'Ownership documentation submitted. Our compliance team will review your logbook shortly.',
  });
});

// Owner approves/rejects/removes a driver
apiRouter.post('/vehicles/:id/drivers/:driverId/:action', authenticateUser, async (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const { id, driverId, action } = req.params;

  if (action !== 'approve' && action !== 'remove' && action !== 'reject') {
    return res.status(400).json({ error: 'Invalid action. Supported: approve, remove, reject' });
  }

  const isDemo = isDemoRequestUser(user);
  const isDemoSyntheticVehicle = isDemo && id.startsWith('demo_veh_');
  const vehicle = isDemoSyntheticVehicle ? null : await db.getVehicleById(id);
  if (!isDemoSyntheticVehicle && !vehicle) return res.status(404).json({ error: 'Vehicle not found' });

  // Access control: Only verified owner can manage drivers
  if (vehicle && vehicle.verifiedOwnerId !== user.id) {
    return res.status(403).json({ error: 'Only the verified vehicle owner can manage driver access.' });
  }

  if (isDemo) {
    return res.json({ success: true, isDemo: true, message: `Driver access updated (${action})` });
  }

  const success = await db.updateDriverStatus(driverId, action as any, vehicle!.id);
  if (!success) {
    return res.status(404).json({ error: 'Driver record not found or update failed' });
  }

  await db.createAuditLog({
    actorId: user.id,
    actionType: `DRIVER_${action.toUpperCase()}`,
    targetId: driverId,
    targetType: 'vehicle_driver',
    detailsJson: { vehicleId: vehicle!.id, plate: vehicle!.plateDisplay },
  });

  return res.json({ success: true, message: `Driver access updated (${action})` });
});

// Owner adds trusted contact (Rule 5: with consent)
apiRouter.post('/vehicles/:id/trusted-contacts', authenticateUser, async (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const { id } = req.params;

  const isDemo = isDemoRequestUser(user);
  const isDemoSyntheticVehicle = isDemo && id.startsWith('demo_veh_');
  const vehicle = isDemoSyntheticVehicle ? null : await db.getVehicleById(id);
  if (!isDemoSyntheticVehicle && !vehicle) return res.status(404).json({ error: 'Vehicle not found' });

  if (vehicle && vehicle.verifiedOwnerId !== user.id) {
    return res.status(403).json({ error: 'Only the verified owner can add trusted contacts' });
  }

  const { name, phone, relationship, consentGiven } = req.body || {};
  if (typeof name !== 'string' || !name.trim() || typeof phone !== 'string' || !phone.trim() || consentGiven !== true) {
    return res.status(400).json({ error: 'Name, phone, and contact consent are required' });
  }

  if (isDemo) {
    return res.json({
      success: true,
      isDemo: true,
      trustedContact: {
        id: `demo_tc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        vehicleId: id,
        name: name.trim().slice(0, 100),
        phone: phone.trim().slice(0, 255),
        relationship: typeof relationship === 'string' && relationship.trim() ? relationship.trim().slice(0, 50) : 'Emergency Contact',
        consentGiven: true,
        createdAt: new Date().toISOString(),
      },
    });
  }

  const tc = await db.createTrustedContact({
    vehicleId: vehicle!.id,
    name: name.trim().slice(0, 100),
    phone: phone.trim().slice(0, 255),
    relationship: typeof relationship === 'string' && relationship.trim() ? relationship.trim().slice(0, 50) : 'Emergency Contact',
    consentGiven: true,
  });

  return res.json({ success: true, trustedContact: tc });
});

// Remove trusted contact
apiRouter.delete('/vehicles/:id/trusted-contacts/:tcId', authenticateUser, async (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const { id, tcId } = req.params;

  const isDemo = isDemoRequestUser(user);
  const isDemoSyntheticVehicle = isDemo && id.startsWith('demo_veh_');
  const vehicle = isDemoSyntheticVehicle ? null : await db.getVehicleById(id);
  if (!isDemoSyntheticVehicle && !vehicle) return res.status(404).json({ error: 'Vehicle not found' });

  if (vehicle && vehicle.verifiedOwnerId !== user.id) {
    return res.status(403).json({ error: 'Only the verified owner can remove trusted contacts' });
  }

  if (isDemo) {
    return res.json({ success: true, isDemo: true });
  }

  await db.deleteTrustedContact(tcId, id);
  return res.json({ success: true });
});

// ============================================================================
// 3. REPORTING (RULE 1, 2, 3, 8, 10) + ACCIDENT MULTI-TARGET DISPATCH
// ============================================================================

async function dispatchAccidentToTargets(params: {
  sourceType: 'report' | 'map_hazard';
  sourceId: string;
  reporterId: string;
  plateNormalized: string | null;
  plateDisplay: string | null;
  reportIdForDelivery: string | null;
  ensureCommunityReportId?: () => Promise<string | null>;
  ownerRecipientCount: number;
  ownerQueuedUnclaimed: boolean;
  alreadyNotifiedUserIds: Set<string>;
  summaryText: string;
  locationText?: string;
}): Promise<AccidentDispatchSummary> {
  const {
    sourceType,
    sourceId,
    reporterId,
    plateNormalized,
    plateDisplay,
    ensureCommunityReportId,
    ownerRecipientCount,
    alreadyNotifiedUserIds,
    summaryText,
    locationText,
  } = params;
  let reportIdForDelivery = params.reportIdForDelivery;

  // 1. Target: Vehicle Owner, approved drivers & vehicle trusted contacts
  let ownerStatus: 'delivered' | 'queued_unclaimed' | 'no_plate' = 'no_plate';
  let ownerLabel = 'No vehicle plate entered (enter plate to also notify vehicle owner)';
  let vehicleTrustedContactsCount = 0;

  if (plateNormalized) {
    const trustedVehicleContacts = await db.getTrustedContactsForPlate(plateNormalized);
    vehicleTrustedContactsCount = trustedVehicleContacts.length;

    for (const tc of trustedVehicleContacts) {
      const matchedUser = await db.findUserByContactPhone(tc.phone);
      let deliveredInApp = false;
      if (matchedUser && reportIdForDelivery && !alreadyNotifiedUserIds.has(matchedUser.id)) {
        await db.createDeliveryLog({
          reportId: reportIdForDelivery,
          channel: 'in_app',
          recipientUserId: matchedUser.id,
          status: 'delivered',
          costPence: 0,
        });
        alreadyNotifiedUserIds.add(matchedUser.id);
        deliveredInApp = true;
      } else if (matchedUser && alreadyNotifiedUserIds.has(matchedUser.id)) {
        deliveredInApp = true;
      }

      await db.createAccidentDispatch({
        sourceType,
        sourceId,
        reporterId,
        plateNormalized,
        recipientGroup: 'owner',
        recipientLabel: tc.name,
        recipientTarget: tc.phone,
        channel: deliveredInApp ? 'in_app+emergency_sms' : 'emergency_sms',
        status: 'dispatched',
        detailsJson: {
          source: 'vehicle_trusted_contact',
          relationship: tc.relationship,
          deliveredInApp,
        },
      });
    }

    if (ownerRecipientCount > 0 || vehicleTrustedContactsCount > 0) {
      ownerStatus = 'delivered';
      const ownerParts: string[] = [];
      if (ownerRecipientCount > 0) {
        ownerParts.push(`${ownerRecipientCount} registered vehicle owner/driver account(s)`);
      }
      if (vehicleTrustedContactsCount > 0) {
        ownerParts.push(`${vehicleTrustedContactsCount} vehicle emergency contact(s)`);
      }
      ownerLabel = `Notified ${ownerParts.join(' + ')} for ${plateDisplay || plateNormalized}`;
    } else {
      ownerStatus = 'queued_unclaimed';
      ownerLabel = `${plateDisplay || plateNormalized} is unclaimed — emergency alert queued for owner`;
    }

    await db.createAccidentDispatch({
      sourceType,
      sourceId,
      reporterId,
      plateNormalized,
      recipientGroup: 'owner',
      recipientLabel: plateDisplay || plateNormalized,
      recipientTarget: plateNormalized,
      channel: ownerRecipientCount > 0 ? 'in_app' : 'queued_unclaimed',
      status: ownerStatus,
      detailsJson: {
        ownerRecipientCount,
        vehicleTrustedContactsCount,
      },
    });
  } else {
    await db.createAccidentDispatch({
      sourceType,
      sourceId,
      reporterId,
      plateNormalized: null,
      recipientGroup: 'owner',
      recipientLabel: 'No vehicle plate specified',
      recipientTarget: null,
      channel: 'none',
      status: 'no_plate',
      detailsJson: {},
    });
  }

  // 2. Target: Contacts in reporter's "My Contacts"
  const myContacts = await db.getEmergencyContacts(reporterId);
  const dispatchedMyContacts: AccidentDispatchSummary['myContacts']['contacts'] = [];

  for (const ec of myContacts) {
    const matchedUser = await db.findUserByContactPhone(ec.phone);
    let inAppDelivered = false;

    if (matchedUser) {
      if (!reportIdForDelivery && ensureCommunityReportId) {
        reportIdForDelivery = await ensureCommunityReportId();
      }
      if (reportIdForDelivery && !alreadyNotifiedUserIds.has(matchedUser.id)) {
        await db.createDeliveryLog({
          reportId: reportIdForDelivery,
          channel: 'in_app',
          recipientUserId: matchedUser.id,
          status: 'delivered',
          costPence: 0,
        });
        alreadyNotifiedUserIds.add(matchedUser.id);
        inAppDelivered = true;
      } else if (alreadyNotifiedUserIds.has(matchedUser.id)) {
        inAppDelivered = true;
      }
    }

    await db.createAccidentDispatch({
      sourceType,
      sourceId,
      reporterId,
      plateNormalized,
      recipientGroup: 'my_contacts',
      recipientLabel: ec.name,
      recipientTarget: ec.phone,
      channel: inAppDelivered ? 'in_app+emergency_sms' : 'emergency_sms',
      status: 'dispatched',
      detailsJson: {
        contactId: ec.id,
        relationship: ec.relationship,
        inAppDelivered,
      },
    });

    dispatchedMyContacts.push({
      id: ec.id,
      name: ec.name,
      phone: ec.phone,
      relationship: ec.relationship,
      inAppDelivered,
    });
  }

  // 3. Target: Emergency Services (112 / 10111 / 10177)
  const emergencyDispatch = await db.createAccidentDispatch({
    sourceType,
    sourceId,
    reporterId,
    plateNormalized,
    recipientGroup: 'emergency',
    recipientLabel: 'Emergency Services (112 / 10111 / 10177)',
    recipientTarget: '112, 10111, 10177',
    channel: 'emergency_dispatch',
    status: 'dispatched',
    detailsJson: {
      summaryText,
      locationText: locationText || '',
    },
  });

  await db.createAuditLog({
    actorId: reporterId,
    actionType: 'ACCIDENT_EMERGENCY_DISPATCHED',
    targetId: sourceId,
    targetType: sourceType,
    detailsJson: {
      dispatchId: emergencyDispatch.id,
      plateNormalized,
      ownerStatus,
      ownerRecipientCount,
      myContactsCount: dispatchedMyContacts.length,
    },
  }).catch(() => {});

  return {
    isAccidentOrEmergency: true,
    owner: {
      status: ownerStatus,
      count: ownerRecipientCount,
      vehicleTrustedContactsCount,
      label: ownerLabel,
    },
    myContacts: {
      status: dispatchedMyContacts.length > 0 ? 'dispatched' : 'none_saved',
      count: dispatchedMyContacts.length,
      contacts: dispatchedMyContacts,
      label:
        dispatchedMyContacts.length > 0
          ? `Dispatched to ${dispatchedMyContacts.length} saved contact(s) in My Contact`
          : 'No saved contacts in My Contact yet (add in Profile → My Contact)',
    },
    emergency: {
      status: 'dispatched',
      hotlines: ['112', '10111', '10177'],
      dispatchId: emergencyDispatch.id,
      label: 'Emergency dispatch alert logged for 112 / 10111 / 10177',
    },
  };
}

// Create an anonymous report
apiRouter.post('/reports', optionalAuth, async (req: AuthenticatedRequest, res: Response) => {
  const user = req.user;
  if (!user || isDemoRequestUser(user)) {
    return res.status(401).json({
      error: 'Please log in first to submit a report.',
      requiresLogin: true,
    });
  }

  const { plate, category, issueCode, issueTitle, customNote, location, photoUrl, idempotencyKey } =
    req.body || {};

  if (
    typeof plate !== 'string' ||
    typeof category !== 'string' ||
    typeof issueCode !== 'string' ||
    typeof issueTitle !== 'string' ||
    !plate.trim() ||
    !issueCode.trim() ||
    !issueTitle.trim()
  ) {
    return res.status(400).json({ error: 'Plate, category, and issue selection are required' });
  }

  const validCategories = ['vehicle_condition', 'driver_behaviour', 'road_violation', 'emergency'];
  if (!validCategories.includes(category)) {
    return res.status(400).json({ error: 'Invalid category' });
  }

  const norm = normalizePlate(plate);
  if (norm.length < 2 || norm.length > 14) {
    return res.status(400).json({ error: 'Invalid plate number' });
  }

  let safePhotoUrl = '';
  if (photoUrl !== undefined && photoUrl !== null && photoUrl !== '') {
    const photoCheck = sanitizeSafeMediaUrl(photoUrl, { allowDataImage: true });
    if (!photoCheck.ok) {
      return res.status(400).json({ error: photoCheck.error });
    }
    safePhotoUrl = photoCheck.value;
  }

  const cleanIdempotencyKey =
    typeof idempotencyKey === 'string' && idempotencyKey.trim()
      ? idempotencyKey.trim().slice(0, 100)
      : undefined;

  // Idempotency check: if client sent an idempotencyKey that already exists
  if (cleanIdempotencyKey) {
    const existing = await db.getReportByIdempotencyKey(cleanIdempotencyKey);
    if (existing) {
      return res.json({
        success: true,
        reportId: existing.id,
        isDuplicatePrevented: true,
        message: 'Report already received (idempotency match).',
      });
    }
  }

  // Anti-Spam Rule: max 8 reports per user per hour
  const oneHourAgo = new Date(Date.now() - 3600000).toISOString();
  const recentUserReports = await db.getRecentReportsByUser(user.id, oneHourAgo);
  if (recentUserReports.length >= 8) {
    return res.status(429).json({
      error: 'Hourly report limit reached. Please wait before submitting another report.',
    });
  }

  // Duplicate submission protection: prevent identical issue on same plate submitted within 15 minutes
  const fifteenMinutesAgo = new Date(Date.now() - 15 * 60000).toISOString();
  const duplicateRecent = await db.getRecentDuplicateReport(norm, issueCode.trim(), fifteenMinutesAgo);
  if (duplicateRecent) {
    return res.status(409).json({
      error: 'An identical alert for this vehicle was already received a few minutes ago.',
      isDuplicatePrevented: true,
    });
  }

  const cleanLocation = toIncidentArea(typeof location === 'string' ? location : '');
  const cleanCustomNote = typeof customNote === 'string' ? customNote.trim().slice(0, 500) : '';
  const cleanIssueCode = issueCode.trim().slice(0, 50);
  const cleanIssueTitle = issueTitle.trim().slice(0, 150);

  // Create report in database (Strict privacy: reporterId stored in protected table only)
  const report = await db.createReport({
    plateNormalized: norm,
    category: category as 'vehicle_condition' | 'driver_behaviour' | 'road_violation' | 'emergency',
    issueCode: cleanIssueCode,
    issueTitle: cleanIssueTitle,
    customNote: cleanCustomNote,
    // Privacy: only the area/suburb is persisted, never the street-level place.
    location: cleanLocation,
    photoUrl: safePhotoUrl,
    reporterId: user.id,
    idempotencyKey: cleanIdempotencyKey,
  });

  // Delivery handling: Find all users whose registered plate or vehicle matches this report's number plate
  const targetUsers = await db.getUsersForPlate(norm);
  const alreadyNotifiedUserIds = new Set<string>();

  let deliveryCount = 0;
  let queuedUnclaimed = false;

  if (targetUsers.length > 0) {
    for (const recipientUser of targetUsers) {
      // In-app delivery log for each user whose registered plate matches
      await db.createDeliveryLog({
        reportId: report.id,
        channel: 'in_app',
        recipientUserId: recipientUser.id,
        status: 'delivered',
        costPence: 0,
      });
      alreadyNotifiedUserIds.add(recipientUser.id);
      deliveryCount++;

      // SMS Delivery if recipient opted in and within spending limit (Rule 7)
      if (recipientUser.smsOptIn) {
        const smsCost = 15; // 15p per SMS (R1.50)
        if (recipientUser.smsCurrentSpendPence + smsCost <= recipientUser.smsMonthlyCapPence) {
          await db.updateUserPreferences(recipientUser.id, {
            smsCurrentSpendPence: recipientUser.smsCurrentSpendPence + smsCost,
          });
          await db.createDeliveryLog({
            reportId: report.id,
            channel: 'sms',
            recipientUserId: recipientUser.id,
            status: 'delivered',
            costPence: smsCost,
          });
        } else {
          // Monthly SMS cap reached
          await db.createDeliveryLog({
            reportId: report.id,
            channel: 'sms',
            recipientUserId: recipientUser.id,
            status: 'capped_limit',
            costPence: 0,
          });
        }
      }
    }
  } else {
    // Vehicle is not registered on Driver Ping yet
    queuedUnclaimed = true;
    await db.createDeliveryLog({
      reportId: report.id,
      channel: 'in_app',
      recipientUserId: null,
      status: 'queued_unclaimed',
      costPence: 0,
    });
  }

  let accidentDispatch: AccidentDispatchSummary | undefined;
  const plateDisplay = formatDisplayPlate(plate);
  if (category === 'emergency') {
    accidentDispatch = await dispatchAccidentToTargets({
      sourceType: 'report',
      sourceId: report.id,
      reporterId: user.id,
      plateNormalized: norm,
      plateDisplay,
      reportIdForDelivery: report.id,
      ownerRecipientCount: deliveryCount,
      ownerQueuedUnclaimed: queuedUnclaimed,
      alreadyNotifiedUserIds,
      summaryText: cleanIssueTitle,
      locationText: cleanLocation,
    });
  }

  // Audit log
  await db.createAuditLog({
    actorId: user.id,
    actionType: 'REPORT_SUBMITTED',
    targetId: report.id,
    targetType: 'report',
    detailsJson: {
      plateNormalized: norm,
      category,
      issueCode,
      deliveriesRecorded: deliveryCount,
      queuedUnclaimed,
      accidentDispatched: Boolean(accidentDispatch),
    },
  });

  const statusMessage = accidentDispatch
    ? `Emergency dispatch sent to: ${accidentDispatch.owner.label}; ${accidentDispatch.myContacts.label}; and ${accidentDispatch.emergency.label}.`
    : queuedUnclaimed
      ? `Recorded securely. ${plateDisplay} is not yet registered by an active driver on Driver Ping — the alert has been safely queued and will be delivered once registered.`
      : `Delivered safely to ${deliveryCount} registered driver(s) in-app.`;

  return res.json({
    success: true,
    reportId: report.id,
    plateDisplay,
    deliveriesRecorded: deliveryCount,
    isQueuedUnclaimed: queuedUnclaimed,
    statusMessage,
    ...(accidentDispatch ? { accidentDispatch } : {}),
  });
});

// 4. ALERTS FEED & ACTIONS (RULE 6, 8, 10)

// Get alerts for the authenticated user's vehicles (STRICT REPORTER PRIVACY PROTECTED)
apiRouter.get('/alerts', authenticateUser, async (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const sanitizedAlerts = await db.getSanitizedAlertsForUser(user.id);
  return res.json({ alerts: sanitizedAlerts });
});

// Update alert status (dismiss, resolve, dispute, flag abuse) (Rule 6)
apiRouter.post('/alerts/:id/action', authenticateUser, async (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const { id } = req.params;
  const { action, note, reason } = req.body || {};

  const isDemo = isDemoRequestUser(user);
  const isDemoSyntheticReport = isDemo && id.startsWith('demo_rep_');
  const report = isDemoSyntheticReport ? null : await db.getReportById(id);
  if (!isDemoSyntheticReport && !report) return res.status(404).json({ error: 'Alert not found' });

  // Access control: Verify recipient owns or drives this vehicle, received it via delivery_logs, or is admin
  if (report) {
    const [targetUsers, isDeliveryRecipient] = await Promise.all([
      db.getUsersForPlate(report.plateNormalized),
      db.hasDeliveryLogForUser(report.id, user.id),
    ]);
    const isRecipient = targetUsers.some((u) => u.id === user.id) || isDeliveryRecipient;
    const isAuthorized = isRecipient || user.role === 'admin';

    if (!isAuthorized) {
      return res.status(403).json({ error: 'You are not authorized to update this vehicle alert' });
    }
  }

  const cleanNote = typeof note === 'string' && note.trim() ? note.trim().slice(0, 500) : undefined;
  const cleanReason = typeof reason === 'string' && reason.trim() ? reason.trim().slice(0, 500) : undefined;

  let statusToSet: 'resolved' | 'dismissed' | 'disputed' | 'flagged_abuse' = 'resolved';
  let recipientActionNote: string | undefined;
  let disputeReason: string | undefined;
  let abuseReason: string | undefined;

  if (action === 'resolve') {
    statusToSet = 'resolved';
    recipientActionNote = cleanNote || 'Checked and read by driver.';
  } else if (action === 'dismiss') {
    statusToSet = 'dismissed';
    recipientActionNote = 'Acknowledged and dismissed.';
  } else if (action === 'dispute') {
    statusToSet = 'disputed';
    disputeReason = cleanReason || 'Driver states observation is incorrect or invalid.';
  } else if (action === 'flag_abuse') {
    statusToSet = 'flagged_abuse';
    abuseReason = cleanReason || 'Marked as malicious harassment or false report.';
  } else {
    return res.status(400).json({ error: 'Invalid alert action' });
  }

  if (isDemo) {
    const sanitizedReport = report
      ? (({ reporterId: _r, idempotencyKey: _k, ...safe }) => ({
          ...safe,
          status: statusToSet,
          recipientActionNote: recipientActionNote ?? safe.recipientActionNote,
          disputeReason: disputeReason ?? safe.disputeReason,
          abuseReason: abuseReason ?? safe.abuseReason,
        }))(report)
      : null;
    return res.json({
      success: true,
      isDemo: true,
      status: statusToSet,
      recipientActionNote: recipientActionNote ?? null,
      disputeReason: disputeReason ?? null,
      abuseReason: abuseReason ?? null,
      report: sanitizedReport,
    });
  }

  await db.updateReportStatus(report!.id, statusToSet, {
    recipientActionNote,
    disputeReason,
    abuseReason,
  });

  await db.createAuditLog({
    actorId: user.id,
    actionType: `ALERT_${action.toUpperCase()}`,
    targetId: report!.id,
    targetType: 'report',
    detailsJson: { action, reason: cleanReason || cleanNote },
  });

  const updatedReport = await db.getReportById(id);
  const sanitizedReport = updatedReport
    ? (({ reporterId: _r, idempotencyKey: _k, ...safe }) => safe)(updatedReport)
    : null;
  return res.json({ success: true, status: statusToSet, report: sanitizedReport });
});
// 5. ADMIN AREA (RULE 9)

// Get pending ownership verifications
apiRouter.get('/admin/verifications', authenticateUser, requireAdmin, async (_req: AuthenticatedRequest, res: Response) => {
  const list = await db.getOwnershipVerificationsWithDetails();
  return res.json({ verifications: list });
});

// Admin review action (approve/reject)
apiRouter.post('/admin/verifications/:id/review', authenticateUser, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const admin = req.user!;
  const { id } = req.params;
  const { decision, notes } = req.body || {}; // 'approved' or 'rejected'

  if (decision !== 'approved' && decision !== 'rejected') {
    return res.status(400).json({ error: 'Decision must be approved or rejected' });
  }
  const cleanNotes = typeof notes === 'string' ? notes.trim().slice(0, 500) : undefined;

  if (isDemoRequestUser(admin)) {
    if (!id.startsWith('demo_verif_')) {
      const existingList = await db.getOwnershipVerificationsWithDetails();
      if (!existingList.some((v) => v.id === id)) {
        return res.status(404).json({ error: 'Verification submission not found' });
      }
    }
    return res.json({ success: true, isDemo: true, message: `Verification ${decision}` });
  }

  const success = await db.reviewOwnershipVerification(id, admin.id, decision, cleanNotes);
  if (!success) {
    return res.status(404).json({ error: 'Verification submission not found' });
  }

  await db.createAuditLog({
    actorId: admin.id,
    actionType: `OWNERSHIP_DOC_${decision.toUpperCase()}`,
    targetId: id,
    targetType: 'ownership_verification',
    detailsJson: { notes: cleanNotes },
  });

  return res.json({ success: true, message: `Verification ${decision}` });
});

// Get disputes & abuse reports
apiRouter.get('/admin/disputes-abuse', authenticateUser, requireAdmin, async (_req: AuthenticatedRequest, res: Response) => {
  const items = await db.getFlaggedReportsForAdmin();
  return res.json({ items });
});

// Admin takes action on dispute/abuse report
apiRouter.post('/admin/disputes-abuse/:id/action', authenticateUser, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const admin = req.user!;
  const { id } = req.params;
  const { decision, notes } = req.body || {}; // 'dismiss_flag', 'uphold_abuse', 'delete_report'

  if (decision !== 'dismiss_flag' && decision !== 'uphold_abuse' && decision !== 'delete_report') {
    return res.status(400).json({ error: 'Invalid dispute decision.' });
  }
  const cleanNotes = typeof notes === 'string' ? notes.trim().slice(0, 500) : undefined;

  const isDemo = isDemoRequestUser(admin);
  const isDemoSyntheticReport = isDemo && id.startsWith('demo_rep_');
  const report = isDemoSyntheticReport ? null : await db.getReportById(id);
  if (!isDemoSyntheticReport && !report) return res.status(404).json({ error: 'Report not found' });

  if (isDemo) {
    return res.json({ success: true, isDemo: true, message: 'Dispute action recorded' });
  }

  let newStatus: 'received' | 'dismissed' = 'received';
  if (decision === 'dismiss_flag') {
    newStatus = 'received';
  } else if (decision === 'delete_report' || decision === 'uphold_abuse') {
    newStatus = 'dismissed';
  }

  await db.updateReportStatus(report!.id, newStatus);

  await db.createAuditLog({
    actorId: admin.id,
    actionType: `ADMIN_DISPUTE_${decision.toUpperCase()}`,
    targetId: report!.id,
    targetType: 'report',
    detailsJson: { decision, notes: cleanNotes },
  });

  return res.json({ success: true, message: 'Dispute action recorded' });
});

// Get audit logs
apiRouter.get('/admin/audit-logs', authenticateUser, requireAdmin, async (_req: AuthenticatedRequest, res: Response) => {
  const logs = await db.getAuditLogs();
  return res.json({ logs });
});

// ============================================================================
// GEMINI AI INTEGRATION ROUTES (Server-side @google/genai)
// ============================================================================

// Check Gemini connection status
apiRouter.get('/ai/status', (_req: Request, res: Response) => {
  const configured = isGeminiConfigured();
  return res.json({
    configured,
    project: process.env.GOOGLE_CLOUD_PROJECT || null,
    projectNumber: process.env.GOOGLE_CLOUD_PROJECT_NUMBER || null,
    model: 'gemini-3.1-flash-lite',
  });
});

// AI Assistant: Generate respectful, helpful vehicle observation ping note
apiRouter.post('/ai/suggest-note', aiRateLimiter, optionalAuth, async (req: Request, res: Response) => {
  try {
    const authUser = (req as AuthenticatedRequest).user;
    if (!authUser || isDemoRequestUser(authUser)) {
      return res.status(401).json({
        error: 'Please log in first to use AI features.',
        requiresLogin: true,
      });
    }

    if (!isGeminiConfigured()) {
      return res.status(503).json({ error: 'Gemini API key is not configured.' });
    }

    const { issueTitle, category, rawNote } = req.body || {};
    const safeTitle = typeof issueTitle === 'string' ? issueTitle.trim().slice(0, 150) : '';
    const safeCategory = typeof category === 'string' ? category.trim().slice(0, 50) : '';
    const safeRawNote = typeof rawNote === 'string' ? rawNote.trim().slice(0, 500) : '';
    if (!safeTitle && !safeRawNote) {
      return res.status(400).json({ error: 'Please provide issueTitle or rawNote.' });
    }

    const prompt = `You are an AI driver assistant for Driver Ping South Africa.
A driver observed a condition on another vehicle and wants to send a helpful, polite, anonymous SMS/in-app alert to the driver.
Issue Category: ${safeCategory || 'vehicle_condition'}
Issue Type: ${safeTitle || 'Vehicle condition'}
User's rough observation note: "${safeRawNote}"

Generate a polite, clear, and concise message (maximum 1-2 short sentences, under 140 characters, friendly tone suitable for South African road safety).
Do not include quotation marks, hashtags, or pleasantries like "Hi there". Just the alert note text.`;

    const { text, modelUsed } = await generateGeminiContentWithFallback(prompt, {
      systemInstruction: 'You write respectful, concise vehicle road safety alert notes for South African drivers.',
    });

    const suggestedNote = text.trim();

    // Log AI action to audit_logs for real accounts only
    await db.createAuditLog({
      actorId: authUser.id,
      actionType: 'AI_NOTE_SUGGESTED',
      targetId: null,
      targetType: 'ai_engine',
      detailsJson: { category: safeCategory, issueTitle: safeTitle, modelUsed },
    }).catch(() => {});

    return res.json({ success: true, suggestedNote, modelUsed });
  } catch (error: any) {
    console.error('Gemini suggest-note error:', error);
    return res.status(500).json({ error: error?.message || 'Failed to generate note with Gemini.' });
  }
});

// AI Assistant: Multimodal Plate Recognition & Hazard Extraction from photo
apiRouter.post('/ai/extract-plate', aiRateLimiter, optionalAuth, async (req: Request, res: Response) => {
  try {
    const authUser = (req as AuthenticatedRequest).user;
    if (!authUser || isDemoRequestUser(authUser)) {
      return res.status(401).json({
        error: 'Please log in first to use AI plate scanning.',
        requiresLogin: true,
      });
    }

    if (!isGeminiConfigured()) {
      return res.status(503).json({ error: 'Gemini API key is not configured.' });
    }

    const { photoBase64 } = req.body || {};
    if (!photoBase64 || typeof photoBase64 !== 'string' || photoBase64.length > 15_000_000) {
      return res.status(400).json({ error: 'Valid photo base64 data under 15MB is required.' });
    }

    // Strip data URL header if present and restrict to supported raster image MIME types
    let mimeType = 'image/jpeg';
    let base64Data = photoBase64;
    if (photoBase64.startsWith('data:')) {
      const match = photoBase64.match(/^data:(image\/(?:png|jpe?g|webp|gif|heic|heif));base64,([A-Za-z0-9+/=\s]+)$/i);
      if (!match) {
        return res.status(400).json({ error: 'Unsupported image format. Please upload PNG, JPEG, WEBP, GIF, or HEIC.' });
      }
      mimeType = match[1].toLowerCase();
      base64Data = match[2];
    }

    const imagePart = {
      inlineData: {
        mimeType,
        data: base64Data,
      },
    };

    const prompt = `You are Driver Ping's Automated License Plate Recognition (ALPR) engine for South African motor vehicles.
Work strictly in TWO ORDERED STAGES. Never read the registration characters before stage 1 is complete.

STAGE 1 - Find and classify the plate:
1. Locate the licence plate (front or rear) in the image. If no plate is legible at all, set plateVisible to false and leave the other fields empty.
2. Read the province / issuing mark printed on the plate and map it to one of: GP (Gauteng), WC (Western Cape - shown as CA, CAA..., CY), KZN (KwaZulu-Natal - shown as ZN, ND, NP, NU, NUR, NT), EC (Eastern Cape - shown as CB, CBB), FS (Free State), MP (Mpumalanga), LP (Limpopo - shown as L), NW (North West), NC (Northern Cape).
3. Classify the plate type: "standard" (regular provincial series such as "CF 10 VD GP" or "CA 812-482"), "personalised" (custom word/letter combination), "government" (government or municipal series), "diplomatic" (CD / diplomatic corps), "dealer" (dealer or trade plate), otherwise "unknown".

STAGE 2 - Only now read the unique registration number:
4. Transcribe the characters that belong to the registration itself, excluding the province mark, its prefix/suffix letters and any dash/space used only as grouping. Keep natural grouping with single spaces, e.g. "CF 10 VD", "812-482", "18083", "913-317".
5. Do not invent characters. If a character is ambiguous, choose the most likely reading and lower the confidence.
6. Return the full plate string as printed (province mark included) in fullPlate, and the raw characters you saw in rawOcrText.

Finally, if a vehicle defect or hazard is clearly visible (broken light, flat tyre, missing mirror, smoke, damaged bodywork), describe it in at most 12 words in observedCondition, otherwise return an empty string.`;

    const responseSchema = {
      type: Type.OBJECT,
      properties: {
        plateVisible: {
          type: Type.BOOLEAN,
          description: "True only when a licence plate is clearly legible in the image",
        },
        provinceCode: {
          type: Type.STRING,
          description: "Stage 1 result: province code identified from the plate mark (GP, WC, KZN, EC, FS, MP, LP, NW, NC)",
        },
        plateType: {
          type: Type.STRING,
          description: "Stage 1 result: plate type (standard, personalised, government, diplomatic, dealer, unknown)",
        },
        uniqueRegistrationNumber: {
          type: Type.STRING,
          description: "Stage 2 result: registration characters only, with the province mark removed",
        },
        rawOcrText: {
          type: Type.STRING,
          description: "Everything read directly off the plate before any split into province mark and registration",
        },
        fullPlate: {
          type: Type.STRING,
          description: "Full plate string as printed, province mark included",
        },
        observedCondition: {
          type: Type.STRING,
          description: "Brief observed vehicle hazard or defect if visible",
        },
        confidence: {
          type: Type.NUMBER,
          description: "OCR recognition confidence score between 0.0 and 1.0",
        },
      },
      required: ["plateVisible", "rawOcrText", "provinceCode", "plateType", "uniqueRegistrationNumber", "fullPlate"],
    };

    const { text, modelUsed } = await generateGeminiContentWithFallback(
      { parts: [imagePart, { text: prompt }] },
      {
        responseMimeType: 'application/json',
        responseSchema,
        systemInstruction:
          'You are a high-precision ALPR/OCR engine. Always identify the province mark and plate type first, then read the unique registration number. Report empty strings instead of guessing.',
      }
    );

    const rawJson = text.trim();
    let result: any = {};
    try {
      result = JSON.parse(rawJson);
    } catch {
      result = { plateVisible: false, rawOcrText: '', fullPlate: '', provinceCode: '', plateType: 'unknown', uniqueRegistrationNumber: '', observedCondition: '' };
    }

    // Stage 1 resolves the province mark and plate type; stage 2 keeps only the
    // unique registration characters.
    const data = { ...normalizePlateScanResult(result), modelUsed };

    if (!data.plateVisible || (!data.uniqueRegistrationNumber && !data.fullPlate)) {
      return res.status(422).json({
        error: 'No legible licence plate found in this photo. Move closer, keep the plate flat in frame and try again.',
        data,
      });
    }

    // Log AI OCR action to audit_logs for real accounts only
    await db.createAuditLog({
      actorId: authUser.id,
      actionType: 'AI_OCR_PLATE_EXTRACTED',
      targetId: data.fullPlate || null,
      targetType: 'license_plate',
      detailsJson: {
        rawOcrText: data.rawOcrText,
        provinceCode: data.provinceCode,
        plateType: data.plateType,
        uniqueReg: data.uniqueRegistrationNumber,
        confidence: data.confidence,
        modelUsed,
      },
    }).catch(() => {});

    return res.json({ success: true, data, modelUsed });
  } catch (error: any) {
    console.error('Gemini OCR extract-plate error:', error);
    return res.status(500).json({ error: error?.message || 'Failed to extract plate OCR details with Gemini.' });
  }
});

// ============================================================================
// FREEROUTE LIVE MAP, GEOCODING & ROUTING PROXY ROUTES
// ============================================================================

apiRouter.get('/map/status', async (_req: Request, res: Response) => {
  try {
    const status = await checkFreeRouteHealth();
    return res.json(status);
  } catch (error: any) {
    return res.status(500).json({ error: error?.message || 'Failed to inspect FreeRoute status.' });
  }
});

apiRouter.get('/map/geocode', async (req: Request, res: Response) => {
  try {
    const q = String(req.query.q || '').trim();
    const limit = Number(req.query.limit || 6);
    if (q.length < 2) {
      return res.json({ places: [] });
    }
    const places = await geocodePlaces(q, limit);
    return res.json({ places });
  } catch (error: any) {
    return res.status(500).json({ error: error?.message || 'Geocoding search failed.' });
  }
});

apiRouter.get('/map/snap', async (req: Request, res: Response) => {
  try {
    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      lat < -90 ||
      lat > 90 ||
      lon < -180 ||
      lon > 180
    ) {
      return res.status(400).json({ error: 'Valid lat and lon query parameters are required.' });
    }
    const snap = await snapPointToRoad(lat, lon);
    return res.json(snap);
  } catch (error: any) {
    return res.status(500).json({ error: error?.message || 'Road snapping failed.' });
  }
});

apiRouter.get('/map/reverse', async (req: Request, res: Response) => {
  try {
    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      lat < -90 ||
      lat > 90 ||
      lon < -180 ||
      lon > 180
    ) {
      return res.status(400).json({ error: 'Valid lat and lon query parameters are required.' });
    }
    const snapToRoad = req.query.snap === '1' || req.query.snap === 'true';
    const place = await reverseGeocodePoint(lat, lon, { snapToRoad });
    return res.json({ place });
  } catch (error: any) {
    return res.status(500).json({ error: error?.message || 'Reverse geocoding failed.' });
  }
});

apiRouter.get('/map/network-location', async (req: Request, res: Response) => {
  try {
    const forwarded = req.headers['x-forwarded-for'];
    const forwardedIp = Array.isArray(forwarded)
      ? forwarded[0]
      : typeof forwarded === 'string'
        ? forwarded.split(',')[0]?.trim()
        : undefined;
    const realIp = typeof req.headers['x-real-ip'] === 'string' ? req.headers['x-real-ip'].trim() : undefined;
    const clientIp = forwardedIp || realIp || req.ip || req.socket.remoteAddress || undefined;

    const networkLoc = await resolveNetworkLocation(clientIp);
    const reverse = await reverseGeocodePoint(networkLoc.lat, networkLoc.lon).catch(() => null);

    return res.json({
      location: {
        lat: networkLoc.lat,
        lon: networkLoc.lon,
        area: reverse?.shortLabel || networkLoc.area,
        provinceName: reverse?.provinceName || networkLoc.region,
        city: reverse?.cityName || networkLoc.city,
        countryCode: reverse?.countryCode || networkLoc.countryCode,
        source: networkLoc.source,
      },
    });
  } catch (error: any) {
    return res.status(502).json({ error: error?.message || 'Unable to detect network location.' });
  }
});

apiRouter.post('/map/route', async (req: Request, res: Response) => {
  try {
    const { from, to, profile } = req.body || {};
    const fromLat = Number(from?.lat);
    const fromLon = Number(from?.lon);
    const toLat = Number(to?.lat);
    const toLon = Number(to?.lon);

    if (
      !Number.isFinite(fromLat) ||
      !Number.isFinite(fromLon) ||
      !Number.isFinite(toLat) ||
      !Number.isFinite(toLon)
    ) {
      return res.status(400).json({ error: 'Valid origin and destination coordinates are required.' });
    }

    const safeProfile = profile === 'foot-walking' ? 'foot-walking' : 'driving-car';
    const route = await computeRoute({
      from: { lat: fromLat, lon: fromLon },
      to: { lat: toLat, lon: toLon },
      profile: safeProfile,
    });

    return res.json({ success: true, route });
  } catch (error: any) {
    return res.status(502).json({ error: error?.message || 'Unable to calculate route.' });
  }
});

apiRouter.get('/map/hazards', optionalAuth, async (req: Request, res: Response) => {
  try {
    const province = typeof req.query.province === 'string' ? req.query.province : 'ALL';
    const kind = typeof req.query.kind === 'string' ? req.query.kind : 'all';
    const authUserId = (req as AuthenticatedRequest).user?.id || null;
    const rawVoterId = typeof req.query.voterId === 'string' ? req.query.voterId.trim().slice(0, 64) : '';
    const voterKey = authUserId
      ? `user:${authUserId}`
      : rawVoterId
        ? `client:${rawVoterId}`
        : '';

    const [hazards, userVotes] = await Promise.all([
      db.listMapHazards({ province, kind, viewerUserId: authUserId }),
      voterKey ? db.getUserHazardVotes(voterKey) : Promise.resolve({}),
    ]);
    return res.json({ hazards, userVotes });
  } catch (error: any) {
    return res.status(500).json({ error: error?.message || 'Failed to load map hazards.' });
  }
});

apiRouter.post('/map/hazards', optionalAuth, async (req: Request, res: Response) => {
  try {
    const authUser = (req as AuthenticatedRequest).user;
    if (!authUser || isDemoRequestUser(authUser)) {
      return res.status(401).json({
        error: 'Please log in first to publish a road incident report.',
        requiresLogin: true,
      });
    }
    const reporterId = authUser.id;

    const { kind, title, description, area, province, lat, lon, severity, imageUrl, plate } = req.body || {};
    const validKinds: HazardKind[] = ['pothole', 'accident', 'traffic', 'alert'];
    if (!validKinds.includes(kind)) {
      return res.status(400).json({ error: 'Invalid hazard kind.' });
    }
    const parsedLat = Number(lat);
    const parsedLon = Number(lon);
    if (
      !Number.isFinite(parsedLat) ||
      !Number.isFinite(parsedLon) ||
      parsedLat < -90 ||
      parsedLat > 90 ||
      parsedLon < -180 ||
      parsedLon > 180
    ) {
      return res.status(400).json({ error: 'Valid latitude and longitude are required.' });
    }
    if (!title || typeof title !== 'string' || title.trim().length < 2) {
      return res.status(400).json({ error: 'Please provide a brief hazard title.' });
    }

    let safeImageUrl: string | null = null;
    if (imageUrl !== undefined && imageUrl !== null && imageUrl !== '') {
      const imageCheck = sanitizeSafeMediaUrl(imageUrl, { allowDataImage: true, maxLength: 3_500_000 });
      if (!imageCheck.ok) {
        return res.status(400).json({ error: imageCheck.error });
      }
      safeImageUrl = imageCheck.value || null;
    }

    const roadSnap = await snapPointToRoad(parsedLat, parsedLon);
    const snappedLat = roadSnap.lat;
    const snappedLon = roadSnap.lon;

    const rawArea = typeof area === 'string' ? area.trim() : '';
    const areaIsBareCoords = /^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/.test(rawArea);
    let resolvedArea = rawArea;
    if (!resolvedArea || areaIsBareCoords) {
      const revPlace = await reverseGeocodePoint(snappedLat, snappedLon, { snapToRoad: false }).catch(
        () => null
      );
      resolvedArea =
        revPlace?.streetLabel ||
        revPlace?.label ||
        revPlace?.shortLabel ||
        roadSnap.roadName ||
        rawArea ||
        `${snappedLat.toFixed(5)}, ${snappedLon.toFixed(5)}`;
    }

    const hazard = await db.createMapHazard({
      kind,
      title,
      description: typeof description === 'string' ? description : undefined,
      area: resolvedArea,
      province: typeof province === 'string' ? province : undefined,
      lat: snappedLat,
      lon: snappedLon,
      severity: severity === 'low' || severity === 'high' ? severity : 'medium',
      imageUrl: safeImageUrl,
      reporterId,
    });

    await db.createAuditLog({
      actorId: reporterId,
      actionType: 'MAP_HAZARD_PINNED',
      targetId: hazard.id,
      targetType: 'map_hazard',
      detailsJson: {
        kind: hazard.kind,
        area: hazard.area,
        province: hazard.province,
        snappedToRoad: roadSnap.snapped,
      },
    }).catch(() => {});

    let accidentDispatch: AccidentDispatchSummary | undefined;
    if (kind === 'accident') {
      const cleanPlateInput = typeof plate === 'string' ? plate.trim() : '';
      const plateNorm = cleanPlateInput ? normalizePlate(cleanPlateInput) : '';
      const hasValidPlate = plateNorm.length >= 2 && plateNorm.length <= 14;
      const plateDisplay = hasValidPlate ? formatDisplayPlate(cleanPlateInput) : null;
      const areaOnly = toIncidentArea(typeof area === 'string' ? area : hazard.area);

      let linkedReportId: string | null = null;
      const alreadyNotifiedUserIds = new Set<string>();
      let ownerDeliveryCount = 0;
      let ownerQueuedUnclaimed = false;

      if (hasValidPlate) {
        const linkedReport = await db.createReport({
          plateNormalized: plateNorm,
          category: 'emergency',
          issueCode: 'sos_crash_collision',
          issueTitle: `[COMMUNITY ACCIDENT] ${hazard.title}`.slice(0, 150),
          customNote: typeof description === 'string' ? description.trim().slice(0, 500) : '',
          location: areaOnly,
          photoUrl: safeImageUrl || '',
          reporterId,
          idempotencyKey: `hz_rep_${hazard.id}`,
        });
        linkedReportId = linkedReport.id;

        const targetUsers = await db.getUsersForPlate(plateNorm);
        if (targetUsers.length > 0) {
          for (const recipientUser of targetUsers) {
            await db.createDeliveryLog({
              reportId: linkedReport.id,
              channel: 'in_app',
              recipientUserId: recipientUser.id,
              status: 'delivered',
              costPence: 0,
            });
            alreadyNotifiedUserIds.add(recipientUser.id);
            ownerDeliveryCount++;
          }
        } else {
          ownerQueuedUnclaimed = true;
          await db.createDeliveryLog({
            reportId: linkedReport.id,
            channel: 'in_app',
            recipientUserId: null,
            status: 'queued_unclaimed',
            costPence: 0,
          });
        }
      }

      const ensureCommunityReportId = async (): Promise<string | null> => {
        if (linkedReportId) return linkedReportId;
        const communityReport = await db.createReport({
          plateNormalized: 'COMMUNITY-SOS',
          category: 'emergency',
          issueCode: 'sos_crash_collision',
          issueTitle: `[EMERGENCY ACCIDENT ALERT] ${hazard.title}`.slice(0, 150),
          customNote: typeof description === 'string' ? description.trim().slice(0, 500) : '',
          location: areaOnly,
          photoUrl: safeImageUrl || '',
          reporterId,
          idempotencyKey: `hz_comm_rep_${hazard.id}`,
        });
        linkedReportId = communityReport.id;
        return linkedReportId;
      };

      accidentDispatch = await dispatchAccidentToTargets({
        sourceType: 'map_hazard',
        sourceId: hazard.id,
        reporterId,
        plateNormalized: hasValidPlate ? plateNorm : null,
        plateDisplay,
        reportIdForDelivery: linkedReportId,
        ensureCommunityReportId,
        ownerRecipientCount: ownerDeliveryCount,
        ownerQueuedUnclaimed,
        alreadyNotifiedUserIds,
        summaryText: hazard.title,
        locationText: areaOnly,
      });
    }

    return res.status(201).json({
      success: true,
      hazard,
      ...(accidentDispatch ? { accidentDispatch } : {}),
    });
  } catch (error: any) {
    return res.status(500).json({ error: error?.message || 'Failed to save hazard pin.' });
  }
});

apiRouter.delete('/map/hazards/:id', authenticateUser, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.user!;
    const hazardId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    if (!hazardId) {
      return res.status(400).json({ error: 'Valid report ID is required.' });
    }

    if (isDemoRequestUser(user)) {
      if (hazardId.startsWith('demo_hz_')) {
        return res.json({ success: true, isDemo: true, deletedId: hazardId });
      }
      const raw = await db.getRawMapHazardById(hazardId, user.id);
      if (!raw) {
        return res.status(404).json({ error: 'Report not found.' });
      }
      if (!raw.reporterId || raw.reporterId !== user.id) {
        return res.status(403).json({
          error: 'Only the main reporter is allowed to delete this report.',
        });
      }
      return res.json({ success: true, isDemo: true, deletedId: hazardId });
    }

    const result = await db.deleteMapHazardByReporter(hazardId, user.id);
    if (result.status === 'not_found') {
      return res.status(404).json({ error: 'Report not found.' });
    }
    if (result.status === 'forbidden') {
      return res.status(403).json({
        error: 'Only the main reporter is allowed to delete this report.',
      });
    }

    await db.createAuditLog({
      actorId: user.id,
      actionType: 'MAP_HAZARD_DELETED',
      targetId: hazardId,
      targetType: 'map_hazard',
      detailsJson: result.hazard || {},
    }).catch(() => {});

    return res.json({ success: true, deletedId: hazardId });
  } catch (error: any) {
    return res.status(500).json({ error: error?.message || 'Failed to delete report.' });
  }
});

apiRouter.post('/map/hazards/:id/confirm', optionalAuth, async (req: Request, res: Response) => {
  try {
    const authUser = (req as AuthenticatedRequest).user;
    if (isDemoRequestUser(authUser)) {
      const preview = await db.previewDemoHazardAnalysisVote(
        req.params.id,
        'unsolved',
        req.body?.currentVote,
        authUser!.id,
        req.body?.currentHazard
      );
      if (!preview) {
        return res.status(404).json({ error: 'Hazard pin not found.' });
      }
      return res.json({ success: true, isDemo: true, hazard: preview.hazard });
    }

    const updated = await db.confirmMapHazard(req.params.id);
    if (!updated) {
      return res.status(404).json({ error: 'Hazard pin not found.' });
    }
    return res.json({ success: true, hazard: updated });
  } catch (error: any) {
    return res.status(500).json({ error: error?.message || 'Failed to confirm hazard.' });
  }
});

apiRouter.post('/map/hazards/:id/analysis', optionalAuth, async (req: Request, res: Response) => {
  try {
    const status = req.body?.status;
    if (status !== 'unsolved' && status !== 'being_solved' && status !== 'false_report') {
      return res.status(400).json({ error: 'Invalid status. Expected unsolved, being_solved, or false_report.' });
    }
    const authUser = (req as AuthenticatedRequest).user;
    const authUserId = authUser?.id || null;

    if (isDemoRequestUser(authUser)) {
      const preview = await db.previewDemoHazardAnalysisVote(
        req.params.id,
        status,
        req.body?.currentVote,
        authUserId,
        req.body?.currentHazard
      );
      if (!preview) {
        return res.status(404).json({ error: 'Hazard pin not found.' });
      }
      return res.json({
        success: true,
        isDemo: true,
        userVote: preview.userVote,
        hazard: preview.hazard,
      });
    }

    const rawVoterId = typeof req.body?.voterId === 'string' ? req.body.voterId.trim().slice(0, 64) : '';
    const voterKey = authUserId
      ? `user:${authUserId}`
      : rawVoterId
        ? `client:${rawVoterId}`
        : `ip:${req.ip || 'anon'}`;

    const result = await db.voteMapHazardAnalysis(req.params.id, status, voterKey, authUserId);
    if (!result) {
      return res.status(404).json({ error: 'Hazard pin not found.' });
    }
    return res.json({
      success: true,
      userVote: result.userVote,
      hazard: result.hazard,
    });
  } catch (error: any) {
    return res.status(500).json({ error: error?.message || 'Failed to update report analysis.' });
  }
});



