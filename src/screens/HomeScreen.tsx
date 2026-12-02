import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '../context/AppContext.js';
import { ReportCategory, AccidentDispatchSummary } from '../types/index.js';
import {
  AlertTriangle,
  Car,
  CheckCircle2,
  X,
  Siren,
  Phone,
  AlertCircle,
  HelpCircle,
  MapPin,
  SlidersHorizontal,
  LocateFixed,
  Volume2,
  VolumeX,
  PhoneOff,
  Send,
  Check,
  LifeBuoy,
  Mail,
  ThumbsUp,
  ArrowLeft,
  ArrowRight,
  Shield,
  Users,
} from 'lucide-react';
import {
  InteractiveProvincialPlateInput,
  formatFullProvincialPlate,
  stripProvinceCodeFromInput,
  getProvincePlateChipClasses,
} from '../components/ProvincialPlate.js';
import { LiveRouteMap, MapHazardPin } from '../components/LiveRouteMap.js';
import { CommunityFilterModal } from '../components/CommunityFilterModal.js';
import {
  CommunityHazardCard,
  CommunityPhotoLightbox,
} from '../components/CommunityHazardCard.js';
import {
  getDistanceKm,
  getProvinceCityOptions as getProvinceCityOptionsForHazards,
  matchesCommunityCity,
  matchesCommunityProvince,
  normalizeDetectedCity,
  resolveSAProvinceCode,
} from '../utils/communityFilterHelpers.js';
import { SA_PROVINCES } from '../constants/provinces.js';
import { getClientVoterId } from '../utils/hazardVotes.js';
import {
  applyDemoOverlayToHazards,
  removeDemoSessionHazard,
} from '../utils/demoSessionOverlay.js';
import {
  CommunityDraft,
  takePendingCommunityDraft,
} from '../utils/reportDrafts.js';

const COMMUNITY_AUTO_LOCATION_KEY = 'driver_ping_community_auto_location';

