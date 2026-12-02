import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useApp } from '../context/AppContext.js';
import { CATEGORIES } from '../constants/issues.js';
import { ReportCategory, IssueOption, AccidentDispatchSummary } from '../types/index.js';
import {
  ArrowLeft,
  ArrowRight,
  Shield,
  Car,
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  Send,
  AlertCircle,
  HelpCircle,
  Lock,
  Search,
  X,
  Upload,
  Siren,
  Sparkles,
  Loader2,
  Save,
  Phone,
  Users,
} from 'lucide-react';

import { SA_PROVINCES, searchProvinces } from '../constants/provinces.js';
import { toIncidentArea } from '../utils/incidentArea.js';
import {
  ReportDraft,
  createDraftId,
  deleteDraft,
  draftHasProgress,
  takePendingResumeDraft,
  upsertDraft,
} from '../utils/reportDrafts.js';
import {
  ProvincialPlate,
  InteractiveProvincialPlateInput,
  PROVINCE_DEFAULT_PLATES,
  PROVINCE_NAMES,
  normalizeProvinceCode,
  formatFullProvincialPlate,
  stripProvinceCodeFromInput,
  getProvincePlateChipClasses,
} from '../components/ProvincialPlate.js';

// Plate type options shown under the province pills. The AI scan selects the
// matching option once it has classified the plate.
const PLATE_TYPE_OPTIONS = [
  { key: 'standard', label: 'Standard' },
  { key: 'personalised', label: 'Personalised' },
  { key: 'government', label: 'Government' },
  { key: 'diplomatic', label: 'Diplomatic' },
  { key: 'dealer', label: 'Dealer' },
] as const;

// The app's province list uses short codes (L, ZN) while the AI reports the
// canonical ones (LP, KZN). Map them so a scan selects the right province pill.
function toAppProvinceCode(code: string): string {
  const norm = normalizeProvinceCode(code);
  if (norm === 'LP') return 'L';
  if (norm === 'KZN') return 'ZN';
  return norm;
}

