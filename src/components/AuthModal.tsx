import React, { useState } from 'react';
import { useApp } from '../context/AppContext.js';
import {
  X,
  ShieldCheck,
  ArrowRight,
  Mail,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  User,
  Phone,
  MapPin,
  Car,
} from 'lucide-react';
import { ProvincialPlate } from './ProvincialPlate.js';
import { DriverPingLoader } from './DriverPingLoader.js';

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

export function AuthModal() {
  const { isAuthModalOpen, setIsAuthModalOpen, authPromptReason, loginWithEmail, loginAsDemo, updateUserPreferences, registerVehicle } = useApp();

  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [signupStep, setSignupStep] = useState<1 | 2>(1);

  // Sign In / Registration Credentials
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // Step 2 Profile Onboarding
  const [firstName, setFirstName] = useState('');
  const [surname, setSurname] = useState('');
  const [callNumber, setCallNumber] = useState('');
  const [selectedProvince, setSelectedProvince] = useState('GP');
  const [initialPlate, setInitialPlate] = useState('');

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Error Pop Up Modal State
  const [showErrorPopup, setShowErrorPopup] = useState(false);
  const [popupData, setPopupData] = useState<{
    title: string;
    message: string;
    isUnregistered?: boolean;
  }>({ title: '', message: '' });

  if (!isAuthModalOpen) return null;

  const handleClose = () => {
    setIsAuthModalOpen(false);
    setError(null);
    setSuccess(null);
    setShowErrorPopup(false);
    setSignupStep(1);
  };

  const handleSignInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!email.trim()) {
      const msg = 'Please enter your registered email address.';
      setError(msg);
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
      setError(msg);
      setPopupData({
        title: 'Password Required',
        message: msg,
        isUnregistered: false,
      });
      setShowErrorPopup(true);
      return;
    }

    setIsLoading(true);
    const res = await loginWithEmail(email.trim(), undefined, 'signin', password);
    setIsLoading(false);

    if (res.success) {
      handleClose();
    } else {
      const rawError = res.error || 'Could not sign in. Please verify your credentials.';
      setError(rawError);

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

  const handleSignUpEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!email || !email.includes('@')) {
      setError('Please enter a valid email address');
      return;
    }

    if (!password || password.length < 8) {
      setError('Password must be at least 8 characters long');
      return;
    }

    const fullDriverName = firstName.trim()
      ? (surname.trim() ? `${firstName.trim()} ${surname.trim()}` : firstName.trim())
      : undefined;

    setIsLoading(true);
    const res = await loginWithEmail(email.trim(), fullDriverName, 'signup', password);
    setIsLoading(false);

    if (res.success) {
      setSuccess('Account created and logged in!');
      handleClose();
    } else {
      setError(res.error || 'Registration failed');
    }
  };

  const handleProfileOnboardingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!firstName.trim()) {
      setError('Please enter your first name.');
      return;
    }
    if (!surname.trim()) {
      setError('Please enter your surname.');
      return;
    }
    if (!callNumber.trim() || callNumber.trim().length < 7) {
      setError('Please enter a valid call number (e.g. 082 123 4567).');
      return;
    }

    setIsLoading(true);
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
        console.warn('Vehicle registration error:', err);
      }
    }

    setIsLoading(false);

    if (updateRes.success) {
      handleClose();
    } else {
      setError(updateRes.error || 'Failed to update profile.');
    }
  };


  return (
    <div
      className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/55 backdrop-blur-sm animate-in fade-in duration-150"
      onClick={handleClose}
    >
      <div
        className="w-full max-w-[420px] bg-white border border-gray-200/90 text-gray-950 rounded-t-[30px] sm:rounded-[30px] p-6 shadow-2xl relative max-h-[90vh] overflow-y-auto space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={handleClose}
          className="absolute top-4 right-4 min-h-[44px] min-w-[44px] flex items-center justify-center text-gray-500 hover:text-gray-950 rounded-full hover:bg-gray-100 transition-colors cursor-pointer"
          aria-label="Close"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="space-y-4">
          {/* Mode Switcher Tabs */}
          {signupStep === 1 && (
            <div className="flex bg-gray-100 p-1 rounded-full mr-10 border border-gray-200/70">
              <button
                type="button"
                onClick={() => {
                  setAuthMode('signin');
                  setError(null);
                  setSuccess(null);
                }}
                className={`flex-1 py-2.5 text-xs font-semibold rounded-full transition-all cursor-pointer ${
                  authMode === 'signin'
                    ? 'bg-gray-950 text-white shadow-sm'
                    : 'text-gray-600 hover:text-gray-950'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMode('signup');
                  setError(null);
                  setSuccess(null);
                }}
                className={`flex-1 py-2.5 text-xs font-semibold rounded-full transition-all cursor-pointer ${
                  authMode === 'signup'
                    ? 'bg-gray-950 text-white shadow-sm'
                    : 'text-gray-600 hover:text-gray-950'
                }`}
              >
                Sign Up
              </button>
            </div>
          )}

          {authPromptReason && (
            <div className="p-3 bg-amber-50 border border-amber-200 text-amber-900 rounded-2xl text-xs flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
              <div>
                <p className="font-semibold text-[11px] uppercase tracking-wider text-amber-700">
                  Login Required
                </p>
                <p className="text-xs text-amber-800 mt-0.5 leading-snug">
                  {authPromptReason}
                </p>
              </div>
            </div>
          )}

          {error && (
            <div className="p-3 bg-red-50 text-red-700 rounded-2xl text-xs flex items-center gap-2 border border-red-200">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          {success && (
            <div className="p-3 bg-emerald-50 text-emerald-700 rounded-2xl text-xs flex items-center gap-2 border border-emerald-200">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
              <span>{success}</span>
            </div>
          )}

          {/* ============================================================ */}
          {/* SIGN IN VIEW */}
          {/* ============================================================ */}
          {authMode === 'signin' && (
            <div className="space-y-4">
              <div>
                <h2 className="text-xl font-bold font-display text-gray-950">
                  Sign In
                </h2>
                <p className="text-xs text-gray-500 mt-0.5">
                  Enter your registered email address and password.
                </p>
              </div>

              <form onSubmit={handleSignInSubmit} className="space-y-3.5">
                <div>
                  <label className="block text-[11px] font-semibold text-gray-600 mb-1.5">
                    Email Address
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-400">
                      <Mail className="w-4 h-4" />
                    </div>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@example.com"
                      className="w-full pl-10 pr-4 py-3 bg-gray-100 border border-gray-200/90 rounded-2xl text-sm text-gray-950 placeholder:text-gray-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-gray-950/15 focus:border-gray-400"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-gray-600 mb-1.5">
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
                    className="w-full px-4 py-3 bg-gray-100 border border-gray-200/90 rounded-2xl text-sm text-gray-950 placeholder:text-gray-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-gray-950/15 focus:border-gray-400"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full h-[50px] rounded-full bg-gray-950 hover:bg-black text-white font-semibold text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.985] cursor-pointer disabled:opacity-50"
                >
                  {isLoading ? (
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

          {/* ============================================================ */}
          {/* SIGN UP VIEW - REGISTRATION */}
          {/* ============================================================ */}
          {authMode === 'signup' && signupStep === 1 && (
            <div className="space-y-4">
              <div>
                <h2 className="text-xl font-bold font-display text-gray-950">
                  Create Driver Account
                </h2>
                <p className="text-xs text-gray-500 mt-0.5">
                  Sign up with your details to receive vehicle alerts.
                </p>
              </div>

              <form onSubmit={handleSignUpEmailSubmit} className="space-y-3.5">
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-gray-600 mb-1.5">
                      First Name
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400">
                        <User className="w-3.5 h-3.5" />
                      </div>
                      <input
                        type="text"
                        value={firstName}
                        onChange={(e) => setFirstName(e.target.value)}
                        placeholder="Alex"
                        className="w-full pl-9 pr-3 py-2.5 bg-gray-100 border border-gray-200/90 rounded-2xl text-sm text-gray-950 placeholder:text-gray-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-gray-950/15"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-gray-600 mb-1.5">
                      Surname
                    </label>
                    <input
                      type="text"
                      value={surname}
                      onChange={(e) => setSurname(e.target.value)}
                      placeholder="Morgan"
                      className="w-full px-3 py-2.5 bg-gray-100 border border-gray-200/90 rounded-2xl text-sm text-gray-950 placeholder:text-gray-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-gray-950/15"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-gray-600 mb-1.5">
                    Email Address
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-400">
                      <Mail className="w-4 h-4" />
                    </div>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="driver@example.com"
                      className="w-full pl-10 pr-4 py-3 bg-gray-100 border border-gray-200/90 rounded-2xl text-sm text-gray-950 placeholder:text-gray-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-gray-950/15"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-gray-600 mb-1.5">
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
                    className="w-full px-4 py-3 bg-gray-100 border border-gray-200/90 rounded-2xl text-sm text-gray-950 placeholder:text-gray-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-gray-950/15"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full h-[50px] rounded-full bg-gray-950 hover:bg-black text-white font-semibold text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.985] cursor-pointer disabled:opacity-50"
                >
                  {isLoading ? 'Creating Account...' : (
                    <>
                      <span>Create Account</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>
            </div>
          )}

          {/* ============================================================ */}
          {/* SIGN UP VIEW - STEP 2: Name, Surname, Call Number */}
          {/* ============================================================ */}
          {authMode === 'signup' && signupStep === 2 && (
            <div className="space-y-4">
              <div>
                <p className="text-[11px] text-emerald-600 font-semibold">
                  Step 2 of 2 · Complete Driver Profile
                </p>
                <h2 className="text-xl font-bold font-display text-gray-950 mt-0.5">
                  Driver Information
                </h2>
                <p className="text-xs text-gray-500 mt-0.5">
                  Enter your name, surname, and call number to complete registration.
                </p>
              </div>

              <form onSubmit={handleProfileOnboardingSubmit} className="space-y-3.5">
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-gray-600 mb-1.5">
                      First Name
                    </label>
                    <input
                      type="text"
                      required
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      placeholder="Alex"
                      className="w-full px-3 py-2.5 bg-gray-100 border border-gray-200/90 rounded-2xl text-sm text-gray-950 placeholder:text-gray-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-gray-950/15"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-gray-600 mb-1.5">
                      Surname
                    </label>
                    <input
                      type="text"
                      required
                      value={surname}
                      onChange={(e) => setSurname(e.target.value)}
                      placeholder="Morgan"
                      className="w-full px-3 py-2.5 bg-gray-100 border border-gray-200/90 rounded-2xl text-sm text-gray-950 placeholder:text-gray-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-gray-950/15"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-gray-600 mb-1.5">
                    Call / Mobile Number
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-400">
                      <Phone className="w-4 h-4 text-emerald-600" />
                    </div>
                    <input
                      type="tel"
                      required
                      value={callNumber}
                      onChange={(e) => setCallNumber(e.target.value)}
                      placeholder="082 123 4567 or +27 82 123 4567"
                      className="w-full pl-10 pr-4 py-3 bg-gray-100 border border-gray-200/90 rounded-2xl text-sm text-gray-950 placeholder:text-gray-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-gray-950/15"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-gray-600 mb-1.5">
                    Province
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-400">
                      <MapPin className="w-4 h-4" />
                    </div>
                    <select
                      value={selectedProvince}
                      onChange={(e) => setSelectedProvince(e.target.value)}
                      className="w-full pl-10 pr-4 py-3 bg-gray-100 border border-gray-200/90 rounded-2xl text-sm text-gray-950 focus:bg-white focus:outline-none focus:ring-2 focus:ring-gray-950/15"
                    >
                      {PROVINCES.map((p) => (
                        <option key={p.code} value={p.code} className="bg-white text-gray-950">
                          {p.name} ({p.plateSuffix})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-gray-600 mb-1.5">
                    Default Vehicle Plate (Optional)
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-400">
                      <Car className="w-4 h-4" />
                    </div>
                    <input
                      type="text"
                      value={initialPlate}
                      onChange={(e) => setInitialPlate(e.target.value)}
                      placeholder="e.g. CA 882 GP"
                      className="w-full pl-10 pr-4 py-3 bg-gray-100 border border-gray-200/90 rounded-2xl text-sm text-gray-950 placeholder:text-gray-400 uppercase focus:bg-white focus:outline-none focus:ring-2 focus:ring-gray-950/15"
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

                <div className="p-3 bg-gray-100 rounded-2xl flex items-start gap-2 text-xs text-gray-600">
                  <ShieldCheck className="w-4 h-4 text-gray-800 shrink-0 mt-0.5" />
                  <p className="text-[11px] leading-tight">
                    Your name and call number remain protected and are never shared in public alert feeds.
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full h-[50px] rounded-full bg-gray-950 hover:bg-black text-white font-semibold text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.985] cursor-pointer disabled:opacity-50"
                >
                  {isLoading ? 'Saving Profile...' : (
                    <>
                      <span>Complete Profile</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>
            </div>
          )}

          {/* Instant Demo Access Section */}
          {signupStep === 1 && !authPromptReason && (
            <div className="pt-3 border-t border-gray-200">
              <div className="text-[10px] font-semibold uppercase tracking-widest text-gray-400 text-center mb-2.5">
                Instant Demo Access
              </div>
              <button
                type="button"
                disabled={isLoading}
                onClick={async () => {
                  setIsLoading(true);
                  await loginAsDemo('usr_alex_001');
                  setIsLoading(false);
                  handleClose();
                }}
                className="w-full h-[48px] px-5 rounded-full bg-gray-100 hover:bg-gray-200 border border-gray-200 text-gray-900 font-semibold text-sm flex items-center justify-between transition-colors cursor-pointer"
              >
                <span>Continue with Demo (Alex Morgan)</span>
                <ArrowRight className="w-4 h-4 text-gray-500" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Incorrect Credentials / Unregistered Email Pop Up Modal */}
      {showErrorPopup && (
        <div
          className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/55 backdrop-blur-sm animate-in fade-in duration-150"
          onClick={() => setShowErrorPopup(false)}
        >
          <div
            className="w-full max-w-[400px] bg-white border border-gray-200/90 text-gray-950 rounded-t-[30px] sm:rounded-[30px] p-6 shadow-2xl relative space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setShowErrorPopup(false)}
              className="absolute top-4 right-4 min-h-[44px] min-w-[44px] flex items-center justify-center text-gray-500 hover:text-gray-950 rounded-full hover:bg-gray-100 transition-colors cursor-pointer"
              aria-label="Close error popup"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-3 pr-8">
              <div className="w-11 h-11 rounded-2xl bg-red-50 border border-red-200 text-red-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-red-600">
                  {popupData.isUnregistered ? 'Unregistered Email' : 'Login Failed'}
                </p>
                <h3 className="font-bold text-lg text-gray-950 font-display leading-tight mt-0.5">
                  {popupData.title}
                </h3>
              </div>
            </div>

            <div className="p-3.5 bg-red-50 border border-red-200 rounded-2xl text-xs text-red-700 leading-relaxed">
              {popupData.message}
            </div>

            <div className="space-y-2.5 pt-1">
              {popupData.isUnregistered && (
                <button
                  type="button"
                  onClick={() => {
                    setShowErrorPopup(false);
                    setAuthMode('signup');
                    setError(null);
                  }}
                  className="w-full h-[50px] rounded-full bg-gray-950 hover:bg-black text-white font-semibold text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.985] cursor-pointer"
                >
                  <span>Create New Account (Sign Up)</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowErrorPopup(false)}
                className={`w-full h-[50px] rounded-full font-semibold text-sm transition-all active:scale-[0.985] cursor-pointer ${
                  popupData.isUnregistered
                    ? 'bg-gray-100 hover:bg-gray-200 border border-gray-200 text-gray-900'
                    : 'bg-gray-950 hover:bg-black text-white'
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
