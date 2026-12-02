import React, { createContext, useContext, useState, useEffect } from 'react';
import {
  User,
  Vehicle,
  AlertItem,
  ReportCategory,
  OwnershipVerificationItem,
  AuditLogItem,
  EmergencyContactItem,
  AccidentDispatchSummary,
} from '../types/index.js';
import { clearDemoSessionOverlay } from '../utils/demoSessionOverlay.js';

export type TabKey = 'home' | 'vehicles' | 'report' | 'alerts' | 'drafts' | 'profile' | 'admin' | 'settings' | 'landing';

interface DemoAccount {
  id: string;
  phone: string;
  fullName: string;
  role: 'user' | 'admin';
  plan: 'free' | 'paid_owner';
}

export const DEMO_USER_IDS = ['usr_alex_001', 'usr_jordan_002', 'usr_admin_003'];

export const isDemoUser = (user?: User | null): boolean => {
  if (!user || !user.id) return false;
  return DEMO_USER_IDS.includes(user.id);
};

interface AppContextType {
  user: User | null;
  authToken: string | null;
  currentUserId: string;
  isDemoAccount: boolean;
  activeTab: TabKey;
  previousTab: TabKey;
  setActiveTab: (tab: TabKey) => void;
  homeNavigationTick: number;
  reportCategoryPreset: ReportCategory | null;
  setReportCategoryPreset: (cat: ReportCategory | null) => void;
  vehicles: Vehicle[];
  alerts: AlertItem[];
  unreadAlertsCount: number;
  isLoading: boolean;
  demoAccounts: DemoAccount[];
  isAuthModalOpen: boolean;
  setIsAuthModalOpen: (open: boolean) => void;
  authPromptReason: string | null;
  openAuthPrompt: (reason?: string | null) => void;
  showOnboarding: boolean;
  completeOnboarding: () => void;
  
  // Auth methods
  loginAsDemo: (userId?: string) => Promise<void>;
  loginWithEmail: (email: string, fullNameOrUserId?: string, mode?: 'signin' | 'signup', password?: string) => Promise<{ success: boolean; isNew?: boolean; user?: User; error?: string; requiresEmailConfirmation?: boolean; message?: string }>;
  requestOtp: (phone: string) => Promise<{ success: boolean; message: string; debugCode?: string; error?: string }>;
  verifyOtp: (phone: string, code: string, fullName?: string) => Promise<{ success: boolean; isNew?: boolean; error?: string }>;
  switchAccount: (userId: string) => Promise<void>;
  signOut: () => void;
  isLogoutConfirmOpen: boolean;
  setIsLogoutConfirmOpen: (open: boolean) => void;
  confirmSignOut: () => void;
  cancelSignOut: () => void;
  updateUserPreferences: (prefs: {
    smsOptIn?: boolean;
    smsMonthlyCapPence?: number;
    plan?: 'free' | 'paid_owner';
    fullName?: string;
    phone?: string;
    defaultPlate?: string;
    defaultProvinceCode?: string;
    homeProvince?: string;
    homeCity?: string;
  }) => Promise<{ success: boolean; error?: string }>;

  // Vehicle actions
  refreshVehicles: () => Promise<void>;
  registerVehicle: (data: { plate: string; make?: string; model?: string; color?: string }) => Promise<{
    success: boolean;
    message?: string;
    error?: string;
  }>;
  submitOwnershipProof: (vehicleId: string, docData: { documentName: string; documentType: string; documentUrl?: string }) => Promise<{
    success: boolean;
    message?: string;
    error?: string;
    requiresUpgrade?: boolean;
  }>;
  manageDriver: (vehicleId: string, driverRecordId: string, action: 'approve' | 'remove') => Promise<{ success: boolean; error?: string }>;
  addTrustedContact: (vehicleId: string, contact: { name: string; phone: string; relationship: string; consentGiven: boolean }) => Promise<{
    success: boolean;
    error?: string;
  }>;
  removeTrustedContact: (vehicleId: string, contactId: string) => Promise<{ success: boolean; error?: string }>;
  setDefaultVehicle: (vehicleId: string) => Promise<{ success: boolean; error?: string }>;

  emergencyContacts: EmergencyContactItem[];
  refreshEmergencyContacts: () => Promise<void>;
  addEmergencyContact: (contact: { name: string; phone: string; relationship: string }) => Promise<{
    success: boolean;
    contact?: EmergencyContactItem;
    error?: string;
  }>;
  removeEmergencyContact: (contactId: string) => Promise<{ success: boolean; error?: string }>;

