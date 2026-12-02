import React, { useState } from 'react';
import { useApp } from '../context/AppContext.js';
import {
  ShieldCheck,
  ArrowRight,
  AlertCircle,
  AlertTriangle,
  Mail,
  User,
  Phone,
  CheckCircle2,
  MapPin,
  Car,
  X,
} from 'lucide-react';
import { ProvincialPlate } from '../components/ProvincialPlate.js';
import { DriverPingLoader } from '../components/DriverPingLoader.js';

const DRIVER_PING_LOGO_URL =
  'https://res.cloudinary.com/dwd83begj/image/upload/v1792686945/logo_icon-removebg-preview_e6k6ne.png';

const LOGIN_BG_IMAGE_URL =
  'https://res.cloudinary.com/dwd83begj/image/upload/v1795975107/Gemini_copyGenerated_Image_jizpmhjizpmhjizp_vbme8v.jpg';

const PROVINCES = [
  { code: 'GP', name: 'Gauteng', plateSuffix: 'GP' },
  { code: 'WC', name: 'Western Cape', plateSuffix: 'WP / CA' },
  { code: 'KZN', name: 'KwaZulu-Natal', plateSuffix: 'ZN' },
  { code: 'EC', name: 'Eastern Cape', plateSuffix: 'EC' },
  { code: 'FS', name: 'Free State', plateSuffix: 'FS' },
  { code: 'MP', name: 'Mpumalanga', plateSuffix: 'MP' },
  { code: 'LP', name: 'Limpopo', plateSuffix: 'L' },
  { code: 'NW', name: 'North West', plateSuffix: 'NW' },
  { code: 'NC', name: 'Northern Cape', plateSuffix: 'NC' },
];