export function HomeScreen() {
  const {
    user,
    authToken,
    isDemoAccount,
    setActiveTab,
    homeNavigationTick,
    setReportCategoryPreset,
    submitReport,
    setIsAuthModalOpen,
    openAuthPrompt,
    emergencyContacts,
    theme,
  } = useApp();

  const isDark = theme === 'dark';

  // Emergency In-Call State
  const [isInEmergencyCall, setIsInEmergencyCall] = useState(false);
  const [callSeconds, setCallSeconds] = useState(0);
  const [isLoudspeakerOn, setIsLoudspeakerOn] = useState(true);
  const [callPlateNumber, setCallPlateNumber] = useState('');
  const [callProvinceCode, setCallProvinceCode] = useState('GP');
  const [callIncidentType, setCallIncidentType] = useState<'crash' | 'hit_and_run' | 'injury' | 'overturned'>('crash');
  const [callNote, setCallNote] = useState('');
  const [isDispatchingCallReport, setIsDispatchingCallReport] = useState(false);
  const [callReportSuccess, setCallReportSuccess] = useState(false);
  const [callReportFeedback, setCallReportFeedback] = useState<string | null>(null);
  const [callDispatchSummary, setCallDispatchSummary] = useState<AccidentDispatchSummary | null>(null);

  // Community Hub State (live public map alerts: traffic, accidents, potholes)
  const [communityHazards, setCommunityHazards] = useState<MapHazardPin[]>([]);
  const [isLoadingCommunity, setIsLoadingCommunity] = useState(true);
  const [communityFilter, setCommunityFilter] = useState<'all' | 'traffic' | 'accident' | 'pothole' | 'alert'>('all');
  const [communityProvince, setCommunityProvince] = useState<string>('ALL');
  const [communityCity, setCommunityCity] = useState<string>('ALL');
  const [showCommunityFilterModal, setShowCommunityFilterModal] = useState(false);
  const [draftProvince, setDraftProvince] = useState<string>('ALL');
  const [draftCity, setDraftCity] = useState<string>('ALL');
  const [draftCustomCity, setDraftCustomCity] = useState<string>('');
  const [isDetectingLocation, setIsDetectingLocation] = useState(false);
  const [autoAdjustLocation, setAutoAdjustLocation] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return localStorage.getItem(COMMUNITY_AUTO_LOCATION_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [locationDetectStatus, setLocationDetectStatus] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const lastGeocodedCoordsRef = useRef<{ lat: number; lon: number } | null>(null);
  const communityHazardsRef = useRef<MapHazardPin[]>([]);
  communityHazardsRef.current = communityHazards;
  const [focusedMapHazard, setFocusedMapHazard] = useState<MapHazardPin | null>(null);
  const [confirmDeleteHazardId, setConfirmDeleteHazardId] = useState<string | null>(null);
  const [deletingHazardId, setDeletingHazardId] = useState<string | null>(null);
  const [communityDeleteError, setCommunityDeleteError] = useState<string | null>(null);

  // Community Hub Photo Lightbox State
  const [expandedCommunityPhoto, setExpandedCommunityPhoto] = useState<{
    url: string;
    title: string;
  } | null>(null);

  const [showEmergencyModal, setShowEmergencyModal] = useState(false);
  const [showSupportModal, setShowSupportModal] = useState(false);
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [showMapModal, setShowMapModal] = useState(false);
  const [pendingCommunityDraft, setPendingCommunityDraft] = useState<CommunityDraft | null>(null);
  const [mapProvinceFilter, setMapProvinceFilter] = useState<string>('ALL');
  const [pressedQuadrant, setPressedQuadrant] = useState<'vehicle' | 'driver' | 'road' | 'sos' | null>(null);
  const [hoveredCategory, setHoveredCategory] = useState<'vehicle' | 'driver' | 'road' | 'sos' | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<'vehicle' | 'driver' | 'road' | 'sos' | null>(null);
  const [isReportOpen, setIsReportOpen] = useState(false);
  const [isHoldingReport, setIsHoldingReport] = useState(false);
  const [isPoliceStrobe, setIsPoliceStrobe] = useState(false);
  const [strobeCountdown, setStrobeCountdown] = useState(4);
  const [strobeRect, setStrobeRect] = useState<{
    top: number;
    left: number;
    width: number;
    height: number;
  } | null>(null);
  const quadrantTimerRef = useRef<NodeJS.Timeout | null>(null);
  const holdTimerRef = useRef<NodeJS.Timeout | null>(null);
  const policeTimerRef = useRef<NodeJS.Timeout | null>(null);
  const policeIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const holdTriggeredRef = useRef(false);
  const wasHoldAttemptRef = useRef(false);
  const pressStartRef = useRef<number | null>(null);
  const reportBtnRef = useRef<HTMLButtonElement | null>(null);

  const activeCategory = pressedQuadrant || hoveredCategory || selectedCategory;

  const getPillLabel = () => {
    switch (activeCategory) {
      case 'vehicle':
        return 'Vehicle Conditions';
      case 'driver':
        return 'Driver Behavior';
      case 'road':
        return 'Road Violation';
      case 'sos':
        return 'Emergency SOS';
      default:
        return '';
    }
  };

  useEffect(() => {
    return () => {
      if (quadrantTimerRef.current) {
        clearTimeout(quadrantTimerRef.current);
      }
      if (holdTimerRef.current) {
        clearTimeout(holdTimerRef.current);
      }
      if (policeTimerRef.current) {
        clearTimeout(policeTimerRef.current);
      }
      if (policeIntervalRef.current) {
        clearInterval(policeIntervalRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isPoliceStrobe) return;
    const syncRect = () => {
      const rect = reportBtnRef.current?.getBoundingClientRect();
      if (rect && rect.width > 0 && rect.height > 0) {
        setStrobeRect({
          top: rect.top,
          left: rect.left,
          width: rect.width,
          height: rect.height,
        });
      }
    };
    syncRect();
    window.addEventListener('resize', syncRect);
    window.addEventListener('scroll', syncRect, true);
    return () => {
      window.removeEventListener('resize', syncRect);
      window.removeEventListener('scroll', syncRect, true);
    };
  }, [isPoliceStrobe]);

  useEffect(() => {
    if (!isPoliceStrobe) return;
    const handleUnhold = () => {
      cancelPoliceStrobe();
    };
    window.addEventListener('pointerup', handleUnhold);
    window.addEventListener('pointercancel', handleUnhold);
    window.addEventListener('blur', handleUnhold);
    return () => {
      window.removeEventListener('pointerup', handleUnhold);
      window.removeEventListener('pointercancel', handleUnhold);
      window.removeEventListener('blur', handleUnhold);
    };
  }, [isPoliceStrobe]);

  // Emergency in-call timer
  useEffect(() => {
    let timer: NodeJS.Timeout | null = null;
    if (isInEmergencyCall) {
      timer = setInterval(() => {
        setCallSeconds((s) => s + 1);
      }, 1000);
    } else {
      setCallSeconds(0);
    }
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [isInEmergencyCall]);

  const playSpeakerChime = () => {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(650, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(1200, ctx.currentTime + 0.16);
      gain.gain.setValueAtTime(0.35, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.22);
    } catch {
      // AudioContext unavailable
    }
  };

  const handleStartEmergencyCall = () => {
    // 1. Immediately trigger the phone call to 112 (South Africa national emergency)
    try {
      window.location.href = 'tel:112';
    } catch (e) {
      console.warn('Call intent notice:', e);
    }

    // 2. Audible speakerphone confirmation chime
    playSpeakerChime();

    // 3. Immediately activate in-call console with loudspeaker enabled
    setIsInEmergencyCall(true);
    setIsLoudspeakerOn(true);
    setCallReportSuccess(false);
    setCallReportFeedback(null);
    setCallDispatchSummary(null);
  };

  const handleEndEmergencyCall = () => {
    setIsInEmergencyCall(false);
    setCallReportSuccess(false);
    setCallReportFeedback(null);
    setCallDispatchSummary(null);
    setShowEmergencyModal(false);
  };

  const handleDispatchInCallReport = async () => {
    if (!callPlateNumber.trim()) {
      setCallReportFeedback('Please enter the registration plate number of the vehicle');
      return;
    }
    if (!user || isDemoAccount) {
      setCallReportFeedback('Please log in first to send this emergency report.');
      openAuthPrompt('Please log in or create an account first to dispatch an emergency report.');
      return;
    }

    setIsDispatchingCallReport(true);
    setCallReportFeedback(null);
    setCallDispatchSummary(null);

    const fullPlate = formatFullProvincialPlate(callPlateNumber.trim(), callProvinceCode);
    const incidentDescriptions: Record<string, string> = {
      crash: 'Accident Crash / Collision',
      hit_and_run: 'Hit and Run Crash',
      injury: 'Severe Accident with Medical Injury',
      overturned: 'Vehicle Overturned / Road Obstructed',
    };
    const title = incidentDescriptions[callIncidentType] || 'Road Accident / Collision';

    const res = await submitReport({
      plate: fullPlate,
      category: 'emergency',
      issueCode: 'sos_crash_collision',
      issueTitle: `[112 EMERGENCY CALL] ${title}`,
      customNote: callNote.trim()
        ? `Live 112 In-Call Note (Hands-Free Loudspeaker): ${callNote.trim()}`
        : 'Reported live during 112 emergency call on loudspeaker hands-free mode',
      idempotencyKey: `emergency_call_${Date.now()}_${Math.random()}`,
    });

    setIsDispatchingCallReport(false);
    if (res.success) {
      setCallReportSuccess(true);
      setCallDispatchSummary(res.accidentDispatch || null);
      setCallReportFeedback(`✓ Plate ${fullPlate} dispatched to Owner, My Contacts & Emergency Services!`);
    } else {
      setCallReportFeedback(res.error || 'Failed to dispatch alert. Call remains active.');
    }
  };

  const handleStartReport = (category?: ReportCategory) => {
    if (category) {
      setReportCategoryPreset(category);
    } else {
      setReportCategoryPreset(null);
    }
    setActiveTab('report');
  };

  const cancelPoliceStrobe = () => {
    if (policeIntervalRef.current) {
      clearInterval(policeIntervalRef.current);
      policeIntervalRef.current = null;
    }
    if (policeTimerRef.current) {
      clearTimeout(policeTimerRef.current);
      policeTimerRef.current = null;
    }
    pressStartRef.current = null;
    wasHoldAttemptRef.current = true;
    holdTriggeredRef.current = true;
    setIsPoliceStrobe(false);
    setIsReportOpen(false);
    setStrobeCountdown(4);
    setStrobeRect(null);
    reportBtnRef.current?.blur();
    setTimeout(() => {
      holdTriggeredRef.current = false;
      wasHoldAttemptRef.current = false;
    }, 150);
  };

  const handleReportPointerDown = () => {
    if (isPoliceStrobe) return;
    pressStartRef.current = Date.now();
    holdTriggeredRef.current = false;
    wasHoldAttemptRef.current = false;
    setIsHoldingReport(true);
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
    }
    holdTimerRef.current = setTimeout(() => {
      holdTimerRef.current = null;
      holdTriggeredRef.current = true;
      wasHoldAttemptRef.current = true;
      const rect = reportBtnRef.current?.getBoundingClientRect();
      if (rect && rect.width > 0 && rect.height > 0) {
        setStrobeRect({
          top: rect.top,
          left: rect.left,
          width: rect.width,
          height: rect.height,
        });
      }
      setIsHoldingReport(false);
      setIsReportOpen(false);
      setStrobeCountdown(4);
      setIsPoliceStrobe(true);

      if (policeIntervalRef.current) {
        clearInterval(policeIntervalRef.current);
      }
      if (policeTimerRef.current) {
        clearTimeout(policeTimerRef.current);
        policeTimerRef.current = null;
      }

      let remaining = 4;
      policeIntervalRef.current = setInterval(() => {
        remaining -= 1;
        if (remaining <= 0) {
          if (policeIntervalRef.current) {
            clearInterval(policeIntervalRef.current);
            policeIntervalRef.current = null;
          }
          pressStartRef.current = null;
          setStrobeCountdown(0);
          setIsPoliceStrobe(false);
          setIsReportOpen(false);
          setStrobeRect(null);
          reportBtnRef.current?.blur();
          setTimeout(() => {
            holdTriggeredRef.current = false;
            wasHoldAttemptRef.current = false;
          }, 150);
          setShowEmergencyModal(true);
          handleStartEmergencyCall();
        } else {
          setStrobeCountdown(remaining);
        }
      }, 1000);
    }, 2000);
  };

  const cancelReportHold = (shouldBlur = false) => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    const elapsed = pressStartRef.current !== null ? Date.now() - pressStartRef.current : 0;
    pressStartRef.current = null;
    if (elapsed >= 250) {
      wasHoldAttemptRef.current = true;
    }
    setIsHoldingReport(false);
    if (shouldBlur || elapsed >= 250) {
      setIsReportOpen(false);
      reportBtnRef.current?.blur();
    }
  };

  const handleReportButtonClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    const elapsed = pressStartRef.current !== null ? Date.now() - pressStartRef.current : 0;
    pressStartRef.current = null;

    if (holdTriggeredRef.current || wasHoldAttemptRef.current || elapsed >= 250) {
      holdTriggeredRef.current = false;
      wasHoldAttemptRef.current = false;
      setIsReportOpen(false);
      e.currentTarget.blur();
      return;
    }
    if (isPoliceStrobe) {
      e.currentTarget.blur();
      return;
    }
    if (isReportOpen) {
      setIsReportOpen(false);
      return;
    }
    setIsReportOpen(true);
  };

  const handleQuadrantClick = (target: 'vehicle' | 'driver' | 'road' | 'sos') => {
    setSelectedCategory(target);
    if (pressedQuadrant) return;
    setPressedQuadrant(target);
    if (quadrantTimerRef.current) {
      clearTimeout(quadrantTimerRef.current);
    }
    quadrantTimerRef.current = setTimeout(() => {
      setPressedQuadrant(null);
      setIsReportOpen(false);
      if (target === 'vehicle') {
        handleStartReport('vehicle_condition');
      } else if (target === 'driver') {
        handleStartReport('driver_behaviour');
      } else if (target === 'road') {
        handleStartReport('road_violation');
      } else if (target === 'sos') {
        handleStartReport('emergency');
      }
    }, 500);
  };

  const fetchCommunityHazards = async () => {
    try {
      const voterId = encodeURIComponent(getClientVoterId());
      const headers: Record<string, string> = {};
      if (authToken) {
        headers['Authorization'] = `Bearer ${authToken}`;
      }
      const res = await fetch(`/api/map/hazards?province=ALL&kind=all&voterId=${voterId}`, {
        headers,
      });
      if (res.ok) {
        const data = await res.json();
        const rows: MapHazardPin[] = Array.isArray(data?.hazards) ? data.hazards : [];
        if (isDemoAccount) {
          const overlaid = applyDemoOverlayToHazards(
            rows,
            data?.userVotes && typeof data.userVotes === 'object' ? data.userVotes : {}
          );
          setCommunityHazards(overlaid.hazards);
        } else {
          setCommunityHazards(rows);
        }
      }
    } catch {
      // Ignore transient network errors
    } finally {
      setIsLoadingCommunity(false);
    }
  };

  useEffect(() => {
    setConfirmDeleteHazardId(null);
    setCommunityDeleteError(null);
    void fetchCommunityHazards();
  }, [user?.id, authToken]);

  useEffect(() => {
    const checkCommunityDraft = () => {
      const pending = takePendingCommunityDraft();
      if (pending) {
        setFocusedMapHazard(null);
        setPendingCommunityDraft(pending);
        setShowMapModal(true);
      }
    };
    const handleOpenCommunityMap = () => {
      setFocusedMapHazard(null);
      setPendingCommunityDraft(null);
      setShowMapModal(true);
    };
    checkCommunityDraft();
    window.addEventListener('driver-ping-resume-community-draft', checkCommunityDraft);
    window.addEventListener('driver-ping-open-community-map', handleOpenCommunityMap);
    return () => {
      window.removeEventListener('driver-ping-resume-community-draft', checkCommunityDraft);
      window.removeEventListener('driver-ping-open-community-map', handleOpenCommunityMap);
    };
  }, []);

  // Every time the user presses the Home button (or Driver Ping header logo),
  // exit the Map view and any open Home modals so they always land on Home.
  useEffect(() => {
    if (homeNavigationTick === 0) return;
    if (showMapModal) {
      setShowMapModal(false);
      setFocusedMapHazard(null);
      setPendingCommunityDraft(null);
      void fetchCommunityHazards();
    }
    setShowCommunityFilterModal(false);
    setExpandedCommunityPhoto(null);
    if (!isInEmergencyCall) {
      setShowEmergencyModal(false);
    }
    setShowSupportModal(false);
    setShowGuideModal(false);
    setIsReportOpen(false);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [homeNavigationTick]);

  const handleDeleteCommunityHazard = async (e: React.MouseEvent, hazardId: string) => {
    e.stopPropagation();
    if (!authToken) {
      setCommunityDeleteError('Please sign in as the main reporter to delete this report.');
      return;
    }
    setDeletingHazardId(hazardId);
    setCommunityDeleteError(null);
    try {
      const res = await fetch(`/api/map/hazards/${encodeURIComponent(hazardId)}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${authToken}`,
        },
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setCommunityDeleteError(
          data?.error || 'Only the main reporter is allowed to delete this report.'
        );
        return;
      }
      if (isDemoAccount || data?.isDemo) {
        removeDemoSessionHazard(hazardId);
      }
      setCommunityHazards((prev) => prev.filter((h) => h.id !== hazardId));
      setConfirmDeleteHazardId((prev) => (prev === hazardId ? null : prev));
      setFocusedMapHazard((prev) => (prev?.id === hazardId ? null : prev));
    } catch {
      setCommunityDeleteError('Could not delete report. Please try again.');
    } finally {
      setDeletingHazardId(null);
    }
  };

  const handleOpenCommunityHazardOnMap = (hazard: MapHazardPin) => {
    setFocusedMapHazard(hazard);
    setShowMapModal(true);
  };

  const openCommunityFilterModal = () => {
    setDraftProvince(communityProvince);
    const provCities = getProvinceCityOptions(communityProvince);
    if (communityCity !== 'ALL' && !provCities.includes(communityCity)) {
      setDraftCity('__other__');
      setDraftCustomCity(communityCity);
    } else {
      setDraftCity(communityCity);
      setDraftCustomCity('');
    }
    setLocationDetectStatus(null);
    setShowCommunityFilterModal(true);
  };

  const getProvinceCityOptions = (
    provinceCode: string,
    hazardsList: MapHazardPin[] = communityHazards
  ): string[] => getProvinceCityOptionsForHazards(provinceCode, hazardsList);

  const persistAutoLocationPreference = (enabled: boolean) => {
    setAutoAdjustLocation(enabled);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(COMMUNITY_AUTO_LOCATION_KEY, enabled ? 'true' : 'false');
      } catch {
        // Ignore storage errors
      }
    }
  };

  const applyCoordinatesToCommunityFilter = async (
    lat: number,
    lon: number,
    options: { applyImmediately?: boolean; fromAutoWatch?: boolean } = {}
  ): Promise<boolean> => {
    const { applyImmediately = true, fromAutoWatch = false } = options;
    try {
      const res = await fetch(`/api/map/reverse?lat=${lat}&lon=${lon}`);
      const data = res.ok ? await res.json() : null;
      const place = data?.place;

      const matchedProvCode = resolveSAProvinceCode(
        place?.provinceName,
        `${place?.label || ''} ${place?.shortLabel || ''}`
      );

      if (!matchedProvCode) {
        if (!fromAutoWatch) {
          setLocationDetectStatus({
            type: 'error',
            text: place?.shortLabel
              ? `Detected "${place.shortLabel}", which is outside South Africa's 9 provinces. Please select manually.`
              : 'Could not match your coordinates to a South African province. Please select manually.',
          });
        }
        return false;
      }

      lastGeocodedCoordsRef.current = { lat, lon };
      const cityOptions = getProvinceCityOptions(matchedProvCode, communityHazardsRef.current);
      const rawCity =
        place?.cityName ||
        (typeof place?.shortLabel === 'string' ? place.shortLabel.split(',')[0].trim() : '');

      setDraftProvince(matchedProvCode);

      let resolvedCity = 'ALL';
      if (rawCity) {
        const normalizedCity = normalizeDetectedCity(rawCity, matchedProvCode, cityOptions);
        resolvedCity = normalizedCity;
        if (cityOptions.includes(normalizedCity)) {
          setDraftCity(normalizedCity);
          setDraftCustomCity('');
        } else {
          setDraftCity('__other__');
          setDraftCustomCity(normalizedCity);
        }
      } else {
        setDraftCity('ALL');
        setDraftCustomCity('');
      }

      if (applyImmediately) {
        setCommunityProvince(matchedProvCode);
        setCommunityCity(resolvedCity);
      }

      const provName = SA_PROVINCES.find((p) => p.code === matchedProvCode)?.name || matchedProvCode;
      setLocationDetectStatus({
        type: 'success',
        text:
          resolvedCity !== 'ALL'
            ? `${applyImmediately ? 'Filtered to' : 'Detected'} ${resolvedCity}, ${provName} (${matchedProvCode}).`
            : `${applyImmediately ? 'Filtered to' : 'Detected'} ${provName} (${matchedProvCode}).`,
      });
      return true;
    } catch {
      if (!fromAutoWatch) {
        setLocationDetectStatus({
          type: 'error',
          text: 'Unable to look up your city from device GPS right now. Please select manually.',
        });
      }
      return false;
    }
  };

  // Continuous automatic location adjustment when user grants always-on location filtering
  useEffect(() => {
    if (!autoAdjustLocation) return;
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      persistAutoLocationPreference(false);
      return;
    }

    let cancelled = false;
    let watchId: number | null = null;

    const handleGeoSuccess = async (pos: GeolocationPosition) => {
      if (cancelled) return;
      const lat = pos.coords.latitude;
      const lon = pos.coords.longitude;
      const prev = lastGeocodedCoordsRef.current;
      if (prev && getDistanceKm(prev.lat, prev.lon, lat, lon) < 1.5) {
        return;
      }
      await applyCoordinatesToCommunityFilter(lat, lon, {
        applyImmediately: true,
        fromAutoWatch: true,
      });
    };

    const handleGeoError = (err: GeolocationPositionError) => {
      if (cancelled) return;
      if (err.code === 1) {
        persistAutoLocationPreference(false);
        setLocationDetectStatus({
          type: 'error',
          text: 'Device location access was denied. Enable location permission in your browser to use auto-adjust.',
        });
      }
    };

    // Trigger immediate location lookup, then keep watching for movement
    navigator.geolocation.getCurrentPosition(handleGeoSuccess, handleGeoError, {
      enableHighAccuracy: false,
      timeout: 8000,
      maximumAge: 60000,
    });

    watchId = navigator.geolocation.watchPosition(handleGeoSuccess, handleGeoError, {
      enableHighAccuracy: false,
      timeout: 12000,
      maximumAge: 60000,
    });

    return () => {
      cancelled = true;
      if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
      }
    };
  }, [autoAdjustLocation]);

  const handleDetectLocationForFilter = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLocationDetectStatus({
        type: 'error',
        text: 'Location services are not supported by this browser. Pick province and city below.',
      });
      return;
    }

    setIsDetectingLocation(true);
    setLocationDetectStatus(null);

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        await applyCoordinatesToCommunityFilter(pos.coords.latitude, pos.coords.longitude, {
          applyImmediately: true,
          fromAutoWatch: false,
        });
        setIsDetectingLocation(false);
      },
      (err) => {
        setIsDetectingLocation(false);
        const denied = err.code === 1;
        setLocationDetectStatus({
          type: 'error',
          text: denied
            ? 'Location access denied. Allow location permission in your browser or choose province & city below.'
            : 'Could not read your GPS position. Please pick province & city below.',
        });
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 }
    );
  };

  const handleToggleAutoAdjustLocation = () => {
    if (autoAdjustLocation) {
      persistAutoLocationPreference(false);
      setLocationDetectStatus(null);
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLocationDetectStatus({
        type: 'error',
        text: 'Location services are not supported by this browser.',
      });
      return;
    }

    setIsDetectingLocation(true);
    setLocationDetectStatus(null);
    lastGeocodedCoordsRef.current = null;

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const ok = await applyCoordinatesToCommunityFilter(pos.coords.latitude, pos.coords.longitude, {
          applyImmediately: true,
          fromAutoWatch: false,
        });
        setIsDetectingLocation(false);
        if (ok) {
          persistAutoLocationPreference(true);
        }
      },
      (err) => {
        setIsDetectingLocation(false);
        const denied = err.code === 1;
        setLocationDetectStatus({
          type: 'error',
          text: denied
            ? 'Location access denied. Allow device location permission to keep Community Hub synced automatically.'
            : 'Could not read your device location right now. Please try again.',
        });
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 }
    );
  };

  const handleApplyCommunityFilter = (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedCity =
      draftProvince === 'ALL'
        ? 'ALL'
        : draftCity === '__other__'
          ? draftCustomCity.trim() || 'ALL'
          : draftCity || 'ALL';
    if (resolvedCity !== communityCity || draftProvince !== communityProvince) {
      persistAutoLocationPreference(false);
    }
    setCommunityProvince(draftProvince);
    setCommunityCity(resolvedCity);
    setShowCommunityFilterModal(false);
  };

  const handleResetCommunityFilter = () => {
    persistAutoLocationPreference(false);
    lastGeocodedCoordsRef.current = null;
    setCommunityProvince('ALL');
    setCommunityCity('ALL');
    setDraftProvince('ALL');
    setDraftCity('ALL');
    setDraftCustomCity('');
    setLocationDetectStatus(null);
    setShowCommunityFilterModal(false);
  };

  // Format relative time helper
  const getRelativeTime = (isoString: string) => {
    const diff = Date.now() - new Date(isoString).getTime();
    const mins = Math.max(1, Math.floor(diff / 60000));
    if (mins < 2) return 'Just now';
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    return `${Math.floor(hours / 24)}d ago`;
  };

  return (
    <div className="pb-28 pt-3.5 px-3.5 max-w-[440px] mx-auto text-white">
      {/* 1. HERO BANNER CARD - Clean Architectural Crimson Surface with Subtle Geometric Accent */}
      <div className={`report-aurora-card rounded-2xl px-4 pt-4 pb-3.5 text-white relative overflow-hidden text-center ${isPoliceStrobe ? 'is-police-strobe' : ''}`}>
        {/* Subtle Hexagon Geometric Accent (Echoing Reference Hero Card) */}
        <svg
          className="pointer-events-none absolute -right-8 -top-6 w-48 h-48 opacity-[0.14]"
          viewBox="0 0 120 120"
          fill="none"
          aria-hidden="true"
        >
          <polygon
            points="60,6 108,33 108,87 60,114 12,87 12,33"
            stroke="white"
            strokeWidth="2.5"
          />
        </svg>

        {/* Top Header Row */}
        <div className="relative z-10 mb-1.5 px-1 text-center flex flex-col items-center justify-center">
          <span className="text-[11px] font-semibold tracking-wide text-rose-100/80 block leading-tight">
            License Plate Messaging
          </span>
          <h1 className="text-lg font-bold font-display text-white tracking-tight leading-tight mt-0.5">
            Smart Vehicle Pings
          </h1>

          {/* Active Category Readout (Clean unboxed indicator) */}
          {activeCategory && (
            <div className="mt-1.5 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/25 border border-white/20 text-[11px] font-semibold text-white">
              <span>{getPillLabel()}</span>
            </div>
          )}
        </div>

        {/* Center Circular REPORT Dial / 4-Quadrant Selector */}
        <div className="relative flex flex-col items-center justify-center z-10">
          <div
            className={`wrapper ${isReportOpen ? 'is-open' : ''} ${isHoldingReport ? 'is-holding' : ''} ${isPoliceStrobe ? 'is-police-strobe' : ''}`}
            tabIndex={-1}
          >
            <div className="stage">
              <div className="go-wrap">
                <button
                    ref={reportBtnRef}
                    className={`btn group focus:outline-none select-none touch-none ${isHoldingReport ? 'is-holding' : ''} ${isPoliceStrobe ? 'is-police-strobe' : ''}`}
                    onContextMenu={(e) => e.preventDefault()}
                    onPointerDown={handleReportPointerDown}
                    onPointerUp={() => {
                      cancelReportHold(holdTriggeredRef.current);
                      if (isPoliceStrobe) {
                        cancelPoliceStrobe();
                      }
                    }}
                    onPointerLeave={() => cancelReportHold(!isPoliceStrobe)}
                    onPointerCancel={() => {
                      cancelReportHold(true);
                      if (isPoliceStrobe) {
                        cancelPoliceStrobe();
                      }
                    }}
                    onClick={handleReportButtonClick}
                    onDoubleClick={() => {
                      if (!isPoliceStrobe && !holdTriggeredRef.current && !wasHoldAttemptRef.current) {
                        handleStartReport();
                      }
                    }}
                    aria-label="Report vehicle. Tap to open reporting options or press and hold 2 seconds for police light effect"
                    title="Tap to select issue, or press and hold 2s for police car light effect"
                  >
                    REPORT
                  </button>
              </div>

              <div className="main socials">
                <div className="up">
                  {/* Category 1: Vehicle condition */}
                  <button
                    className={`card1 group/c1 relative ${pressedQuadrant === 'vehicle' ? 'active-hover' : ''}`}
                    aria-label="Report Vehicle Condition"
                    title="Vehicle Condition: Lights, tyres, hazards"
                    onClick={() => handleQuadrantClick('vehicle')}
                    onMouseEnter={() => setHoveredCategory('vehicle')}
                    onMouseLeave={() => setHoveredCategory(null)}
                  >
                    <Car className="w-8 h-8 icon-quadrant-vehicle stroke-[2.2]" />
                  </button>

                  {/* Category 2: Driver behaviour */}
                  <button
                    className={`card2 group/c2 relative ${pressedQuadrant === 'driver' ? 'active-hover' : ''}`}
                    aria-label="Report Driver Behaviour"
                    title="Driver Behaviour: Tailgating, reckless driving, distraction"
                    onClick={() => handleQuadrantClick('driver')}
                    onMouseEnter={() => setHoveredCategory('driver')}
                    onMouseLeave={() => setHoveredCategory(null)}
                  >
                    <svg
                      className="w-8 h-8 icon-quadrant-driver"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <circle cx="12" cy="12" r="10" />
                      <circle cx="12" cy="12" r="3" />
                      <line x1="12" y1="2" x2="12" y2="9" />
                      <line x1="2" y1="12" x2="9" y2="12" />
                      <line x1="15" y1="12" x2="22" y2="12" />
                    </svg>
                  </button>
                </div>
                <div className="down">
                  {/* Category 3: Road violation */}
                  <button
                    className={`card3 group/c3 relative ${pressedQuadrant === 'road' ? 'active-hover' : ''}`}
                    aria-label="Report Road Violation"
                    title="Road Violation: Red robot, lane straddling, illegal overtaking"
                    onClick={() => handleQuadrantClick('road')}
                    onMouseEnter={() => setHoveredCategory('road')}
                    onMouseLeave={() => setHoveredCategory(null)}
                  >
                    <svg
                      className="w-8 h-8 icon-quadrant-road"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <line x1="4" y1="2" x2="4" y2="22" />
                      <line x1="20" y1="2" x2="20" y2="22" />
                      <line x1="12" y1="2" x2="12" y2="22" strokeDasharray="3 3" />
                    </svg>
                  </button>

                  {/* 4th button: Emergency SOS */}
                  <button
                    className={`card4 group/c4 relative ${pressedQuadrant === 'sos' ? 'active-hover' : ''}`}
                    aria-label="Emergency SOS button"
                    title="Emergency SOS: 112 emergency services"
                    onClick={() => handleQuadrantClick('sos')}
                    onMouseEnter={() => setHoveredCategory('sos')}
                    onMouseLeave={() => setHoveredCategory(null)}
                  >
                    <div className="flex flex-col items-center justify-center icon-quadrant-sos">
                      <Siren className="w-7 h-7 stroke-[2.2]" />
                      <span className="text-[8px] font-black tracking-tighter uppercase leading-none mt-0.5">SOS</span>
                    </div>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom CTA Strip inside Hero Card */}
        <div className="flex items-center justify-center relative z-10 pt-1">
          <button
            type="button"
            onClick={() => setShowMapModal(true)}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-white hover:bg-rose-50 text-[#941329] text-xs font-bold shadow-sm active:scale-95 transition-all cursor-pointer"
            title="Open Full Screen RSA Live Map"
            aria-label="Open Full Screen Live Map"
          >
            <MapPin className="w-4 h-4 stroke-[2.2]" />
            <span>Open Live Map</span>
          </button>
        </div>
      </div>

      {/* 2. COMMUNITY HUB (Publicly shared map road alerts: traffic, accidents, potholes) */}
      <div className="mt-5">
        <div className="flex items-center justify-between gap-2 px-1 mb-2.5">
          <div className="min-w-0">
            <h2 className="text-lg font-black font-display tracking-tight text-white leading-tight">
              Community Hub
            </h2>
            <p className="text-[11px] text-white/75 font-medium truncate">
              Public road updates, alerts &amp; photos
            </p>
          </div>
          <button
            type="button"
            onClick={openCommunityFilterModal}
            className={`inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-full transition-colors cursor-pointer shrink-0 border ${
              communityProvince !== 'ALL' || communityCity !== 'ALL' || autoAdjustLocation
                ? 'bg-white text-gray-950 border-white shadow-sm'
                : 'text-white/90 hover:text-white bg-white/10 hover:bg-white/20 border-white/15'
            }`}
            title="Filter community alerts by device location, province, and city"
          >
            {autoAdjustLocation ? (
              <LocateFixed className="w-3.5 h-3.5 text-emerald-600" />
            ) : (
              <SlidersHorizontal className="w-3.5 h-3.5" />
            )}
            <span>
              {communityCity !== 'ALL'
                ? `${autoAdjustLocation ? 'Auto · ' : ''}${communityCity}, ${communityProvince}`
                : communityProvince !== 'ALL'
                  ? `${autoAdjustLocation ? 'Auto · ' : 'Filter · '}${communityProvince}`
                  : autoAdjustLocation
                    ? 'Auto Location'
                    : 'Filter'}
            </span>
          </button>
        </div>

        {/* Filter Chips for Community Road Alerts */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-2.5 px-1 no-scrollbar">
          {[
            { id: 'all', label: 'All' },
            { id: 'traffic', label: 'Traffic' },
            { id: 'accident', label: 'Accidents' },
            { id: 'pothole', label: 'Potholes' },
            { id: 'alert', label: 'Other' },
          ].map((tab) => {
            const active = communityFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() =>
                  setCommunityFilter(tab.id as 'all' | 'traffic' | 'accident' | 'pothole' | 'alert')
                }
                className={`px-3 py-1 rounded-full text-[11px] font-bold transition-all cursor-pointer shrink-0 border ${
                  active
                    ? 'bg-white text-gray-950 border-white shadow-sm'
                    : 'bg-white/10 text-white/85 border-white/15 hover:bg-white/20'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
          {(communityProvince !== 'ALL' || communityCity !== 'ALL') && (
            <button
              type="button"
              onClick={handleResetCommunityFilter}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-white/15 hover:bg-white/25 text-white border border-white/20 cursor-pointer shrink-0 transition-colors"
              title="Clear province and city filter"
            >
              <span>Clear location</span>
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        {(() => {
          const filteredHazards = communityHazards.filter((h) => {
            if (communityFilter !== 'all' && h.kind !== communityFilter) return false;
            if (!matchesCommunityProvince(h.province, communityProvince)) return false;
            if (!matchesCommunityCity(h, communityCity)) return false;
            return true;
          });

          if (isLoadingCommunity) {
            return (
              <div className="bg-white rounded-2xl p-5 text-center text-gray-900 border border-gray-200">
                <p className="text-xs font-bold text-gray-600">Loading community road alerts...</p>
              </div>
            );
          }

          if (filteredHazards.length === 0) {
            const hasLocationFilter = communityProvince !== 'ALL' || communityCity !== 'ALL';
            return (
              <div className="bg-white rounded-2xl p-5 text-center text-gray-900 border border-gray-200">
                <CheckCircle2 className="w-7 h-7 text-emerald-500 mx-auto mb-1.5" />
                <p className="text-xs font-bold text-gray-950">
                  {hasLocationFilter
                    ? `No road alerts in ${
                        communityCity !== 'ALL'
                          ? `${communityCity}, ${communityProvince}`
                          : SA_PROVINCES.find((p) => p.code === communityProvince)?.name || communityProvince
                      } yet`
                    : 'No public road alerts here yet'}
                </p>
                <p className="text-[11px] text-gray-500 mt-0.5">
                  {hasLocationFilter
                    ? 'Try choosing another city, clearing the location filter, or pin an update on the map.'
                    : 'Open the map to share a traffic, accident, or pothole update with drivers.'}
                </p>
                <div className="mt-3 flex items-center justify-center gap-2 flex-wrap">
                  {hasLocationFilter && (
                    <button
                      type="button"
                      onClick={handleResetCommunityFilter}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs font-bold cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Clear Filter</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setFocusedMapHazard(null);
                      setShowMapModal(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#941329] text-white text-xs font-bold cursor-pointer"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    <span>Open Map</span>
                  </button>
                </div>
              </div>
            );
          }

          return (
            <div className="space-y-3">
              {filteredHazards.slice(0, 6).map((hazard) => (
                <CommunityHazardCard
                  key={hazard.id}
                  hazard={hazard}
                  onOpenOnMap={handleOpenCommunityHazardOnMap}
                  confirmDeleteHazardId={confirmDeleteHazardId}
                  deletingHazardId={deletingHazardId}
                  communityDeleteError={communityDeleteError}
                  onToggleConfirmDelete={(hazardId) => {
                    setCommunityDeleteError(null);
                    setConfirmDeleteHazardId((prev) => (prev === hazardId ? null : hazardId));
                  }}
                  onCancelDelete={() => {
                    setConfirmDeleteHazardId(null);
                    setCommunityDeleteError(null);
                  }}
                  onConfirmDelete={(e, hazardId) => void handleDeleteCommunityHazard(e, hazardId)}
                  onExpandPhoto={setExpandedCommunityPhoto}
                />
              ))}
            </div>
          );
        })()}
      </div>

      {/* 5. EMERGENCY CONTACTS MODAL (triggered by 2-second press-and-hold strobe) */}
      {showEmergencyModal && (
        <div
          className="fixed top-14 inset-x-0 bottom-0 z-50 flex items-start justify-center p-3 pt-3 pb-32 bg-black/55 backdrop-blur-sm overflow-y-auto animate-fade-in"
          onClick={handleEndEmergencyCall}
        >
          <div
            className="w-full max-w-[420px] bg-white border border-gray-200/90 text-gray-950 rounded-[30px] p-6 shadow-2xl relative emergency-form-strobe mb-8"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <button
                type="button"
                onClick={handleEndEmergencyCall}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-gray-100 hover:bg-gray-200 border border-gray-200 text-gray-800 text-xs font-semibold transition-colors cursor-pointer"
                aria-label={isInEmergencyCall ? 'Back and end emergency call' : 'Back'}
              >
                <ArrowLeft className="w-4 h-4" />
                Back
              </button>
              <button
                type="button"
                onClick={handleEndEmergencyCall}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-gray-100 text-gray-500 hover:text-gray-900 transition-colors cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* MODAL HEADER */}
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-red-50 border border-red-200 text-red-600 flex items-center justify-center shrink-0">
                  <Siren className="w-6 h-6 animate-pulse" />
                </div>
                <div>
                  <h3 className="font-bold text-lg text-gray-950 font-display leading-tight">
                    {isInEmergencyCall ? 'Emergency Call In Progress' : 'Emergency Road SOS'}
                  </h3>
                  <p className="text-xs text-red-600 font-semibold mt-0.5">
                    {isInEmergencyCall ? 'Loudspeaker Active • Capture Plate Below' : 'South Africa Emergency Services (112 / 10111)'}
                  </p>
                </div>
              </div>
            </div>

            {/* CONDITIONAL: IN-CALL INTERFACE VS INITIAL DIALER */}
            {isInEmergencyCall ? (
              <div className="space-y-3.5">
                {/* LOUDSPEAKER STATUS & CONTROL (HANDS-FREE) */}
                <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-gray-950">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isLoudspeakerOn ? 'bg-emerald-600 text-white animate-pulse' : 'bg-white border border-gray-200 text-gray-500'}`}>
                        {isLoudspeakerOn ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-semibold uppercase tracking-wider text-emerald-800 truncate">
                            {isLoudspeakerOn ? 'Loudspeaker: Active' : 'Ear Speaker (Off)'}
                          </span>
                          {isLoudspeakerOn && (
                            <span className="px-1.5 py-0.5 bg-emerald-600 text-white font-bold text-[9px] rounded-md uppercase">
                              Hands-Free
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-emerald-800/80 block leading-tight mt-0.5">
                          {isLoudspeakerOn
                            ? 'Speak hands-free with dispatch while capturing the plate below.'
                            : 'Tap to switch back to hands-free loudspeaker.'}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        playSpeakerChime();
                        setIsLoudspeakerOn((v) => !v);
                      }}
                      className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 transition-all cursor-pointer border ${
                        isLoudspeakerOn
                          ? 'bg-emerald-600 hover:bg-emerald-700 border-emerald-600 text-white'
                          : 'bg-white border-gray-200 text-gray-800 hover:bg-gray-100'
                      }`}
                    >
                      {isLoudspeakerOn ? 'Speaker ON' : 'Turn ON'}
                    </button>
                  </div>
                </div>

                {/* 3. CAPTURE VEHICLE PLATE WHILE IN CALL */}
                <div className="p-4 bg-gray-50 border border-gray-200/90 rounded-2xl text-left">
                  <div className="flex items-center justify-between mb-2.5">
                    <label className="text-[11px] font-semibold text-gray-700 flex items-center gap-1.5">
                      <Car className="w-3.5 h-3.5 text-red-600" />
                      <span>Capture Vehicle Plate (In-Call)</span>
                    </label>
                    <span className="text-[10px] text-gray-500">
                      Province: <strong className="text-gray-950">{callProvinceCode === 'WC' ? 'CA' : callProvinceCode}</strong>
                    </span>
                  </div>

                  {/* Province Quick Selection Chips */}
                  <div className="flex items-center gap-1.5 overflow-x-auto py-1.5 px-0.5 mb-2.5 scrollbar-none">
                    {['GP', 'CA', 'ZN', 'FS', 'NW', 'EC', 'MP', 'LP', 'NC'].map((code) => {
                      const actualCode = code === 'CA' ? 'WC' : code === 'LP' ? 'L' : code;
                      const isSelected = callProvinceCode === actualCode || (code === 'CA' && callProvinceCode === 'WC');
                      return (
                        <button
                          key={code}
                          type="button"
                          onClick={() => setCallProvinceCode(actualCode)}
                          className={`px-2.5 py-1 rounded-[5px] border-2 font-['Oswald',sans-serif] text-[12px] font-semibold tracking-wider leading-tight transition-all cursor-pointer shrink-0 uppercase shadow-xs ${getProvincePlateChipClasses(actualCode)} ${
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

                  {/* Authentic Live Provincial Plate Input */}
                  <InteractiveProvincialPlateInput
                    provinceCode={callProvinceCode}
                    value={callPlateNumber}
                    onChange={(val) => {
                      const stripped = stripProvinceCodeFromInput(val, callProvinceCode);
                      setCallPlateNumber(stripped);
                    }}
                    placeholder="e.g. CK 45 DF GP"
                    autoFocus
                    dark={false}
                  />

                  {/* Quick Incident Type Selector */}
                  <div className="mt-3">
                    <span className="text-[11px] font-semibold text-gray-600 block mb-1.5">
                      Incident Type
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      {[
                        { id: 'crash', label: '💥 Crash / Collision' },
                        { id: 'hit_and_run', label: '🛑 Hit & Run' },
                        { id: 'injury', label: '🚑 Medical Injury' },
                        { id: 'overturned', label: '⚠️ Overturned / Hazard' },
                      ].map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setCallIncidentType(item.id as any)}
                          className={`p-2.5 rounded-2xl text-left text-[11px] font-semibold border transition-all cursor-pointer ${
                            callIncidentType === item.id
                              ? 'bg-red-50 border-red-400 text-red-950'
                              : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-100'
                          }`}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Quick Location / Note Input */}
                  <div className="mt-3">
                    <input
                      type="text"
                      value={callNote}
                      onChange={(e) => setCallNote(e.target.value)}
                      placeholder="Scene notes e.g. N1 Southbound near split..."
                      maxLength={140}
                      className="w-full px-4 py-3 text-sm bg-gray-100 border border-gray-200/90 rounded-2xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-gray-950/15 text-gray-950 placeholder:text-gray-400"
                    />
                  </div>

                  {/* Dispatch recipients indicator */}
                  <div className="mt-2.5 px-3 py-2 rounded-xl bg-white border border-gray-200/80 text-[11px] text-gray-600 flex items-center gap-2">
                    <Users className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span className="truncate">
                      Sends to <strong className="text-gray-950">Owner</strong>,{' '}
                      <strong className="text-gray-950">{emergencyContacts.length} My Contact(s)</strong> &amp;{' '}
                      <strong className="text-red-700">Emergency (112)</strong>
                    </span>
                  </div>

                  {/* Dispatch message feedback */}
                  {callReportFeedback && (
                    <div className={`mt-3 p-3 rounded-2xl text-xs font-semibold flex items-center justify-between gap-2 border ${
                      callReportSuccess ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-red-50 text-red-700 border-red-200'
                    }`}>
                      <div className="flex items-center gap-1.5 min-w-0">
                        {callReportSuccess ? <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" /> : <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />}
                        <span>{callReportFeedback}</span>
                      </div>
                      {!callReportSuccess && (!user || isDemoAccount) && (
                        <button
                          type="button"
                          onClick={() => openAuthPrompt('Please log in or create an account first to dispatch an emergency report.')}
                          className="shrink-0 px-3 py-1 rounded-full bg-gray-950 text-white text-[10px] font-semibold cursor-pointer"
                        >
                          Log In
                        </button>
                      )}
                    </div>
                  )}

                  {callReportSuccess && callDispatchSummary && (
                    <div className="mt-2.5 p-3 rounded-2xl bg-white border border-gray-200/90 text-[11px] space-y-1.5 text-left">
                      <div className="flex items-start gap-1.5 text-gray-800">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        <span>
                          <strong className="text-gray-950">Owner:</strong> {callDispatchSummary.owner.label}
                        </span>
                      </div>
                      <div className="flex items-start gap-1.5 text-gray-800">
                        <CheckCircle2
                          className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                            callDispatchSummary.myContacts.count > 0 ? 'text-emerald-600' : 'text-amber-500'
                          }`}
                        />
                        <span>
                          <strong className="text-gray-950">My Contacts:</strong> {callDispatchSummary.myContacts.label}
                        </span>
                      </div>
                      <div className="flex items-start gap-1.5 text-red-800">
                        <Siren className="w-3.5 h-3.5 text-red-600 shrink-0 mt-0.5" />
                        <span>
                          <strong className="text-red-950">Emergency:</strong> {callDispatchSummary.emergency.label}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Action button: Save & Dispatch Plate */}
                  <button
                    type="button"
                    onClick={handleDispatchInCallReport}
                    disabled={isDispatchingCallReport || !callPlateNumber.trim()}
                    className={`mt-3.5 w-full h-[50px] px-4 font-semibold text-sm rounded-full flex items-center justify-center gap-2 transition-all cursor-pointer ${
                      callPlateNumber.trim().length >= 2
                        ? 'bg-red-600 hover:bg-red-700 text-white active:scale-[0.985]'
                        : 'bg-gray-200 text-gray-400 cursor-not-allowed'
                    }`}
                  >
                    <Send className="w-4 h-4" />
                    <span>
                      {isDispatchingCallReport ? 'Recording & Dispatching...' : 'Record Plate & Send Ping'}
                    </span>
                  </button>
                </div>

                {/* Redial & Alternative Emergency Lines */}
                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <a
                    href="tel:112"
                    onClick={playSpeakerChime}
                    className="h-[46px] px-3 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-900 border border-gray-200 font-semibold flex items-center justify-center gap-1.5 text-center transition-colors"
                  >
                    <Phone className="w-3.5 h-3.5 text-amber-600" />
                    <span>Redial 112</span>
                  </a>
                  <a
                    href="tel:10111"
                    onClick={playSpeakerChime}
                    className="h-[46px] px-3 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-900 border border-gray-200 font-semibold flex items-center justify-center gap-1.5 text-center transition-colors"
                  >
                    <Phone className="w-3.5 h-3.5 text-red-600" />
                    <span>Police 10111</span>
                  </a>
                </div>
              </div>
            ) : (
              <div>
                {/* 1. PRIORITIZED ACCIDENT & EMERGENCY REPORT BUTTON */}
                <button
                  type="button"
                  onClick={handleStartEmergencyCall}
                  className="w-full p-4 mb-4 bg-gradient-to-r from-red-600 via-rose-600 to-red-700 hover:from-red-700 hover:to-red-800 text-white rounded-2xl shadow-lg shadow-red-600/20 flex items-center justify-between transition-all transform active:scale-[0.98] border border-red-400/40 group cursor-pointer"
                >
                  <div className="flex items-center gap-3 text-left">
                    <div className="w-10 h-10 rounded-xl bg-white/20 text-white flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                      <Siren className="w-5 h-5 animate-pulse text-amber-300" />
                    </div>
                    <div>
                      <div className="text-xs font-bold uppercase tracking-wider text-white leading-tight flex items-center gap-1.5">
                        <span>REPORT ACCIDENT / EMERGENCY</span>
                        <span className="px-1.5 py-0.5 bg-amber-400 text-red-950 font-black text-[9px] rounded-md">112 CALL</span>
                      </div>
                      <div className="text-[11px] text-rose-100 mt-0.5 leading-tight">
                        Calls 112 on loudspeaker & opens live plate capture
                      </div>
                    </div>
                  </div>
                  <ArrowRight className="w-5 h-5 text-white/90 group-hover:translate-x-1 transition-transform shrink-0 ml-1" />
                </button>

                {/* Direct Hotlines Section Divider */}
                <div className="relative my-3.5">
                  <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t border-gray-200"></div>
                  </div>
                  <div className="relative flex justify-center text-[10px] font-semibold uppercase tracking-widest text-gray-400">
                    <span className="bg-white px-2.5">OR DIAL EMERGENCY HOTLINES</span>
                  </div>
                </div>

                <div className="space-y-2.5 mb-1">
                  <a
                    href="tel:10111"
                    onClick={playSpeakerChime}
                    className="flex items-center justify-between p-3.5 rounded-2xl bg-gray-100 hover:bg-gray-200/80 border border-gray-200/80 text-gray-950 transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl bg-red-50 text-red-600 flex items-center justify-center border border-red-200">
                        <Phone className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="font-semibold text-sm text-gray-950">10111</div>
                        <div className="text-[11px] text-gray-500">SAPS Police Emergency (Nationwide)</div>
                      </div>
                    </div>
                    <span className="text-xs font-semibold text-white bg-gray-950 px-3.5 py-1.5 rounded-full">
                      Call
                    </span>
                  </a>

                  <a
                    href="tel:112"
                    onClick={playSpeakerChime}
                    className="flex items-center justify-between p-3.5 rounded-2xl bg-gray-100 hover:bg-gray-200/80 border border-gray-200/80 text-gray-950 transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center border border-amber-200">
                        <Phone className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="font-semibold text-sm text-gray-950">112</div>
                        <div className="text-[11px] text-gray-500">Mobile Emergency (Free from any cellphone)</div>
                      </div>
                    </div>
                    <span className="text-xs font-semibold text-white bg-gray-950 px-3.5 py-1.5 rounded-full">
                      Call
                    </span>
                  </a>

                  <a
                    href="tel:10177"
                    onClick={playSpeakerChime}
                    className="flex items-center justify-between p-3.5 rounded-2xl bg-gray-100 hover:bg-gray-200/80 border border-gray-200/80 text-gray-950 transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center border border-blue-200">
                        <Phone className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="font-semibold text-sm text-gray-950">10177</div>
                        <div className="text-[11px] text-gray-500">Ambulance & Medical Rescue</div>
                      </div>
                    </div>
                    <span className="text-xs font-semibold text-white bg-gray-950 px-3.5 py-1.5 rounded-full">
                      Call
                    </span>
                  </a>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TECHNICAL SUPPORT MODAL */}
      {showSupportModal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/55 backdrop-blur-sm animate-in fade-in duration-150"
          onClick={() => setShowSupportModal(false)}
        >
          <div
            className="w-full max-w-[420px] bg-white border border-gray-200/90 text-gray-950 rounded-t-[30px] sm:rounded-[30px] p-6 shadow-2xl relative max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setShowSupportModal(false)}
              className="absolute top-4 right-4 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-gray-500 hover:text-gray-950 hover:bg-gray-100 transition-colors cursor-pointer"
              aria-label="Close technical support"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-3 mb-4 pr-10">
              <div className="w-10 h-10 rounded-2xl bg-gray-100 border border-gray-200 text-gray-900 flex items-center justify-center shrink-0">
                <LifeBuoy className="w-5 h-5 stroke-[2.2]" />
              </div>
              <div>
                <h2 className="text-lg font-bold font-display text-gray-950 leading-tight">Technical Support</h2>
                <p className="text-xs text-gray-500 mt-0.5">App, camera, alerts or account</p>
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="p-3.5 rounded-2xl bg-gray-100 border border-gray-200/80">
                <h3 className="text-xs font-semibold text-gray-950">Plate scan comes back empty</h3>
                <p className="text-xs text-gray-600 leading-relaxed mt-0.5">
                  Retake the photo straight-on in good light, then tap the glowing AI orb to scan again.
                </p>
              </div>
              <div className="p-3.5 rounded-2xl bg-gray-100 border border-gray-200/80">
                <h3 className="text-xs font-semibold text-gray-950">Camera or gallery will not open</h3>
                <p className="text-xs text-gray-600 leading-relaxed mt-0.5">
                  Allow camera and photo access for this site in your browser settings, then reload the app.
                </p>
              </div>
              <div className="p-3.5 rounded-2xl bg-gray-100 border border-gray-200/80">
                <h3 className="text-xs font-semibold text-gray-950">Alerts or reports look stale</h3>
                <p className="text-xs text-gray-600 leading-relaxed mt-0.5">
                  Check your connection and reopen the tab. Anything you have not sent is kept as a draft.
                </p>
              </div>
              <div className="p-3.5 rounded-2xl bg-gray-100 border border-gray-200/80">
                <h3 className="text-xs font-semibold text-gray-950">Cannot sign in</h3>
                <p className="text-xs text-gray-600 leading-relaxed mt-0.5">
                  Use the email you registered with and reset the password from the sign-in screen.
                </p>
              </div>
            </div>

            <a
              href="mailto:support@driverping.co.za?subject=DriverPing%20technical%20support"
              className="mt-4 w-full h-[50px] bg-gray-950 hover:bg-black text-white font-semibold text-sm rounded-full transition-all active:scale-[0.985] cursor-pointer flex items-center justify-center gap-2"
            >
              <Mail className="w-4 h-4" />
              Email the support team
            </a>

            <button
              type="button"
              onClick={() => setShowSupportModal(false)}
              className="mt-2.5 w-full h-[50px] bg-gray-100 hover:bg-gray-200 border border-gray-200 text-gray-900 font-semibold text-sm rounded-full transition-all active:scale-[0.985] cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* 4 Reporting Buttons Guide Modal */}
      {showGuideModal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/55 backdrop-blur-sm animate-in fade-in duration-150"
          onClick={() => setShowGuideModal(false)}
        >
          <div
            className="w-full max-w-[420px] bg-white border border-gray-200/90 text-gray-950 rounded-t-[30px] sm:rounded-[30px] p-6 shadow-2xl relative max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setShowGuideModal(false)}
              className="absolute top-4 right-4 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-gray-100 text-gray-500 hover:text-gray-950 transition-colors cursor-pointer"
              aria-label="Close guide"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-3 mb-2 pr-10">
              <div className="w-10 h-10 rounded-2xl bg-gray-100 border border-gray-200 text-gray-900 flex items-center justify-center shrink-0">
                <HelpCircle className="w-5 h-5 stroke-[2.2]" />
              </div>
              <div>
                <h3 className="font-bold text-lg text-gray-950 font-display leading-tight">
                  Reporting Buttons Guide
                </h3>
                <p className="text-xs text-gray-500">How the 4 reporting buttons work</p>
              </div>
            </div>

            {/* Visual 2x2 Dial Preview */}
            <div className="my-3.5 p-3.5 bg-gray-100 border border-gray-200/80 rounded-2xl flex items-center justify-between gap-3">
              <div className="grid grid-cols-2 gap-1 p-1 bg-white border border-gray-200 rounded-full shrink-0">
                <div
                  className="w-7 h-7 bg-rose-50 rounded-tl-[14px] rounded-tr-[3px] rounded-br-[3px] rounded-bl-[3px] flex items-center justify-center text-rose-600"
                  title="Vehicle Condition: Lights, tyres, hazards"
                >
                  <Car className="w-3.5 h-3.5 stroke-[2.2]" />
                </div>
                <div
                  className="w-7 h-7 bg-blue-50 rounded-tl-[3px] rounded-tr-[14px] rounded-br-[3px] rounded-bl-[3px] flex items-center justify-center text-blue-600"
                  title="Driver Behaviour: Tailgating, reckless driving"
                >
                  <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="10" />
                    <circle cx="12" cy="12" r="3" />
                    <line x1="12" y1="2" x2="12" y2="9" />
                    <line x1="2" y1="12" x2="9" y2="12" />
                    <line x1="15" y1="12" x2="22" y2="12" />
                  </svg>
                </div>
                <div
                  className="w-7 h-7 bg-amber-50 rounded-tl-[3px] rounded-tr-[3px] rounded-br-[3px] rounded-bl-[14px] flex items-center justify-center text-amber-600"
                  title="Road Violation: Red robot, lane straddling"
                >
                  <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="4" y1="2" x2="4" y2="22" />
                    <line x1="20" y1="2" x2="20" y2="22" />
                    <line x1="12" y1="2" x2="12" y2="22" strokeDasharray="3 3" />
                  </svg>
                </div>
                <div
                  className="w-7 h-7 bg-red-50 rounded-tl-[3px] rounded-tr-[3px] rounded-br-[14px] rounded-bl-[3px] flex flex-col items-center justify-center text-red-600"
                  title="Emergency SOS: SOS incident report"
                >
                  <Siren className="w-2.5 h-2.5 stroke-[2.2]" />
                  <span className="text-[5px] font-black tracking-tighter leading-none">SOS</span>
                </div>
              </div>
              <div className="text-xs text-gray-600 leading-snug">
                Tap the center <strong className="text-gray-950">REPORT</strong> dial to expand the 4 quadrant buttons shown on the left.
              </div>
            </div>

            {/* The 4 Buttons Detailed */}
            <div className="space-y-2.5">
              <div className="p-3.5 bg-gray-100 border border-gray-200/80 rounded-2xl">
                <div className="flex items-center justify-between mb-1">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-tl-[16px] rounded-tr-[3px] rounded-br-[3px] rounded-bl-[3px] bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600 shrink-0">
                      <Car className="w-4.5 h-4.5 stroke-[2.2]" />
                    </div>
                    <div>
                      <h4 className="text-xs font-semibold text-gray-950">1. Vehicle Condition</h4>
                      <span className="text-[10px] text-gray-500">Top-Left Button · Crimson</span>
                    </div>
                  </div>
                  <span className="text-[10px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-full">
                    Faults
                  </span>
                </div>
                <p className="text-[11px] text-gray-600 leading-relaxed mt-1">
                  Warns drivers about safety defects they cannot see from inside: broken brake lights, flat or soft tyres, doors/boot unlatched, fuel flap open, loose roof cargo, or heavy exhaust smoke.
                </p>
              </div>

              <div className="p-3.5 bg-gray-100 border border-gray-200/80 rounded-2xl">
                <div className="flex items-center justify-between mb-1">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-tl-[3px] rounded-tr-[16px] rounded-br-[3px] rounded-bl-[3px] bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-600 shrink-0">
                      <svg className="w-4.5 h-4.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="12" r="10" />
                        <circle cx="12" cy="12" r="3" />
                        <line x1="12" y1="2" x2="12" y2="9" />
                        <line x1="2" y1="12" x2="9" y2="12" />
                        <line x1="15" y1="12" x2="22" y2="12" />
                      </svg>
                    </div>
                    <div>
                      <h4 className="text-xs font-semibold text-gray-950">2. Driver Behaviour</h4>
                      <span className="text-[10px] text-gray-500">Top-Right Button · Deep Blue</span>
                    </div>
                  </div>
                  <span className="text-[10px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-full">
                    Safety
                  </span>
                </div>
                <p className="text-[11px] text-gray-600 leading-relaxed mt-1">
                  Sends calm, anonymous reminders for hazardous driving: tailgating, swerving between lanes, texting or handling phones while driving, or speeding through residential areas.
                </p>
              </div>

              <div className="p-3.5 bg-gray-100 border border-gray-200/80 rounded-2xl">
                <div className="flex items-center justify-between mb-1">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-tl-[3px] rounded-tr-[3px] rounded-br-[3px] rounded-bl-[16px] bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600 shrink-0">
                      <svg className="w-4.5 h-4.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <line x1="4" y1="2" x2="4" y2="22" />
                        <line x1="20" y1="2" x2="20" y2="22" />
                        <line x1="12" y1="2" x2="12" y2="22" strokeDasharray="3 3" />
                      </svg>
                    </div>
                    <div>
                      <h4 className="text-xs font-semibold text-gray-950">3. Road Violation</h4>
                      <span className="text-[10px] text-gray-500">Bottom-Left Button · Amber</span>
                    </div>
                  </div>
                  <span className="text-[10px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
                    Traffic
                  </span>
                </div>
                <p className="text-[11px] text-gray-600 leading-relaxed mt-1">
                  Documents public traffic and parking infractions: running red robots (traffic lights), blocking driveways or kerb ramps, stopping in cycle/bus lanes, and double parking.
                </p>
              </div>

              <div className="p-3.5 bg-gray-100 border border-gray-200/80 rounded-2xl">
                <div className="flex items-center justify-between mb-1">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-tl-[3px] rounded-tr-[3px] rounded-br-[16px] rounded-bl-[3px] bg-red-50 border border-red-200 flex flex-col items-center justify-center text-red-600 shrink-0">
                      <Siren className="w-3.5 h-3.5 stroke-[2.2]" />
                      <span className="text-[6px] font-black tracking-tighter uppercase leading-none mt-0.5">SOS</span>
                    </div>
                    <div>
                      <h4 className="text-xs font-semibold text-gray-950">4. Emergency SOS</h4>
                      <span className="text-[10px] text-red-600">Bottom-Right Button · Red</span>
                    </div>
                  </div>
                  <span className="text-[10px] font-bold text-white bg-red-600 px-2 py-0.5 rounded-full">
                    SOS
                  </span>
                </div>
                <p className="text-[11px] text-gray-600 leading-relaxed mt-1">
                  Opens the SOS reporting form to capture the plate, choose the emergency type (crash, hit & run, medical injury, vehicle fire), and quick-dial 112 / 10111 / 10177.
                </p>
              </div>
            </div>

            {/* Privacy Protection Callout */}
            <div className="mt-3.5 p-3.5 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-center gap-2.5 text-xs text-emerald-800">
              <Shield className="w-4 h-4 text-emerald-600 shrink-0" />
              <span className="leading-snug">
                <strong className="text-emerald-950">100% Anonymous:</strong> The reported driver never sees your identity, name, or phone number.
              </span>
            </div>

            <button
              type="button"
              onClick={() => setShowGuideModal(false)}
              className="mt-4 w-full h-[50px] bg-gray-950 hover:bg-black text-white font-semibold text-sm rounded-full transition-all active:scale-[0.985] cursor-pointer"
            >
              Got it, close guide
            </button>
          </div>
        </div>
      )}

      {/* 5b. COMMUNITY HUB PROVINCE & CITY FILTER MODAL */}
      <CommunityFilterModal
        open={showCommunityFilterModal}
        onClose={() => setShowCommunityFilterModal(false)}
        hazards={communityHazards}
        draftProvince={draftProvince}
        draftCity={draftCity}
        draftCustomCity={draftCustomCity}
        onProvinceChange={(nextProvince) => {
          setDraftProvince(nextProvince);
          setDraftCity('ALL');
          setDraftCustomCity('');
          setLocationDetectStatus(null);
          persistAutoLocationPreference(false);
        }}
        onCityChange={(nextCity) => {
          setDraftCity(nextCity);
          persistAutoLocationPreference(false);
        }}
        onCustomCityChange={setDraftCustomCity}
        isDetectingLocation={isDetectingLocation}
        autoAdjustLocation={autoAdjustLocation}
        locationDetectStatus={locationDetectStatus}
        onDetectLocation={handleDetectLocationForFilter}
        onToggleAutoAdjust={handleToggleAutoAdjustLocation}
        onApply={handleApplyCommunityFilter}
        onReset={handleResetCommunityFilter}
      />

      {/* 5d. FULL-SCREEN PHOTO LIGHTBOX FOR COMMUNITY HUB IMAGES */}
      <CommunityPhotoLightbox
        photo={expandedCommunityPhoto}
        onClose={() => setExpandedCommunityPhoto(null)}
      />

      {/* 6. FULL PAGE RSA LIVE MAP VIEW (Powered by FreeRoute) */}
      {showMapModal && (
        <LiveRouteMap
          onClose={() => {
            setShowMapModal(false);
            setFocusedMapHazard(null);
            setPendingCommunityDraft(null);
            void fetchCommunityHazards();
          }}
          provinceFilter={mapProvinceFilter}
          onProvinceFilterChange={setMapProvinceFilter}
          initialHazard={focusedMapHazard}
          initialCommunityDraft={pendingCommunityDraft}
          onHazardsChanged={() => void fetchCommunityHazards()}
        />
      )}

      {/* 7. FULL-SCREEN BLUR + CIRCULAR COUNTDOWN RING POLICE STROBE (Matching Screens 2 & 3 Styling) */}
      {isPoliceStrobe &&
        typeof document !== 'undefined' &&
        createPortal(
          <>
            <div
              className="fixed inset-0 z-[9998] backdrop-blur-lg bg-black/70 pointer-events-auto touch-none select-none flex flex-col items-center justify-between py-14 px-6"
              onContextMenu={(e) => e.preventDefault()}
              onPointerUp={cancelPoliceStrobe}
              onPointerCancel={cancelPoliceStrobe}
            >
              <div className="text-center max-w-xs mt-4">
                <h2 className="text-xl font-bold font-display text-white leading-snug">
                  Your Emergency Call Will Be Activated After {strobeCountdown} Seconds
                </h2>
              </div>

              {/* Circular Ring Progress Indicator around Strobe Button */}
              <div className="relative flex items-center justify-center">
                <svg className="w-52 h-52 -rotate-90" viewBox="0 0 180 180" aria-hidden="true">
                  <circle
                    cx="90"
                    cy="90"
                    r="78"
                    fill="none"
                    stroke="rgba(255,255,255,0.14)"
                    strokeWidth="8"
                  />
                  <circle
                    cx="90"
                    cy="90"
                    r="78"
                    fill="none"
                    stroke="#E11D48"
                    strokeWidth="8"
                    strokeLinecap="round"
                    strokeDasharray={2 * Math.PI * 78}
                    strokeDashoffset={((4 - strobeCountdown) / 4) * (2 * Math.PI * 78)}
                    className="transition-all duration-700 ease-linear"
                  />
                </svg>
                <div
                  className="absolute flex items-center justify-center pointer-events-auto"
                  style={{
                    width: strobeRect ? `${strobeRect.width}px` : '8rem',
                    height: strobeRect ? `${strobeRect.height}px` : '8rem',
                    isolation: 'isolate',
                  }}
                >
                  <button
                    type="button"
                    className="btn is-police-strobe focus:outline-none select-none touch-none"
                    style={{ width: '100%', height: '100%' }}
                    onContextMenu={(e) => e.preventDefault()}
                    onPointerUp={cancelPoliceStrobe}
                    onPointerCancel={cancelPoliceStrobe}
                    aria-label={`Keep holding for emergency call: ${strobeCountdown} seconds remaining`}
                  >
                    <span className="text-5xl font-black tabular-nums leading-none tracking-normal">
                      {strobeCountdown}
                    </span>
                  </button>
                </div>
              </div>

              <div className="w-full max-w-xs space-y-3 text-center" aria-live="assertive">
                <p className="text-xs font-semibold uppercase tracking-widest text-white/70">
                  Keep holding to dial 112
                </p>
                <button
                  type="button"
                  onClick={cancelPoliceStrobe}
                  className="w-full py-3.5 rounded-full bg-white text-[#941329] font-bold text-sm shadow-lg"
                >
                  Release to Cancel
                </button>
              </div>
            </div>
          </>,
          document.body
        )}
    </div>
  );
}
