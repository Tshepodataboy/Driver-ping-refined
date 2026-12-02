import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  ArrowLeft,
  Search,
  SlidersHorizontal,
  LocateFixed,
  Navigation,
  MapPin,
  AlertTriangle,
  AlertCircle,
  Siren,
  Car,
  X,
  ArrowUpDown,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  CornerUpLeft,
  CornerUpRight,
  RotateCcw,
  RotateCw,
  Flag,
  Save,
  Loader2,
  Camera,
  Image as ImageIcon,
  Users,
  Phone,
} from 'lucide-react';
import { useApp } from '../context/AppContext.js';
import type { AccidentDispatchSummary } from '../types/index.js';
import {
  CommunityDraft,
  createDraftId,
  deleteDraft,
  draftHasProgress,
  upsertDraft,
} from '../utils/reportDrafts.js';
import { compressImageFile } from '../utils/imageUpload.js';
import { isSafeMediaUrl } from '../utils/safeUrl.js';
import { SA_PROVINCES } from '../constants/provinces.js';
import { CommunityFilterModal, LocationDetectStatus } from './CommunityFilterModal.js';
import {
  getDistanceKm,
  getProvinceCityOptions,
  matchesCommunityCity,
  matchesCommunityProvince,
  normalizeDetectedCity,
  resolveSAProvinceCode,
  toMapProvinceCode,
  toSAProvinceCode,
} from '../utils/communityFilterHelpers.js';
import {
  getClientVoterId,
  getStoredHazardVotes,
  saveStoredHazardVote,
  replaceAllStoredHazardVotes,
  EMPTY_HAZARD_VOTE,
  HazardAnalysisStatus,
  HazardVoteSelection,
} from '../utils/hazardVotes.js';
import {
  addDemoSessionHazard,
  applyDemoOverlayToHazards,
  getDemoSessionHazardSnapshot,
  getDemoSessionHazardVote,
  recordDemoSessionHazardVote,
} from '../utils/demoSessionOverlay.js';

const MAP_AUTO_LOCATION_KEY = 'driver_ping_map_auto_location';

export type HazardKind = 'pothole' | 'accident' | 'traffic' | 'alert';

export interface MapHazardPin {
  id: string;
  kind: HazardKind;
  title: string;
  description: string;
  area: string;
  province: string;
  lat: number;
  lon: number;
  severity: 'low' | 'medium' | 'high';
  confirmations: number;
  falseReportCount?: number;
  beingSolvedCount?: number;
  imageUrl?: string | null;
  createdAt: string;
  isUserPinned?: boolean;
  canDelete?: boolean;
}

interface GeocodePlace {
  label: string;
  shortLabel: string;
  streetLabel?: string;
  lat: number;
  lon: number;
  provinceName?: string;
  source?: string;
}

interface RouteStep {
  instruction: string;
  distanceMeters: number;
  durationSeconds: number;
  name?: string;
  lat?: number;
  lon?: number;
}

interface ComputedRoute {
  source: string;
  profile: 'driving-car' | 'foot-walking';
  distanceMeters: number;
  durationSeconds: number;
  coordinates: [number, number][];
  steps: RouteStep[];
}

interface LiveRouteMapProps {
  onClose: () => void;
  provinceFilter: string;
  onProvinceFilterChange: (province: string) => void;
  initialHazard?: MapHazardPin | null;
  initialCommunityDraft?: CommunityDraft | null;
  onHazardsChanged?: () => void;
}

const PROVINCE_VIEWPORTS: Record<string, { label: string; center: [number, number]; zoom: number }> = {
  ALL: { label: 'All RSA', center: [-28.8, 24.8], zoom: 5 },
  GP: { label: 'GP', center: [-26.14, 28.08], zoom: 10 },
  WC: { label: 'WC', center: [-33.92, 18.49], zoom: 11 },
  KZN: { label: 'KZN', center: [-29.82, 30.98], zoom: 11 },
  EC: { label: 'EC', center: [-33.95, 25.58], zoom: 11 },
  FS: { label: 'FS', center: [-29.12, 26.2], zoom: 11 },
  MP: { label: 'MP', center: [-25.47, 30.85], zoom: 10 },
  LP: { label: 'LP', center: [-23.91, 29.45], zoom: 10 },
  NW: { label: 'NW', center: [-25.67, 27.24], zoom: 10 },
  NC: { label: 'NC', center: [-28.73, 24.76], zoom: 10 },
};

function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters <= 0) return '0 m';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '1 min';
  const totalMins = Math.max(1, Math.round(seconds / 60));
  if (totalMins < 60) return `${totalMins} min`;
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  return mins > 0 ? `${hrs} hr ${mins} min` : `${hrs} hr`;
}

function formatExactCoords(lat: number, lon: number): string {
  return `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
}

function timeAgo(iso: string): string {
  const diffMins = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (diffMins < 60) return `${diffMins}m ago`;
  const hrs = Math.round(diffMins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

function resolveProvinceFromName(name?: string, fallback?: string): string {
  const lower = (name || '').toLowerCase();
  if (lower.includes('gauteng')) return 'GP';
  if (lower.includes('western cape')) return 'WC';
  if (lower.includes('kwazulu')) return 'KZN';
  if (lower.includes('eastern cape')) return 'EC';
  if (lower.includes('free state')) return 'FS';
  if (lower.includes('mpumalanga')) return 'MP';
  if (lower.includes('limpopo')) return 'LP';
  if (lower.includes('north west')) return 'NW';
  if (lower.includes('northern cape')) return 'NC';
  return fallback && fallback !== 'ALL' ? fallback : 'GP';
}

// Compute crisp metric scale labels matching the reference map scale bar
function computeScaleLabels(map: L.Map): { mid: string; max: string; widthPx: number } {
  const size = map.getSize();
  const y = Math.round(size.y / 2);
  const p1 = map.containerPointToLatLng([0, y]);
  const p2 = map.containerPointToLatLng([110, y]);
  const rawMeters = p1.distanceTo(p2);
  const steps = [100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 200000, 500000];
  let chosen = steps[steps.length - 1];
  for (const s of steps) {
    if (s >= rawMeters * 0.75) {
      chosen = s;
      break;
    }
  }
  const widthPx = Math.max(76, Math.min(130, Math.round((chosen / Math.max(rawMeters, 1)) * 110)));
  const fmt = (m: number) => (m >= 1000 ? `${m / 1000} km` : `${m} m`);
  return {
    mid: fmt(chosen / 2),
    max: fmt(chosen),
    widthPx,
  };
}

// Dark charcoal circular teardrop pins displaying the incident icon
function buildHazardIcon(kind: HazardKind, selected: boolean): L.DivIcon {
  const accent: Record<HazardKind, string> = {
    pothole: '#FBBF24',
    accident: '#F87171',
    traffic: '#60A5FA',
    alert: '#C084FC',
  };
  const iconColor = accent[kind] || accent.alert;
  const size = selected ? 38 : 32;
  const iconPx = selected ? 18 : 15;
  const border = selected ? '2.5px solid #111827' : '2px solid #FFFFFF';
  const shadow = selected
    ? '0 0 0 4px rgba(137,243,88,0.65), 0 6px 14px rgba(0,0,0,0.34)'
    : '0 3px 10px rgba(0,0,0,0.28)';

  const svgByKind: Record<HazardKind, string> = {
    accident:
      '<path d="M7 18v-6a5 5 0 1 1 10 0v6"/><path d="M5 21a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-1a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2z"/><path d="M21 12h1"/><path d="M18.5 4.5 18 5"/><path d="M2 12h1"/><path d="M12 2v1"/><path d="m4.9 4.9.7.7"/><path d="M12 12v6"/>',
    pothole:
      '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
    traffic:
      '<path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/>',
    alert:
      '<circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/>',
  };

  const innerPaths = svgByKind[kind] || svgByKind.alert;
  const iconSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${iconPx}" height="${iconPx}" viewBox="0 0 24 24" fill="none" stroke="${iconColor}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:block;transform:rotate(45deg);">${innerPaths}</svg>`;

  return L.divIcon({
    className: 'dp-hazard-marker',
    iconSize: [size, size],
    iconAnchor: [size / 2, Math.round(size * 1.207 - 1.6)],
    html: `<div style="position:relative;width:${size}px;height:${size}px;border-radius:9999px 9999px 9999px 4px;transform:rotate(-45deg);background:#1C241E;border:${border};box-shadow:${shadow};display:flex;align-items:center;justify-content:center;">${iconSvg}</div>`,
  });
}

function buildEndpointIcon(kind: 'origin' | 'dest'): L.DivIcon {
  if (kind === 'origin') {
    return L.divIcon({
      className: 'dp-route-origin',
      iconSize: [22, 22],
      iconAnchor: [11, 11],
      html: `<div style="width:22px;height:22px;border-radius:9999px;background:rgba(26,115,232,0.24);display:flex;align-items:center;justify-content:center;"><div style="width:12px;height:12px;border-radius:9999px;background:#1A73E8;border:2.5px solid #FFFFFF;box-shadow:0 2px 6px rgba(0,0,0,0.35);"></div></div>`,
    });
  }
  return L.divIcon({
    className: 'dp-route-dest',
    iconSize: [28, 28],
    iconAnchor: [14, 32],
    html: `<div style="width:28px;height:28px;border-radius:9999px 9999px 9999px 4px;transform:rotate(-45deg);background:#D93025;border:2.5px solid #FFFFFF;box-shadow:0 4px 12px rgba(0,0,0,0.35);display:flex;align-items:center;justify-content:center;"><span style="transform:rotate(45deg);color:#fff;font-weight:800;font-size:11px;font-family:system-ui,sans-serif;">B</span></div>`,
  });
}

function renderDirectionArrow(instruction: string) {
  const lower = (instruction || '').toLowerCase();
  if (lower.includes('arrive') || lower.includes('destination')) {
    return <Flag className="w-6 h-6" />;
  }
  if (lower.includes('uturn') || lower.includes('u-turn')) {
    return <RotateCcw className="w-6 h-6" />;
  }
  if (lower.includes('roundabout') || lower.includes('rotary')) {
    return <RotateCw className="w-6 h-6" />;
  }
  if (lower.includes('slight left') || lower.includes('bear left') || lower.includes('keep left')) {
    return <ArrowUpLeft className="w-6 h-6" />;
  }
  if (lower.includes('slight right') || lower.includes('bear right') || lower.includes('keep right')) {
    return <ArrowUpRight className="w-6 h-6" />;
  }
  if (lower.includes('left')) {
    return <CornerUpLeft className="w-6 h-6" />;
  }
  if (lower.includes('right')) {
    return <CornerUpRight className="w-6 h-6" />;
  }
  return <ArrowUp className="w-6 h-6" />;
}