  // Reporting actions
  submitReport: (reportData: {
    plate: string;
    category: ReportCategory;
    issueCode: string;
    issueTitle: string;
    customNote?: string;
    location?: string;
    photoUrl?: string;
    idempotencyKey?: string;
  }) => Promise<{
    success: boolean;
    message?: string;
    statusMessage?: string;
    deliveriesRecorded?: number;
    isQueuedUnclaimed?: boolean;
    isDuplicatePrevented?: boolean;
    accidentDispatch?: AccidentDispatchSummary;
    error?: string;
  }>;

  // Alert actions
  refreshAlerts: () => Promise<void>;
  takeAlertAction: (alertId: string, action: 'resolve' | 'dismiss' | 'dispute' | 'flag_abuse', noteOrReason?: string) => Promise<{
    success: boolean;
    error?: string;
  }>;

  // Theme (light only)
  theme: 'dark' | 'light';

  // Admin actions
  fetchAdminVerifications: () => Promise<OwnershipVerificationItem[]>;
  reviewVerification: (id: string, decision: 'approved' | 'rejected', notes?: string) => Promise<{ success: boolean; error?: string }>;
  fetchAdminDisputes: () => Promise<any[]>;
  takeDisputeAction: (id: string, decision: 'dismiss_flag' | 'delete_report' | 'uphold_abuse', notes?: string) => Promise<{ success: boolean; error?: string }>;
  fetchAuditLogs: () => Promise<AuditLogItem[]>;
}

