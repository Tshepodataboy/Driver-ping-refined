import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '../context/AppContext.js';
import {
  ChevronRight,
  SlidersHorizontal,
  Users,
  HelpCircle,
  Info,
  Shield,
  LogOut,
  X,
  Check,
  Star,
  Plus,
  Car,
  Trash2,
  CheckCircle2,
  Phone,
  User as UserIcon,
  ShieldCheck,
  Smartphone,
  PlayCircle,
} from 'lucide-react';
import { ProvincialPlate, detectProvinceFromPlate } from '../components/ProvincialPlate.js';
import { NewAccountOnboarding } from '../components/NewAccountOnboarding.js';

export function ProfileScreen() {
  const {
    user,
    vehicles,
    setDefaultVehicle,
    updateUserPreferences,
    emergencyContacts,
    addEmergencyContact,
    removeEmergencyContact,
    setActiveTab,
    switchAccount,
    signOut,
    isDemoAccount,
    setIsAuthModalOpen,
  } = useApp();

  // Modals
  const [showProfileModal, setShowProfileModal] = useState<boolean>(false);
  const [showGeneralSettings, setShowGeneralSettings] = useState<boolean>(false);
  const [showContactsModal, setShowContactsModal] = useState<boolean>(false);
  const [showFaqModal, setShowFaqModal] = useState<boolean>(false);
  const [showTermsModal, setShowTermsModal] = useState<boolean>(false);
  const [showPolicyModal, setShowPolicyModal] = useState<boolean>(false);
  const [showOnboardingSlides, setShowOnboardingSlides] = useState<boolean>(false);

  // Profile Edit State
  const [editName, setEditName] = useState(user?.fullName || '');
  const [editPhone, setEditPhone] = useState(user?.phone || '');
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileNotice, setProfileNotice] = useState<string | null>(null);

  // Contacts State
  const [newContactName, setNewContactName] = useState('');
  const [newContactPhone, setNewContactPhone] = useState('');
  const [newContactRelation, setNewContactRelation] = useState('Family');
  const [isSavingContact, setIsSavingContact] = useState(false);
  const [deletingContactId, setDeletingContactId] = useState<string | null>(null);
  const [contactNotice, setContactNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingProfile(true);
    const res = await updateUserPreferences({
      fullName: editName,
      phone: editPhone,
    });
    setIsSavingProfile(false);
    if (res.success) {
      setProfileNotice('✓ Profile successfully updated');
      setTimeout(() => {
        setProfileNotice(null);
        setShowProfileModal(false);
      }, 1500);
    } else {
      setProfileNotice(res.error || 'Failed to update profile');
    }
  };

  const handleAddContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newContactName.trim() || !newContactPhone.trim()) {
      setContactNotice({ type: 'error', text: 'Please enter both a contact name and phone number or email.' });
      return;
    }
    setIsSavingContact(true);
    setContactNotice(null);
    const res = await addEmergencyContact({
      name: newContactName.trim(),
      phone: newContactPhone.trim(),
      relationship: newContactRelation,
    });
    setIsSavingContact(false);
    if (res.success) {
      setNewContactName('');
      setNewContactPhone('');
      setNewContactRelation('Family');
      setContactNotice({ type: 'success', text: 'Contact saved for accident alerts.' });
      setTimeout(() => setContactNotice(null), 2500);
    } else {
      setContactNotice({ type: 'error', text: res.error || 'Could not save contact.' });
    }
  };

  const handleRemoveContact = async (id: string) => {
    setDeletingContactId(id);
    setContactNotice(null);
    const res = await removeEmergencyContact(id);
    setDeletingContactId(null);
    if (!res.success) {
      setContactNotice({ type: 'error', text: res.error || 'Could not remove contact.' });
    }
  };

  const faqs = [
    {
      q: 'How does Driver Ping delivery work?',
      a: 'When an alert is submitted for a vehicle plate, Driver Ping normalizes the plate according to South African provincial schemas and sends an instant SMS notification to the verified driver or owner.',
    },
    {
      q: 'Is my personal phone number kept private?',
      a: 'Yes, absolutely. Under Rule 8 Privacy by Design, reporters never see the recipient’s contact information, and recipients never see the reporter’s identity. All communication is routed securely.',
    },
    {
      q: 'How do I designate a default vehicle?',
      a: 'Tap General settings in this menu and choose your active primary vehicle. That license plate will be used for your incoming alerts and dashboard quick views.',
    },
    {
      q: 'What is the South African SMS spend cap?',
      a: 'To prevent runaway carrier costs, South African mobile alerts are capped at a monthly limit (defaulting to R25.00) which you can customize in General settings.',
    },
  ];

  // If user is not logged in
  if (!user) {
    return (
      <div className="pb-28 pt-3 px-3.5 max-w-[440px] mx-auto select-none">
        {/* Guest Profile Card */}
        <div className="glass-card rounded-2xl p-6 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-red-50 text-[#941329] mx-auto flex items-center justify-center">
            <UserIcon className="w-7 h-7" />
          </div>
          <div>
            <h2 className="text-xl font-black font-display text-gray-950">Guest Session</h2>
            <p className="text-xs text-gray-500 mt-1 max-w-xs mx-auto leading-relaxed">
              Sign in with your South African mobile phone number or email to manage vehicle plates and alerts.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIsAuthModalOpen(true)}
            className="w-full py-3.5 bg-[#941329] hover:bg-[#7A0F21] text-white font-bold text-xs uppercase tracking-wider rounded-full cursor-pointer transition-colors"
          >
            Sign In / Register
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="pb-32 pt-3 px-3.5 max-w-[440px] mx-auto select-none">
      <div className="space-y-3">
        {/* 2. USER PROFILE IDENTITY CARD */}
        <button
          type="button"
          onClick={() => setShowProfileModal(true)}
          className="w-full glass-card rounded-2xl p-4 flex items-center justify-between text-left transition-all active:scale-[0.99] cursor-pointer group"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-full bg-[#941329] text-white flex items-center justify-center font-black text-base font-display shrink-0">
              {user.fullName ? user.fullName.charAt(0).toUpperCase() : 'D'}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h2 className="text-sm font-black font-display text-gray-950 group-hover:text-[#941329] transition-colors truncate">
                  {user.fullName || 'Registered Driver'}
                </h2>
                <span className="text-[10px] text-[#941329] font-bold shrink-0">
                  · {user.role === 'admin' ? 'Admin' : user.plan === 'paid_owner' ? 'Owner' : 'Driver'}
                </span>
              </div>
              <p className="text-xs text-gray-500 truncate mt-0.5">
                {user.email || 'Verified Account'}
              </p>
            </div>
          </div>
          <ChevronRight className="w-5 h-5 text-gray-400 group-hover:text-[#941329] group-hover:translate-x-0.5 transition-all shrink-0" />
        </button>

        {/* 3. PREFERENCES & CONTACTS */}
        <div className="glass-card rounded-2xl divide-y divide-gray-100 overflow-hidden">
          {/* General settings */}
          <button
            type="button"
            onClick={() => setShowGeneralSettings(true)}
            className="w-full flex items-center justify-between py-3.5 px-4 hover:bg-gray-50 transition-colors text-left cursor-pointer group"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-gray-100 text-gray-800 flex items-center justify-center shrink-0">
                <SlidersHorizontal className="w-4.5 h-4.5 stroke-[2]" />
              </div>
              <span className="text-xs font-bold text-gray-900 group-hover:text-[#941329] transition-colors">
                General settings
              </span>
            </div>
            <ChevronRight className="w-4 h-4 text-gray-400 group-hover:text-[#941329] group-hover:translate-x-0.5 transition-all" />
          </button>

          {/* My Contact */}
          <button
            type="button"
            onClick={() => setShowContactsModal(true)}
            className="w-full flex items-center justify-between py-3.5 px-4 hover:bg-gray-50 transition-colors text-left cursor-pointer group"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-gray-100 text-gray-800 flex items-center justify-center shrink-0">
                <Users className="w-4.5 h-4.5 stroke-[2]" />
              </div>
              <span className="text-xs font-bold text-gray-900 group-hover:text-[#941329] transition-colors">
                My Contact
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-emerald-700 font-bold tabular-nums">
                {emergencyContacts.length} saved
              </span>
              <ChevronRight className="w-4 h-4 text-gray-400 group-hover:text-[#941329] group-hover:translate-x-0.5 transition-all" />
            </div>
          </button>
        </div>

        {/* 5. SUPPORT & LEGAL POLICIES GROUP */}
        <div className="glass-card rounded-2xl divide-y divide-gray-100 overflow-hidden">
          {/* FAQ */}
          <button
            type="button"
            onClick={() => setShowFaqModal(true)}
            className="w-full flex items-center justify-between py-3.5 px-4 hover:bg-gray-50 transition-colors text-left cursor-pointer group"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-gray-100 text-gray-800 flex items-center justify-center shrink-0">
                <HelpCircle className="w-4.5 h-4.5 stroke-[2]" />
              </div>
              <span className="text-xs font-bold text-gray-900 group-hover:text-[#941329] transition-colors">
                FAQ
              </span>
            </div>
            <ChevronRight className="w-4 h-4 text-gray-400 group-hover:text-[#941329] group-hover:translate-x-0.5 transition-all" />
          </button>

          {/* Terms of service */}
          <button
            type="button"
            onClick={() => setShowTermsModal(true)}
            className="w-full flex items-center justify-between py-3.5 px-4 hover:bg-gray-50 transition-colors text-left cursor-pointer group"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-gray-100 text-gray-800 flex items-center justify-center shrink-0">
                <Info className="w-4.5 h-4.5 stroke-[2]" />
              </div>
              <span className="text-xs font-bold text-gray-900 group-hover:text-[#941329] transition-colors">
                Terms of service
              </span>
            </div>
            <ChevronRight className="w-4 h-4 text-gray-400 group-hover:text-[#941329] group-hover:translate-x-0.5 transition-all" />
          </button>

          {/* User policy */}
          <button
            type="button"
            onClick={() => setShowPolicyModal(true)}
            className="w-full flex items-center justify-between py-3.5 px-4 hover:bg-gray-50 transition-colors text-left cursor-pointer group"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-gray-100 text-gray-800 flex items-center justify-center shrink-0">
                <Shield className="w-4.5 h-4.5 stroke-[2]" />
              </div>
              <span className="text-xs font-bold text-gray-900 group-hover:text-[#941329] transition-colors">
                User policy
              </span>
            </div>
            <ChevronRight className="w-4 h-4 text-gray-400 group-hover:text-[#941329] group-hover:translate-x-0.5 transition-all" />
          </button>
        </div>

        {/* 6. LOG OUT & ONBOARDING SLIDES ACTIONS */}
        <div className="pt-2 space-y-2.5">
          <button
            type="button"
            onClick={signOut}
            className="w-full py-3.5 px-6 bg-white hover:bg-rose-50 active:scale-[0.98] text-[#941329] font-bold text-xs uppercase tracking-wider rounded-full border border-gray-200 flex items-center justify-center gap-2 transition-all cursor-pointer group"
          >
            <LogOut className="w-4 h-4 text-[#941329] group-hover:-translate-x-0.5 transition-transform" />
            <span>Log Out</span>
          </button>

          <button
            type="button"
            onClick={() => setShowOnboardingSlides(true)}
            className="w-full py-3.5 px-6 bg-black/25 hover:bg-black/35 active:scale-[0.98] text-white font-bold text-xs uppercase tracking-wider rounded-full border border-white/25 flex items-center justify-center gap-2 transition-all cursor-pointer group"
          >
            <PlayCircle className="w-4 h-4 text-white group-hover:scale-105 transition-transform" />
            <span>View Onboarding Slides</span>
          </button>
        </div>
      </div>

      {showOnboardingSlides &&
        createPortal(
          <NewAccountOnboarding onComplete={() => setShowOnboardingSlides(false)} />,
          document.body
        )}

      {/* ========================================================================= */}
      {/* MODAL 1: USER PROFILE DETAILS & EDIT */}
      {/* ========================================================================= */}
      {showProfileModal &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150"
            onClick={() => setShowProfileModal(false)}
          >
            <div
              className="w-full max-w-[420px] bg-white border border-gray-200/90 text-gray-950 rounded-t-[30px] sm:rounded-[30px] p-6 pb-8 sm:pb-6 shadow-2xl relative space-y-4 max-h-[88dvh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                    Account Details
                  </span>
                  <h2 className="text-xl font-bold font-display text-gray-950 mt-0.5">Profile &amp; ID</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowProfileModal(false)}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-gray-500 hover:text-gray-950 hover:bg-gray-100 transition-colors cursor-pointer"
                  aria-label="Close profile details"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {profileNotice && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs rounded-2xl flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                  <span>{profileNotice}</span>
                </div>
              )}

              <form onSubmit={handleSaveProfile} className="space-y-3.5">
                <div>
                  <label className="block text-[11px] font-semibold text-gray-600 mb-1.5">
                    Full Name / Display Name
                  </label>
                  <input
                    type="text"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full px-4 py-3 bg-gray-100 border border-gray-200/90 rounded-2xl text-sm text-gray-950 placeholder:text-gray-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-gray-950/15 transition-all"
                    placeholder="e.g. Alex Morgan"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-gray-600 mb-1.5">
                    Call / Mobile Number
                  </label>
                  <input
                    type="tel"
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    className="w-full px-4 py-3 bg-gray-100 border border-gray-200/90 rounded-2xl text-sm font-mono text-gray-950 placeholder:text-gray-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-gray-950/15 transition-all"
                    placeholder="e.g. +27 82 123 4567"
                  />
                </div>

                <div className="p-3.5 bg-gray-100 rounded-2xl border border-gray-200/80 flex items-center justify-between text-xs">
                  <span className="font-semibold text-gray-600">Plan Tier</span>
                  <span className="font-semibold text-gray-950 uppercase text-[11px]">
                    {user.plan === 'paid_owner' ? 'Pro Owner' : 'Free Standard'}
                  </span>
                </div>

                <div className="pt-2 flex gap-2.5">
                  <button
                    type="button"
                    onClick={() => setShowProfileModal(false)}
                    className="flex-1 h-[50px] rounded-full bg-gray-100 hover:bg-gray-200 border border-gray-200 text-gray-900 text-sm font-semibold transition-all active:scale-[0.985] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingProfile}
                    className="flex-1 h-[50px] rounded-full bg-gray-950 hover:bg-black text-white text-sm font-semibold transition-all active:scale-[0.985] cursor-pointer disabled:opacity-50"
                  >
                    {isSavingProfile ? 'Saving...' : 'Save Profile'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* ========================================================================= */}
      {/* MODAL 2: GENERAL SETTINGS & DEFAULT VEHICLE */}
      {/* ========================================================================= */}
      {showGeneralSettings &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150"
            onClick={() => setShowGeneralSettings(false)}
          >
            <div
              className="w-full max-w-[420px] bg-white border border-gray-200/90 text-gray-950 rounded-t-[30px] sm:rounded-[30px] p-6 pb-8 sm:pb-6 shadow-2xl relative space-y-4 max-h-[88dvh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-600">
                    Preferences
                  </span>
                  <h2 className="text-xl font-bold font-display text-gray-950 mt-0.5">General Settings</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowGeneralSettings(false)}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-gray-500 hover:text-gray-950 hover:bg-gray-100 transition-colors cursor-pointer"
                  aria-label="Close general settings"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Default Vehicle Selection */}
              <div className="space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-gray-950">
                  <Star className="w-4 h-4 text-amber-500 fill-amber-500" />
                  <span>Primary Number Plate</span>
                </div>
                <p className="text-xs text-gray-500 leading-relaxed">
                  Select your default vehicle. Other drivers’ observation alerts will prioritize this plate.
                </p>

                {vehicles.length === 0 ? (
                  <div className="p-4 bg-gray-50 rounded-2xl border border-dashed border-gray-300 text-center">
                    <p className="text-xs text-gray-500">No vehicles registered yet.</p>
                    <button
                      type="button"
                      onClick={() => {
                        setShowGeneralSettings(false);
                        setActiveTab('vehicles');
                      }}
                      className="mt-2 text-xs font-semibold text-gray-950 hover:underline cursor-pointer"
                    >
                      + Register a vehicle in Fleet
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {vehicles.map((v) => {
                      const isDefault = v.isDefault || (!vehicles.some((x) => x.isDefault) && v.id === vehicles[0].id);
                      return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={async () => {
                            await setDefaultVehicle(v.id);
                          }}
                          className={`w-full p-3 rounded-2xl border text-left flex items-center justify-between text-xs transition-all cursor-pointer ${
                            isDefault
                              ? 'bg-amber-50 border-amber-300 text-gray-950 font-semibold'
                              : 'bg-gray-100 border-gray-200/80 text-gray-800 hover:bg-gray-200/70'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-24 shrink-0">
                              <ProvincialPlate
                                provinceCode={detectProvinceFromPlate(v.plateDisplay)}
                                plateText={v.plateDisplay}
                              />
                            </div>
                            <div className="min-w-0">
                              <div className="font-mono font-bold text-xs text-gray-950 truncate">{v.plateDisplay}</div>
                              <div className="text-[10px] text-gray-500 truncate">{v.make} {v.model}</div>
                            </div>
                          </div>
                          {isDefault ? (
                            <span className="text-[10px] bg-amber-500 text-white font-bold px-2.5 py-0.5 rounded-full shrink-0">
                              Active
                            </span>
                          ) : (
                            <span className="text-[10px] text-gray-600 font-semibold shrink-0">
                              Set Active ▶
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Compliance Console Access for Admins & Demo Testers */}
              {(user.role === 'admin' || isDemoAccount) && (
                <div className="pt-3 border-t border-gray-200">
                  <div className="p-3.5 bg-gray-100 rounded-2xl border border-gray-200/80 flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-gray-950">Compliance Console</div>
                      <div className="text-[10px] text-gray-500">Document verifications & security audit</div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        if (user.role !== 'admin' && isDemoAccount) {
                          await switchAccount('usr_admin_003');
                        }
                        setShowGeneralSettings(false);
                        setActiveTab('admin');
                      }}
                      className="px-3.5 py-2 bg-gray-950 hover:bg-black text-white font-semibold text-xs rounded-full cursor-pointer shrink-0"
                    >
                      Open Console
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>,
          document.body
        )}

      {/* ========================================================================= */}
      {/* MODAL 3: MY CONTACTS / TRUSTED CONTACTS */}
      {/* ========================================================================= */}
      {showContactsModal &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150"
            onClick={() => setShowContactsModal(false)}
          >
            <div
              className="w-full max-w-[420px] bg-white border border-gray-200/90 text-gray-950 rounded-t-[30px] sm:rounded-[30px] p-6 pb-8 sm:pb-6 shadow-2xl relative space-y-4 max-h-[88dvh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-600">
                    Safety Circle
                  </span>
                  <h2 className="text-xl font-bold font-display text-gray-950 mt-0.5">My Emergency Contacts</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowContactsModal(false)}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-gray-500 hover:text-gray-950 hover:bg-gray-100 transition-colors cursor-pointer"
                  aria-label="Close contacts modal"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <p className="text-xs text-gray-500 leading-relaxed">
                Trusted contacts automatically notified alongside the vehicle owner and Emergency Services (112) whenever you report an accident.
              </p>

              {contactNotice && (
                <div
                  className={`p-3 text-xs rounded-2xl border flex items-center gap-2 ${
                    contactNotice.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-red-50 border-red-200 text-red-700'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{contactNotice.text}</span>
                </div>
              )}

              <div className="space-y-2">
                {emergencyContacts.length === 0 ? (
                  <div className="p-4 bg-gray-50 rounded-2xl border border-dashed border-gray-300 text-center">
                    <p className="text-xs font-semibold text-gray-700">No emergency contacts saved yet</p>
                    <p className="text-[11px] text-gray-500 mt-0.5">
                      Add family members or co-drivers below so they are alerted immediately if you report an accident.
                    </p>
                  </div>
                ) : (
                  emergencyContacts.map((c) => (
                    <div
                      key={c.id}
                      className="p-3 bg-gray-100 rounded-2xl border border-gray-200/80 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-gray-950 truncate">{c.name}</div>
                        <div className="text-[11px] font-mono text-gray-500 mt-0.5 truncate">
                          {c.phone} · {c.relationship}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={deletingContactId === c.id}
                        onClick={() => void handleRemoveContact(c.id)}
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-gray-400 hover:text-red-600 hover:bg-white transition-colors cursor-pointer disabled:opacity-40 shrink-0"
                        aria-label={`Remove ${c.name}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))
                )}
              </div>

              {/* Add Contact Form */}
              <form onSubmit={handleAddContact} className="pt-3 border-t border-gray-200 space-y-3">
                <span className="text-xs font-semibold text-gray-800 block">Add Trusted Contact</span>
                <input
                  type="text"
                  value={newContactName}
                  onChange={(e) => setNewContactName(e.target.value)}
                  placeholder="Contact Full Name"
                  maxLength={100}
                  className="w-full px-4 py-3 bg-gray-100 rounded-2xl border border-gray-200/90 text-sm text-gray-950 placeholder:text-gray-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-gray-950/15"
                />
                <input
                  type="text"
                  value={newContactPhone}
                  onChange={(e) => setNewContactPhone(e.target.value)}
                  placeholder="Mobile number or Driver Ping email (e.g. +27 82 000 0000)"
                  maxLength={120}
                  className="w-full px-4 py-3 bg-gray-100 rounded-2xl border border-gray-200/90 text-sm text-gray-950 font-mono placeholder:text-gray-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-gray-950/15"
                />
                <div>
                  <span className="text-[11px] font-semibold text-gray-600 block mb-1.5">
                    Relationship
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {['Family', 'Spouse', 'Friend', 'Fleet Co-Driver', 'Other'].map((rel) => (
                      <button
                        key={rel}
                        type="button"
                        onClick={() => setNewContactRelation(rel)}
                        className={`px-3 py-1.5 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
                          newContactRelation === rel
                            ? 'bg-gray-950 text-white border-gray-950'
                            : 'bg-gray-100 text-gray-700 border-gray-200 hover:bg-gray-200'
                        }`}
                      >
                        {rel}
                      </button>
                    ))}
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={isSavingContact}
                  className="w-full h-[50px] bg-gray-950 hover:bg-black text-white font-semibold text-sm rounded-full transition-all active:scale-[0.985] cursor-pointer disabled:opacity-50"
                >
                  {isSavingContact ? 'Saving Contact...' : '+ Save Emergency Contact'}
                </button>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* ========================================================================= */}
      {/* MODAL 5: FAQ */}
      {/* ========================================================================= */}
      {showFaqModal &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150"
            onClick={() => setShowFaqModal(false)}
          >
            <div
              className="w-full max-w-[420px] bg-white border border-gray-200/90 text-gray-950 rounded-t-[30px] sm:rounded-[30px] p-6 pb-8 sm:pb-6 shadow-2xl relative space-y-4 max-h-[88dvh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                    Help &amp; Guides
                  </span>
                  <h2 className="text-xl font-bold font-display text-gray-950 mt-0.5">FAQ</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowFaqModal(false)}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-gray-500 hover:text-gray-950 hover:bg-gray-100 transition-colors cursor-pointer"
                  aria-label="Close FAQ"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-2.5">
                {faqs.map((f, i) => (
                  <div key={i} className="p-3.5 bg-gray-100 rounded-2xl border border-gray-200/80 space-y-1">
                    <h3 className="text-xs font-semibold text-gray-950">{f.q}</h3>
                    <p className="text-xs text-gray-600 leading-relaxed">{f.a}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* ========================================================================= */}
      {/* MODAL 6: TERMS OF SERVICE */}
      {/* ========================================================================= */}
      {showTermsModal &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150"
            onClick={() => setShowTermsModal(false)}
          >
            <div
              className="w-full max-w-[420px] bg-white border border-gray-200/90 text-gray-950 rounded-t-[30px] sm:rounded-[30px] p-6 pb-8 sm:pb-6 shadow-2xl relative space-y-4 max-h-[88dvh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                    Legal
                  </span>
                  <h2 className="text-xl font-bold font-display text-gray-950 mt-0.5">Terms of Service</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowTermsModal(false)}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-gray-500 hover:text-gray-950 hover:bg-gray-100 transition-colors cursor-pointer"
                  aria-label="Close terms of service"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="text-xs text-gray-600 space-y-3 leading-relaxed">
                <p>
                  <strong className="text-gray-950">1. South African Road Safety Compliance:</strong> Driver Ping provides peer-to-peer notification to encourage civil road behavior and vehicle safety under RSA road traffic guidelines.
                </p>
                <p>
                  <strong className="text-gray-950">2. Zero Abuse & Harassment:</strong> Driver Ping strictly forbids targeted harassment, abusive messaging, or false reporting. Repeated abuse results in immediate suspension and blacklisting.
                </p>
                <p>
                  <strong className="text-gray-950">3. Rate Limiting:</strong> Submissions are rate-limited to avoid spam. Each plate observation undergoes verification against South African provincial formatting.
                </p>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* ========================================================================= */}
      {/* MODAL 7: USER POLICY (PRIVACY BY DESIGN & POPIA) */}
      {/* ========================================================================= */}
      {showPolicyModal &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150"
            onClick={() => setShowPolicyModal(false)}
          >
            <div
              className="w-full max-w-[420px] bg-white border border-gray-200/90 text-gray-950 rounded-t-[30px] sm:rounded-[30px] p-6 pb-8 sm:pb-6 shadow-2xl relative space-y-4 max-h-[88dvh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-600">
                    Privacy Guarantee
                  </span>
                  <h2 className="text-xl font-bold font-display text-gray-950 mt-0.5">User Policy & Privacy</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPolicyModal(false)}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-gray-500 hover:text-gray-950 hover:bg-gray-100 transition-colors cursor-pointer"
                  aria-label="Close user policy"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="text-xs text-gray-600 space-y-3 leading-relaxed">
                <p>
                  <strong className="text-gray-950">Protection of Personal Information Act (POPIA):</strong>
                </p>
                <ul className="list-disc pl-4 space-y-2 text-gray-600">
                  <li><strong className="text-gray-950">No Public Plate Directory:</strong> We do not expose a searchable directory of registered owners or plate numbers.</li>
                  <li><strong className="text-gray-950">Two-Sided Masking:</strong> Reporters never receive the recipient’s telephone number or identity, and recipients never receive the reporter’s details.</li>
                  <li><strong className="text-gray-950">Minimal Data Retention:</strong> Incident observations are stored strictly for recipient notification and safety audit trails.</li>
                </ul>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