export function LiveRouteMap({
  onClose,
  provinceFilter,
  onProvinceFilterChange,
  initialHazard = null,
  initialCommunityDraft = null,
  onHazardsChanged,
}: LiveRouteMapProps) {
  const { user, authToken, isDemoAccount, openAuthPrompt, emergencyContacts } = useApp();
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const hazardLayerRef = useRef<L.LayerGroup | null>(null);
  const pendingPinLayerRef = useRef<L.LayerGroup | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const userLocationLayerRef = useRef<L.LayerGroup | null>(null);
  const streetTileLayerRef = useRef<L.TileLayer | null>(null);

  const [mapReady, setMapReady] = useState(false);
  const [isLocatingUser, setIsLocatingUser] = useState(false);
  const [scaleBar, setScaleBar] = useState<{ mid: string; max: string; widthPx: number }>({
    mid: '50 km',
    max: '100 km',
    widthPx: 98,
  });

  // Maps-only GPS permission state
  const [geoPermission, setGeoPermission] = useState<'granted' | 'prompt' | 'denied' | 'unsupported'>('prompt');
  const [userGeoCoords, setUserGeoCoords] = useState<{ lat: number; lon: number; accuracy?: number } | null>(null);

  // Filters & Hazards
  const [kindFilter, setKindFilter] = useState<'all' | 'pothole' | 'accident' | 'alert'>('all');
  const [cityFilter, setCityFilter] = useState<string>('ALL');
  const [hazards, setHazards] = useState<MapHazardPin[]>([]);
  const [allHazards, setAllHazards] = useState<MapHazardPin[]>([]);
  const allHazardsRef = useRef<MapHazardPin[]>([]);
  allHazardsRef.current = allHazards;
  const [selectedHazard, setSelectedHazard] = useState<MapHazardPin | null>(null);
  const [resolvedAddresses, setResolvedAddresses] = useState<Record<string, string>>({});
  const [resolvingAddressForId, setResolvingAddressForId] = useState<string | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [hazardVotes, setHazardVotes] = useState<Record<string, HazardVoteSelection>>(() =>
    getStoredHazardVotes()
  );

  // Filter modal draft & device location state (matches Community Hub filter modal)
  const [draftProvince, setDraftProvince] = useState<string>(() => toSAProvinceCode(provinceFilter || 'ALL'));
  const [draftCity, setDraftCity] = useState<string>('ALL');
  const [draftCustomCity, setDraftCustomCity] = useState<string>('');
  const [isDetectingLocation, setIsDetectingLocation] = useState(false);
  const [autoAdjustLocation, setAutoAdjustLocation] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return localStorage.getItem(MAP_AUTO_LOCATION_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [locationDetectStatus, setLocationDetectStatus] = useState<LocationDetectStatus | null>(null);
  const lastGeocodedCoordsRef = useRef<{ lat: number; lon: number } | null>(null);
  const skipCityResetRef = useRef(false);
  const skipProvinceFlyToRef = useRef(false);

  // Floating Popovers & Drawers
  const [showFiltersPanel, setShowFiltersPanel] = useState(false);
  const [showRoutePlanner, setShowRoutePlanner] = useState(false);
  const [isAlertListExpanded, setIsAlertListExpanded] = useState(false);

  // Top Search Bar State
  const [areaSearchQuery, setAreaSearchQuery] = useState('');
  const [areaSuggestions, setAreaSuggestions] = useState<GeocodePlace[]>([]);
  const [isSearchingArea, setIsSearchingArea] = useState(false);
  const [searchedAreaPlace, setSearchedAreaPlace] = useState<GeocodePlace | null>(null);

  // Route Planner State (FreeRoute)
  const [originQuery, setOriginQuery] = useState('Your location');
  const [destQuery, setDestQuery] = useState('');
  const [originPlace, setOriginPlace] = useState<GeocodePlace | null>(null);
  const [destPlace, setDestPlace] = useState<GeocodePlace | null>(null);
  const [originSuggestions, setOriginSuggestions] = useState<GeocodePlace[]>([]);
  const [destSuggestions, setDestSuggestions] = useState<GeocodePlace[]>([]);
  const [activeRouteField, setActiveRouteField] = useState<'origin' | 'dest' | null>(null);
  const [routeProfile, setRouteProfile] = useState<'driving-car' | 'foot-walking'>('driving-car');
  const [isCalculatingRoute, setIsCalculatingRoute] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [activeRoute, setActiveRoute] = useState<ComputedRoute | null>(null);
  const [showSteps, setShowSteps] = useState(false);
  const [isNavigatingTrip, setIsNavigatingTrip] = useState(false);
  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const tripFollowsUserRef = useRef(true);
  const lastFittedRouteRef = useRef<ComputedRoute | null>(null);
  const wasNavigatingRef = useRef(false);

  // Tap-to-Pin Hazard Mode
  const [isPinMode, setIsPinMode] = useState(Boolean(initialCommunityDraft));
  const [isAwaitingMapPick, setIsAwaitingMapPick] = useState(false);
  const [pendingPinCoords, setPendingPinCoords] = useState<{
    lat: number;
    lon: number;
    area: string;
    province?: string;
  } | null>(() =>
    initialCommunityDraft &&
    initialCommunityDraft.lat !== null &&
    initialCommunityDraft.lon !== null
      ? {
          lat: initialCommunityDraft.lat,
          lon: initialCommunityDraft.lon,
          area:
            initialCommunityDraft.area ||
            formatExactCoords(initialCommunityDraft.lat, initialCommunityDraft.lon),
          province: initialCommunityDraft.province || undefined,
        }
      : null
  );
  const [pinKind, setPinKind] = useState<'pothole' | 'accident' | 'alert'>(
    initialCommunityDraft?.kind || 'pothole'
  );
  const [pinOtherType, setPinOtherType] = useState(initialCommunityDraft?.otherType || '');
  const [pinTitle, setPinTitle] = useState(initialCommunityDraft?.title || '');
  const [pinDescription, setPinDescription] = useState(initialCommunityDraft?.description || '');
  const [pinAccidentPlate, setPinAccidentPlate] = useState('');
  const [pinImageUrl, setPinImageUrl] = useState<string | null>(
    initialCommunityDraft?.imageUrl || null
  );
  const [isSubmittingPin, setIsSubmittingPin] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);
  const [lastAccidentDispatch, setLastAccidentDispatch] = useState<{
    hazardId: string;
    plate?: string;
    summary: AccidentDispatchSummary;
  } | null>(null);
  const communityDraftIdRef = useRef<string>(initialCommunityDraft?.id || createDraftId());

  const isPinModeRef = useRef(isPinMode);
  const isAwaitingMapPickRef = useRef(isAwaitingMapPick);
  const isNavigatingTripRef = useRef(isNavigatingTrip);
  const lastMarkerClickAtRef = useRef(0);
  const pinLookupSeqRef = useRef(0);
  const suppressAreaAutocompleteForRef = useRef<string | null>(null);
  const overlayOpenRef = useRef(false);
  overlayOpenRef.current =
    showFiltersPanel ||
    areaSuggestions.length > 0 ||
    Boolean(searchedAreaPlace);

  const snapAndPlacePendingPin = async (
    rawLat: number,
    rawLon: number,
    options: {
      fallbackArea?: string;
      fallbackProvince?: string;
      flyZoom?: number;
    } = {}
  ) => {
    const seq = ++pinLookupSeqRef.current;
    const { fallbackArea, fallbackProvince, flyZoom } = options;

    setPendingPinCoords({
      lat: rawLat,
      lon: rawLon,
      area: fallbackArea || formatExactCoords(rawLat, rawLon),
      province: fallbackProvince,
    });
    if (flyZoom && mapRef.current) {
      focusIncidentOnMap(rawLat, rawLon, flyZoom);
    }

    let snappedLat = rawLat;
    let snappedLon = rawLon;
    let snappedRoadName: string | undefined;

    try {
      const snapRes = await fetch(`/api/map/snap?lat=${rawLat}&lon=${rawLon}`);
      if (seq !== pinLookupSeqRef.current) return;
      if (snapRes.ok) {
        const snapData = await snapRes.json();
        const sLat = Number(snapData?.lat);
        const sLon = Number(snapData?.lon);
        if (Number.isFinite(sLat) && Number.isFinite(sLon)) {
          snappedLat = sLat;
          snappedLon = sLon;
          snappedRoadName =
            typeof snapData?.roadName === 'string' && snapData.roadName.trim()
              ? snapData.roadName.trim()
              : undefined;
          setPendingPinCoords({
            lat: snappedLat,
            lon: snappedLon,
            area: fallbackArea || snappedRoadName || formatExactCoords(snappedLat, snappedLon),
            province: fallbackProvince,
          });
          if (flyZoom && mapRef.current) {
            focusIncidentOnMap(snappedLat, snappedLon, flyZoom);
          }
        }
      }
    } catch {
      // Keep raw coordinates if snap endpoint is unreachable
    }

    try {
      const revRes = await fetch(`/api/map/reverse?lat=${snappedLat}&lon=${snappedLon}`);
      if (seq !== pinLookupSeqRef.current) return;
      if (revRes.ok) {
        const data = await revRes.json();
        const exactAddress =
          data?.place?.streetLabel || data?.place?.label || data?.place?.shortLabel;
        setPendingPinCoords({
          lat: snappedLat,
          lon: snappedLon,
          area:
            exactAddress ||
            fallbackArea ||
            snappedRoadName ||
            formatExactCoords(snappedLat, snappedLon),
          province: resolveProvinceFromName(data?.place?.provinceName, fallbackProvince),
        });
      }
    } catch {
      // Keep coordinate/road-name fallback
    }
  };
  const snapAndPlacePendingPinRef = useRef(snapAndPlacePendingPin);
  snapAndPlacePendingPinRef.current = snapAndPlacePendingPin;

  useEffect(() => {
    isNavigatingTripRef.current = isNavigatingTrip;
  }, [isNavigatingTrip]);

  useEffect(() => {
    isPinModeRef.current = isPinMode;
    isAwaitingMapPickRef.current = isAwaitingMapPick;
    if (mapContainerRef.current) {
      mapContainerRef.current.style.cursor = isPinMode && isAwaitingMapPick ? 'crosshair' : '';
    }
  }, [isPinMode, isAwaitingMapPick]);

  useEffect(() => {
    if (skipCityResetRef.current) {
      skipCityResetRef.current = false;
      return;
    }
    setCityFilter('ALL');
  }, [provinceFilter]);

  // 1. Initialize Leaflet Map
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || mapRef.current) return;

    const initial = PROVINCE_VIEWPORTS[provinceFilter] || PROVINCE_VIEWPORTS.ALL;
    const map = L.map(container, {
      center: initial.center,
      zoom: initial.zoom,
      zoomControl: false,
      attributionControl: false,
    });

    const streetLayer = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
      {
        maxZoom: 19,
        attribution: '&copy; Esri · FreeRoute',
      }
    ).addTo(map);

    const osmFallback = L.tileLayer('https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png', {
      subdomains: 'abc',
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
    });

    streetLayer.on('tileerror', () => {
      if (!map.hasLayer(osmFallback)) {
        osmFallback.addTo(map);
      }
    });

    const hazardLayer = L.layerGroup().addTo(map);
    const pendingPinLayer = L.layerGroup().addTo(map);
    const routeLayer = L.layerGroup().addTo(map);
    const userLocationLayer = L.layerGroup().addTo(map);

    const updateScale = () => {
      setScaleBar(computeScaleLabels(map));
    };
    map.on('zoomend moveend', updateScale);

    map.on('click', async (ev: L.LeafletMouseEvent) => {
      if (Date.now() - lastMarkerClickAtRef.current < 250) return;

      const hadOverlayOpen = overlayOpenRef.current;
      setShowFiltersPanel(false);
      setActiveRouteField(null);
      setAreaSuggestions([]);
      setSearchedAreaPlace(null);

      if (hadOverlayOpen || isNavigatingTripRef.current) return;

      const { lat, lng } = ev.latlng;
      setSelectedHazard(null);
      setShowRoutePlanner(false);
      setIsAlertListExpanded(false);
      setIsPinMode(true);
      if (!isPinModeRef.current || isAwaitingMapPickRef.current) {
        setIsAwaitingMapPick(true);
      }
      setPinError(null);
      void snapAndPlacePendingPinRef.current(lat, lng);
    });

    mapRef.current = map;
    hazardLayerRef.current = hazardLayer;
    pendingPinLayerRef.current = pendingPinLayer;
    routeLayerRef.current = routeLayer;
    userLocationLayerRef.current = userLocationLayer;
    streetTileLayerRef.current = streetLayer;
    setScaleBar(computeScaleLabels(map));
    setMapReady(true);

    const resizeTimer = setTimeout(() => {
      map.invalidateSize();
      setScaleBar(computeScaleLabels(map));
    }, 150);

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            map.invalidateSize();
          })
        : null;
    if (resizeObserver) {
      resizeObserver.observe(container);
    }

    return () => {
      clearTimeout(resizeTimer);
      resizeObserver?.disconnect();
      map.remove();
      mapRef.current = null;
      hazardLayerRef.current = null;
      pendingPinLayerRef.current = null;
      routeLayerRef.current = null;
      userLocationLayerRef.current = null;
      streetTileLayerRef.current = null;
      setMapReady(false);
    };
  }, []);

  // 2b. Check browser geolocation permission ONLY while Maps is open
  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoPermission('unsupported');
      return;
    }

    let cancelled = false;
    let permStatus: PermissionStatus | null = null;

    const handlePermissionChange = () => {
      if (cancelled || !permStatus) return;
      const state = permStatus.state;
      setGeoPermission(state);
      if (state !== 'granted') {
        setUserGeoCoords(null);
      }
    };

    const initPermissionCheck = async () => {
      if (!navigator.permissions?.query) return;
      try {
        permStatus = await navigator.permissions.query({ name: 'geolocation' as PermissionName });
        if (cancelled) return;
        setGeoPermission(permStatus.state);
        permStatus.addEventListener('change', handlePermissionChange);

        if (permStatus.state === 'granted') {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              if (cancelled) return;
              const lat = pos.coords.latitude;
              const lon = pos.coords.longitude;
              setUserGeoCoords({ lat, lon, accuracy: pos.coords.accuracy });
              setOriginPlace((prev) =>
                prev ?? { label: 'Your location', shortLabel: 'Your location', lat, lon }
              );
            },
            () => {
              // Ignore passive read failure
            },
            { enableHighAccuracy: false, timeout: 4000, maximumAge: 60000 }
          );
        }
      } catch {
        // Fallback where Permissions API omits geolocation
      }
    };

    void initPermissionCheck();

    return () => {
      cancelled = true;
      permStatus?.removeEventListener('change', handlePermissionChange);
    };
  }, []);

  // 2c. Render live blue GPS dot when user location is granted for Maps
  useEffect(() => {
    const layer = userLocationLayerRef.current;
    if (!layer || !mapReady) return;
    layer.clearLayers();
    if (!userGeoCoords) return;

    if (userGeoCoords.accuracy && userGeoCoords.accuracy < 2000) {
      L.circle([userGeoCoords.lat, userGeoCoords.lon], {
        radius: Math.min(userGeoCoords.accuracy, 400),
        color: '#1A73E8',
        weight: 1,
        opacity: 0.35,
        fillColor: '#1A73E8',
        fillOpacity: 0.12,
        interactive: false,
      }).addTo(layer);
    }

    L.marker([userGeoCoords.lat, userGeoCoords.lon], {
      icon: buildEndpointIcon('origin'),
      interactive: false,
    }).addTo(layer);
  }, [userGeoCoords, mapReady]);

  const focusIncidentOnMap = (lat: number, lon: number, zoom = 17) => {
    const map = mapRef.current;
    if (!map) return;
    try {
      const targetPoint = map.project([lat, lon], zoom);
      // Offset center downward slightly so the bottom detail sheet leaves the pin in clear view
      const offsetCenter = map.unproject(targetPoint.add([0, 95]), zoom);
      map.flyTo(offsetCenter, zoom, { duration: 0.65 });
    } catch {
      map.flyTo([lat, lon], zoom, { duration: 0.65 });
    }
  };

  // Resolve and cache exact street-level address whenever an incident pin is selected
  useEffect(() => {
    if (!selectedHazard) return;
    const { id, lat, lon } = selectedHazard;
    if (resolvedAddresses[id]) return;

    let cancelled = false;
    setResolvingAddressForId(id);

    fetch(`/api/map/reverse?lat=${lat}&lon=${lon}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled) return;
        const street = data?.place?.streetLabel || data?.place?.label || data?.place?.shortLabel;
        if (street) {
          setResolvedAddresses((prev) => ({ ...prev, [id]: street }));
        }
      })
      .catch(() => {
        // Fallback to stored area + coordinates
      })
      .finally(() => {
        if (!cancelled) {
          setResolvingAddressForId((prev) => (prev === id ? null : prev));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedHazard, resolvedAddresses]);

  const handleRouteToIncident = async (hazard: MapHazardPin) => {
    const label = resolvedAddresses[hazard.id] || hazard.area;
    const incidentDest: GeocodePlace = {
      label,
      shortLabel: label,
      lat: hazard.lat,
      lon: hazard.lon,
    };

    setDestPlace(incidentDest);
    setDestQuery(label);
    setRouteError(null);
    setShowFiltersPanel(false);
    setIsAlertListExpanded(false);
    setSearchedAreaPlace(null);
    setSelectedHazard(null);
    setShowRoutePlanner(true);

    if (originPlace) {
      await calculateRouteBetween(originPlace, incidentDest);
      return;
    }

    if (userGeoCoords) {
      const origin: GeocodePlace = {
        label: 'Your location',
        shortLabel: 'Your location',
        lat: userGeoCoords.lat,
        lon: userGeoCoords.lon,
      };
      setOriginPlace(origin);
      setOriginQuery('Your location');
      await calculateRouteBetween(origin, incidentDest);
      return;
    }

    if (
      typeof navigator !== 'undefined' &&
      navigator.geolocation &&
      geoPermission !== 'denied' &&
      geoPermission !== 'unsupported'
    ) {
      setIsCalculatingRoute(true);
      try {
        const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, {
            enableHighAccuracy: true,
            timeout: 4000,
            maximumAge: 30000,
          });
        });
        const origin: GeocodePlace = {
          label: 'Your location',
          shortLabel: 'Your location',
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
        };
        setGeoPermission('granted');
        setUserGeoCoords({ lat: pos.coords.latitude, lon: pos.coords.longitude, accuracy: pos.coords.accuracy });
        setOriginPlace(origin);
        setOriginQuery('Your location');
        await calculateRouteBetween(origin, incidentDest);
        return;
      } catch (err: any) {
        if (err?.code === 1) {
          setGeoPermission('denied');
        }
        setIsCalculatingRoute(false);
      }
    }
  };

  // 3. Fly to selected province when filter changes (unless focused on an initial hazard or draft)
  const initialHazardAppliedRef = useRef(false);
  const initialDraftAppliedRef = useRef(false);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    if (initialCommunityDraft && !initialDraftAppliedRef.current) {
      initialDraftAppliedRef.current = true;
      communityDraftIdRef.current = initialCommunityDraft.id;
      setPinKind(initialCommunityDraft.kind);
      setPinOtherType(initialCommunityDraft.otherType);
      setPinTitle(initialCommunityDraft.title);
      setPinDescription(initialCommunityDraft.description);
      setPinImageUrl(initialCommunityDraft.imageUrl);
      setIsPinMode(true);
      setIsAwaitingMapPick(false);
      setPinError(null);
      if (initialCommunityDraft.lat !== null && initialCommunityDraft.lon !== null) {
        void snapAndPlacePendingPinRef.current(
          initialCommunityDraft.lat,
          initialCommunityDraft.lon,
          {
            fallbackArea:
              initialCommunityDraft.area ||
              formatExactCoords(initialCommunityDraft.lat, initialCommunityDraft.lon),
            fallbackProvince: initialCommunityDraft.province || undefined,
            flyZoom: 17,
          }
        );
      }
      return;
    }

    if (initialHazard && !initialHazardAppliedRef.current) {
      initialHazardAppliedRef.current = true;
      setSelectedHazard(initialHazard);
      focusIncidentOnMap(initialHazard.lat, initialHazard.lon, 17);
      return;
    }

    if (skipProvinceFlyToRef.current) {
      skipProvinceFlyToRef.current = false;
      return;
    }

    const viewport = PROVINCE_VIEWPORTS[provinceFilter] || PROVINCE_VIEWPORTS.ALL;
    map.flyTo(viewport.center, viewport.zoom, { duration: 0.7 });
  }, [provinceFilter, mapReady, initialHazard, initialCommunityDraft]);

  // Auto-save Community Hub pin progress into Drafts
  useEffect(() => {
    if (isSubmittingPin) return;
    if (!isPinMode && !pendingPinCoords) return;

    const draft: CommunityDraft = {
      id: communityDraftIdRef.current,
      draftType: 'community',
      kind: pinKind,
      otherType: pinOtherType,
      title: pinTitle,
      description: pinDescription,
      area: pendingPinCoords?.area || '',
      province: pendingPinCoords?.province || (provinceFilter === 'ALL' ? 'GP' : provinceFilter),
      lat: pendingPinCoords?.lat ?? null,
      lon: pendingPinCoords?.lon ?? null,
      imageUrl: pinImageUrl,
      updatedAt: Date.now(),
    };
    if (!draftHasProgress(draft)) return;
    upsertDraft(draft);
  }, [
    isPinMode,
    pendingPinCoords,
    pinKind,
    pinOtherType,
    pinTitle,
    pinDescription,
    pinImageUrl,
    provinceFilter,
    isSubmittingPin,
  ]);

  // 3b. Reset selected incident & zoom back out to the full South African map
  const handleResetSouthAfricaMap = () => {
    setSelectedHazard(null);
    setLastAccidentDispatch(null);
    setCityFilter('ALL');
    setKindFilter('all');
    setSearchedAreaPlace(null);
    setAreaSearchQuery('');
    setShowFiltersPanel(false);
    setIsAlertListExpanded(false);
    if (provinceFilter !== 'ALL') {
      onProvinceFilterChange('ALL');
    }
    const rsaViewport = PROVINCE_VIEWPORTS.ALL;
    if (mapRef.current) {
      mapRef.current.flyTo(rsaViewport.center, rsaViewport.zoom, { duration: 0.7 });
    }
  };

  // 4. Load live hazards from server
  const fetchHazards = async () => {
    try {
      const params = new URLSearchParams({
        province: provinceFilter || 'ALL',
        kind: kindFilter,
        voterId: getClientVoterId(),
      });
      const headers: Record<string, string> = {};
      if (authToken) {
        headers['Authorization'] = `Bearer ${authToken}`;
      }
      const [filteredRes, allRes] = await Promise.all([
        fetch(`/api/map/hazards?${params.toString()}`, { headers }),
        provinceFilter === 'ALL' && kindFilter === 'all'
          ? Promise.resolve(null)
          : fetch(`/api/map/hazards?province=ALL&kind=all`, { headers }),
      ]);

      if (filteredRes.ok) {
        const data = await filteredRes.json();
        const rows: MapHazardPin[] = Array.isArray(data?.hazards) ? data.hazards : [];
        if (isDemoAccount) {
          const overlaid = applyDemoOverlayToHazards(
            rows,
            data?.userVotes && typeof data.userVotes === 'object' ? data.userVotes : {}
          );
          const normProv = toSAProvinceCode(provinceFilter || 'ALL');
          const filtered = overlaid.hazards.filter((h) => {
            if (provinceFilter && provinceFilter !== 'ALL' && toSAProvinceCode(h.province) !== normProv) {
              return false;
            }
            if (kindFilter && kindFilter !== 'all' && h.kind !== kindFilter) {
              return false;
            }
            return true;
          });
          setHazards(filtered);
          setHazardVotes(overlaid.userVotes);
          if (!allRes) {
            setAllHazards(overlaid.hazards);
          }
        } else {
          setHazards(rows);
          if (data?.userVotes && typeof data.userVotes === 'object') {
            setHazardVotes(replaceAllStoredHazardVotes(data.userVotes));
          }
          if (!allRes) {
            setAllHazards(rows);
          }
        }
      }

      if (allRes && allRes.ok) {
        const allData = await allRes.json();
        const allRows: MapHazardPin[] = Array.isArray(allData?.hazards) ? allData.hazards : [];
        if (isDemoAccount) {
          setAllHazards(applyDemoOverlayToHazards(allRows, {}).hazards);
        } else {
          setAllHazards(allRows);
        }
      }
    } catch {
      // Ignore transient errors
    }
  };

  useEffect(() => {
    fetchHazards();
  }, [provinceFilter, kindFilter, authToken]);

  const visibleHazards =
    cityFilter === 'ALL'
      ? hazards
      : hazards.filter((h) => matchesCommunityCity(h, cityFilter));

  const persistAutoLocationPreference = (enabled: boolean) => {
    setAutoAdjustLocation(enabled);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(MAP_AUTO_LOCATION_KEY, enabled ? 'true' : 'false');
      } catch {
        // Ignore storage errors
      }
    }
  };

  const flyToProvinceAndCity = async (mapProvCode: string, city: string, coords?: { lat: number; lon: number }) => {
    if (coords && mapRef.current) {
      mapRef.current.flyTo([coords.lat, coords.lon], 12, { duration: 0.7 });
      return;
    }
    if (city === 'ALL') {
      const viewport = PROVINCE_VIEWPORTS[mapProvCode] || PROVINCE_VIEWPORTS.ALL;
      mapRef.current?.flyTo(viewport.center, viewport.zoom, { duration: 0.7 });
      return;
    }
    const matching = (allHazardsRef.current.length ? allHazardsRef.current : hazards).find(
      (h) => matchesCommunityProvince(h.province, mapProvCode) && matchesCommunityCity(h, city)
    );
    try {
      const provObj = SA_PROVINCES.find((p) => p.code === toSAProvinceCode(mapProvCode));
      const query = provObj ? `${city}, ${provObj.name}, South Africa` : `${city}, South Africa`;
      const res = await fetch(`/api/map/geocode?q=${encodeURIComponent(query)}&limit=1`);
      if (res.ok) {
        const data = await res.json();
        if (data?.places?.[0]) {
          mapRef.current?.flyTo([data.places[0].lat, data.places[0].lon], 12, { duration: 0.7 });
          return;
        }
      }
    } catch {
      // Fallback to matching hazard coordinates or province viewport
    }
    if (matching) {
      mapRef.current?.flyTo([matching.lat, matching.lon], 12, { duration: 0.7 });
    } else {
      const viewport = PROVINCE_VIEWPORTS[mapProvCode] || PROVINCE_VIEWPORTS.ALL;
      mapRef.current?.flyTo(viewport.center, viewport.zoom, { duration: 0.7 });
    }
  };

  const applyCoordinatesToMapFilter = async (
    lat: number,
    lon: number,
    accuracy?: number,
    options: { applyImmediately?: boolean; fromAutoWatch?: boolean } = {}
  ): Promise<boolean> => {
    const { applyImmediately = true, fromAutoWatch = false } = options;
    setGeoPermission('granted');
    setUserGeoCoords({ lat, lon, accuracy });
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
      const sourceHazards = allHazardsRef.current.length ? allHazardsRef.current : hazards;
      const cityOptions = getProvinceCityOptions(matchedProvCode, sourceHazards);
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
        const nextMapProv = toMapProvinceCode(matchedProvCode);
        if (nextMapProv !== provinceFilter) {
          skipCityResetRef.current = true;
          skipProvinceFlyToRef.current = true;
          onProvinceFilterChange(nextMapProv);
        }
        setCityFilter(resolvedCity);
        void flyToProvinceAndCity(nextMapProv, resolvedCity, { lat, lon });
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
      await applyCoordinatesToMapFilter(lat, lon, pos.coords.accuracy, {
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
        await applyCoordinatesToMapFilter(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy, {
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
        const ok = await applyCoordinatesToMapFilter(
          pos.coords.latitude,
          pos.coords.longitude,
          pos.coords.accuracy,
          { applyImmediately: true, fromAutoWatch: false }
        );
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
            ? 'Location access denied. Allow device location permission to keep alerts synced automatically.'
            : 'Could not read your device location right now. Please try again.',
        });
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 }
    );
  };

  const openMapFilterModal = () => {
    const currentSAProv = toSAProvinceCode(provinceFilter || 'ALL');
    setDraftProvince(currentSAProv);
    const sourceHazards = allHazards.length ? allHazards : hazards;
    const provCities = getProvinceCityOptions(currentSAProv, sourceHazards);
    if (cityFilter !== 'ALL' && !provCities.includes(cityFilter)) {
      setDraftCity('__other__');
      setDraftCustomCity(cityFilter);
    } else {
      setDraftCity(cityFilter);
      setDraftCustomCity('');
    }
    setLocationDetectStatus(null);
    setShowFiltersPanel(true);
    setShowRoutePlanner(false);
    setSelectedHazard(null);
    setIsAlertListExpanded(false);
    setSearchedAreaPlace(null);
  };

  const handleCenterOnUserLocation = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setRouteError('Location services are not supported by this browser.');
      return;
    }

    if (isNavigatingTrip) {
      tripFollowsUserRef.current = true;
    }
    const targetZoom = isNavigatingTrip ? 17 : 15;

    setRouteError(null);
    if (userGeoCoords && mapRef.current) {
      mapRef.current.flyTo([userGeoCoords.lat, userGeoCoords.lon], targetZoom, { duration: 0.65 });
    }

    setIsLocatingUser(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        setGeoPermission('granted');
        setUserGeoCoords({ lat, lon, accuracy: pos.coords.accuracy });
        setOriginPlace((prev) =>
          prev ?? { label: 'Your location', shortLabel: 'Your location', lat, lon }
        );
        setIsLocatingUser(false);
        mapRef.current?.flyTo([lat, lon], targetZoom, { duration: 0.65 });
      },
      (err) => {
        setIsLocatingUser(false);
        if (err.code === 1) {
          setGeoPermission('denied');
          setRouteError('Location access denied. Allow device location permission to center on your position.');
        } else if (!userGeoCoords) {
          setRouteError('Could not read your GPS position right now.');
        }
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 15000 }
    );
  };

  const handleApplyMapFilter = (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedCity =
      draftProvince === 'ALL'
        ? 'ALL'
        : draftCity === '__other__'
          ? draftCustomCity.trim() || 'ALL'
          : draftCity || 'ALL';
    const nextMapProv = toMapProvinceCode(draftProvince);
    if (resolvedCity !== cityFilter || nextMapProv !== provinceFilter) {
      persistAutoLocationPreference(false);
    }
    if (nextMapProv !== provinceFilter) {
      skipCityResetRef.current = true;
      if (resolvedCity !== 'ALL') {
        skipProvinceFlyToRef.current = true;
      }
      onProvinceFilterChange(nextMapProv);
    }
    setCityFilter(resolvedCity);
    if (resolvedCity !== 'ALL' || nextMapProv === provinceFilter) {
      void flyToProvinceAndCity(nextMapProv, resolvedCity);
    }
    setShowFiltersPanel(false);
  };

  const handleResetMapFilter = () => {
    persistAutoLocationPreference(false);
    lastGeocodedCoordsRef.current = null;
    setDraftProvince('ALL');
    setDraftCity('ALL');
    setDraftCustomCity('');
    setLocationDetectStatus(null);
    setCityFilter('ALL');
    onProvinceFilterChange('ALL');
    setShowFiltersPanel(false);
  };

  // 5. Render hazard markers onto Leaflet layer
  useEffect(() => {
    const layer = hazardLayerRef.current;
    if (!layer || !mapReady) return;
    layer.clearLayers();

    for (const h of visibleHazards) {
      const isSelected = selectedHazard?.id === h.id;
      if (isSelected) {
        L.circleMarker([h.lat, h.lon], {
          radius: 22,
          color: '#111827',
          weight: 2.5,
          opacity: 0.9,
          fillColor: '#89F358',
          fillOpacity: 0.25,
          interactive: false,
        }).addTo(layer);
      }

      const marker = L.marker([h.lat, h.lon], {
        icon: buildHazardIcon(h.kind, isSelected),
        zIndexOffset: isSelected ? 900 : 0,
      });
      marker.on('click', (ev) => {
        L.DomEvent.stopPropagation(ev);
        lastMarkerClickAtRef.current = Date.now();
        setSelectedHazard(h);
        setShowFiltersPanel(false);
        setShowRoutePlanner(false);
        setIsAlertListExpanded(false);
        setSearchedAreaPlace(null);
        focusIncidentOnMap(h.lat, h.lon, 17);
      });
      marker.addTo(layer);
    }
  }, [visibleHazards, selectedHazard, mapReady]);

  // 5b. Render live preview pin marker whenever user places/picks a new pin location
  useEffect(() => {
    const layer = pendingPinLayerRef.current;
    if (!layer || !mapReady) return;
    layer.clearLayers();

    if (!pendingPinCoords) return;

    L.circleMarker([pendingPinCoords.lat, pendingPinCoords.lon], {
      radius: 22,
      color: '#89F358',
      weight: 2.5,
      opacity: 0.9,
      fillColor: '#89F358',
      fillOpacity: 0.22,
      interactive: false,
    }).addTo(layer);

    const previewMarker = L.marker([pendingPinCoords.lat, pendingPinCoords.lon], {
      icon: buildHazardIcon(pinKind, true),
      draggable: true,
      zIndexOffset: 1000,
    }).addTo(layer);

    previewMarker.on('click', (ev) => {
      L.DomEvent.stopPropagation(ev);
      lastMarkerClickAtRef.current = Date.now();
    });

    previewMarker.on('dragend', () => {
      lastMarkerClickAtRef.current = Date.now();
      const pos = previewMarker.getLatLng();
      void snapAndPlacePendingPinRef.current(pos.lat, pos.lng);
    });
  }, [pendingPinCoords, pinKind, mapReady]);

  // 6. Render active route polyline, endpoints, and live turn highlight
  useEffect(() => {
    const layer = routeLayerRef.current;
    const map = mapRef.current;
    if (!layer || !map || !mapReady) return;
    layer.clearLayers();

    if (!activeRoute || activeRoute.coordinates.length < 2) {
      lastFittedRouteRef.current = null;
      wasNavigatingRef.current = false;
      return;
    }

    L.polyline(activeRoute.coordinates, {
      color: '#1E3A8A',
      weight: isNavigatingTrip ? 10 : 8,
      opacity: 0.92,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(layer);

    const line = L.polyline(activeRoute.coordinates, {
      color: '#1D4ED8',
      weight: isNavigatingTrip ? 6 : 5,
      opacity: 0.98,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(layer);

    const start = activeRoute.coordinates[0];
    const end = activeRoute.coordinates[activeRoute.coordinates.length - 1];
    L.marker(start, { icon: buildEndpointIcon('origin') }).addTo(layer);
    L.marker(end, { icon: buildEndpointIcon('dest') }).addTo(layer);

    if (isNavigatingTrip) {
      const currentStep = activeRoute.steps[currentStepIndex];
      if (currentStep?.lat !== undefined && currentStep?.lon !== undefined) {
        L.circleMarker([currentStep.lat, currentStep.lon], {
          radius: 11,
          color: '#111827',
          weight: 3,
          fillColor: '#89F358',
          fillOpacity: 1,
          interactive: false,
        }).addTo(layer);
      }
    } else if (lastFittedRouteRef.current !== activeRoute || wasNavigatingRef.current) {
      map.fitBounds(line.getBounds(), {
        paddingTopLeft: [40, 140],
        paddingBottomRight: [40, 210],
        maxZoom: 15,
      });
    }

    lastFittedRouteRef.current = activeRoute;
    wasNavigatingRef.current = isNavigatingTrip;
  }, [activeRoute, mapReady, isNavigatingTrip, currentStepIndex]);

  // 6b. Live GPS watch while navigating an active trip
  useEffect(() => {
    if (!isNavigatingTrip || !activeRoute) return;
    if (
      typeof navigator === 'undefined' ||
      !navigator.geolocation ||
      geoPermission === 'denied' ||
      geoPermission === 'unsupported'
    ) {
      return;
    }

    let cancelled = false;
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        if (cancelled) return;
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        setGeoPermission('granted');
        setUserGeoCoords({ lat, lon, accuracy: pos.coords.accuracy });

        if (tripFollowsUserRef.current && mapRef.current) {
          mapRef.current.flyTo([lat, lon], 17, { duration: 0.55 });
        }

        setCurrentStepIndex((idx) => {
          const nextStep = activeRoute.steps[idx + 1];
          if (
            nextStep &&
            nextStep.lat !== undefined &&
            nextStep.lon !== undefined &&
            getDistanceKm(lat, lon, nextStep.lat, nextStep.lon) * 1000 <= 50
          ) {
            return idx + 1;
          }
          return idx;
        });
      },
      (err) => {
        if (cancelled) return;
        if (err.code === 1) {
          setGeoPermission('denied');
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 }
    );

    return () => {
      cancelled = true;
      navigator.geolocation.clearWatch(watchId);
    };
  }, [isNavigatingTrip, activeRoute, geoPermission]);

  // 7a. Debounced Top "Map area" search suggestions
  useEffect(() => {
    const q = areaSearchQuery.trim();
    if (
      q.length < 2 ||
      (searchedAreaPlace && searchedAreaPlace.shortLabel === q) ||
      suppressAreaAutocompleteForRef.current === q
    ) {
      setAreaSuggestions([]);
      setIsSearchingArea(false);
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    setIsSearchingArea(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/map/geocode?q=${encodeURIComponent(q)}&limit=5`, {
          signal: controller.signal,
        });
        if (res.ok && !cancelled && suppressAreaAutocompleteForRef.current !== q) {
          const data = await res.json();
          if (!cancelled && suppressAreaAutocompleteForRef.current !== q) {
            setAreaSuggestions(Array.isArray(data?.places) ? data.places : []);
          }
        }
      } catch {
        if (!cancelled) {
          setAreaSuggestions([]);
        }
      } finally {
        if (!cancelled) {
          setIsSearchingArea(false);
        }
      }
    }, 260);
    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(timer);
    };
  }, [areaSearchQuery, searchedAreaPlace]);

  // 7b. Debounced Route Origin/Dest autocomplete
  useEffect(() => {
    if (activeRouteField !== 'origin') return;
    const q = originQuery.trim();
    if (
      q.length < 2 ||
      q.toLowerCase() === 'your location' ||
      (originPlace && originPlace.shortLabel === originQuery)
    ) {
      setOriginSuggestions([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/map/geocode?q=${encodeURIComponent(q)}&limit=5`);
        if (res.ok) {
          const data = await res.json();
          setOriginSuggestions(Array.isArray(data?.places) ? data.places : []);
        }
      } catch {
        setOriginSuggestions([]);
      }
    }, 260);
    return () => clearTimeout(timer);
  }, [originQuery, activeRouteField, originPlace]);

  useEffect(() => {
    if (activeRouteField !== 'dest') return;
    const q = destQuery.trim();
    if (q.length < 2 || (destPlace && destPlace.shortLabel === destQuery)) {
      setDestSuggestions([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/map/geocode?q=${encodeURIComponent(q)}&limit=5`);
        if (res.ok) {
          const data = await res.json();
          setDestSuggestions(Array.isArray(data?.places) ? data.places : []);
        }
      } catch {
        setDestSuggestions([]);
      }
    }, 260);
    return () => clearTimeout(timer);
  }, [destQuery, activeRouteField, destPlace]);

  // Resolve "Your location" via browser GPS (maps-only permission; graceful fallback to map center)
  const resolveCurrentOrigin = async (): Promise<GeocodePlace> => {
    if (originPlace) return originPlace;
    if (userGeoCoords) {
      return {
        label: 'Your location',
        shortLabel: 'Your location',
        lat: userGeoCoords.lat,
        lon: userGeoCoords.lon,
      };
    }

    if (
      typeof navigator !== 'undefined' &&
      navigator.geolocation &&
      geoPermission !== 'denied' &&
      geoPermission !== 'unsupported'
    ) {
      try {
        const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, {
            enableHighAccuracy: true,
            timeout: 4000,
            maximumAge: 30000,
          });
        });
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        setGeoPermission('granted');
        setUserGeoCoords({ lat, lon, accuracy: pos.coords.accuracy });
        return { label: 'Your location', shortLabel: 'Your location', lat, lon };
      } catch (err: any) {
        if (err?.code === 1) {
          setGeoPermission('denied');
        }
      }
    }

    const center = mapRef.current?.getCenter();
    if (center) {
      return {
        label: 'Your location',
        shortLabel: 'Your location',
        lat: center.lat,
        lon: center.lng,
      };
    }
    return { label: 'Johannesburg, GP', shortLabel: 'Johannesburg', lat: -26.2041, lon: 28.0473 };
  };

  const calculateRouteBetween = async (
    overrideOrigin?: GeocodePlace | null,
    overrideDest?: GeocodePlace | null,
    overrideProfile?: 'driving-car' | 'foot-walking'
  ) => {
    setRouteError(null);
    setActiveRouteField(null);
    setIsCalculatingRoute(true);

    try {
      let resolvedOrigin = overrideOrigin ?? originPlace;
      let resolvedDest = overrideDest ?? destPlace;

      if (!resolvedOrigin) {
        if (originQuery.trim().toLowerCase() === 'your location' || originQuery.trim().length < 2) {
          resolvedOrigin = await resolveCurrentOrigin();
          setOriginPlace(resolvedOrigin);
          if (!originQuery.trim()) setOriginQuery('Your location');
        } else {
          const res = await fetch(`/api/map/geocode?q=${encodeURIComponent(originQuery.trim())}&limit=1`);
          const data = await res.json();
          if (data?.places?.[0]) {
            resolvedOrigin = data.places[0];
            setOriginPlace(resolvedOrigin);
            setOriginQuery(resolvedOrigin!.shortLabel);
          }
        }
      }

      if (!resolvedDest && destQuery.trim().length >= 2) {
        const res = await fetch(`/api/map/geocode?q=${encodeURIComponent(destQuery.trim())}&limit=1`);
        const data = await res.json();
        if (data?.places?.[0]) {
          resolvedDest = data.places[0];
          setDestPlace(resolvedDest);
          setDestQuery(resolvedDest!.shortLabel);
        }
      }

      if (!resolvedOrigin || !resolvedDest) {
        setRouteError('Choose a destination to calculate a route.');
        return;
      }

      const routeRes = await fetch('/api/map/route', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: { lat: resolvedOrigin.lat, lon: resolvedOrigin.lon },
          to: { lat: resolvedDest.lat, lon: resolvedDest.lon },
          profile: overrideProfile || routeProfile,
        }),
      });
      const routeData = await routeRes.json();
      if (!routeRes.ok || !routeData?.route) {
        setRouteError(routeData?.error || 'Could not find a road route between these points.');
        return;
      }

      setActiveRoute(routeData.route);
      setSelectedHazard(null);
      setShowRoutePlanner(false);
      setIsAlertListExpanded(false);
      setShowSteps(false);
    } catch (err: any) {
      setRouteError(err?.message || 'Route calculation failed.');
    } finally {
      setIsCalculatingRoute(false);
    }
  };

  const handleSelectAreaPlace = (place: GeocodePlace) => {
    suppressAreaAutocompleteForRef.current = place.shortLabel.trim();
    setAreaSearchQuery(place.shortLabel);
    setAreaSuggestions([]);
    setIsSearchingArea(false);
    setSearchedAreaPlace(place);
    setShowFiltersPanel(false);
    mapRef.current?.flyTo([place.lat, place.lon], 14, { duration: 0.7 });
  };

  const handleViewSearchedArea = () => {
    if (!searchedAreaPlace) return;
    const place = searchedAreaPlace;
    suppressAreaAutocompleteForRef.current = place.shortLabel.trim();
    setAreaSuggestions([]);
    setIsSearchingArea(false);
    setSearchedAreaPlace(null);
    handleCancelPinMode();
    setSelectedHazard(null);
    setShowRoutePlanner(false);
    setIsAlertListExpanded(false);
    mapRef.current?.flyTo([place.lat, place.lon], 15, { duration: 0.7 });
  };

  const handleAddPinAtSearchedArea = () => {
    if (!searchedAreaPlace) return;
    const place = searchedAreaPlace;
    suppressAreaAutocompleteForRef.current = place.shortLabel.trim();
    setAreaSuggestions([]);
    setIsSearchingArea(false);
    setSearchedAreaPlace(null);
    setSelectedHazard(null);
    setShowRoutePlanner(false);
    setIsAlertListExpanded(false);
    setShowFiltersPanel(false);
    setIsPinMode(true);
    setIsAwaitingMapPick(false);
    setPinError(null);
    void snapAndPlacePendingPin(place.lat, place.lon, {
      fallbackArea: place.streetLabel || place.label || place.shortLabel,
      fallbackProvince: resolveProvinceFromName(place.provinceName, provinceFilter),
      flyZoom: 17,
    });
  };

  const handleSearchAreaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = areaSearchQuery.trim();
    if (q.length < 2) return;
    if (areaSuggestions[0]) {
      handleSelectAreaPlace(areaSuggestions[0]);
      return;
    }
    setIsSearchingArea(true);
    try {
      const res = await fetch(`/api/map/geocode?q=${encodeURIComponent(q)}&limit=1`);
      if (res.ok) {
        const data = await res.json();
        if (data?.places?.[0]) {
          handleSelectAreaPlace(data.places[0]);
        }
      }
    } finally {
      setIsSearchingArea(false);
    }
  };

  const handleSwapEndpoints = () => {
    const nextOrigin = destPlace;
    const nextDest = originPlace;
    const nextOriginQuery = destQuery || 'Your location';
    const nextDestQuery = originQuery;
    setOriginPlace(nextOrigin);
    setDestPlace(nextDest);
    setOriginQuery(nextOriginQuery);
    setDestQuery(nextDestQuery);
    if (nextOrigin && nextDest) {
      void calculateRouteBetween(nextOrigin, nextDest);
    }
  };

  const handleClearRoute = () => {
    setIsNavigatingTrip(false);
    setCurrentStepIndex(0);
    setActiveRoute(null);
    setOriginPlace(null);
    setDestPlace(null);
    setOriginQuery('Your location');
    setDestQuery('');
    setRouteError(null);
    setShowSteps(false);
  };

  const handleStartTrip = () => {
    if (!activeRoute) return;
    setIsNavigatingTrip(true);
    setCurrentStepIndex(0);
    setShowSteps(false);
    setShowFiltersPanel(false);
    setSearchedAreaPlace(null);
    setAreaSuggestions([]);
    tripFollowsUserRef.current = true;

    const firstStep = activeRoute.steps[0];
    const targetLat = userGeoCoords?.lat ?? firstStep?.lat ?? activeRoute.coordinates[0]?.[0];
    const targetLon = userGeoCoords?.lon ?? firstStep?.lon ?? activeRoute.coordinates[0]?.[1];
    if (mapRef.current && targetLat !== undefined && targetLon !== undefined) {
      mapRef.current.flyTo([targetLat, targetLon], 17, { duration: 0.65 });
    }
  };

  const handleEndTrip = () => {
    setIsNavigatingTrip(false);
    setCurrentStepIndex(0);
    tripFollowsUserRef.current = true;
  };

  const handleSelectTripStep = (nextIdx: number) => {
    if (!activeRoute || activeRoute.steps.length === 0) return;
    const clamped = Math.max(0, Math.min(activeRoute.steps.length - 1, nextIdx));
    setCurrentStepIndex(clamped);
    tripFollowsUserRef.current = false;
    const step = activeRoute.steps[clamped];
    if (mapRef.current && step?.lat !== undefined && step?.lon !== undefined) {
      mapRef.current.flyTo([step.lat, step.lon], 17, { duration: 0.55 });
    }
  };

  const handleVoteHazardAnalysis = async (
    id: string,
    status: HazardAnalysisStatus
  ) => {
    setConfirmingId(id);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (authToken) {
        headers['Authorization'] = `Bearer ${authToken}`;
      }
      const currentVote = isDemoAccount
        ? hazardVotes[id] || getDemoSessionHazardVote(id) || EMPTY_HAZARD_VOTE
        : undefined;
      const currentHazard = isDemoAccount
        ? hazards.find((h) => h.id === id) ||
          (selectedHazard?.id === id ? selectedHazard : undefined) ||
          getDemoSessionHazardSnapshot(id)
        : undefined;
      const res = await fetch(`/api/map/hazards/${id}/analysis`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          status,
          voterId: getClientVoterId(),
          ...(isDemoAccount ? { currentVote, currentHazard } : {}),
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.hazard) {
        setHazards((prev) => prev.map((h) => (h.id === id ? data.hazard : h)));
        setSelectedHazard(data.hazard);
        if (data?.userVote) {
          if (isDemoAccount || data?.isDemo) {
            recordDemoSessionHazardVote(id, data.userVote, data.hazard);
            setHazardVotes((prev) => ({ ...prev, [id]: data.userVote }));
          } else {
            setHazardVotes(saveStoredHazardVote(id, data.userVote));
          }
        }
        onHazardsChanged?.();
      }
    } finally {
      setConfirmingId(null);
    }
  };

  const handleCancelPinMode = () => {
    pinLookupSeqRef.current += 1;
    setIsPinMode(false);
    setIsAwaitingMapPick(false);
    setPendingPinCoords(null);
    setPinOtherType('');
    setPinTitle('');
    setPinDescription('');
    setPinAccidentPlate('');
    setPinImageUrl(null);
    setPinError(null);
    communityDraftIdRef.current = createDraftId();
  };

  const handleSaveCommunityDraft = () => {
    const draft: CommunityDraft = {
      id: communityDraftIdRef.current,
      draftType: 'community',
      kind: pinKind,
      otherType: pinOtherType,
      title: pinTitle,
      description: pinDescription,
      area: pendingPinCoords?.area || '',
      province: pendingPinCoords?.province || (provinceFilter === 'ALL' ? 'GP' : provinceFilter),
      lat: pendingPinCoords?.lat ?? null,
      lon: pendingPinCoords?.lon ?? null,
      imageUrl: pinImageUrl,
      updatedAt: Date.now(),
    };
    if (!draftHasProgress(draft)) {
      setPinError('Pin a location, add details, or attach a photo before saving a draft.');
      return;
    }
    upsertDraft(draft);
    handleCancelPinMode();
  };

  const handlePinImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPinError(null);
    try {
      const dataUrl = await compressImageFile(file);
      setPinImageUrl(dataUrl);
    } catch (err: any) {
      setPinError(err?.message || 'Could not load that image.');
    }
  };

  const handleSubmitHazardPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingPinCoords) {
      setPinError('Tap anywhere on the map or search an address in Map area to set a pin.');
      return;
    }
    if (pinKind === 'alert' && pinOtherType.trim().length < 2 && !pinImageUrl && pinTitle.trim().length < 2) {
      setPinError('Please type what the other hazard is or attach a photo.');
      return;
    }
    const trimmedTitle = pinTitle.trim();
    const trimmedOther = pinOtherType.trim();
    const fallbackPhotoTitle =
      pinKind === 'pothole'
        ? 'Pothole photo report'
        : pinKind === 'accident'
          ? 'Accident photo report'
          : trimmedOther || 'Road photo report';
    const finalTitle =
      pinKind === 'alert'
        ? trimmedOther && trimmedTitle
          ? `${trimmedOther}: ${trimmedTitle}`
          : trimmedOther || trimmedTitle || (pinImageUrl ? fallbackPhotoTitle : '')
        : trimmedTitle || (pinImageUrl ? fallbackPhotoTitle : '');
    if (finalTitle.length < 2) {
      setPinError('Please add a brief description (at least 2 characters) or attach a photo.');
      return;
    }

    if (!user || isDemoAccount || !authToken) {
      const msg = 'Please log in first to publish a road incident report.';
      setPinError(msg);
      openAuthPrompt('Please log in or create an account first to publish a road incident report.');
      return;
    }

    setIsSubmittingPin(true);
    setPinError(null);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (authToken) {
        headers['Authorization'] = `Bearer ${authToken}`;
      }
      const res = await fetch('/api/map/hazards', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          kind: pinKind,
          title: finalTitle,
          description: pinDescription.trim() || `Reported near ${pendingPinCoords.area}`,
          area: pendingPinCoords.area,
          province:
            pendingPinCoords.province || (provinceFilter === 'ALL' ? 'GP' : provinceFilter),
          lat: pendingPinCoords.lat,
          lon: pendingPinCoords.lon,
          imageUrl: pinImageUrl,
          ...(pinKind === 'accident' && pinAccidentPlate.trim()
            ? { plate: pinAccidentPlate.trim() }
            : {}),
        }),
      });
      const data = await res.json();
      if (res.status === 401) {
        const msg = data?.error || 'Please log in first to publish a road incident report.';
        setPinError(msg);
        openAuthPrompt(msg);
        return;
      }
      if (!res.ok) {
        setPinError(data?.error || 'Could not save hazard pin.');
        return;
      }
      const submittedPlate = pinAccidentPlate.trim() || undefined;
      if (data?.hazard) {
        if (isDemoAccount || data?.isDemo) {
          addDemoSessionHazard(data.hazard);
        }
        setHazards((prev) => [data.hazard, ...prev]);
        setSelectedHazard(data.hazard);
        if (data?.accidentDispatch) {
          setLastAccidentDispatch({
            hazardId: data.hazard.id,
            plate: submittedPlate,
            summary: data.accidentDispatch,
          });
        } else {
          setLastAccidentDispatch(null);
        }
        focusIncidentOnMap(data.hazard.lat, data.hazard.lon, 17);
        onHazardsChanged?.();
      }
      deleteDraft(communityDraftIdRef.current);
      communityDraftIdRef.current = createDraftId();
      pinLookupSeqRef.current += 1;
      setPendingPinCoords(null);
      setPinOtherType('');
      setPinTitle('');
      setPinDescription('');
      setPinAccidentPlate('');
      setPinImageUrl(null);
      setIsAwaitingMapPick(false);
      setIsPinMode(false);
    } catch (err: any) {
      setPinError(err?.message || 'Failed to pin hazard.');
    } finally {
      setIsSubmittingPin(false);
    }
  };

  const hasSheetDetail =
    Boolean(isPinMode) ||
    Boolean(pendingPinCoords) ||
    Boolean(selectedHazard) ||
    Boolean(activeRoute) ||
    showRoutePlanner ||
    isAlertListExpanded;

  return (
    <div className="fixed inset-0 pt-14 z-30 flex flex-col bg-[#E8EEF0] text-gray-900 font-sans overflow-hidden">
      {/* FULL-BLEED MAP CANVAS */}
      <div className="relative flex-1 min-h-0 w-full bg-[#E8EEF0]">
        <div ref={mapContainerRef} className="absolute inset-0 w-full h-full z-0" />

        {/* TOP SEARCH PILL + FILTER CHIPS ROW (Hidden during active trip navigation) */}
        {!isNavigatingTrip && (
          <div className="absolute top-3 inset-x-0 z-[500] max-w-md mx-auto px-3 pointer-events-none">
            {/* 1. Search Pill */}
            <form
              onSubmit={handleSearchAreaSubmit}
              className="pointer-events-auto h-12 bg-white/95 backdrop-blur-md rounded-full shadow-[0_6px_22px_rgba(0,0,0,0.14)] border border-gray-200/80 px-2 flex items-center gap-1.5"
            >
              <button
                type="button"
                onClick={onClose}
                className="w-9 h-9 rounded-full hover:bg-gray-100 text-gray-700 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                aria-label="Back to Home"
                title="Back to Home"
              >
                <ArrowLeft className="w-4 h-4 stroke-[2.2]" />
              </button>

              <Search className="w-4 h-4 text-gray-800 shrink-0" />

              <input
                type="text"
                value={areaSearchQuery}
                onChange={(e) => {
                  suppressAreaAutocompleteForRef.current = null;
                  setAreaSearchQuery(e.target.value);
                  setSearchedAreaPlace(null);
                }}
                placeholder="Map area"
                className="flex-1 min-w-0 bg-transparent text-sm font-medium text-gray-900 placeholder:text-gray-700 focus:outline-none truncate px-1"
              />

              {isSearchingArea ? (
                <Loader2 className="w-4 h-4 text-gray-500 animate-spin shrink-0 mr-1" />
              ) : areaSearchQuery ? (
                <button
                  type="button"
                  onClick={() => {
                    suppressAreaAutocompleteForRef.current = null;
                    setAreaSearchQuery('');
                    setAreaSuggestions([]);
                    setSearchedAreaPlace(null);
                  }}
                  className="w-7 h-7 rounded-full hover:bg-gray-100 text-gray-500 flex items-center justify-center shrink-0 cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              ) : null}

              <button
                type="button"
                onClick={() => {
                  if (showFiltersPanel) {
                    setShowFiltersPanel(false);
                  } else {
                    openMapFilterModal();
                  }
                }}
                className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer relative ${
                  showFiltersPanel
                    ? 'bg-gray-900 text-white'
                    : 'hover:bg-gray-100 text-gray-800'
                }`}
                aria-label="Map filters"
                title="Map filters"
              >
                <SlidersHorizontal className="w-4 h-4" />
                {(provinceFilter !== 'ALL' || cityFilter !== 'ALL') && (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#89F358] ring-1 ring-gray-900" />
                )}
              </button>
            </form>

            {/* Map Filters Modal (exact match to Filter Community Hub) */}
            <CommunityFilterModal
              open={showFiltersPanel}
              onClose={() => setShowFiltersPanel(false)}
              hazards={allHazards.length ? allHazards : hazards}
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
              onApply={handleApplyMapFilter}
              onReset={handleResetMapFilter}
            />

            {/* Search Autocomplete Dropdown */}
            {areaSuggestions.length > 0 && !searchedAreaPlace && !isPinMode && (
              <div className="pointer-events-auto mt-1.5 bg-white border border-gray-200 rounded-2xl shadow-xl overflow-hidden max-h-52 overflow-y-auto divide-y divide-gray-100">
                {areaSuggestions.map((place, idx) => (
                  <button
                    key={`${place.lat}-${place.lon}-${idx}`}
                    type="button"
                    onClick={() => handleSelectAreaPlace(place)}
                    className="w-full text-left px-4 py-2.5 hover:bg-gray-50 flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-gray-900 truncate">{place.shortLabel}</p>
                      <p className="text-[11px] text-gray-500 truncate">{place.label}</p>
                    </div>
                    <span className="text-[10px] font-bold text-gray-700 bg-gray-100 px-2 py-0.5 rounded-full shrink-0">
                      Select
                    </span>
                  </button>
                ))}
              </div>
            )}

            {/* Address Action Prompt: View Location or Add Pin */}
            {searchedAreaPlace && !showFiltersPanel && (
              <div className="pointer-events-auto mt-2 bg-white border border-gray-200 rounded-2xl shadow-xl p-3 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2 min-w-0">
                    <span className="w-7 h-7 rounded-xl bg-gray-100 text-gray-900 flex items-center justify-center shrink-0 mt-0.5">
                      <MapPin className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-black text-gray-950 truncate">
                        {searchedAreaPlace.shortLabel}
                      </p>
                      <p className="text-[11px] text-gray-500 truncate">
                        {searchedAreaPlace.label}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSearchedAreaPlace(null)}
                    className="p-1 rounded-lg text-gray-400 hover:bg-gray-100 cursor-pointer shrink-0"
                    aria-label="Dismiss address options"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleViewSearchedArea}
                    className="py-2 px-3 rounded-full bg-gray-950 hover:bg-gray-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Search className="w-3.5 h-3.5" />
                    <span>View Location</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleAddPinAtSearchedArea}
                    className="py-2 px-3 rounded-full bg-[#89F358] hover:bg-[#7CE84B] text-gray-950 text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs cursor-pointer"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    <span>Add Pin</span>
                  </button>
                </div>
              </div>
            )}

            {/* 2. Horizontal Category Chips Row */}
            <div className="pointer-events-auto mt-2.5 flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
              {[
                { id: 'all', label: 'All', icon: null },
                { id: 'pothole', label: 'Potholes', icon: AlertTriangle },
                { id: 'accident', label: 'Accidents', icon: Siren },
                { id: 'alert', label: 'Other', icon: AlertCircle },
              ].map((chip) => {
                const Icon = chip.icon;
                const active = kindFilter === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() =>
                      setKindFilter(chip.id as 'all' | 'pothole' | 'accident' | 'alert')
                    }
                    className={`h-9 px-3.5 rounded-full text-xs whitespace-nowrap flex items-center gap-1.5 shrink-0 transition-all cursor-pointer shadow-[0_3px_12px_rgba(0,0,0,0.10)] ${
                      active
                        ? 'bg-white text-gray-950 font-bold border-[1.5px] border-gray-950'
                        : 'bg-[#F0F7FB]/95 hover:bg-white text-gray-800 font-semibold border border-white/90'
                    }`}
                  >
                    {Icon && <Icon className="w-3.5 h-3.5 text-gray-800 stroke-[2.2]" />}
                    <span>{chip.label}</span>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={openMapFilterModal}
                className={`h-9 px-3.5 rounded-full text-xs whitespace-nowrap flex items-center gap-1.5 shrink-0 transition-all cursor-pointer shadow-[0_3px_12px_rgba(0,0,0,0.10)] ${
                  provinceFilter !== 'ALL'
                    ? 'bg-white text-gray-950 font-bold border-[1.5px] border-gray-950'
                    : 'bg-[#F0F7FB]/95 hover:bg-white text-gray-800 font-semibold border border-white/90'
                }`}
              >
                <MapPin className="w-3.5 h-3.5 text-gray-800 stroke-[2.2]" />
                <span>{PROVINCE_VIEWPORTS[provinceFilter]?.label || 'All RSA'}</span>
              </button>
            </div>
          </div>
        )}

        {/* TOP-LEFT DIRECTIONAL ARROWS GUIDANCE CARD (Immediately after header while in a trip) */}
        {isNavigatingTrip && activeRoute && (() => {
          const activeStep = activeRoute.steps[currentStepIndex];
          const totalSteps = Math.max(1, activeRoute.steps.length);
          const instruction =
            activeStep?.instruction ||
            `Head toward ${destPlace?.shortLabel || destQuery || 'destination'}`;
          const distanceLabel = activeStep
            ? formatDistance(activeStep.distanceMeters)
            : formatDistance(activeRoute.distanceMeters);

          return (
            <div className="absolute top-3 left-3 right-16 z-[500] max-w-[345px] pointer-events-none">
              <div className="pointer-events-auto bg-white/95 backdrop-blur-md border border-gray-200/90 rounded-2xl shadow-xl p-2.5 flex items-center gap-2.5">
                <div className="w-12 h-12 rounded-2xl bg-gray-950 text-[#89F358] flex items-center justify-center shrink-0 shadow-xs">
                  {renderDirectionArrow(instruction)}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[11px] leading-none">
                    <span className="font-black text-[#1D4ED8] tabular-nums">
                      {distanceLabel}
                    </span>
                    <span className="text-gray-300" aria-hidden="true">·</span>
                    <span className="font-semibold uppercase tracking-wider text-gray-500 text-[10px] tabular-nums">
                      Step {currentStepIndex + 1}/{totalSteps}
                    </span>
                  </div>
                  <p className="text-xs font-bold text-gray-950 leading-snug line-clamp-2 mt-1">
                    {instruction}
                  </p>
                </div>

                {activeRoute.steps.length > 1 && (
                  <div className="flex flex-col gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={currentStepIndex <= 0}
                      onClick={() => handleSelectTripStep(currentStepIndex - 1)}
                      className="w-7 h-7 rounded-full bg-gray-100 hover:bg-gray-200 disabled:opacity-35 text-gray-900 flex items-center justify-center cursor-pointer transition-colors"
                      aria-label="Previous direction"
                      title="Previous direction"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={currentStepIndex >= activeRoute.steps.length - 1}
                      onClick={() => handleSelectTripStep(currentStepIndex + 1)}
                      className="w-7 h-7 rounded-full bg-gray-100 hover:bg-gray-200 disabled:opacity-35 text-gray-900 flex items-center justify-center cursor-pointer transition-colors"
                      aria-label="Next direction"
                      title="Next direction"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {/* TOP-LEFT SCALE BAR + ROUTE ERROR */}
        <div
          className={`absolute left-3.5 z-[460] pointer-events-none flex flex-col items-start gap-2.5 transition-all ${
            isNavigatingTrip ? 'top-[96px]' : 'top-[116px]'
          }`}
        >
          {/* Metric Scale Bar matching reference */}
          <div className="flex flex-col select-none">
            <div
              className="flex items-center justify-between text-[10px] font-bold text-gray-800 drop-shadow-[0_1px_2px_rgba(255,255,255,0.95)] mb-0.5"
              style={{ width: `${scaleBar.widthPx}px` }}
            >
              <span>0</span>
              <span>{scaleBar.mid}</span>
              <span>{scaleBar.max}</span>
            </div>
            <div
              className="h-1 flex rounded-full overflow-hidden border border-white/80 shadow-xs"
              style={{ width: `${scaleBar.widthPx}px` }}
            >
              <div className="flex-1 bg-gray-900" />
              <div className="flex-1 bg-white" />
            </div>
          </div>

          {routeError && (
            <div className="pointer-events-auto max-w-[270px] bg-white/95 backdrop-blur-md border border-rose-200 rounded-2xl px-3 py-2 shadow-lg flex items-start justify-between gap-2">
              <span className="text-[11px] font-semibold text-[#941329] leading-snug">
                {routeError}
              </span>
              <button
                type="button"
                onClick={() => setRouteError(null)}
                className="text-gray-400 hover:text-gray-700 cursor-pointer shrink-0"
                aria-label="Dismiss message"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* TOP-RIGHT CURRENT LOCATION BUTTON */}
        <div
          className={`absolute right-3 z-[470] flex flex-col items-end transition-all ${
            isNavigatingTrip ? 'top-3' : 'top-[116px]'
          }`}
        >
          <button
            type="button"
            onClick={handleCenterOnUserLocation}
            disabled={isLocatingUser}
            className={`w-11 h-11 rounded-2xl bg-[#EBF5FA]/95 backdrop-blur-md hover:bg-white shadow-[0_6px_18px_rgba(0,0,0,0.14)] border border-white/90 flex items-center justify-center transition-all active:scale-95 cursor-pointer disabled:opacity-75 ${
              userGeoCoords ? 'text-[#1A73E8]' : 'text-gray-900'
            }`}
            aria-label="Go to my current location"
            title="Go to my current location"
          >
            {isLocatingUser ? (
              <Loader2 className="w-5 h-5 animate-spin text-[#941329]" />
            ) : (
              <LocateFixed className="w-5 h-5 stroke-[2.1]" />
            )}
          </button>
        </div>

        {/* BOTTOM STACK: WHITE ROUNDED BOTTOM SHEET */}
        <div className="absolute bottom-0 inset-x-0 z-[480] flex flex-col pointer-events-none">
          {/* WHITE ROUNDED BOTTOM SHEET (Clearing BottomNav & raised center medallion) */}
          <div className="pointer-events-auto w-full bg-white rounded-t-2xl shadow-[0_-8px_28px_rgba(0,0,0,0.14)] border-t border-gray-200/80 pb-[88px]">
            <div className="max-w-[440px] mx-auto px-4">
              {/* Drag Handle */}
              <button
                type="button"
                onClick={() => {
                  if (isPinMode || pendingPinCoords) {
                    handleCancelPinMode();
                  } else if (selectedHazard) {
                    handleResetSouthAfricaMap();
                  } else if (showRoutePlanner) {
                    setShowRoutePlanner(false);
                  } else if (!activeRoute) {
                    setIsAlertListExpanded((v) => !v);
                  }
                }}
                className="w-full pt-2.5 pb-1.5 flex justify-center cursor-pointer"
                aria-label="Toggle map sheet"
              >
                <span className="w-9 h-1 rounded-full bg-gray-300 block" />
              </button>

              {/* 1. Collapsed Default Summary ("X road alerts") matching reference "99 trails" */}
              {!hasSheetDetail && (
                <button
                  type="button"
                  onClick={() => setIsAlertListExpanded(true)}
                  className="w-full pb-3 pt-0.5 text-center cursor-pointer group"
                >
                  <span className="text-sm font-bold text-gray-900 group-hover:text-black">
                    {visibleHazards.length} road {visibleHazards.length === 1 ? 'alert' : 'alerts'}
                  </span>
                </button>
              )}

              {/* 1b. Map Point Pick & Confirm Bar (shown after pressing "Click Map" until user confirms) */}
              {(isPinMode || pendingPinCoords) && isAwaitingMapPick && (
                <div className="pb-3 pt-0.5">
                  {!pendingPinCoords ? (
                    <div className="flex items-center justify-between gap-2 py-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <MapPin className="w-4 h-4 text-[#941329] shrink-0" />
                        <span className="text-xs font-bold text-gray-900 truncate">
                          Tap anywhere on the map to place your pin
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setIsAwaitingMapPick(false)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gray-950 hover:bg-gray-800 text-white text-[11px] font-bold cursor-pointer"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                          <span>Back</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleCancelPinMode}
                          className="px-2.5 py-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-700 text-[11px] font-bold cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-7 h-7 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
                            <MapPin className="w-4 h-4" />
                          </span>
                          <div className="min-w-0">
                            <p className="text-xs font-black text-gray-950 leading-snug break-words">
                              {pendingPinCoords.area}
                            </p>
                            <p className="text-[10px] font-mono tabular-nums font-semibold text-gray-600 mt-0.5">
                              GPS: {formatExactCoords(pendingPinCoords.lat, pendingPinCoords.lon)}
                            </p>
                            <p className="text-[11px] text-gray-500 mt-0.5">
                              Tap another point or drag pin to adjust
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={handleCancelPinMode}
                          className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 cursor-pointer shrink-0"
                          aria-label="Cancel pin"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setPendingPinCoords(null);
                            setIsAwaitingMapPick(false);
                          }}
                          className="py-2.5 px-4 bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs font-bold rounded-full flex items-center justify-center gap-1 shrink-0 cursor-pointer"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                          <span>Back</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsAwaitingMapPick(false)}
                          className="flex-1 py-2.5 bg-[#89F358] hover:bg-[#7CE84B] text-gray-950 text-xs font-bold rounded-full shadow-xs flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Confirm Pin Location</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* 2. Expanded Road Alerts List */}
              {isAlertListExpanded && !isPinMode && !pendingPinCoords && !selectedHazard && !showRoutePlanner && !activeRoute && (
                <div className="pb-3 max-h-[42vh] flex flex-col">
                  <div className="flex items-center justify-between pb-2 border-b border-gray-100">
                    <span className="text-sm font-black text-gray-950">
                      {visibleHazards.length} road {visibleHazards.length === 1 ? 'alert' : 'alerts'} ·{' '}
                      {PROVINCE_VIEWPORTS[provinceFilter]?.label || 'All RSA'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsAlertListExpanded(false)}
                      className="p-1 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 cursor-pointer"
                      aria-label="Collapse road alerts"
                    >
                      <ChevronDown className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="mt-2 space-y-2 overflow-y-auto pr-1">
                    {visibleHazards.map((h) => (
                      <button
                        key={h.id}
                        type="button"
                        onClick={() => {
                          setSelectedHazard(h);
                          setIsAlertListExpanded(false);
                          focusIncidentOnMap(h.lat, h.lon, 17);
                        }}
                        className="w-full text-left p-2.5 rounded-xl bg-gray-50 hover:bg-gray-100 border border-gray-200/80 flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <span className="text-[10px] font-black uppercase tracking-wider text-gray-500">
                            {h.province} · {h.kind === 'alert' ? 'other' : h.kind} · {timeAgo(h.createdAt)}
                          </span>
                          <p className="text-xs font-bold text-gray-950 truncate">{h.title}</p>
                          <p className="text-[11px] text-gray-600 truncate">{h.area}</p>
                          <p className="text-[10px] font-mono tabular-nums text-gray-500 mt-0.5">
                            {formatExactCoords(h.lat, h.lon)}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0 text-[10px] font-bold">
                          <span className="px-1.5 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200" title="True & Unsolved">
                            {h.confirmations}
                          </span>
                          <span className="px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200" title="False Report">
                            {h.falseReportCount ?? 0}
                          </span>
                          <span className="px-1.5 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200" title="True & Solved">
                            {h.beingSolvedCount ?? 0}
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* 3. Route Planner Panel (FreeRoute Start -> Destination) */}
              {showRoutePlanner && !pendingPinCoords && !selectedHazard && (
                <div className="mb-3 bg-white border border-gray-200/90 text-gray-950 rounded-[26px] p-4 shadow-2xl max-h-[46vh] overflow-y-auto">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">
                      Plan Route
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setRouteProfile('driving-car')}
                        className={`px-3 py-1 rounded-full text-[11px] font-semibold border cursor-pointer transition-colors ${
                          routeProfile === 'driving-car'
                            ? 'bg-gray-950 text-white border-gray-950'
                            : 'bg-gray-100 text-gray-700 border-gray-200 hover:bg-gray-200'
                        }`}
                      >
                        Drive
                      </button>
                      <button
                        type="button"
                        onClick={() => setRouteProfile('foot-walking')}
                        className={`px-3 py-1 rounded-full text-[11px] font-semibold border cursor-pointer transition-colors ${
                          routeProfile === 'foot-walking'
                            ? 'bg-gray-950 text-white border-gray-950'
                            : 'bg-gray-100 text-gray-700 border-gray-200 hover:bg-gray-200'
                        }`}
                      >
                        Walk
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowRoutePlanner(false)}
                        className="p-1.5 rounded-full text-gray-500 hover:text-gray-950 hover:bg-gray-100 cursor-pointer transition-colors"
                        aria-label="Close route planner"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void calculateRouteBetween();
                    }}
                    className="space-y-2.5"
                  >
                    <div className="bg-gray-100 border border-gray-200/90 rounded-2xl px-3 py-2 flex items-stretch gap-2">
                      <div className="w-5 flex flex-col items-center justify-between py-2 shrink-0">
                        <span className="w-2.5 h-2.5 rounded-full bg-[#1A73E8] ring-4 ring-[#1A73E8]/20" />
                        <span className="w-[2px] h-3 bg-gray-300 rounded-full" />
                        <MapPin className="w-3.5 h-3.5 text-[#D93025]" />
                      </div>

                      <div className="flex-1 min-w-0 flex flex-col divide-y divide-gray-200">
                        <input
                          type="text"
                          value={originQuery}
                          onFocus={() => setActiveRouteField('origin')}
                          onChange={(e) => {
                            setOriginQuery(e.target.value);
                            setOriginPlace(null);
                            setActiveRouteField('origin');
                          }}
                          placeholder="Start suburb or Your location"
                          className="w-full py-1.5 text-xs font-medium text-gray-950 placeholder:text-gray-400 bg-transparent focus:outline-none truncate"
                        />
                        <input
                          type="text"
                          value={destQuery}
                          onFocus={() => setActiveRouteField('dest')}
                          onChange={(e) => {
                            setDestQuery(e.target.value);
                            setDestPlace(null);
                            setActiveRouteField('dest');
                          }}
                          placeholder="Choose destination..."
                          className="w-full py-1.5 text-xs font-medium text-gray-950 placeholder:text-gray-400 bg-transparent focus:outline-none truncate"
                        />
                      </div>

                      <button
                        type="button"
                        onClick={handleSwapEndpoints}
                        className="self-center w-8 h-8 rounded-full hover:bg-gray-200 text-gray-600 hover:text-gray-950 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                        aria-label="Swap start and destination"
                      >
                        <ArrowUpDown className="w-4 h-4" />
                      </button>
                    </div>

                    {activeRouteField === 'origin' && originSuggestions.length > 0 && (
                      <div className="bg-white border border-gray-200 rounded-2xl shadow-lg max-h-32 overflow-y-auto divide-y divide-gray-100">
                        {originSuggestions.map((place, idx) => (
                          <button
                            key={`${place.lat}-${place.lon}-${idx}`}
                            type="button"
                            onClick={() => {
                              setOriginPlace(place);
                              setOriginQuery(place.shortLabel);
                              setOriginSuggestions([]);
                              setActiveRouteField(null);
                            }}
                            className="w-full text-left px-3 py-2 hover:bg-gray-100 cursor-pointer"
                          >
                            <p className="text-xs font-semibold text-gray-950 truncate">{place.shortLabel}</p>
                            <p className="text-[10px] text-gray-500 truncate">{place.label}</p>
                          </button>
                        ))}
                      </div>
                    )}

                    {activeRouteField === 'dest' && destSuggestions.length > 0 && (
                      <div className="bg-white border border-gray-200 rounded-2xl shadow-lg max-h-32 overflow-y-auto divide-y divide-gray-100">
                        {destSuggestions.map((place, idx) => (
                          <button
                            key={`${place.lat}-${place.lon}-${idx}`}
                            type="button"
                            onClick={() => {
                              setDestPlace(place);
                              setDestQuery(place.shortLabel);
                              setDestSuggestions([]);
                              setActiveRouteField(null);
                              void calculateRouteBetween(originPlace, place);
                            }}
                            className="w-full text-left px-3 py-2 hover:bg-gray-100 cursor-pointer"
                          >
                            <p className="text-xs font-semibold text-gray-950 truncate">{place.shortLabel}</p>
                            <p className="text-[10px] text-gray-500 truncate">{place.label}</p>
                          </button>
                        ))}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={isCalculatingRoute}
                      className="w-full h-[46px] bg-gray-950 hover:bg-black disabled:opacity-50 text-white font-semibold text-sm rounded-full flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.985] transition-all"
                    >
                      {isCalculatingRoute ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Calculating Route...</span>
                        </>
                      ) : (
                        <>
                          <Navigation className="w-3.5 h-3.5" />
                          <span>Get Route</span>
                        </>
                      )}
                    </button>
                  </form>
                </div>
              )}

              {/* 4. Active Route Summary, Start Trip & Steps */}
              {activeRoute && !selectedHazard && !pendingPinCoords && !showRoutePlanner && (
                <div className="pb-3 max-h-[45vh] overflow-y-auto space-y-2.5">
                  {isNavigatingTrip ? (
                    <div className="flex items-center justify-between gap-2.5">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                          <span className="text-sm font-black text-gray-950 tabular-nums">
                            {formatDuration(activeRoute.durationSeconds)}
                          </span>
                          <span className="text-xs font-semibold text-gray-600 tabular-nums">
                            ({formatDistance(activeRoute.distanceMeters)})
                          </span>
                        </div>
                        <p className="text-[11px] text-gray-500 truncate mt-0.5">
                          Heading to {destPlace?.shortLabel || destQuery || 'Destination'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleEndTrip}
                        className="h-[44px] px-4 rounded-full bg-red-600 hover:bg-red-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 shrink-0 cursor-pointer transition-colors"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>End Trip</span>
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-baseline gap-2">
                            <span className="text-base font-black text-[#1D4ED8] tabular-nums">
                              {formatDuration(activeRoute.durationSeconds)}
                            </span>
                            <span className="text-xs font-bold text-gray-700 tabular-nums">
                              ({formatDistance(activeRoute.distanceMeters)})
                            </span>
                          </div>
                          <p className="text-[11px] text-gray-500 truncate mt-0.5">
                            {originPlace?.shortLabel || originQuery || 'Origin'} →{' '}
                            {destPlace?.shortLabel || destQuery || 'Destination'}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {activeRoute.steps.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setShowSteps((v) => !v)}
                              className="h-[38px] px-3 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-800 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <span>Steps</span>
                              {showSteps ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={handleClearRoute}
                            className="w-[38px] h-[38px] rounded-full bg-gray-100 hover:bg-gray-200 text-gray-600 flex items-center justify-center cursor-pointer"
                            aria-label="Clear route"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={handleStartTrip}
                        className="w-full h-[46px] rounded-full bg-gray-950 hover:bg-black text-white font-semibold text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.985] cursor-pointer"
                      >
                        <Navigation className="w-4 h-4 text-[#89F358]" />
                        <span>Start Trip</span>
                      </button>
                    </>
                  )}

                  {showSteps && !isNavigatingTrip && activeRoute.steps.length > 0 && (
                    <div className="pt-2.5 border-t border-gray-100 max-h-36 overflow-y-auto space-y-1.5">
                      {activeRoute.steps.map((step, i) => (
                        <div key={i} className="flex items-start justify-between gap-2 text-[11px]">
                          <span className="text-gray-800 font-medium">
                            {i + 1}. {step.instruction}
                          </span>
                          <span className="text-gray-500 font-semibold shrink-0 tabular-nums">
                            {formatDistance(step.distanceMeters)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* 5. Selected Hazard Detail */}
              {selectedHazard && !pendingPinCoords && (
                <div className="pb-3 max-h-[45vh] overflow-y-auto">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                          selectedHazard.kind === 'accident'
                            ? 'bg-rose-50 border-rose-200 text-[#941329]'
                            : selectedHazard.kind === 'pothole'
                              ? 'bg-amber-50 border-amber-200 text-amber-700'
                              : selectedHazard.kind === 'alert'
                                ? 'bg-purple-50 border-purple-200 text-purple-700'
                                : 'bg-blue-50 border-blue-200 text-blue-700'
                        }`}
                      >
                        {selectedHazard.kind === 'accident' ? (
                          <Siren className="w-4 h-4" />
                        ) : selectedHazard.kind === 'pothole' ? (
                          <AlertTriangle className="w-4 h-4" />
                        ) : selectedHazard.kind === 'alert' ? (
                          <AlertCircle className="w-4 h-4" />
                        ) : (
                          <Car className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <span className="text-[10px] font-black uppercase tracking-wider text-gray-500 block">
                          {selectedHazard.province} ·{' '}
                          {selectedHazard.kind === 'alert' ? 'other' : selectedHazard.kind} ·{' '}
                          {timeAgo(selectedHazard.createdAt)}
                        </span>
                        <h4 className="text-sm font-black text-gray-950 truncate">{selectedHazard.title}</h4>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleResetSouthAfricaMap}
                      className="px-2.5 py-1.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs font-bold inline-flex items-center gap-1 transition-colors cursor-pointer shrink-0"
                      aria-label="Cancel and reset South African map"
                      title="Cancel & Reset South African Map"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Cancel</span>
                    </button>
                  </div>

                  {/* Exact Street Address & GPS Coordinates Block */}
                  <div className="mt-3 p-3.5 rounded-2xl bg-gray-50 border border-gray-200/90 space-y-2.5">
                    <span className="block text-[10px] font-semibold uppercase tracking-wider text-gray-500">
                      Exact Incident Location
                    </span>

                    <div className="flex items-start gap-2">
                      <MapPin className="w-4 h-4 text-[#941329] shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-gray-950 leading-snug break-words">
                          {resolvedAddresses[selectedHazard.id] || selectedHazard.area}
                        </p>
                        {resolvingAddressForId === selectedHazard.id && !resolvedAddresses[selectedHazard.id] && (
                          <p className="text-[10px] text-gray-400 mt-0.5">
                            Resolving street address...
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-gray-200/70">
                      <span className="text-[11px] font-mono tabular-nums font-semibold text-gray-700">
                        GPS: {formatExactCoords(selectedHazard.lat, selectedHazard.lon)}
                      </span>
                      <button
                        type="button"
                        disabled={isCalculatingRoute}
                        onClick={() => void handleRouteToIncident(selectedHazard)}
                        className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-1.5 rounded-full bg-gray-950 hover:bg-black disabled:opacity-50 text-white text-[11px] font-semibold cursor-pointer transition-colors whitespace-nowrap shrink-0"
                        aria-label="Route to incident location"
                      >
                        {isCalculatingRoute ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Routing...</span>
                          </>
                        ) : (
                          <>
                            <Navigation className="w-3.5 h-3.5" />
                            <span>Route to Location</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {lastAccidentDispatch && lastAccidentDispatch.hazardId === selectedHazard.id && (
                    <div className="mt-3 p-3.5 rounded-2xl bg-red-50/90 border border-red-200 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-red-950">
                          <Siren className="w-4 h-4 text-red-600 shrink-0" />
                          <span>Accident Alert Dispatched</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setLastAccidentDispatch(null)}
                          className="p-1 rounded-full text-red-700 hover:bg-red-100 cursor-pointer"
                          aria-label="Dismiss dispatch summary"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="space-y-1.5 text-[11px] text-gray-800">
                        <div className="flex items-start gap-1.5">
                          <CheckCircle2
                            className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                              lastAccidentDispatch.summary.owner.status === 'delivered'
                                ? 'text-emerald-600'
                                : 'text-amber-600'
                            }`}
                          />
                          <span>
                            <strong className="text-gray-950">Owner:</strong> {lastAccidentDispatch.summary.owner.label}
                          </span>
                        </div>
                        <div className="flex items-start gap-1.5">
                          <CheckCircle2
                            className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                              lastAccidentDispatch.summary.myContacts.count > 0
                                ? 'text-emerald-600'
                                : 'text-amber-600'
                            }`}
                          />
                          <span>
                            <strong className="text-gray-950">My Contacts:</strong>{' '}
                            {lastAccidentDispatch.summary.myContacts.label}
                          </span>
                        </div>
                        <div className="flex items-start gap-1.5 text-red-900">
                          <Siren className="w-3.5 h-3.5 text-red-600 shrink-0 mt-0.5" />
                          <span>
                            <strong className="text-red-950">Emergency:</strong>{' '}
                            {lastAccidentDispatch.summary.emergency.label}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 pt-1">
                        <a
                          href="tel:112"
                          className="flex-1 min-h-[40px] px-3 rounded-full bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors"
                        >
                          <Phone className="w-3.5 h-3.5" />
                          <span>Call 112</span>
                        </a>
                        {(() => {
                          const phoneTargets = lastAccidentDispatch.summary.myContacts.contacts
                            .map((c) => c.phone.replace(/[^\d+]/g, ''))
                            .filter((p) => p.length >= 5);
                          if (phoneTargets.length === 0) return null;
                          const smsBody = encodeURIComponent(
                            `Driver Ping Accident Alert near ${selectedHazard.area} (GPS: ${formatExactCoords(
                              selectedHazard.lat,
                              selectedHazard.lon
                            )})${lastAccidentDispatch.plate ? ` — Plate ${lastAccidentDispatch.plate}` : ''}.`
                          );
                          return (
                            <a
                              href={`sms:${phoneTargets.join(',')}?body=${smsBody}`}
                              className="flex-1 min-h-[40px] px-3 rounded-full bg-gray-950 hover:bg-black text-white text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors"
                            >
                              <Users className="w-3.5 h-3.5" />
                              <span>SMS Contacts</span>
                            </a>
                          );
                        })()}
                      </div>
                    </div>
                  )}

                  <p className="text-xs text-gray-700 mt-2.5 leading-relaxed">{selectedHazard.description}</p>

                  {selectedHazard.imageUrl && isSafeMediaUrl(selectedHazard.imageUrl) && (
                    <div className="mt-2.5 rounded-xl overflow-hidden border border-gray-200 bg-gray-100">
                      <img
                        src={selectedHazard.imageUrl}
                        alt={selectedHazard.title}
                        className="w-full max-h-48 object-cover"
                      />
                    </div>
                  )}

                  {(() => {
                    const unsolvedCount = selectedHazard.confirmations ?? 0;
                    const beingSolvedCount = selectedHazard.beingSolvedCount ?? 0;
                    const falseReportCount = selectedHazard.falseReportCount ?? 0;
                    const totalCount = unsolvedCount + beingSolvedCount + falseReportCount;
                    const totalVotes = Math.max(1, totalCount);
                    const myVote = hazardVotes[selectedHazard.id] || EMPTY_HAZARD_VOTE;
                    const activeVoteLabels = [
                      myVote.unsolved ? 'True & Unsolved' : null,
                      myVote.false_report ? 'False Report' : null,
                      myVote.being_solved ? 'True & Solved' : null,
                    ].filter(Boolean);
                    return (
                      <div className="mt-3 p-2.5 rounded-xl bg-gray-50 border border-gray-200/80">
                        <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-gray-500 mb-1.5 gap-2">
                          <span className="shrink-0">Report Analysis</span>
                          <span className="text-gray-400 font-bold normal-case truncate">
                            {activeVoteLabels.length > 0
                              ? `Voted: ${activeVoteLabels.join(' + ')}`
                              : `${totalCount} ${totalCount === 1 ? 'response' : 'responses'}`}
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-gray-200 overflow-hidden flex mb-2">
                          <div
                            className="bg-rose-500 h-full transition-all"
                            style={{ width: `${(unsolvedCount / totalVotes) * 100}%` }}
                          />
                          <div
                            className="bg-slate-400 h-full transition-all"
                            style={{ width: `${(falseReportCount / totalVotes) * 100}%` }}
                          />
                          <div
                            className="bg-emerald-500 h-full transition-all"
                            style={{ width: `${(beingSolvedCount / totalVotes) * 100}%` }}
                          />
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
                          <button
                            type="button"
                            disabled={confirmingId === selectedHazard.id}
                            onClick={() => void handleVoteHazardAnalysis(selectedHazard.id, 'unsolved')}
                            className={`p-2 rounded-xl border text-center transition-colors cursor-pointer ${
                              myVote.unsolved
                                ? 'bg-rose-100 border-rose-500 ring-1 ring-rose-300'
                                : 'bg-rose-50 hover:bg-rose-100 border-rose-200'
                            }`}
                          >
                            <span className="block text-sm font-black text-rose-700 tabular-nums leading-none">
                              {unsolvedCount}
                            </span>
                            <span className="block text-[9.5px] font-bold text-rose-800 mt-1 leading-tight">
                              {myVote.unsolved ? '✓ ' : ''}True &amp; Unsolved
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={confirmingId === selectedHazard.id}
                            onClick={() => void handleVoteHazardAnalysis(selectedHazard.id, 'false_report')}
                            className={`p-2 rounded-xl border text-center transition-colors cursor-pointer ${
                              myVote.false_report
                                ? 'bg-slate-200 border-slate-500 ring-1 ring-slate-300'
                                : 'bg-slate-100 hover:bg-slate-200 border-slate-200'
                            }`}
                          >
                            <span className="block text-sm font-black text-slate-700 tabular-nums leading-none">
                              {falseReportCount}
                            </span>
                            <span className="block text-[9.5px] font-bold text-slate-600 mt-1 leading-tight">
                              {myVote.false_report ? '✓ ' : ''}False Report
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={confirmingId === selectedHazard.id}
                            onClick={() => void handleVoteHazardAnalysis(selectedHazard.id, 'being_solved')}
                            className={`p-2 rounded-xl border text-center transition-colors cursor-pointer ${
                              myVote.being_solved
                                ? 'bg-emerald-100 border-emerald-500 ring-1 ring-emerald-300'
                                : 'bg-emerald-50 hover:bg-emerald-100 border-emerald-200'
                            }`}
                          >
                            <span className="block text-sm font-black text-emerald-700 tabular-nums leading-none">
                              {beingSolvedCount}
                            </span>
                            <span className="block text-[9.5px] font-bold text-emerald-800 mt-1 leading-tight">
                              {myVote.being_solved ? '✓ ' : ''}True &amp; Solved
                            </span>
                          </button>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* 6. New Pin Submission Sheet (Click Map / Type Location / Current Network Location) */}
              {(isPinMode || pendingPinCoords) && !isAwaitingMapPick && (
                <div className="mb-3 bg-white border border-gray-200/90 text-gray-950 rounded-[26px] p-4 shadow-2xl max-h-[58vh] overflow-y-auto">
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <MapPin className="w-4 h-4 text-rose-600 shrink-0" />
                      <div className="min-w-0">
                        <h4 className="text-sm font-bold text-gray-950">Pin Live Road Condition</h4>
                        <p className="text-[11px] text-gray-500 truncate max-w-[200px]">
                          {pendingPinCoords
                            ? `${pendingPinCoords.area} · Drag or tap map to adjust`
                            : 'Choose how to set the pin location'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={handleSaveCommunityDraft}
                        className="px-2.5 py-1.5 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-800 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
                        title="Save as draft"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>Draft</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleCancelPinMode}
                        className="p-1.5 rounded-full text-gray-500 hover:text-gray-950 hover:bg-gray-100 cursor-pointer shrink-0 transition-colors"
                        aria-label="Cancel pin"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* 1. Hazard Category Buttons */}
                  <div className="grid grid-cols-3 gap-1.5 mb-2.5">
                    {[
                      { id: 'pothole', label: 'Pothole' },
                      { id: 'accident', label: 'Accident' },
                      { id: 'alert', label: 'Other' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setPinKind(opt.id as 'pothole' | 'accident' | 'alert')}
                        className={`py-2 px-2 rounded-full text-xs font-semibold border cursor-pointer transition-colors ${
                          pinKind === opt.id
                            ? 'bg-gray-950 text-white border-gray-950'
                            : 'bg-gray-100 text-gray-700 border-gray-200 hover:bg-gray-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {pinKind === 'alert' && (
                    <input
                      type="text"
                      value={pinOtherType}
                      onChange={(e) => setPinOtherType(e.target.value)}
                      placeholder="Type other hazard (e.g. Flooded road, Broken robot)"
                      maxLength={60}
                      className="w-full mb-2.5 px-3.5 py-2.5 text-xs font-medium bg-gray-100 border border-gray-200/90 rounded-2xl text-gray-950 placeholder:text-gray-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-gray-950/15"
                    />
                  )}

                  {/* Selected Pin Location Status Block */}
                  <div
                    className={`mb-2.5 px-3 py-2.5 rounded-2xl border text-[11px] flex items-start justify-between gap-2 ${
                      pendingPinCoords
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : 'bg-amber-50 border-amber-200 text-amber-800'
                    }`}
                  >
                    <div className="min-w-0">
                      <span className="font-semibold leading-snug break-words block">
                        {pendingPinCoords
                          ? `Pinned at: ${pendingPinCoords.area}`
                          : 'Tap anywhere on the map above to drop your pin'}
                      </span>
                      {pendingPinCoords && (
                        <span className="block font-mono tabular-nums text-[10px] text-emerald-700 mt-0.5">
                          GPS: {formatExactCoords(pendingPinCoords.lat, pendingPinCoords.lon)}
                        </span>
                      )}
                    </div>
                    {pendingPinCoords && (
                      <span className="text-[10px] font-semibold text-emerald-700 shrink-0 mt-0.5">
                        Shown on map
                      </span>
                    )}
                  </div>

                  <form onSubmit={handleSubmitHazardPin} className="space-y-2.5">

                    <input
                      type="text"
                      value={pinTitle}
                      onChange={(e) => setPinTitle(e.target.value)}
                      placeholder={
                        pinKind === 'alert'
                          ? 'Optional short headline (e.g. Left lane blocked)'
                          : 'Short headline (e.g. Deep pothole left lane)'
                      }
                      maxLength={80}
                      className="w-full px-3.5 py-2.5 text-xs font-medium bg-gray-100 border border-gray-200/90 rounded-2xl text-gray-950 placeholder:text-gray-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-gray-950/15"
                    />

                    <input
                      type="text"
                      value={pinDescription}
                      onChange={(e) => setPinDescription(e.target.value)}
                      placeholder="Optional driver advice or lane details"
                      maxLength={180}
                      className="w-full px-3.5 py-2.5 text-xs font-medium bg-gray-100 border border-gray-200/90 rounded-2xl text-gray-950 placeholder:text-gray-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-gray-950/15"
                    />

                    {pinKind === 'accident' && (
                      <div className="p-3 rounded-2xl bg-red-50 border border-red-200 space-y-2">
                        <div className="flex items-start gap-2 text-[11px] text-red-900">
                          <Siren className="w-3.5 h-3.5 text-red-600 shrink-0 mt-0.5" />
                          <span>
                            Accidents notify the <strong className="text-red-950">Vehicle Owner</strong> (if plate entered),{' '}
                            <strong className="text-red-950">{emergencyContacts.length} My Contact(s)</strong>, and{' '}
                            <strong className="text-red-950">Emergency Services (112)</strong>.
                          </span>
                        </div>
                        <input
                          type="text"
                          value={pinAccidentPlate}
                          onChange={(e) => setPinAccidentPlate(e.target.value.toUpperCase())}
                          placeholder="Involved vehicle plate (Optional — alerts owner)"
                          maxLength={20}
                          className="w-full px-3.5 py-2.5 text-xs font-mono font-semibold bg-white border border-red-200 rounded-xl text-gray-950 placeholder:text-gray-400 placeholder:font-sans focus:outline-none focus:ring-2 focus:ring-red-500/20"
                        />
                      </div>
                    )}

                    {pinImageUrl ? (
                      <div className="relative rounded-2xl overflow-hidden border border-gray-200 bg-gray-900">
                        <img
                          src={pinImageUrl}
                          alt="Attached condition preview"
                          className="w-full h-28 object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => setPinImageUrl(null)}
                          className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/80 text-white flex items-center justify-center hover:bg-black cursor-pointer border border-white/15"
                          aria-label="Remove attached photo"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-1.5">
                        <label className="py-2.5 px-2.5 rounded-2xl bg-gray-100 hover:bg-gray-200/80 border border-gray-200 text-gray-900 text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors">
                          <Camera className="w-3.5 h-3.5 text-rose-600" />
                          <span>Camera</span>
                          <input
                            type="file"
                            accept="image/*"
                            capture="environment"
                            onChange={(e) => void handlePinImageSelect(e)}
                            className="hidden"
                          />
                        </label>
                        <label className="py-2.5 px-2.5 rounded-2xl bg-gray-100 hover:bg-gray-200/80 border border-gray-200 text-gray-900 text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors">
                          <ImageIcon className="w-3.5 h-3.5 text-gray-600" />
                          <span>Local Storage</span>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) => void handlePinImageSelect(e)}
                            className="hidden"
                          />
                        </label>
                      </div>
                    )}

                    {pinError && (
                      <div className="flex items-center justify-between gap-2 p-2.5 rounded-2xl bg-red-50 border border-red-200">
                        <p className="text-[11px] font-medium text-red-700">{pinError}</p>
                        {(!user || isDemoAccount) && (
                          <button
                            type="button"
                            onClick={() => openAuthPrompt('Please log in or create an account first to publish a road incident report.')}
                            className="shrink-0 px-3 py-1 rounded-full bg-gray-950 text-white text-[10px] font-semibold cursor-pointer"
                          >
                            Log In
                          </button>
                        )}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={isSubmittingPin || !pendingPinCoords}
                      className="w-full h-[48px] bg-gray-950 hover:bg-black disabled:opacity-45 text-white text-sm font-semibold rounded-full flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.985] transition-all"
                    >
                      {isSubmittingPin ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Publishing Pin...</span>
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Publish Live Map Pin</span>
                        </>
                      )}
                    </button>
                  </form>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