export function LoginPage() {
  const {
    loginAsDemo,
    loginWithEmail,
    updateUserPreferences,
    registerVehicle,
    isLoading,
  } = useApp();

  const [logoFailed, setLogoFailed] = useState(false);
  const [bgFailed, setBgFailed] = useState(false);

  // Modal / Sheet states
  const [showEmailModal, setShowEmailModal] = useState(false);
  const [showDemoSwitcher, setShowDemoSwitcher] = useState(false);
  const [legalModal, setLegalModal] = useState<'terms' | 'privacy' | null>(null);

  // Mode: Sign In or Sign Up inside Email Modal
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [signupStep, setSignupStep] = useState<1 | 2>(1);

  // Sign In / Registration Form State
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // Step 2 Onboarding Fields
  const [firstName, setFirstName] = useState('');
  const [surname, setSurname] = useState('');
  const [callNumber, setCallNumber] = useState('');
  const [selectedProvince, setSelectedProvince] = useState('GP');
  const [initialPlate, setInitialPlate] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [submittingDemo, setSubmittingDemo] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Error Pop Up Modal State
  const [showErrorPopup, setShowErrorPopup] = useState(false);
  const [popupData, setPopupData] = useState<{
    title: string;
    message: string;
    isUnregistered?: boolean;
  }>({ title: '', message: '' });

  const handleDemoSubmit = async (demoUserId: string = 'usr_alex_001') => {
    setErrorMsg(null);
    setSubmittingDemo(true);
    try {
      await loginAsDemo(demoUserId);
    } finally {
      setSubmittingDemo(false);
    }
  };

  // Sign In Submit handler
  const handleSignInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!email.trim()) {
      const msg = 'Please enter your registered email address.';
      setErrorMsg(msg);
      setPopupData({
        title: 'Email Required',
        message: msg,
        isUnregistered: false,
      });
      setShowErrorPopup(true);
      return;
    }

    if (!password) {
      const msg = 'Please enter your account password.';
      setErrorMsg(msg);
      setPopupData({
        title: 'Password Required',
        message: msg,
        isUnregistered: false,
      });
      setShowErrorPopup(true);
      return;
    }

    setSubmitting(true);
    const res = await loginWithEmail(email.trim(), undefined, 'signin', password);
    setSubmitting(false);

    if (res.success) {
      if (res.isNew) {
        setSuccessMsg('Account created successfully! Please complete your driver profile details.');
        setAuthMode('signup');
        setSignupStep(2);
      } else {
        setShowEmailModal(false);
      }
    } else {
      const rawError = res.error || 'Failed to sign in. Please verify your email and password.';
      setErrorMsg(rawError);

      const lower = rawError.toLowerCase();
      const isUnregistered =
        lower.includes('no account') ||
        lower.includes('not exist') ||
        lower.includes('unregistered') ||
        lower.includes('not found');

      setPopupData({
        title: isUnregistered ? 'Account Not Found' : 'Incorrect Password',
        message: isUnregistered
          ? 'No account exists with this email address. Please check for typos or click below to create a new account.'
          : 'The password entered is incorrect. Please verify your credentials and try again.',
        isUnregistered,
      });
      setShowErrorPopup(true);
    }
  };

  // Sign Up - Step 1: Email registration
  const handleSignUpEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!email || !email.includes('@')) {
      setErrorMsg('Please enter a valid email address to register');
      return;
    }

    if (!password || password.length < 8) {
      setErrorMsg('Password must be at least 8 characters long');
      return;
    }

    const fullDriverName = firstName.trim()
      ? (surname.trim() ? `${firstName.trim()} ${surname.trim()}` : firstName.trim())
      : undefined;

    setSubmitting(true);
    const res = await loginWithEmail(email.trim(), fullDriverName, 'signup', password);
    setSubmitting(false);

    if (res.success) {
      setSuccessMsg('Account created successfully! Welcome to Driver Ping.');
      setShowEmailModal(false);
    } else {
      setErrorMsg(res.error || 'Registration failed. Please try again.');
    }
  };

  // Sign Up - Step 2: Name, Surname, Call Number onboarding
  const handleProfileOnboardingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!firstName.trim()) {
      setErrorMsg('Please enter your first name.');
      return;
    }
    if (!surname.trim()) {
      setErrorMsg('Please enter your surname.');
      return;
    }
    if (!callNumber.trim() || callNumber.trim().length < 7) {
      setErrorMsg('Please enter a valid call number (e.g. 082 123 4567 or +27 82 123 4567).');
      return;
    }

    setSubmitting(true);
    const combinedFullName = `${firstName.trim()} ${surname.trim()}`;
    const cleanPlate = initialPlate.trim().toUpperCase();

    const updateRes = await updateUserPreferences({
      fullName: combinedFullName,
      defaultProvinceCode: selectedProvince,
      defaultPlate: cleanPlate || undefined,
    });

    if (cleanPlate) {
      try {
        await registerVehicle({ plate: cleanPlate });
      } catch (err) {
        console.warn('Initial vehicle registration error:', err);
      }
    }

    setSubmitting(false);

    if (updateRes.success) {
      setShowEmailModal(false);
    } else {
      setErrorMsg(updateRes.error || 'Could not save profile details. Please try again.');
    }
  };

  return (
    <div className="min-h-screen w-full bg-black text-white flex flex-col justify-between relative selection:bg-white/20 selection:text-white font-sans overflow-hidden">
      <div className="w-full max-w-[420px] min-h-screen mx-auto relative flex flex-col justify-between overflow-hidden bg-black">
        {/* Login Page Background Image + Contrast Scrim */}
        {!bgFailed && (
          <img
            src={LOGIN_BG_IMAGE_URL}
            alt="Driver Ping LPR road scan background"
            referrerPolicy="no-referrer"
            onError={() => setBgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover object-center pointer-events-none select-none"
          />
        )}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'linear-gradient(180deg, rgba(0,0,0,0.42) 0%, rgba(0,0,0,0.14) 28%, rgba(0,0,0,0.22) 52%, rgba(0,0,0,0.82) 74%, rgba(0,0,0,0.97) 100%)',
          }}
        />

        {/* Foreground Content */}
        <div className="relative z-10 flex-1 px-6 pt-5 pb-8 flex flex-col justify-between">
          {/* Top Center User + Sparkle Emblem */}
          <div className="flex justify-center pt-1">
            <button
              type="button"
              onClick={() => setShowDemoSwitcher(true)}
              aria-label="Choose demo account"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40 rounded-full cursor-pointer group"
            >
              <span className="w-7 h-7 rounded-full bg-white flex items-center justify-center shadow-md transition-transform group-hover:scale-105 group-active:scale-95">
                <svg
                  viewBox="0 0 24 24"
                  className="w-4 h-4 text-black"
                  fill="currentColor"
                  aria-hidden="true"
                >
                  {/* Tiny 4-point sparkle above head */}
                  <path d="M12 2.2l.55 1.45L14 4.2l-1.45.55L12 6.2l-.55-1.45L10 4.2l1.45-.55L12 2.2z" />
                  {/* Person head & shoulders */}
                  <circle cx="12" cy="10.2" r="2.7" />
                  <path d="M6.4 19.8c.5-3.1 2.7-4.8 5.6-4.8s5.1 1.7 5.6 4.8H6.4z" />
                </svg>
              </span>
            </button>
          </div>

          {/* Upper-Center Logo (leaves the LPR taxi scan clearly visible below) */}
          <div className="flex-1 flex flex-col items-center justify-start pt-6">
            <div className="w-20 h-20 rounded-[22px] bg-white/95 backdrop-blur-sm p-3 flex items-center justify-center shadow-[0_16px_40px_rgba(0,0,0,0.45)] border border-white/60">
              {!logoFailed ? (
                <img
                  src={DRIVER_PING_LOGO_URL}
                  alt="Driver Ping Logo"
                  referrerPolicy="no-referrer"
                  onError={() => setLogoFailed(true)}
                  className="w-full h-full object-contain"
                />
              ) : (
                <svg
                  viewBox="0 0 64 64"
                  className="w-full h-full"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M14 52L27 14h10l13 38h-9l-3-9H26l-3 9h-9zm15-16h6l-3-10-3 10z"
                    fill="#111827"
                  />
                  <path
                    d="M12 18c2-4 6-6 10-6M8 13c3-6 9-9 15-9"
                    stroke="#941329"
                    strokeWidth="3.5"
                    strokeLinecap="round"
                  />
                </svg>
              )}
            </div>
          </div>

          {/* Bottom Welcome & Actions */}
          <div className="w-full flex flex-col items-center">
            <h1 className="text-[34px] font-bold tracking-[-0.02em] text-white text-center leading-tight font-display drop-shadow-sm">
              Welcome
            </h1>
            <p className="text-[15px] text-white/75 text-center mt-1.5 mb-7 font-normal">
              Your journey starts from here
            </p>

            <div className="w-full space-y-3">
              <button
                type="button"
                onClick={() => {
                  setErrorMsg(null);
                  setSuccessMsg(null);
                  setAuthMode('signin');
                  setSignupStep(1);
                  setShowEmailModal(true);
                }}
                className="w-full h-[54px] rounded-full bg-white hover:bg-white/95 text-black font-semibold text-[15px] flex items-center justify-center transition-all active:scale-[0.985] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60 shadow-lg"
              >
                Continue with Email
              </button>

              <button
                type="button"
                disabled={isLoading || submittingDemo}
                onClick={() => handleDemoSubmit('usr_alex_001')}
                className="w-full h-[54px] rounded-full bg-[#242426]/95 hover:bg-[#2d2d30] border border-white/10 text-white font-semibold text-[15px] flex items-center justify-center gap-2.5 transition-all active:scale-[0.985] cursor-pointer disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
              >
                {submittingDemo ? (
                  <DriverPingLoader height="18px" />
                ) : (
                  <>
                    <Car className="w-[18px] h-[18px] text-white shrink-0" />
                    <span>Continue with Demo</span>
                  </>
                )}
              </button>
            </div>

            <p className="mt-6 text-center text-[11px] leading-[1.45] text-white/55 px-4">
              By pressing on &ldquo;Continue with...&rdquo; you agree
              <br />
              to our{' '}
              <button
                type="button"
                onClick={() => setLegalModal('terms')}
                className="underline underline-offset-2 text-white/75 hover:text-white transition-colors cursor-pointer"
              >
                Terms of Service
              </button>{' '}
              and{' '}
              <button
                type="button"
                onClick={() => setLegalModal('privacy')}
                className="underline underline-offset-2 text-white/75 hover:text-white transition-colors cursor-pointer"
              >
                Privacy Policy
              </button>
            </p>
          </div>
        </div>
      </div>

      {/* ============================================================ */}
      {/* EMAIL SIGN IN / SIGN UP MODAL SHEET */}
      {/* ============================================================ */}
      {showEmailModal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150"
          onClick={() => setShowEmailModal(false)}
        >
          <div
            className="w-full max-w-[420px] bg-[#161618] border border-white/12 text-white rounded-t-[30px] sm:rounded-[30px] p-6 shadow-2xl relative max-h-[90vh] overflow-y-auto space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setShowEmailModal(false)}
              className="absolute top-4 right-4 min-h-[44px] min-w-[44px] flex items-center justify-center text-white/50 hover:text-white rounded-full hover:bg-white/10 transition-colors cursor-pointer"
              aria-label="Close email sign in"
            >
              <X className="w-5 h-5" />
            </button>

            {signupStep === 1 && (
              <div className="flex bg-[#242426] p-1 rounded-full pr-1">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('signin');
                    setErrorMsg(null);
                    setSuccessMsg(null);
                  }}
                  className={`flex-1 py-2.5 text-xs font-semibold rounded-full transition-all cursor-pointer ${
                    authMode === 'signin'
                      ? 'bg-white text-black shadow-sm'
                      : 'text-white/60 hover:text-white'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('signup');
                    setErrorMsg(null);
                    setSuccessMsg(null);
                  }}
                  className={`flex-1 py-2.5 text-xs font-semibold rounded-full transition-all cursor-pointer ${
                    authMode === 'signup'
                      ? 'bg-white text-black shadow-sm'
                      : 'text-white/60 hover:text-white'
                  }`}
                >
                  Sign Up
                </button>
              </div>
            )}

            {errorMsg && (
              <div className="p-3 bg-red-500/15 text-red-200 rounded-2xl text-xs flex items-center gap-2 border border-red-500/30">
                <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
                <span>{errorMsg}</span>
              </div>
            )}

            {successMsg && (
              <div className="p-3 bg-emerald-500/15 text-emerald-200 rounded-2xl text-xs flex items-center gap-2 border border-emerald-500/30">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
                <span>{successMsg}</span>
              </div>
            )}

            {/* SIGN IN */}
            {authMode === 'signin' && (
              <div className="space-y-4">
                <div>
                  <h2 className="text-xl font-bold font-display text-white">
                    Sign In
                  </h2>
                  <p className="text-xs text-white/55 mt-0.5">
                    Enter your registered email address and password.
                  </p>
                </div>

                <form onSubmit={handleSignInSubmit} className="space-y-3.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-white/65 mb-1.5">
                      Email Address
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-white/40">
                        <Mail className="w-4 h-4" />
                      </div>
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="name@example.com"
                        className="w-full pl-10 pr-4 py-3 bg-[#242426] border border-white/10 rounded-2xl text-sm text-white placeholder:text-white/35 focus:outline-none focus:ring-2 focus:ring-white/30 focus:border-white/40"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-white/65 mb-1.5">
                      Password
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="At least 8 characters"
                      className="w-full px-4 py-3 bg-[#242426] border border-white/10 rounded-2xl text-sm text-white placeholder:text-white/35 focus:outline-none focus:ring-2 focus:ring-white/30 focus:border-white/40"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting || isLoading}
                    className="w-full h-[50px] rounded-full bg-white hover:bg-white/95 text-black font-semibold text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.985] cursor-pointer disabled:opacity-50"
                  >
                    {submitting ? (
                      <DriverPingLoader height="18px" />
                    ) : (
                      <>
                        <span>Sign In</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </form>
              </div>
            )}

            {/* SIGN UP STEP 1 */}
            {authMode === 'signup' && signupStep === 1 && (
              <div className="space-y-4">
                <div>
                  <h2 className="text-xl font-bold font-display text-white">
                    Create Driver Account
                  </h2>
                  <p className="text-xs text-white/55 mt-0.5">
                    Sign up with your details to receive vehicle alerts.
                  </p>
                </div>

                <form onSubmit={handleSignUpEmailSubmit} className="space-y-3.5">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-white/65 mb-1.5">
                        First Name
                      </label>
                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-white/40">
                          <User className="w-3.5 h-3.5" />
                        </div>
                        <input
                          type="text"
                          value={firstName}
                          onChange={(e) => setFirstName(e.target.value)}
                          placeholder="Alex"
                          className="w-full pl-9 pr-3 py-2.5 bg-[#242426] border border-white/10 rounded-2xl text-sm text-white placeholder:text-white/35 focus:outline-none focus:ring-2 focus:ring-white/30"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-white/65 mb-1.5">
                        Surname
                      </label>
                      <input
                        type="text"
                        value={surname}
                        onChange={(e) => setSurname(e.target.value)}
                        placeholder="Morgan"
                        className="w-full px-3 py-2.5 bg-[#242426] border border-white/10 rounded-2xl text-sm text-white placeholder:text-white/35 focus:outline-none focus:ring-2 focus:ring-white/30"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-white/65 mb-1.5">
                      Email Address
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-white/40">
                        <Mail className="w-4 h-4" />
                      </div>
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="driver@example.com"
                        className="w-full pl-10 pr-4 py-3 bg-[#242426] border border-white/10 rounded-2xl text-sm text-white placeholder:text-white/35 focus:outline-none focus:ring-2 focus:ring-white/30"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-white/65 mb-1.5">
                      Password
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="At least 8 characters"
                      className="w-full px-4 py-3 bg-[#242426] border border-white/10 rounded-2xl text-sm text-white placeholder:text-white/35 focus:outline-none focus:ring-2 focus:ring-white/30"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting || isLoading}
                    className="w-full h-[50px] rounded-full bg-white hover:bg-white/95 text-black font-semibold text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.985] cursor-pointer disabled:opacity-50"
                  >
                    {submitting ? (
                      'Creating Account...'
                    ) : (
                      <>
                        <span>Create Account</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </form>
              </div>
            )}

            {/* SIGN UP STEP 2 */}
            {authMode === 'signup' && signupStep === 2 && (
              <div className="space-y-4">
                <div>
                  <p className="text-[11px] text-emerald-400 font-semibold">
                    Step 2 of 2 · Complete Driver Profile
                  </p>
                  <h2 className="text-xl font-bold font-display text-white mt-0.5">
                    Driver Information
                  </h2>
                  <p className="text-xs text-white/55 mt-0.5">
                    Enter your name, surname, and call number to complete registration.
                  </p>
                </div>

                <form onSubmit={handleProfileOnboardingSubmit} className="space-y-3.5">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-white/65 mb-1.5">
                        First Name
                      </label>
                      <input
                        type="text"
                        required
                        value={firstName}
                        onChange={(e) => setFirstName(e.target.value)}
                        placeholder="Alex"
                        className="w-full px-3 py-2.5 bg-[#242426] border border-white/10 rounded-2xl text-sm text-white placeholder:text-white/35 focus:outline-none focus:ring-2 focus:ring-white/30"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-white/65 mb-1.5">
                        Surname
                      </label>
                      <input
                        type="text"
                        required
                        value={surname}
                        onChange={(e) => setSurname(e.target.value)}
                        placeholder="Morgan"
                        className="w-full px-3 py-2.5 bg-[#242426] border border-white/10 rounded-2xl text-sm text-white placeholder:text-white/35 focus:outline-none focus:ring-2 focus:ring-white/30"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-white/65 mb-1.5">
                      Call / Mobile Number
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-white/40">
                        <Phone className="w-4 h-4 text-emerald-400" />
                      </div>
                      <input
                        type="tel"
                        required
                        value={callNumber}
                        onChange={(e) => setCallNumber(e.target.value)}
                        placeholder="082 123 4567 or +27 82 123 4567"
                        className="w-full pl-10 pr-4 py-3 bg-[#242426] border border-white/10 rounded-2xl text-sm text-white placeholder:text-white/35 focus:outline-none focus:ring-2 focus:ring-white/30"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-white/65 mb-1.5">
                      Province
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-white/40">
                        <MapPin className="w-4 h-4" />
                      </div>
                      <select
                        value={selectedProvince}
                        onChange={(e) => setSelectedProvince(e.target.value)}
                        className="w-full pl-10 pr-4 py-3 bg-[#242426] border border-white/10 rounded-2xl text-sm text-white focus:outline-none focus:ring-2 focus:ring-white/30"
                      >
                        {PROVINCES.map((p) => (
                          <option key={p.code} value={p.code} className="bg-[#161618] text-white">
                            {p.name} ({p.plateSuffix})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-white/65 mb-1.5">
                      Default Vehicle Plate (Optional)
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-white/40">
                        <Car className="w-4 h-4" />
                      </div>
                      <input
                        type="text"
                        value={initialPlate}
                        onChange={(e) => setInitialPlate(e.target.value)}
                        placeholder="e.g. CA 882 GP"
                        className="w-full pl-10 pr-4 py-3 bg-[#242426] border border-white/10 rounded-2xl text-sm text-white placeholder:text-white/35 uppercase focus:outline-none focus:ring-2 focus:ring-white/30"
                      />
                    </div>
                    {initialPlate.trim() && (
                      <div className="mt-2 w-36 mx-auto">
                        <ProvincialPlate
                          provinceCode={selectedProvince}
                          plateText={initialPlate.trim().toUpperCase()}
                        />
                      </div>
                    )}
                  </div>

                  <div className="p-3 bg-white/5 rounded-2xl flex items-start gap-2 text-xs text-white/70">
                    <ShieldCheck className="w-4 h-4 text-white shrink-0 mt-0.5" />
                    <p className="text-[11px] leading-tight">
                      Your name and call number remain protected and are never shared in public alert feeds.
                    </p>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting || isLoading}
                    className="w-full h-[50px] rounded-full bg-white hover:bg-white/95 text-black font-semibold text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.985] cursor-pointer disabled:opacity-50"
                  >
                    {submitting ? 'Saving Profile...' : (
                      <>
                        <span>Complete Profile</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </form>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* DEMO PERSONAS QUICK SWITCHER (via Top Icon) */}
      {/* ============================================================ */}
      {showDemoSwitcher && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150"
          onClick={() => setShowDemoSwitcher(false)}
        >
          <div
            className="w-full max-w-[420px] bg-[#161618] border border-white/12 text-white rounded-t-[30px] sm:rounded-[30px] p-6 shadow-2xl relative space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold font-display text-white">
                  Demo Accounts
                </h2>
                <p className="text-xs text-white/55">
                  Choose a demonstration persona to explore Driver Ping
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowDemoSwitcher(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center text-white/50 hover:text-white rounded-full hover:bg-white/10 transition-colors cursor-pointer"
                aria-label="Close demo accounts"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                disabled={isLoading || submittingDemo}
                onClick={() => {
                  setShowDemoSwitcher(false);
                  handleDemoSubmit('usr_alex_001');
                }}
                className="w-full p-3.5 bg-[#242426] hover:bg-[#2d2d30] rounded-2xl text-left flex items-center justify-between transition-colors cursor-pointer"
              >
                <div>
                  <div className="text-sm font-semibold text-white">Alex Morgan</div>
                  <div className="text-xs text-white/55">Demo Driver · GP</div>
                </div>
                <ArrowRight className="w-4 h-4 text-white/60" />
              </button>

              <button
                type="button"
                disabled={isLoading || submittingDemo}
                onClick={() => {
                  setShowDemoSwitcher(false);
                  handleDemoSubmit('usr_jordan_002');
                }}
                className="w-full p-3.5 bg-[#242426] hover:bg-[#2d2d30] rounded-2xl text-left flex items-center justify-between transition-colors cursor-pointer"
              >
                <div>
                  <div className="text-sm font-semibold text-white">Jordan Lee</div>
                  <div className="text-xs text-white/55">Registered Driver · WC</div>
                </div>
                <ArrowRight className="w-4 h-4 text-white/60" />
              </button>

              <button
                type="button"
                disabled={isLoading || submittingDemo}
                onClick={() => {
                  setShowDemoSwitcher(false);
                  handleDemoSubmit('usr_admin_003');
                }}
                className="w-full p-3.5 bg-[#242426] hover:bg-[#2d2d30] rounded-2xl text-left flex items-center justify-between transition-colors cursor-pointer"
              >
                <div>
                  <div className="text-sm font-semibold text-white">Sarah Admin</div>
                  <div className="text-xs text-white/55">Compliance &amp; Disputes · Admin</div>
                </div>
                <ArrowRight className="w-4 h-4 text-white/60" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* TERMS OF SERVICE / PRIVACY POLICY MODAL */}
      {/* ============================================================ */}
      {legalModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150"
          onClick={() => setLegalModal(null)}
        >
          <div
            className="w-full max-w-[390px] bg-[#161618] border border-white/12 text-white rounded-[28px] p-6 shadow-2xl space-y-4 max-h-[85vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold font-display text-white">
                {legalModal === 'terms' ? 'Terms of Service' : 'Privacy Policy'}
              </h2>
              <button
                type="button"
                onClick={() => setLegalModal(null)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-white/50 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                aria-label="Close legal modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {legalModal === 'terms' ? (
              <div className="text-xs text-white/70 space-y-3 leading-relaxed">
                <p>
                  <strong className="text-white">1. South African Road Safety Compliance:</strong> Driver Ping provides peer-to-peer notification to encourage civil road behavior and vehicle safety under RSA road traffic guidelines.
                </p>
                <p>
                  <strong className="text-white">2. Zero Abuse &amp; Harassment:</strong> Driver Ping strictly forbids targeted harassment, abusive messaging, or false reporting. Repeated abuse results in immediate suspension.
                </p>
                <p>
                  <strong className="text-white">3. Rate Limiting:</strong> Submissions are rate-limited to avoid spam, and vehicle plates are validated against South African provincial formats.
                </p>
              </div>
            ) : (
              <div className="text-xs text-white/70 space-y-3 leading-relaxed">
                <p>
                  <strong className="text-white">Protection of Personal Information Act (POPIA):</strong>
                </p>
                <ul className="list-disc pl-4 space-y-2 text-white/70">
                  <li><strong className="text-white">No Public Plate Directory:</strong> We do not expose a searchable directory of registered owners or plate numbers.</li>
                  <li><strong className="text-white">Two-Sided Masking:</strong> Reporters never receive the recipient&rsquo;s telephone number or identity, and recipients never receive the reporter&rsquo;s details.</li>
                  <li><strong className="text-white">Minimal Data Retention:</strong> Incident observations are stored strictly for recipient notification and safety audit trails.</li>
                </ul>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* INCORRECT CREDENTIALS / UNREGISTERED EMAIL POPUP */}
      {/* ============================================================ */}
      {showErrorPopup && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/85 animate-in fade-in duration-150">
          <div className="bg-[#161618] border border-white/15 text-white rounded-[28px] max-w-sm w-full p-6 shadow-2xl relative space-y-4">
            <button
              type="button"
              onClick={() => setShowErrorPopup(false)}
              className="absolute top-4 right-4 min-h-[44px] min-w-[44px] flex items-center justify-center text-white/50 hover:text-white rounded-full hover:bg-white/10 transition-colors cursor-pointer"
              aria-label="Close error popup"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-red-500/15 border border-red-500/30 text-red-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <p className="text-[11px] font-semibold text-red-400">
                  {popupData.isUnregistered ? 'Unregistered Email' : 'Login Failed'}
                </p>
                <h3 className="font-bold text-lg text-white font-display leading-tight">
                  {popupData.title}
                </h3>
              </div>
            </div>

            <div className="p-3.5 bg-red-500/10 border border-red-500/20 rounded-2xl text-xs text-white/80 leading-relaxed">
              {popupData.message}
            </div>

            <div className="space-y-2.5">
              {popupData.isUnregistered && (
                <button
                  type="button"
                  onClick={() => {
                    setShowErrorPopup(false);
                    setAuthMode('signup');
                    setErrorMsg(null);
                  }}
                  className="w-full h-[46px] rounded-full bg-white hover:bg-white/95 text-black font-semibold text-xs flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <span>Create New Account (Sign Up)</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowErrorPopup(false)}
                className={`w-full h-[46px] rounded-full font-semibold text-xs transition-colors cursor-pointer ${
                  popupData.isUnregistered
                    ? 'bg-[#242426] hover:bg-[#2d2d30] text-white'
                    : 'bg-white hover:bg-white/95 text-black'
                }`}
              >
                {popupData.isUnregistered ? 'Try Different Email' : 'Try Again'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