export function ReportScreen() {
  const {
    user,
    authToken,
    isDemoAccount,
    reportCategoryPreset,
    setReportCategoryPreset,
    setActiveTab,
    activeTab,
    submitReport,
    openAuthPrompt,
    emergencyContacts,
  } = useApp();

  // Every visit starts a new report; unfinished attempts wait in the drafts list.
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);

  // Fresh report state (saved drafts are resumed explicitly from the drafts list)
  const [selectedProvinceCode, setSelectedProvinceCode] = useState<string>(user?.defaultProvinceCode || 'GP');
  const [plateNumber, setPlateNumber] = useState('');
  const [plate, setPlate] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<ReportCategory>(reportCategoryPreset || 'vehicle_condition');
  const [selectedIssueCode, setSelectedIssueCode] = useState('');
  const [customOtherText, setCustomOtherText] = useState('');
  const [customNote, setCustomNote] = useState('');
  const [incidentArea, setIncidentArea] = useState('');
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [isPhotoOpen, setIsPhotoOpen] = useState(false);
  // Identity of the draft this attempt writes to.
  const draftIdRef = useRef<string>(createDraftId());

  // Auto-save this attempt as a draft. Sending the report (step 4) removes it.
  useEffect(() => {
    if (step === 4) return;
    const draft: ReportDraft = {
      id: draftIdRef.current,
      step,
      provinceCode: selectedProvinceCode,
      plateNumber,
      plate,
      category: selectedCategory,
      issueCode: selectedIssueCode,
      customOtherText,
      customNote,
      incidentArea,
      photo: photoPreview,
      updatedAt: Date.now(),
    };
    if (!draftHasProgress(draft)) return;
    upsertDraft(draft);
  }, [step, selectedProvinceCode, plateNumber, plate, selectedCategory, selectedIssueCode, customOtherText, customNote, incidentArea, photoPreview]);

  // Opening the Report tab always starts a new report.
  useEffect(() => {
    if (activeTab !== 'report') return;
    startNewReport();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  // A draft picked from the drafts list loads over the current attempt, even
  // when the Report tab is already open.
  useEffect(() => {
    const checkPending = () => {
      const pendingDraft = takePendingResumeDraft();
      if (pendingDraft) resumeDraft(pendingDraft);
    };
    checkPending();
    window.addEventListener('driver-ping-resume-draft', checkPending);
    return () => window.removeEventListener('driver-ping-resume-draft', checkPending);
  });

  // Submission state
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isScanningPlate, setIsScanningPlate] = useState(false);
  const [plateType, setPlateType] = useState<string>('standard');
  const [scanResult, setScanResult] = useState<{
    provinceCode: string;
    provinceName: string;
    plateTypeLabel: string;
    registration: string;
    confidence: number | null;
  } | null>(null);
  const [isGeneratingNote, setIsGeneratingNote] = useState(false);
  const [aiNotice, setAiNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submissionResult, setSubmissionResult] = useState<{
    deliveriesRecorded?: number;
    isQueuedUnclaimed?: boolean;
    isDuplicatePrevented?: boolean;
    statusMessage?: string;
    accidentDispatch?: AccidentDispatchSummary;
  } | null>(null);

  // Idempotency key generated per session to prevent accidental double-submits
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => `idemp_${Date.now()}_${Math.random()}`);

  // Two-step plate scanning: 1. Identify province code -> 2. Auto-input unique number
  const scanPlateWithAi = async (imageDataUrl: string) => {
    if (!imageDataUrl) return;
    if (!user || isDemoAccount || !authToken) {
      const msg = 'Please log in first to use AI plate scanning.';
      setAiNotice(msg);
      openAuthPrompt('Please log in or create an account first to use AI plate scanning.');
      return;
    }
    setIsScanningPlate(true);
    setAiNotice(null);
    try {
      const res = await fetch('/api/ai/extract-plate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ photoBase64: imageDataUrl }),
      });
      const data = await res.json();

      if (res.status === 401) {
        const msg = data?.error || 'Please log in first to use AI plate scanning.';
        setScanResult(null);
        setAiNotice(msg);
        openAuthPrompt(msg);
        return;
      }

      if (res.status === 503) {
        setScanResult(null);
        setAiNotice('AI scanning is not active yet — add a GEMINI_API_KEY to enable plate recognition.');
        return;
      }

      if (res.ok && data.data) {
        const {
          plateVisible,
          provinceCode,
          provinceName,
          plateType: detectedPlateType,
          plateTypeLabel,
          uniqueRegistrationNumber,
          fullPlate,
          rawOcrText,
          observedCondition,
          confidence,
        } = data.data;

        const rawNum = uniqueRegistrationNumber || fullPlate || rawOcrText;
        if (plateVisible === false || !rawNum) {
          setScanResult(null);
          setAiNotice(data.error || 'No legible plate in this photo — move closer and re-scan.');
          return;
        }

        // Step 1: province mark and plate type are resolved before any digits are read.
        let resolvedProv = selectedProvinceCode || 'GP';
        if (provinceCode) {
          resolvedProv = toAppProvinceCode(provinceCode);
          setSelectedProvinceCode(resolvedProv);
        }
        const resolvedProvName =
          provinceName || PROVINCE_NAMES[normalizeProvinceCode(resolvedProv)] || resolvedProv;

        // Pick up the detected plate type in the plate type options.
        const matchedType = PLATE_TYPE_OPTIONS.find((option) => option.key === detectedPlateType);
        if (matchedType) setPlateType(matchedType.key);

        // Step 2: only the unique registration characters are written into the plate input.
        const cleanUniqueReg = stripProvinceCodeFromInput(rawNum, resolvedProv);
        setPlateNumber(cleanUniqueReg);
        setPlate(formatFullProvincialPlate(cleanUniqueReg, resolvedProv));

        if (observedCondition && !customNote) {
          setCustomNote(observedCondition);
        }

        setScanResult({
          provinceCode: resolvedProv,
          provinceName: resolvedProvName,
          plateTypeLabel: matchedType?.label || plateTypeLabel || 'Plate',
          registration: cleanUniqueReg,
          confidence: typeof confidence === 'number' ? confidence : null,
        });
        setAiNotice('✓ Gemini read the plate — province identified, registration auto-filled.');
      } else {
        setScanResult(null);
        setAiNotice(data.error || 'Gemini could not detect a plate clearly.');
      }
    } catch {
      setScanResult(null);
      setAiNotice('Failed to scan plate with Gemini.');
    } finally {
      setIsScanningPlate(false);
    }
  };

  const handleAiScanPlate = async () => {
    if (!user || isDemoAccount || !authToken) {
      const msg = 'Please log in first to use AI plate scanning.';
      setAiNotice(msg);
      openAuthPrompt('Please log in or create an account first to use AI plate scanning.');
      return;
    }
    if (photoPreview) {
      await scanPlateWithAi(photoPreview);
    }
  };

  const handleAiSuggestNote = async () => {
    if (!user || isDemoAccount || !authToken) {
      const msg = 'Please log in first to use AI note suggestions.';
      setAiNotice(msg);
      openAuthPrompt('Please log in or create an account first to use AI note suggestions.');
      return;
    }
    setIsGeneratingNote(true);
    setAiNotice(null);
    try {
      const res = await fetch('/api/ai/suggest-note', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          issueTitle: isOther ? customOtherText : currentIssue?.title,
          category: selectedCategory,
          rawNote: customNote,
        }),
      });
      const data = await res.json();
      if (res.status === 401) {
        const msg = data?.error || 'Please log in first to use AI features.';
        setAiNotice(msg);
        openAuthPrompt(msg);
        return;
      }
      if (res.ok && data.suggestedNote) {
        setCustomNote(data.suggestedNote);
        setAiNotice('✓ Gemini drafted a polite road safety note');
        setTimeout(() => setAiNotice(null), 3000);
      } else {
        setAiNotice(data.error || 'Failed to generate note.');
        setTimeout(() => setAiNotice(null), 3000);
      }
    } catch {
      setAiNotice('Failed to reach Gemini.');
      setTimeout(() => setAiNotice(null), 3000);
    } finally {
      setIsGeneratingNote(false);
    }
  };

  useEffect(() => {
    if (reportCategoryPreset) {
      setSelectedCategory(reportCategoryPreset);
    }
  }, [reportCategoryPreset]);

  // A new report always starts blank: the saved default plate is not pre-filled
  // so nothing is reported until the reporter enters a plate themselves.

  const selectedProvince = useMemo(() => {
    const code = selectedProvinceCode ? toAppProvinceCode(selectedProvinceCode) : 'GP';
    return (
      SA_PROVINCES.find((p) => p.code === code) ||
      SA_PROVINCES.find((p) => p.code === 'GP') ||
      SA_PROVINCES[0]
    );
  }, [selectedProvinceCode]);

  // Helper to compute formatted plate with province
  const getCombinedPlate = (rawNumber: string, provCode: string) => {
    return formatFullProvincialPlate(rawNumber, provCode);
  };

  const handleProvinceSelect = (code: string) => {
    setSelectedProvinceCode(code);
    setPlate(getCombinedPlate(plateNumber, code));
  };

  const currentCategoryData = CATEGORIES.find((c) => c.id === selectedCategory) || CATEGORIES[0];
  const currentIssue = currentCategoryData.issues.find((i) => i.code === selectedIssueCode);

  const isOther = selectedIssueCode.startsWith('other_');
  const isSos = selectedCategory === 'emergency';

  // Handle Photo selection with automatic client-side compression to prevent large payloads
  const handlePhotoSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      const img = new Image();
      img.onload = () => {
        const maxDimension = 1280;
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          if (width > height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, width, height);
          setPhotoPreview(canvas.toDataURL('image/jpeg', 0.82));
        } else {
          setPhotoPreview(result);
        }
        // AI stays idle until the reporter presses the AI button.
        setAiNotice(null);
      };
      img.onerror = () => {
        setPhotoPreview(result);
        setAiNotice(null);
      };
      img.src = result;
    };
    reader.readAsDataURL(file);
    // Reset file input value so re-taking with camera triggers change event again
    e.target.value = '';
  };

  // Submit Handler (final execution stage)
  const handleSubmit = async () => {
    if (!plate.trim() || !selectedIssueCode) {
      setError('Please fill in the license plate and selected issue');
      return;
    }

    if (!user || isDemoAccount) {
      const msg = 'Please log in first to send this report.';
      setError(msg);
      openAuthPrompt('Please log in or create an account first to send your vehicle report.');
      return;
    }

    setIsSubmitting(true);
    setError(null);

    const issueTitle = isOther
      ? (customOtherText.trim() || currentIssue?.title || 'Other observed issue')
      : (currentIssue?.title || 'Observed vehicle issue');

    const res = await submitReport({
      plate: plate.trim(),
      category: selectedCategory,
      issueCode: selectedIssueCode,
      issueTitle,
      customNote: customNote.trim() || undefined,
      location: toIncidentArea(incidentArea) || undefined,
      photoUrl: photoPreview || undefined,
      idempotencyKey,
    });

    setIsSubmitting(false);

    if (res.success) {
      clearDraftStorage();
      setSubmissionResult({
        deliveriesRecorded: res.deliveriesRecorded,
        isQueuedUnclaimed: res.isQueuedUnclaimed,
        isDuplicatePrevented: res.isDuplicatePrevented,
        statusMessage: res.statusMessage,
        accidentDispatch: res.accidentDispatch,
      });
      setStep(4); // Success step
    } else {
      setError(res.error || 'Failed to submit report. Please try again.');
    }
  };

  const clearDraftStorage = () => {
    deleteDraft(draftIdRef.current);
  };

  // Load a saved draft into the wizard (used when resuming from the drafts list).
  const resumeDraft = (draft: ReportDraft) => {
    draftIdRef.current = draft.id;
    setStep(draft.step);
    setSelectedProvinceCode(draft.provinceCode || 'GP');
    setPlateNumber(draft.plateNumber || '');
    setPlate(draft.plate || draft.plateNumber || '');
    setSelectedCategory(draft.category || 'vehicle_condition');
    setSelectedIssueCode(draft.issueCode || '');
    setCustomOtherText(draft.customOtherText || '');
    setCustomNote(draft.customNote || '');
    setIncidentArea(draft.incidentArea || '');
    setPhotoPreview(draft.photo || null);
    setIsPhotoOpen(false);
    setScanResult(null);
    setAiNotice(null);
    setError(null);
    setSubmissionResult(null);
    setPlateType('standard');
    setIdempotencyKey(`idemp_${Date.now()}_${Math.random()}`);
  };

  // Begin a brand-new report attempt with its own draft id.
  const startNewReport = () => {
    draftIdRef.current = createDraftId();
    setStep(1);
    setPlateNumber('');
    setPlate('');
    setSelectedProvinceCode(user?.defaultProvinceCode || 'GP');
    setSelectedCategory(reportCategoryPreset || 'vehicle_condition');
    setSelectedIssueCode('');
    setCustomOtherText('');
    setCustomNote('');
    setIncidentArea('');
    setPhotoPreview(null);
    setIsPhotoOpen(false);
    setScanResult(null);
    setAiNotice(null);
    setError(null);
    setSubmissionResult(null);
    setPlateType('standard');
    setIdempotencyKey(`idemp_${Date.now()}_${Math.random()}`);
  };

  const handleStartFresh = () => {
    clearDraftStorage();
    draftIdRef.current = createDraftId();
    setStep(1);
    setPlateNumber('');
    setPlate('');
    setSelectedProvinceCode('GP');
    setSelectedIssueCode('');
    setCustomOtherText('');
    setCustomNote('');
    setIncidentArea('');
    setPhotoPreview(null);
    setIsPhotoOpen(false);
    setScanResult(null);
    setPlateType('standard');
    setSubmissionResult(null);
    setError(null);
    setReportCategoryPreset(null);
    setIdempotencyKey(`idemp_${Date.now()}_${Math.random()}`);
  };

  const hasRecordedContent = useMemo(
    () =>
      draftHasProgress({
        id: draftIdRef.current,
        step: step === 4 ? 1 : step,
        provinceCode: selectedProvinceCode,
        plateNumber,
        plate,
        category: selectedCategory,
        issueCode: selectedIssueCode,
        customOtherText,
        customNote,
        incidentArea,
        photo: photoPreview,
        updatedAt: 0,
      }),
    [step, selectedProvinceCode, plateNumber, plate, selectedCategory, selectedIssueCode, customOtherText, customNote, incidentArea, photoPreview]
  );

  // Explicitly save the current report in draft storage, cancel the active attempt, and return home.
  const handleSaveAsDraft = () => {
    if (!hasRecordedContent) return;
    const currentStep: 1 | 2 | 3 = step === 4 ? 1 : step;
    const draft: ReportDraft = {
      id: draftIdRef.current,
      step: currentStep,
      provinceCode: selectedProvinceCode,
      plateNumber,
      plate,
      category: selectedCategory,
      issueCode: selectedIssueCode,
      customOtherText,
      customNote,
      incidentArea,
      photo: photoPreview,
      updatedAt: Date.now(),
    };
    upsertDraft(draft);
    setReportCategoryPreset(null);
    startNewReport();
    setActiveTab('home');
  };

  // Dynamic pill header depending on chosen category
  const getPillData = () => {
    if (!reportCategoryPreset && step === 1 && !selectedCategory) {
      return {
        label: 'REPORT OBSERVED VEHICLE',
        icon: null,
      };
    }

    if (selectedCategory === 'vehicle_condition') {
      return {
        label: 'VEHICLE CONDITIONS',
        icon: <Car className="w-3.5 h-3.5 text-[#F87171]" />,
      };
    }
    if (selectedCategory === 'driver_behaviour') {
      return {
        label: 'DRIVER BEHAVIOR',
        icon: (
          <svg
            className="w-3.5 h-3.5 text-[#60A5FA]"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="12" cy="12" r="10" />
            <circle cx="12" cy="12" r="3" />
            <line x1="12" y1="2" x2="12" y2="9" />
            <line x1="2" y1="12" x2="9" y2="12" />
            <line x1="15" y1="12" x2="22" y2="12" />
          </svg>
        ),
      };
    }
    if (selectedCategory === 'road_violation') {
      return {
        label: 'ROAD VIOLATION',
        icon: (
          <svg
            className="w-3.5 h-3.5 text-[#FBBF24]"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <line x1="4" y1="2" x2="4" y2="22" />
            <line x1="20" y1="2" x2="20" y2="22" />
            <line x1="12" y1="2" x2="12" y2="22" strokeDasharray="3 3" />
          </svg>
        ),
      };
    }
    if (selectedCategory === 'emergency') {
      return {
        label: 'EMERGENCY SOS',
        icon: <Siren className="w-3.5 h-3.5 text-rose-500 animate-pulse" />,
      };
    }

    return {
      label: 'REPORT OBSERVED VEHICLE',
      icon: null,
    };
  };

  const getCategoryStyle = (catId: ReportCategory | string) => {
    switch (catId) {
      case 'driver_behaviour':
        return {
          title: 'Driver Behaviour',
          subtitle: 'Observe unsafe driving, speeding, tailgating, or illegal maneuvers',
          badgeBg: 'bg-blue-50 border-blue-200 text-blue-950',
          iconBg: 'bg-[#1e40af] text-white shadow-xs',
          textAccent: 'text-blue-600',
          pillBg: 'bg-blue-50 border-blue-200 text-blue-800',
          outlineColor: '#2563eb',
          outlineClass: 'ring-2 ring-[#2563eb]',
          icon: (
            <svg className="w-5 h-5 text-blue-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <circle cx="12" cy="12" r="3" />
              <line x1="12" y1="2" x2="12" y2="9" />
              <line x1="2" y1="12" x2="9" y2="12" />
              <line x1="15" y1="12" x2="22" y2="12" />
            </svg>
          ),
        };
      case 'road_violation':
        return {
          title: 'Road Violation',
          subtitle: 'Document traffic infractions, running red robots, or illegal parking',
          badgeBg: 'bg-amber-50 border-amber-200 text-amber-950',
          iconBg: 'bg-[#d97706] text-white shadow-xs',
          textAccent: 'text-amber-600',
          pillBg: 'bg-amber-50 border-amber-200 text-amber-800',
          outlineColor: '#d97706',
          outlineClass: 'ring-2 ring-[#d97706]',
          icon: (
            <svg className="w-5 h-5 text-amber-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="4" y1="2" x2="4" y2="22" />
              <line x1="20" y1="2" x2="20" y2="22" />
              <line x1="12" y1="2" x2="12" y2="22" strokeDasharray="3 3" />
            </svg>
          ),
        };
      case 'emergency':
        return {
          title: 'Emergency SOS',
          subtitle: 'Urgent roadside crash, injury, fire, hijacking threat, or severe hazard',
          badgeBg: 'bg-red-50 border-red-200 text-red-950',
          iconBg: 'bg-red-600 text-white shadow-xs',
          textAccent: 'text-red-600',
          pillBg: 'bg-red-50 border-red-200 text-red-800',
          outlineColor: '#dc2626',
          outlineClass: 'emergency-form-strobe',
          icon: <Siren className="w-5 h-5 text-red-600 stroke-[2.2] animate-pulse" />,
        };
      case 'vehicle_condition':
      default:
        return {
          title: 'Vehicle Condition',
          subtitle: 'Broken lights, loose cargo, worn tyres, smoke, or physical defects',
          badgeBg: 'bg-rose-50 border-rose-200 text-rose-950',
          iconBg: 'bg-[#941329] text-white shadow-xs',
          textAccent: 'text-rose-600',
          pillBg: 'bg-rose-50 border-rose-200 text-rose-800',
          outlineColor: '#b81d39',
          outlineClass: 'ring-2 ring-[#b81d39]',
          icon: <Car className="w-5 h-5 text-rose-600 stroke-[2.2]" />,
        };
    }
  };

  const pillData = getPillData();
  const currentCatStyle = getCategoryStyle(selectedCategory);

  return (
    <div className="pb-32 pt-2 px-3.5 max-w-[440px] mx-auto text-gray-950">
      {/* Light-Mode Minimalist Form Card Matching Login Form Geometry */}
      <div
        className={`w-full bg-white border border-gray-200/90 text-gray-950 rounded-[30px] p-5 sm:p-6 shadow-2xl relative overflow-hidden transition-all duration-300 ${
          currentCatStyle.outlineClass === 'emergency-form-strobe'
            ? 'emergency-form-strobe'
            : ''
        }`}
        style={
          currentCatStyle.outlineClass === 'emergency-form-strobe'
            ? undefined
            : {
                borderTopWidth: '4px',
                borderTopColor: currentCatStyle.outlineColor,
              }
        }
      >
        {/* Clean Unboxed Category Kicker Row */}
        <div className="flex items-center justify-center gap-1.5 mb-3">
          {pillData.icon}
          <span className={`text-[11px] font-semibold uppercase tracking-wider ${isSos ? 'text-red-600' : 'text-gray-500'}`}>
            {pillData.label}
          </span>
        </div>

        {/* SOS Direct Emergency Call Strip when in SOS context */}
        {isSos && step < 4 && (
          <div className="mb-4 p-2.5 rounded-2xl bg-red-50 border border-red-200 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-xl bg-red-600 text-white flex items-center justify-center shrink-0">
                <Siren className="w-3.5 h-3.5 animate-pulse" />
              </div>
              <span className="text-[11px] font-semibold text-red-900 truncate">
                Need live help now?
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <a
                href="tel:112"
                className="px-2.5 py-1 rounded-full bg-red-600 hover:bg-red-700 text-white text-[10px] font-bold flex items-center gap-1 transition-colors"
              >
                <Phone className="w-3 h-3" />
                <span>112</span>
              </a>
              <a
                href="tel:10111"
                className="px-2.5 py-1 rounded-full bg-white hover:bg-red-100 text-red-700 border border-red-200 text-[10px] font-bold transition-colors"
              >
                10111
              </a>
              <a
                href="tel:10177"
                className="px-2.5 py-1 rounded-full bg-white hover:bg-red-100 text-red-700 border border-red-200 text-[10px] font-bold transition-colors"
              >
                10177
              </a>
            </div>
          </div>
        )}

        {/* Header / Progress */}
        {step < 4 && (
          <div className="mb-5">
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <button
                type="button"
                onClick={() => {
                  if (step === 1) setActiveTab('home');
                  else setStep((s) => (s - 1) as any);
                }}
                className="text-xs font-semibold flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap shrink-0 py-1 text-gray-500 hover:text-gray-950"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </button>
              <span className="text-[11px] font-semibold uppercase tracking-wider whitespace-nowrap tabular-nums text-gray-500">
                Step {step} of 3
              </span>
              <button
                type="button"
                onClick={handleSaveAsDraft}
                disabled={!hasRecordedContent}
                title={
                  hasRecordedContent
                    ? 'Cancel report and save to drafts'
                    : 'Enter vehicle or observation details before saving as draft'
                }
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-semibold border transition-all whitespace-nowrap shrink-0 ${
                  hasRecordedContent
                    ? 'bg-gray-100 hover:bg-gray-200 text-gray-900 border-gray-200 cursor-pointer active:scale-95'
                    : 'bg-gray-100/60 text-gray-400 border-gray-200/70 opacity-70 cursor-not-allowed'
                }`}
              >
                <Save className={`w-3.5 h-3.5 ${hasRecordedContent ? 'text-gray-800' : 'text-gray-400'}`} />
                <span>Save as Draft</span>
              </button>
            </div>

            <div className="w-full h-1.5 rounded-full overflow-hidden mb-3 bg-gray-200">
              <div
                className={`h-full transition-all duration-300 rounded-full ${isSos ? 'bg-red-600' : 'bg-gray-950'}`}
                style={{ width: `${(step / 3) * 100}%` }}
              />
            </div>
          </div>
        )}

        {error && (
          <div className="mb-4 p-3 bg-red-50 text-red-700 rounded-2xl text-xs flex items-center justify-between gap-2 border border-red-200">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
              <span className="font-medium">{error}</span>
            </div>
            {(!user || isDemoAccount) && (
              <button
                type="button"
                onClick={() => openAuthPrompt('Please log in or create an account first to send your vehicle report.')}
                className="shrink-0 px-3 py-1 rounded-full bg-gray-950 hover:bg-black text-white text-[11px] font-semibold cursor-pointer"
              >
                Log In
              </button>
            )}
          </div>
        )}

      {/* STEP 1: PROVINCE PICKER & NUMBER PLATE INPUT */}
      {step === 1 && (
        <div>
          <h1 className="text-xl font-bold font-display tracking-tight text-gray-950">
            {isSos ? 'Which vehicle is in the emergency?' : 'Which vehicle did you observe?'}
          </h1>
          <p className="text-xs mt-0.5 text-gray-500">
            {isSos
              ? 'Capture a photo or enter the plate of the vehicle involved in the emergency.'
              : 'Attach an optional vehicle photo, or enter registration details below.'}
          </p>

          {/* ATTACH PHOTO CARD */}
          <div className="mt-4 p-4 rounded-2xl border bg-gray-50 border-gray-200/90 relative overflow-hidden">
            <div className="flex items-center justify-between mb-3 relative z-10">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl border bg-white border-gray-200 text-gray-800 flex items-center justify-center shadow-2xs">
                  <Camera className="w-4 h-4" />
                </div>
                <div>
                  <span className="text-xs font-semibold font-display block leading-tight text-gray-950">
                    {isSos ? 'Attach Emergency Photo (Optional)' : 'Attach Vehicle Photo (Optional)'}
                  </span>
                  <span className="text-[10px] block leading-tight mt-0.5 text-gray-500">
                    {isSos ? 'Capture scene, hazard, or involved plate' : 'Add visual evidence of the vehicle condition or issue'}
                  </span>
                </div>
              </div>
              {photoPreview && (
                <span className="px-2.5 py-0.5 bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-semibold rounded-full flex items-center gap-1">
                  ✓ Photo Attached
                </span>
              )}
            </div>

            {photoPreview ? (
              <div className="space-y-2.5 relative z-10">
                <div className="relative rounded-2xl overflow-hidden border border-gray-200 bg-gray-900">
                  <button
                    type="button"
                    onClick={() => setIsPhotoOpen(true)}
                    aria-label="View photo full screen"
                    className="block w-full cursor-zoom-in"
                  >
                    <img
                      src={photoPreview}
                      alt="Vehicle preview"
                      className="w-full h-44 object-cover"
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPhotoPreview(null);
                      setIsPhotoOpen(false);
                      setScanResult(null);
                    }}
                    className="absolute top-2.5 right-2.5 px-3 py-1 bg-black/80 hover:bg-black text-white font-semibold text-xs rounded-full cursor-pointer transition-colors flex items-center gap-1 border border-white/15"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Remove Photo</span>
                  </button>
                </div>

                <div className="flex flex-col items-center gap-1.5 pt-1">
                  <div className="relative grid place-items-center">
                    <span className="ai-orb-halo" aria-hidden="true" />
                    <button
                      type="button"
                      onClick={handleAiScanPlate}
                      disabled={isScanningPlate}
                      aria-label={isScanningPlate ? 'Scanning plate with AI' : 'Scan plate with AI'}
                      title={isScanningPlate ? 'Scanning plate with AI…' : 'Scan plate with AI'}
                      className={`ai-orb ${isScanningPlate ? 'ai-orb--busy' : ''}`}
                    >
                      {isScanningPlate ? (
                        <Loader2 className="relative z-10 w-5 h-5 animate-spin" />
                      ) : (
                        <Sparkles className="relative z-10 w-5 h-5" strokeWidth={2.2} />
                      )}
                    </button>
                  </div>
                  {isScanningPlate && (
                    <span className="text-[10px] font-semibold text-gray-500">
                      Reading province, then registration…
                    </span>
                  )}
                </div>

                {isPhotoOpen && (
                  <div
                    role="dialog"
                    aria-modal="true"
                    aria-label="Vehicle photo"
                    onClick={() => setIsPhotoOpen(false)}
                    className="fixed inset-0 z-[70] bg-black/90 flex items-center justify-center p-4 animate-in fade-in"
                  >
                    <img
                      src={photoPreview}
                      alt="Vehicle photo full view"
                      onClick={(e) => e.stopPropagation()}
                      className="max-h-[88vh] max-w-full object-contain rounded-2xl shadow-2xl"
                    />
                    <button
                      type="button"
                      onClick={() => setIsPhotoOpen(false)}
                      aria-label="Close photo"
                      className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center border border-white/20 cursor-pointer transition-colors"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                )}

                {aiNotice && (
                  <div className="p-3 rounded-2xl bg-white border border-gray-200 text-gray-800 text-xs flex items-center justify-between gap-2 animate-in fade-in">
                    <div className="flex items-center gap-2 min-w-0">
                      <Sparkles className="w-3.5 h-3.5 shrink-0 text-rose-600" />
                      <span className="font-medium text-[11px] leading-tight">{aiNotice}</span>
                    </div>
                    {(!user || isDemoAccount) && (
                      <button
                        type="button"
                        onClick={() => openAuthPrompt('Please log in or create an account first to use AI plate scanning.')}
                        className="shrink-0 px-3 py-1 rounded-full bg-gray-950 text-white text-[10px] font-semibold cursor-pointer"
                      >
                        Log In
                      </button>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5 relative z-10">
                <label className="p-3.5 border rounded-2xl flex flex-col items-center justify-center text-center cursor-pointer transition-all group bg-white hover:bg-gray-100 border-gray-200">
                  <div className="w-8 h-8 rounded-xl flex items-center justify-center mb-1.5 group-hover:scale-105 transition-transform border bg-gray-100 text-gray-800 border-gray-200">
                    <Camera className="w-4 h-4" />
                  </div>
                  <span className="text-xs font-semibold text-gray-950">Take Photo</span>
                  <span className="text-[10px] text-gray-500">Camera</span>
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handlePhotoSelect}
                    className="hidden"
                  />
                </label>

                <label className="p-3.5 border rounded-2xl flex flex-col items-center justify-center text-center cursor-pointer transition-all group bg-white hover:bg-gray-100 border-gray-200">
                  <div className="w-8 h-8 rounded-xl flex items-center justify-center mb-1.5 group-hover:scale-105 transition-transform border bg-gray-100 text-gray-800 border-gray-200">
                    <Upload className="w-4 h-4" />
                  </div>
                  <span className="text-xs font-semibold text-gray-950">Import Photo</span>
                  <span className="text-[10px] text-gray-500">Gallery</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handlePhotoSelect}
                    className="hidden"
                  />
                </label>
              </div>
            )}
          </div>

          {/* CAPTURE VEHICLE PLATE CARD */}
          <div className="mt-4 p-4 rounded-2xl border bg-gray-50 border-gray-200/90 transition-colors">
            <div className="flex items-center justify-between mb-3">
              <div className="text-[11px] font-semibold uppercase tracking-wider flex items-center gap-2 text-gray-800">
                <Car className={`w-4 h-4 ${isSos ? 'text-red-600' : 'text-rose-600'}`} />
                <span>Capture Vehicle Plate</span>
              </div>
              <div className="text-[11px] font-semibold text-gray-500">
                Province: <span className="font-bold text-gray-950">{selectedProvince.code === 'WC' ? 'CA' : selectedProvince.code}</span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto py-1.5 px-0.5 scrollbar-none mb-3">
              {['GP', 'CA', 'ZN', 'FS', 'NW', 'EC', 'MP', 'LP', 'NC'].map((code) => {
                const actualCode = code === 'LP' ? 'L' : code === 'CA' ? 'WC' : code;
                const isSelected = selectedProvince.code === actualCode || (code === 'CA' && selectedProvince.code === 'WC');
                return (
                  <button
                    key={code}
                    type="button"
                    onClick={() => handleProvinceSelect(actualCode)}
                    className={`px-3 py-1 rounded-[5px] border-2 font-['Oswald',sans-serif] text-[13px] font-semibold tracking-wider leading-tight transition-all cursor-pointer shrink-0 uppercase shadow-xs ${getProvincePlateChipClasses(actualCode)} ${
                      isSelected
                        ? 'ring-2 ring-gray-950 ring-offset-1 shadow-md scale-[1.05]'
                        : 'opacity-85 hover:opacity-100 hover:scale-[1.02]'
                    }`}
                  >
                    {code}
                  </button>
                );
              })}
            </div>

            {plateNumber.trim().length >= 2 && (
              <div className="mt-3 mb-2.5 rounded-2xl border px-3.5 py-2.5 flex items-center justify-between gap-2 bg-white border-gray-200">
                <div className="min-w-0">
                  <span className="block text-[10px] uppercase tracking-wider font-semibold text-gray-500">
                    {scanResult ? 'Identified plate' : 'Plate preview'}
                  </span>
                  <span className="block font-display font-bold tracking-[0.08em] text-base leading-tight text-gray-950">
                    {formatFullProvincialPlate(plateNumber, selectedProvince.code)}
                  </span>
                </div>
                <span className="shrink-0 text-[10px] font-semibold text-right text-gray-600">
                  {selectedProvince.name}
                  <span className="block text-[9px] text-gray-400">
                    {selectedProvince.code === 'WC' ? 'CA' : selectedProvince.code}
                  </span>
                </span>
              </div>
            )}

            <div>
              <InteractiveProvincialPlateInput
                provinceCode={selectedProvince.code}
                value={plateNumber}
                onChange={(val) => {
                  setPlateNumber(val);
                  setPlate(getCombinedPlate(val, selectedProvince.code));
                }}
                placeholder={selectedProvince.plateExample}
                autoFocus
                dark={false}
              />

              {user?.defaultPlate && plateNumber === user.defaultPlate && (
                <div className="mt-1.5 flex items-center justify-between px-1 text-[10px]">
                  <span className="text-emerald-700 font-semibold flex items-center gap-1">
                    <span>✓ Pre-filled from Settings default plate</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveTab('settings')}
                    className="font-semibold underline cursor-pointer text-gray-700 hover:text-gray-950"
                  >
                    Settings
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="mt-4 p-3.5 rounded-2xl border bg-gray-100 border-gray-200/80 flex items-start gap-3">
            <Shield className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <div className="text-xs leading-relaxed text-gray-600">
              <strong className="block font-semibold mb-0.5 text-gray-950">
                Anonymous to the recipient
              </strong>
              Your account identity is strictly protected. The vehicle owner will only receive the neutral observation.
            </div>
          </div>

          <div className="mt-5">
            <button
              type="button"
              onClick={() => {
                const combined = getCombinedPlate(plateNumber, selectedProvince.code);
                if (plateNumber.trim().length >= 2) {
                  setPlate(combined);
                  setError(null);
                  setStep(2);
                } else {
                  setError('Please enter a valid registration number');
                }
              }}
              disabled={plateNumber.trim().length < 2}
              className={`w-full h-[50px] px-5 font-semibold text-sm rounded-full transition-all flex items-center justify-center gap-2 cursor-pointer ${
                plateNumber.trim().length >= 2
                  ? isSos
                    ? 'bg-red-600 hover:bg-red-700 text-white active:scale-[0.985]'
                    : 'bg-gray-950 hover:bg-black text-white active:scale-[0.985]'
                  : 'bg-gray-200 text-gray-400 cursor-not-allowed'
              }`}
            >
              <span>{isSos ? 'Continue to select emergency' : 'Continue to select issue'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 2: CATEGORY & ISSUE SELECTION */}
      {step === 2 && (
        <div>
          <div className="flex items-center gap-3 mb-3 p-2.5 border rounded-2xl bg-gray-50 border-gray-200/90">
            <div className="w-24 shrink-0">
              {plate.trim().length >= 2 ? (
                <ProvincialPlate provinceCode={selectedProvinceCode || 'WC'} plateText={plate} />
              ) : (
                <div className="h-8 rounded-md border border-dashed border-gray-300" />
              )}
            </div>
            <span className="text-xs font-medium text-gray-600">Selected vehicle</span>
          </div>

          {/* Top Squircle Badge */}
          <div className="pro-squircle mb-3.5">
            {currentCatStyle.icon}
          </div>

          <h2 className="text-xl font-bold font-display tracking-tight text-gray-950">
            {isSos ? 'What emergency occurred?' : 'What did you observe?'}
          </h2>
          <p className="text-xs mt-0.5 text-gray-500">
            {isSos ? 'Select the urgent incident type below.' : 'Choose the category and specific issue.'}
          </p>

          {/* 4 Category Grid or Selected Category Banner */}
          {reportCategoryPreset ? (
            <div className={`mt-4 p-3.5 border rounded-2xl flex items-center justify-between gap-2 ${getCategoryStyle(selectedCategory).badgeBg}`}>
              <div className="flex items-center gap-3 min-w-0">
                <div className={`p-2 rounded-xl shrink-0 ${getCategoryStyle(selectedCategory).iconBg}`}>
                  {getCategoryStyle(selectedCategory).icon}
                </div>
                <div className="min-w-0">
                  <span className="text-xs font-semibold block leading-tight text-gray-950">
                    {getCategoryStyle(selectedCategory).title}
                  </span>
                  <span className="text-[11px] mt-0.5 block leading-snug text-gray-600">
                    {getCategoryStyle(selectedCategory).subtitle}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReportCategoryPreset(null)}
                className="text-[11px] font-semibold border px-3 py-1.5 rounded-full transition-all cursor-pointer text-gray-800 bg-white hover:bg-gray-100 border-gray-200 shrink-0"
              >
                All categories
              </button>
            </div>
          ) : (
            <div className="mt-4 p-1.5 rounded-2xl border grid grid-cols-2 gap-1.5 bg-gray-100 border-gray-200/80">
              {CATEGORIES.map((cat) => {
                const isSelected = selectedCategory === cat.id;
                const catStyle = getCategoryStyle(cat.id);
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      setSelectedCategory(cat.id);
                      setSelectedIssueCode('');
                    }}
                    className={`py-2.5 px-2.5 text-xs font-semibold rounded-xl transition-all text-center leading-tight flex items-center justify-center gap-1.5 cursor-pointer ${
                      isSelected
                        ? 'bg-gray-950 text-white shadow-xs'
                        : 'text-gray-600 hover:text-gray-950 hover:bg-white/70 bg-transparent'
                    }`}
                  >
                    <span className={`w-2 h-2 rounded-full shrink-0 ${isSelected ? catStyle.iconBg : 'bg-gray-400'}`} />
                    <span className="truncate">{cat.title}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Issues List */}
          <div className="mt-4 space-y-2 max-h-[46vh] overflow-y-auto pr-1">
            {currentCategoryData.issues.map((issue) => {
              const isChecked = selectedIssueCode === issue.code;
              return (
                <label
                  key={issue.code}
                  className={`p-3.5 rounded-2xl border text-left cursor-pointer transition-all flex items-start gap-3 ${
                    isChecked
                      ? isSos
                        ? 'border-red-500 bg-red-50 ring-1 ring-red-400'
                        : 'border-gray-950 bg-gray-100 ring-1 ring-gray-950/20'
                      : 'border-gray-200 bg-gray-50 hover:bg-gray-100/80'
                  }`}
                >
                  <input
                    type="radio"
                    name="issue"
                    checked={isChecked}
                    onChange={() => setSelectedIssueCode(issue.code)}
                    className={`mt-1 ${isSos ? 'accent-red-600' : 'accent-gray-950'}`}
                  />
                  <div>
                    <span className="text-xs font-semibold block text-gray-950">
                      {issue.title}
                    </span>
                    <span className="text-[11px] leading-snug block mt-0.5 text-gray-500">
                      {issue.description}
                    </span>
                  </div>
                </label>
              );
            })}
          </div>

          {/* If "Other" chosen */}
          {isOther && (
            <div className="mt-3">
              <label className="block text-[11px] font-semibold text-gray-600 mb-1.5">
                {isSos ? 'Describe the emergency' : 'Describe the specific issue'}
              </label>
              <input
                type="text"
                value={customOtherText}
                onChange={(e) => setCustomOtherText(e.target.value)}
                placeholder={isSos ? 'e.g. Multi-vehicle pileup blocking N1...' : 'e.g. Passenger wing mirror folded in...'}
                maxLength={80}
                className="w-full px-3.5 py-3 text-sm bg-gray-100 border border-gray-200/90 rounded-2xl text-gray-950 placeholder:text-gray-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-gray-950/15 transition-all"
              />
            </div>
          )}

          <div className="mt-5">
            <button
              type="button"
              onClick={() => {
                if (selectedIssueCode) {
                  setError(null);
                  setStep(3);
                } else {
                  setError('Please select an issue to continue');
                }
              }}
              disabled={!selectedIssueCode}
              className={`w-full h-[50px] px-5 font-semibold text-sm rounded-full transition-all flex items-center justify-center gap-2 cursor-pointer ${
                selectedIssueCode
                  ? isSos
                    ? 'bg-red-600 hover:bg-red-700 text-white active:scale-[0.985]'
                    : 'bg-gray-950 hover:bg-black text-white active:scale-[0.985]'
                  : 'bg-gray-200 text-gray-400 cursor-not-allowed'
              }`}
            >
              <span>{isSos ? 'Next: Emergency Scene Details' : 'Next: Optional Details'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 3: OPTIONAL NOTE & PHOTO */}
      {step === 3 && (
        <div>
          <div className="rounded-2xl p-3 border mb-4 bg-gray-50 border-gray-200/90">
            <div className="flex items-center justify-between gap-3 text-xs">
              <div className="w-24 shrink-0">
                {plate.trim().length >= 2 ? (
                  <ProvincialPlate provinceCode={selectedProvinceCode || 'WC'} plateText={plate} />
                ) : (
                  <div className="h-8 rounded-md border border-dashed border-gray-300" />
                )}
              </div>
              <span className="font-semibold truncate text-gray-950">
                {isOther ? customOtherText || 'Other issue' : currentIssue?.title}
              </span>
            </div>
          </div>

          <div className="pro-squircle mb-4">
            {isSos ? <Siren className="w-5 h-5 text-red-600 animate-pulse" /> : <Send className="w-5 h-5 text-gray-950" />}
          </div>

          <div className="space-y-4">
            {/* Incident area */}
            <div>
              <label className="block text-[11px] font-semibold text-gray-600 mb-1.5">
                {isSos ? 'Emergency location / area (Optional)' : 'Incident area (Optional)'}
              </label>
              <input
                type="text"
                value={incidentArea}
                onChange={(e) => setIncidentArea(e.target.value)}
                placeholder={isSos ? 'e.g. N1 Midrand or Pretoria CBD' : 'e.g. Pretoria CBD'}
                maxLength={80}
                className="w-full px-3.5 py-3 bg-gray-100 border border-gray-200/90 rounded-2xl text-sm text-gray-950 placeholder:text-gray-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-gray-950/15 transition-all"
              />
              <p className="text-[11px] mt-1.5 leading-snug text-gray-500">
                Area only. Street names, street numbers and landmarks are removed before the alert is sent.
              </p>
              {toIncidentArea(incidentArea) && (
                <p className="mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-[10px] font-semibold text-emerald-700">
                  <Lock className="w-3 h-3" />
                  Shared with the driver: {toIncidentArea(incidentArea)}
                </p>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-[11px] font-semibold text-gray-600">
                  {isSos ? 'Scene details for driver / responders (Optional)' : 'Note for the driver (Optional)'}
                </label>
                <button
                  type="button"
                  onClick={handleAiSuggestNote}
                  disabled={isGeneratingNote}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-900 border border-gray-200 text-[11px] font-semibold cursor-pointer transition-all active:scale-95 disabled:opacity-50"
                  title="Generate a polite, clear observation note with Gemini"
                >
                  {isGeneratingNote ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Sparkles className="w-3 h-3 text-rose-600" />
                  )}
                  <span>{isGeneratingNote ? 'Drafting...' : 'AI Polish Note'}</span>
                </button>
              </div>
              <textarea
                rows={3}
                value={customNote}
                onChange={(e) => setCustomNote(e.target.value)}
                placeholder={isSos ? 'e.g. Left lane blocked, hazard lights on, ambulance requested...' : 'e.g. Noticed while waiting at the traffic light on Main Road...'}
                maxLength={400}
                className="w-full px-3.5 py-3 bg-gray-100 border border-gray-200/90 rounded-2xl text-sm text-gray-950 placeholder:text-gray-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-gray-950/15 transition-all"
              />
              <div className="text-right text-[10px] mt-1 text-gray-400">
                {customNote.length}/400
              </div>
            </div>

            {aiNotice && (
              <div className="p-3 rounded-2xl bg-gray-50 border border-gray-200 text-gray-800 text-xs flex items-center justify-between gap-2 animate-in fade-in">
                <div className="flex items-center gap-2 min-w-0">
                  <Sparkles className="w-3.5 h-3.5 shrink-0 text-rose-600" />
                  <span>{aiNotice}</span>
                </div>
                {(!user || isDemoAccount) && (
                  <button
                    type="button"
                    onClick={() => openAuthPrompt('Please log in or create an account first to use AI note suggestions.')}
                    className="shrink-0 px-3 py-1 rounded-full bg-gray-950 text-white text-[10px] font-semibold cursor-pointer"
                  >
                    Log In
                  </button>
                )}
              </div>
            )}

            {/* Mandatory Neutral Language Reminder */}
            <div className={`p-3.5 border rounded-2xl text-xs leading-relaxed ${isSos ? 'bg-red-50 border-red-200 text-red-900' : 'bg-gray-50 border-gray-200/90 text-gray-600'}`}>
              <span className="font-semibold block mb-0.5 text-gray-950">How this appears to the driver:</span>
              &ldquo;A road user reported {isSos ? 'an emergency alert' : 'a possible observation'}: <strong className="text-gray-950">{currentIssue?.title}</strong>. Please check when safe.&rdquo;
            </div>

            {isSos && (
              <div className="p-3.5 rounded-2xl bg-gray-50 border border-gray-200/90 text-xs space-y-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 block">
                  Accident Alert Recipients
                </span>
                <div className="space-y-1.5 text-gray-700">
                  <div className="flex items-center gap-2">
                    <Car className="w-3.5 h-3.5 text-gray-800 shrink-0" />
                    <span>
                      <strong className="text-gray-950">Vehicle Owner:</strong> Registered owner, drivers &amp; vehicle contacts
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Users className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span className="truncate">
                        <strong className="text-gray-950">My Contacts:</strong>{' '}
                        {emergencyContacts.length > 0
                          ? `${emergencyContacts.length} saved contact(s)`
                          : '0 saved (add in Profile)'}
                      </span>
                    </div>
                    {emergencyContacts.length === 0 && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('profile')}
                        className="text-[10px] font-semibold text-[#941329] underline shrink-0 cursor-pointer"
                      >
                        Add
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <Siren className="w-3.5 h-3.5 text-red-600 shrink-0" />
                    <span>
                      <strong className="text-gray-950">Emergency Services:</strong> 112 / 10111 / 10177 dispatch log
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="mt-5">
            <button
              type="button"
              onClick={handleSubmit}
              disabled={isSubmitting}
              className={`w-full h-[50px] px-5 font-semibold text-sm rounded-full transition-all active:scale-[0.985] flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer text-white ${
                isSos ? 'bg-red-600 hover:bg-red-700' : 'bg-gray-950 hover:bg-black'
              }`}
            >
              {isSubmitting ? (
                'Sending safely...'
              ) : (
                <>
                  {isSos ? <Siren className="w-4 h-4" /> : <Send className="w-4 h-4" />}
                  <span>{isSos ? 'Send Emergency SOS Alert' : 'Send Anonymous Alert'}</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* STEP 4: RECORDED CONFIRMATION */}
      {step === 4 && submissionResult && (
        <div className="text-center pt-2 animate-in fade-in duration-300">
          <div className="w-14 h-14 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center mx-auto mb-3">
            <CheckCircle2 className="w-8 h-8 stroke-[2.2]" />
          </div>

          <h2 className="text-xl font-bold font-display tracking-tight text-gray-950">
            {isSos ? 'Emergency Alert Recorded' : 'Observation Recorded'}
          </h2>

          {plate.trim().length >= 2 && (
            <div className="my-4 max-w-[260px] mx-auto">
              <ProvincialPlate provinceCode={selectedProvinceCode || 'WC'} plateText={plate} />
            </div>
          )}

          {/* Delivery status verification */}
          <div className="mt-2 p-4 border rounded-2xl text-left text-xs leading-relaxed space-y-2.5 bg-gray-50 border-gray-200/90">
            <div className="flex items-center gap-2 font-semibold text-gray-950">
              <Clock className="w-4 h-4 text-emerald-600" />
              <span>{submissionResult.accidentDispatch ? 'Accident Dispatch Verification' : 'Delivery Status Verification:'}</span>
            </div>

            {submissionResult.accidentDispatch ? (
              <div className="space-y-2">
                <div className="p-2.5 rounded-xl bg-white border border-gray-200/80 flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold text-gray-950 block">1. Vehicle Owner</span>
                    <span className="text-gray-600">{submissionResult.accidentDispatch.owner.label}</span>
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-white border border-gray-200/80 flex items-start gap-2">
                  <CheckCircle2
                    className={`w-4 h-4 shrink-0 mt-0.5 ${
                      submissionResult.accidentDispatch.myContacts.count > 0
                        ? 'text-emerald-600'
                        : 'text-amber-500'
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <span className="font-semibold text-gray-950 block">2. My Contacts</span>
                    <span className="text-gray-600 block">
                      {submissionResult.accidentDispatch.myContacts.label}
                    </span>
                    {submissionResult.accidentDispatch.myContacts.contacts.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        {submissionResult.accidentDispatch.myContacts.contacts.map((c) => (
                          <span
                            key={c.id}
                            className="px-2 py-0.5 rounded-full bg-gray-100 border border-gray-200 text-[10px] font-semibold text-gray-800"
                          >
                            {c.name} ({c.relationship})
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2">
                  <Siren className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold text-red-950 block">3. Emergency Services</span>
                    <span className="text-red-800">{submissionResult.accidentDispatch.emergency.label}</span>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <a
                    href="tel:112"
                    className="flex-1 min-h-[44px] px-3 rounded-full bg-red-600 hover:bg-red-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    <span>Call 112</span>
                  </a>
                  {(() => {
                    const phoneTargets = submissionResult.accidentDispatch.myContacts.contacts
                      .map((c) => c.phone.replace(/[^\d+]/g, ''))
                      .filter((p) => p.length >= 5);
                    if (phoneTargets.length === 0) return null;
                    const smsBody = encodeURIComponent(
                      `Driver Ping Accident Alert: Vehicle ${plate}${
                        toIncidentArea(incidentArea) ? ` near ${toIncidentArea(incidentArea)}` : ''
                      }. Emergency services (112) notified.`
                    );
                    return (
                      <a
                        href={`sms:${phoneTargets.join(',')}?body=${smsBody}`}
                        className="flex-1 min-h-[44px] px-3 rounded-full bg-gray-950 hover:bg-black text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Users className="w-3.5 h-3.5" />
                        <span>SMS Contacts</span>
                      </a>
                    );
                  })()}
                </div>
              </div>
            ) : (
              <p className="text-gray-600">
                {submissionResult.statusMessage}
              </p>
            )}
          </div>

          <div className="mt-6 space-y-2.5">
            <button
              type="button"
              onClick={() => setActiveTab('home')}
              className="w-full h-[50px] font-semibold text-sm rounded-full transition-all cursor-pointer bg-gray-950 hover:bg-black text-white active:scale-[0.985]"
            >
              Return to Home
            </button>
            <button
              type="button"
              onClick={handleStartFresh}
              className="w-full h-[50px] border font-semibold text-sm rounded-full transition-all cursor-pointer bg-gray-100 hover:bg-gray-200 border-gray-200 text-gray-900 active:scale-[0.985]"
            >
              Report Another Vehicle
            </button>
          </div>
        </div>
      )}

      </div>
    </div>
  );
}