const AppContext = createContext<AppContextType | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [currentUserId, setCurrentUserId] = useState<string>('usr_alex_001');
  
  // Track previousTab and always start on the Home page by default
  const [previousTab, setPreviousTab] = useState<TabKey>('home');
  const [activeTab, setActiveTabState] = useState<TabKey>('home');

  const [homeNavigationTick, setHomeNavigationTick] = useState<number>(0);

  const setActiveTab = (tab: TabKey) => {
    setActiveTabState((prev) => {
      setPreviousTab(prev);
      return tab;
    });
    if (tab === 'home') {
      setHomeNavigationTick((n) => n + 1);
    }
  };

  const [reportCategoryPreset, setReportCategoryPreset] = useState<ReportCategory | null>(null);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [emergencyContacts, setEmergencyContacts] = useState<EmergencyContactItem[]>([]);
  const [demoAccounts, setDemoAccounts] = useState<DemoAccount[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isAuthModalOpen, setIsAuthModalOpenState] = useState<boolean>(false);
  const [authPromptReason, setAuthPromptReason] = useState<string | null>(null);
  const [isLogoutConfirmOpen, setIsLogoutConfirmOpen] = useState<boolean>(false);
  const [showOnboarding, setShowOnboarding] = useState<boolean>(false);

  const setIsAuthModalOpen = (open: boolean) => {
    setIsAuthModalOpenState(open);
    if (!open) {
      setAuthPromptReason(null);
    }
  };

  const openAuthPrompt = (reason?: string | null) => {
    setAuthPromptReason(reason || 'Please sign in or create an account first to continue.');
    setIsAuthModalOpenState(true);
  };

  const ONBOARDING_PENDING_PREFIX = 'driver_ping_pending_onboarding_';
  const ONBOARDING_DONE_PREFIX = 'driver_ping_onboarded_';

  const triggerOnboardingIfNew = (loggedInUser: User, isNewAccount?: boolean) => {
    if (!loggedInUser?.id || DEMO_USER_IDS.includes(loggedInUser.id)) {
      setShowOnboarding(false);
      return;
    }

    if (typeof window !== 'undefined') {
      try {
        if (isNewAccount) {
          localStorage.removeItem(`${ONBOARDING_DONE_PREFIX}${loggedInUser.id}`);
          localStorage.setItem(`${ONBOARDING_PENDING_PREFIX}${loggedInUser.id}`, 'true');
          setShowOnboarding(true);
          return;
        }
        const pending = localStorage.getItem(`${ONBOARDING_PENDING_PREFIX}${loggedInUser.id}`) === 'true';
        const done = localStorage.getItem(`${ONBOARDING_DONE_PREFIX}${loggedInUser.id}`) === 'true';
        setShowOnboarding(pending && !done);
        return;
      } catch {
        // Fallback to in-memory state if storage is unavailable
      }
    }

    setShowOnboarding(Boolean(isNewAccount));
  };

  const completeOnboarding = () => {
    if (user?.id && typeof window !== 'undefined') {
      try {
        localStorage.removeItem(`${ONBOARDING_PENDING_PREFIX}${user.id}`);
        localStorage.setItem(`${ONBOARDING_DONE_PREFIX}${user.id}`, 'true');
      } catch {
        // Ignore storage errors
      }
    }
    setShowOnboarding(false);
    setActiveTab('home');
  };

  // Theme is fixed to light: dark mode has been removed.
  const theme: 'dark' | 'light' = 'light';

  // Demo account status check
  const isDemoAccount = Boolean(user && DEMO_USER_IDS.includes(user.id));

  // Headers helper - Uses cryptographic Bearer token; never trusts spoofed headers
  const getHeaders = (tokenOverride?: string | null) => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    const token = tokenOverride !== undefined ? tokenOverride : authToken;
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    return headers;
  };

  // Fetch initial profile & demo accounts
  useEffect(() => {
    fetchDemoAccounts();
    initSession();
  }, []);

  const initSession = async () => {
    setIsLoading(true);
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem('driver_ping_token');
      } catch {
        // Ignore storage errors
      }
    }

    const token = authToken;
    if (!token) {
      await loginAsDemo('usr_alex_001');
      return;
    }

    // Validate existing in-memory token
    try {
      const meRes = await fetch('/api/auth/me', { headers: getHeaders(token) });
      if (meRes.ok) {
        const meData = await meRes.json();
        setUser(meData.user);
        setCurrentUserId(meData.user.id);

        if (DEMO_USER_IDS.includes(meData.user.id)) {
          await loginAsDemo(meData.user.id);
        } else {
          await loadUserData(token);
        }
      } else {
        setAuthToken(null);
        await loginAsDemo('usr_alex_001');
      }
    } catch (err) {
      console.error('Error validating session', err);
      await loginAsDemo('usr_alex_001');
    } finally {
      setIsLoading(false);
    }
  };

  const loginAsDemo = async (userId: string = 'usr_alex_001') => {
    setIsLoading(true);
    try {
      const demoRes = await fetch('/api/auth/demo-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId }),
      });
      const contentType = demoRes.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const demoData = await demoRes.json();
        if (demoRes.ok && demoData.token && demoData.user) {
          clearDemoSessionOverlay();
          setAuthToken(demoData.token);
          setUser(demoData.user);
          setCurrentUserId(demoData.user.id);
          setShowOnboarding(false);
          await loadUserData(demoData.token);
        } else {
          console.warn('Demo login failed:', demoData.error || 'Unknown error');
        }
      } else {
        const text = await demoRes.text();
        console.warn('Demo login returned non-JSON response:', text);
      }
    } catch (err) {
      console.error('Failed to log in as demo', err);
    } finally {
      setIsLoading(false);
    }
  };

  const fetchDemoAccounts = async () => {
    try {
      const res = await fetch('/api/auth/demo-accounts', {
        headers: getHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        setDemoAccounts(data.accounts || []);
      }
    } catch (err) {
      console.error('Failed to load demo accounts', err);
    }
  };

  const loadUserData = async (tokenOverride?: string | null) => {
    setIsLoading(true);
    try {
      const headers = getHeaders(tokenOverride);

      // 1. Get Me
      const meRes = await fetch('/api/auth/me', { headers });
      if (meRes.ok) {
        const meData = await meRes.json();
        setUser(meData.user);
        setCurrentUserId(meData.user.id);
      } else {
        setUser(null);
      }

      // 2. Get Vehicles
      const vehRes = await fetch('/api/vehicles', { headers });
      if (vehRes.ok) {
        const vehData = await vehRes.json();
        setVehicles(vehData.vehicles || []);
      }

      // 3. Get Alerts
      const alertRes = await fetch('/api/alerts', { headers });
      if (alertRes.ok) {
        const alertData = await alertRes.json();
        const rawAlerts: AlertItem[] = alertData.alerts || [];
        const seen = new Set<string>();
        const uniqueAlerts = rawAlerts.filter((a) => {
          if (!a?.id || seen.has(a.id)) return false;
          seen.add(a.id);
          return true;
        });
        setAlerts(uniqueAlerts);
      }

      // 4. Get Personal Emergency Contacts
      const contactsRes = await fetch('/api/user/contacts', { headers });
      if (contactsRes.ok) {
        const contactsData = await contactsRes.json();
        setEmergencyContacts(Array.isArray(contactsData.contacts) ? contactsData.contacts : []);
      }
    } catch (err) {
      console.error('Error loading user data', err);
    } finally {
      setIsLoading(false);
    }
  };

  const refreshVehicles = async () => {
    if (!authToken) return;
    try {
      const res = await fetch('/api/vehicles', { headers: getHeaders() });
      if (res.ok) {
        const data = await res.json();
        setVehicles(data.vehicles || []);
      }
    } catch (err) {
      console.error('Failed to refresh vehicles', err);
    }
  };

  const refreshAlerts = async () => {
    if (!authToken) return;
    try {
      const res = await fetch('/api/alerts', { headers: getHeaders() });
      if (res.ok) {
        const data = await res.json();
        const rawAlerts: AlertItem[] = data.alerts || [];
        const seen = new Set<string>();
        const uniqueAlerts = rawAlerts.filter((a) => {
          if (!a?.id || seen.has(a.id)) return false;
          seen.add(a.id);
          return true;
        });
        setAlerts(uniqueAlerts);
      }
    } catch (err) {
      console.error('Failed to refresh alerts', err);
    }
  };

  const refreshEmergencyContacts = async () => {
    if (!authToken) return;
    try {
      const res = await fetch('/api/user/contacts', { headers: getHeaders() });
      if (res.ok) {
        const data = await res.json();
        setEmergencyContacts(Array.isArray(data.contacts) ? data.contacts : []);
      }
    } catch (err) {
      console.error('Failed to refresh emergency contacts', err);
    }
  };

  const addEmergencyContact = async (contact: { name: string; phone: string; relationship: string }) => {
    try {
      const res = await fetch('/api/user/contacts', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify(contact),
      });
      const data = await res.json();
      if (!res.ok) return { success: false, error: data.error || 'Failed to save contact' };
      if (data.contact) {
        setEmergencyContacts((prev) => [...prev, data.contact]);
      } else if (!isDemoAccount) {
        await refreshEmergencyContacts();
      }
      return { success: true, contact: data.contact };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Network error' };
    }
  };

  const removeEmergencyContact = async (contactId: string) => {
    try {
      const res = await fetch(`/api/user/contacts/${encodeURIComponent(contactId)}`, {
        method: 'DELETE',
        headers: getHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return { success: false, error: data.error || 'Failed to remove contact' };
      setEmergencyContacts((prev) => prev.filter((c) => c.id !== contactId));
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Network error' };
    }
  };

  // Auth
  const loginWithEmail = async (
    email: string,
    fullNameOrUserId?: string,
    mode: 'signin' | 'signup' = 'signin',
    password?: string
  ) => {
    try {
      setIsLoading(true);
      const res = await fetch('/api/auth/email-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          fullName: mode === 'signup' ? fullNameOrUserId : undefined,
          userId: mode === 'signin' ? fullNameOrUserId : undefined,
          mode,
          password,
        }),
        signal: AbortSignal.timeout(12000),
      });
      const data = await res.json();
      if (!res.ok) return { success: false, error: data.error || 'Failed to sign in' };
      if (data.requiresEmailConfirmation) {
        return { success: true, requiresEmailConfirmation: true, message: data.message || 'Check your email to confirm your account before signing in.' };
      }
      if (!data.token || !data.user) return { success: false, error: 'Authentication response was incomplete. Please try again.' };

      clearDemoSessionOverlay();
      setAuthToken(data.token);
      setCurrentUserId(data.user.id);
      setUser(data.user);
      // Close auth modal on successful signin or signup
      setIsAuthModalOpen(false);
      triggerOnboardingIfNew(data.user, Boolean(data.isNew || mode === 'signup'));
      await loadUserData(data.token);
      fetchDemoAccounts();
      return { success: true, isNew: data.isNew, user: data.user };
    } catch (err: any) {
      const msg =
        err?.name === 'TimeoutError' || err?.name === 'AbortError'
          ? 'Login request timed out. Please try again.'
          : err?.message || 'Network error';
      return { success: false, error: msg };
    } finally {
      setIsLoading(false);
    }
  };

  const requestOtp = async (phone: string) => {
    try {
      const res = await fetch('/api/auth/request-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone }),
      });
      const data = await res.json();
      if (!res.ok) return { success: false, message: data.error || 'Failed to request OTP' };
      return { success: true, message: data.message };
    } catch (err: any) {
      return { success: false, message: err.message || 'Network error' };
    }
  };

  const verifyOtp = async (phone: string, code: string, fullName?: string) => {
    try {
      const res = await fetch('/api/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, code, fullName }),
      });
      const data = await res.json();
      if (!res.ok) return { success: false, error: data.error || 'Verification failed' };

      clearDemoSessionOverlay();
      setAuthToken(data.token);
      setCurrentUserId(data.user.id);
      setUser(data.user);
      setIsAuthModalOpen(false);
      triggerOnboardingIfNew(data.user, Boolean(data.isNew));
      await loadUserData(data.token);
      fetchDemoAccounts();
      return { success: true, isNew: Boolean(data.isNew) };
    } catch (err: any) {
      return { success: false, error: err.message || 'Network error' };
    }
  };

  const switchAccount = async (userId: string) => {
    // Account switching is strictly restricted to active demo accounts
    if (!isDemoAccount) {
      console.warn('Account switching is only available for demo accounts');
      return;
    }
    try {
      setIsLoading(true);
      const res = await fetch('/api/auth/demo-login', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({ userId }),
      });
      const data = await res.json();
      if (res.ok && data.token) {
        clearDemoSessionOverlay();
        setAuthToken(data.token);
        setUser(data.user);
        setCurrentUserId(data.user.id);
        await loadUserData(data.token);
      }
    } catch (err) {
      console.error('Failed to switch demo account', err);
    } finally {
      setIsLoading(false);
    }
  };

  const signOut = () => {
    setIsLogoutConfirmOpen(true);
  };

  const cancelSignOut = () => {
    setIsLogoutConfirmOpen(false);
  };

  const confirmSignOut = () => {
    clearDemoSessionOverlay();
    setIsLogoutConfirmOpen(false);
    setShowOnboarding(false);
    setAuthToken(null);
    if (typeof window !== 'undefined') {
      localStorage.removeItem('driver_ping_token');
    }
    setCurrentUserId('');
    setUser(null);
    setVehicles([]);
    setAlerts([]);
    setEmergencyContacts([]);
    setActiveTab('home');
  };

  const updateUserPreferences = async (prefs: {
    smsOptIn?: boolean;
    smsMonthlyCapPence?: number;
    plan?: 'free' | 'paid_owner';
    fullName?: string;
    phone?: string;
    defaultPlate?: string;
    defaultProvinceCode?: string;
    homeProvince?: string;
    homeCity?: string;
  }) => {
    try {
      const res = await fetch('/api/user/preferences', {
        method: 'PATCH',
        headers: getHeaders(),
        body: JSON.stringify(prefs),
      });
      const data = await res.json();
      if (!res.ok) return { success: false, error: data.error || 'Failed to update preferences' };
      setUser(data.user);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  };

  // Vehicle operations
  const registerVehicle = async (data: { plate: string; make?: string; model?: string; color?: string }) => {
    try {
      const res = await fetch('/api/vehicles/register', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify(data),
      });
      const resData = await res.json();
      if (!res.ok) return { success: false, error: resData.error || 'Failed to register vehicle' };
      if (isDemoAccount || resData.isDemo) {
        if (resData.frontendVehicle) {
          const newVeh: Vehicle = resData.frontendVehicle;
          setVehicles((prev) => {
            if (prev.some((v) => v.plateNormalized === newVeh.plateNormalized)) {
              return prev;
            }
            return [newVeh, ...prev];
          });
        }
      } else {
        await refreshVehicles();
      }
      return { success: true, message: resData.message };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  };

  const submitOwnershipProof = async (
    vehicleId: string,
    docData: { documentName: string; documentType: string; documentUrl?: string }
  ) => {
    try {
      const res = await fetch(`/api/vehicles/${vehicleId}/submit-ownership`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify(docData),
      });
      const data = await res.json();
      if (!res.ok) {
        return {
          success: false,
          error: data.error || 'Failed to submit ownership document',
          requiresUpgrade: data.requiresUpgrade,
        };
      }
      if (isDemoAccount || data.isDemo) {
        setVehicles((prev) =>
          prev.map((v) =>
            v.id === vehicleId ? { ...v, pendingOwnershipVerification: true } : v
          )
        );
      } else {
        await refreshVehicles();
      }
      return { success: true, message: data.message };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  };

  const manageDriver = async (
    vehicleId: string,
    driverRecordId: string,
    action: 'approve' | 'remove'
  ) => {
    try {
      const res = await fetch(`/api/vehicles/${vehicleId}/drivers/${driverRecordId}/${action}`, {
        method: 'POST',
        headers: getHeaders(),
      });
      const data = await res.json();
      if (!res.ok) return { success: false, error: data.error || 'Action failed' };
      if (isDemoAccount || data.isDemo) {
        const now = new Date().toISOString();
        setVehicles((prev) =>
          prev.map((v) => {
            if (v.id !== vehicleId) return v;
            const nextDrivers =
              action === 'approve'
                ? v.allDrivers.map((d) =>
                    d.id === driverRecordId
                      ? { ...d, status: 'approved' as const, approvedAt: now }
                      : d
                  )
                : v.allDrivers.filter((d) => d.id !== driverRecordId);
            return { ...v, allDrivers: nextDrivers };
          })
        );
      } else {
        await refreshVehicles();
      }
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  };

  const addTrustedContact = async (
    vehicleId: string,
    contact: { name: string; phone: string; relationship: string; consentGiven: boolean }
  ) => {
    try {
      const res = await fetch(`/api/vehicles/${vehicleId}/trusted-contacts`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify(contact),
      });
      const data = await res.json();
      if (!res.ok) return { success: false, error: data.error || 'Failed to add contact' };
      if (isDemoAccount || data.isDemo) {
        if (data.trustedContact) {
          setVehicles((prev) =>
            prev.map((v) =>
              v.id === vehicleId
                ? { ...v, trustedContacts: [...v.trustedContacts, data.trustedContact] }
                : v
            )
          );
        }
      } else {
        await refreshVehicles();
      }
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  };

  const removeTrustedContact = async (vehicleId: string, contactId: string) => {
    try {
      const res = await fetch(`/api/vehicles/${vehicleId}/trusted-contacts/${contactId}`, {
        method: 'DELETE',
        headers: getHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return { success: false, error: 'Failed to delete contact' };
      if (isDemoAccount || data.isDemo) {
        setVehicles((prev) =>
          prev.map((v) =>
            v.id === vehicleId
              ? { ...v, trustedContacts: v.trustedContacts.filter((tc) => tc.id !== contactId) }
              : v
          )
        );
      } else {
        await refreshVehicles();
      }
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  };

  const setDefaultVehicle = async (vehicleId: string) => {
    const veh = vehicles.find((v) => v.id === vehicleId);
    if (!veh) return { success: false, error: 'Vehicle not found' };
    const lastWord = veh.plateDisplay.split(' ').pop() || '';
    const res = await updateUserPreferences({
      defaultPlate: veh.plateDisplay,
      defaultProvinceCode: lastWord.length === 2 ? lastWord : user?.defaultProvinceCode || 'WC',
    });
    return res;
  };

  // Report submission
  const submitReport = async (reportData: {
    plate: string;
    category: ReportCategory;
    issueCode: string;
    issueTitle: string;
    customNote?: string;
    location?: string;
    photoUrl?: string;
    idempotencyKey?: string;
  }) => {
    try {
      const res = await fetch('/api/reports', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify(reportData),
      });
      const data = await res.json();
      if (!res.ok) {
        return {
          success: false,
          error: data.error || 'Failed to submit report',
          isDuplicatePrevented: data.isDuplicatePrevented,
        };
      }
      if (isDemoAccount || data.isDemo) {
        if (data.syntheticAlert) {
          setAlerts((prev) => [data.syntheticAlert, ...prev]);
        }
      } else {
        // If the report was for user's own car, refresh alerts
        refreshAlerts();
      }
      return {
        success: true,
        message: data.message,
        statusMessage: data.statusMessage,
        deliveriesRecorded: data.deliveriesRecorded,
        isQueuedUnclaimed: data.isQueuedUnclaimed,
        isDuplicatePrevented: data.isDuplicatePrevented,
        accidentDispatch: data.accidentDispatch,
      };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  };

  // Alert recipient actions
  const takeAlertAction = async (
    alertId: string,
    action: 'resolve' | 'dismiss' | 'dispute' | 'flag_abuse',
    noteOrReason?: string
  ) => {
    try {
      const payload: Record<string, string> = { action };
      if (action === 'resolve' || action === 'dismiss') payload.note = noteOrReason || '';
      if (action === 'dispute') payload.reason = noteOrReason || '';
      if (action === 'flag_abuse') payload.reason = noteOrReason || '';

      const res = await fetch(`/api/alerts/${alertId}/action`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) return { success: false, error: data.error || 'Failed to update alert' };
      if (isDemoAccount || data.isDemo) {
        setAlerts((prev) =>
          prev.map((a) =>
            a.id === alertId
              ? {
                  ...a,
                  status: data.status || a.status,
                  recipientActionNote:
                    data.recipientActionNote !== undefined ? data.recipientActionNote : a.recipientActionNote,
                  disputeReason:
                    data.disputeReason !== undefined ? data.disputeReason : a.disputeReason,
                  abuseReason:
                    data.abuseReason !== undefined ? data.abuseReason : a.abuseReason,
                }
              : a
          )
        );
      } else {
        await refreshAlerts();
      }
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  };

  // Admin APIs
  const fetchAdminVerifications = async () => {
    try {
      const res = await fetch('/api/admin/verifications', { headers: getHeaders() });
      if (!res.ok) return [];
      const data = await res.json();
      return data.verifications || [];
    } catch {
      return [];
    }
  };

  const reviewVerification = async (
    id: string,
    decision: 'approved' | 'rejected',
    notes?: string
  ) => {
    try {
      const res = await fetch(`/api/admin/verifications/${id}/review`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({ decision, notes }),
      });
      const data = await res.json();
      if (!res.ok) return { success: false, error: data.error || 'Review failed' };
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  };

  const fetchAdminDisputes = async () => {
    try {
      const res = await fetch('/api/admin/disputes-abuse', { headers: getHeaders() });
      if (!res.ok) return [];
      const data = await res.json();
      return data.items || [];
    } catch {
      return [];
    }
  };

  const takeDisputeAction = async (
    id: string,
    decision: 'dismiss_flag' | 'delete_report' | 'uphold_abuse',
    notes?: string
  ) => {
    try {
      const res = await fetch(`/api/admin/disputes-abuse/${id}/action`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({ decision, notes }),
      });
      const data = await res.json();
      if (!res.ok) return { success: false, error: data.error || 'Action failed' };
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  };

  const fetchAuditLogs = async () => {
    try {
      const res = await fetch('/api/admin/audit-logs', { headers: getHeaders() });
      if (!res.ok) return [];
      const data = await res.json();
      return data.logs || [];
    } catch {
      return [];
    }
  };

  const unreadAlertsCount = alerts.filter(
    (a) => a.status === 'received' || a.status === 'needs_review'
  ).length;

  const enrichedVehicles = vehicles.map((v) => ({
    ...v,
    isDefault: Boolean(
      user?.defaultPlate &&
      v.plateDisplay.replace(/\s+/g, '').toUpperCase() === user.defaultPlate.replace(/\s+/g, '').toUpperCase()
    ),
  }));

  return (
    <AppContext.Provider
      value={{
        user,
        authToken,
        currentUserId,
        isDemoAccount,
        activeTab,
        previousTab,
        setActiveTab,
        homeNavigationTick,
        reportCategoryPreset,
        setReportCategoryPreset,
        vehicles: enrichedVehicles,
        alerts,
        unreadAlertsCount,
        isLoading,
        demoAccounts,
        isAuthModalOpen,
        setIsAuthModalOpen,
        authPromptReason,
        openAuthPrompt,
        showOnboarding,
        completeOnboarding,
        loginAsDemo,
        loginWithEmail,
        requestOtp,
        verifyOtp,
        switchAccount,
        signOut,
        isLogoutConfirmOpen,
        setIsLogoutConfirmOpen,
        confirmSignOut,
        cancelSignOut,
        updateUserPreferences,
        refreshVehicles,
        registerVehicle,
        submitOwnershipProof,
        manageDriver,
        addTrustedContact,
        removeTrustedContact,
        setDefaultVehicle,
        emergencyContacts,
        refreshEmergencyContacts,
        addEmergencyContact,
        removeEmergencyContact,
        submitReport,
        refreshAlerts,
        takeAlertAction,
        theme,
        fetchAdminVerifications,
        reviewVerification,
        fetchAdminDisputes,
        takeDisputeAction,
        fetchAuditLogs,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const context = useContext(AppContext);
  if (!context) throw new Error('useApp must be used within AppProvider');
  return context;
}
