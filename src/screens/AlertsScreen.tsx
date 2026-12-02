import React, { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext.js';
import { AlertItem } from '../types/index.js';
import {
  ArrowLeft,
  CheckCircle2,
  Car,
  Flag,
  FileQuestion,
  X,
  Check,
  EyeOff,
  Siren,
  Camera,
  Image as ImageIcon,
  MapPin,
  Users,
} from 'lucide-react';

import { ProvincialPlate, detectProvinceFromPlate } from '../components/ProvincialPlate.js';
import { LiveRouteMap, MapHazardPin } from '../components/LiveRouteMap.js';
import {
  CommunityHazardCard,
  CommunityPhotoLightbox,
} from '../components/CommunityHazardCard.js';
import {
  applyDemoOverlayToHazards,
  removeDemoSessionHazard,
} from '../utils/demoSessionOverlay.js';
import { getClientVoterId } from '../utils/hazardVotes.js';
import { isSafeMediaUrl } from '../utils/safeUrl.js';

export function AlertsScreen() {
  const {
    alerts,
    takeAlertAction,
    previousTab,
    setActiveTab,
    activeTab,
    authToken,
    user,
    isDemoAccount,
  } = useApp();

  const [alertsSection, setAlertsSection] = useState<'vehicle' | 'community'>('vehicle');
  const [filter, setFilter] = useState<'all' | 'unread' | 'read'>('all');
  const [communityKindFilter, setCommunityKindFilter] = useState<
    'all' | 'traffic' | 'accident' | 'pothole' | 'alert'
  >('all');
  const [communityHazards, setCommunityHazards] = useState<MapHazardPin[]>([]);
  const [isLoadingCommunity, setIsLoadingCommunity] = useState(true);
  const [focusedCommunityHazard, setFocusedCommunityHazard] = useState<MapHazardPin | null>(null);
  const [mapProvinceFilter, setMapProvinceFilter] = useState<string>('ALL');
  const [confirmDeleteHazardId, setConfirmDeleteHazardId] = useState<string | null>(null);
  const [deletingHazardId, setDeletingHazardId] = useState<string | null>(null);
  const [communityDeleteError, setCommunityDeleteError] = useState<string | null>(null);
  const [expandedCommunityPhoto, setExpandedCommunityPhoto] = useState<{
    url: string;
    title: string;
  } | null>(null);

  const [selectedAlert, setSelectedAlert] = useState<AlertItem | null>(null);
  const [actionType, setActionType] = useState<'resolve' | 'dispute' | 'flag_abuse' | null>(null);
  const [actionNote, setActionNote] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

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
      // Ignore transient errors
    } finally {
      setIsLoadingCommunity(false);
    }
  };

  useEffect(() => {
    void fetchCommunityHazards();
  }, [user?.id, authToken, activeTab]);

  useEffect(() => {
    if (activeTab !== 'alerts' && focusedCommunityHazard) {
      setFocusedCommunityHazard(null);
    }
  }, [activeTab]);

  const unreadCount = alerts.filter(
    (a) => a.status === 'received' || a.status === 'needs_review'
  ).length;
  const readCount = alerts.filter(
    (a) => a.status === 'resolved' || a.status === 'dismissed'
  ).length;

  const filteredAlerts = alerts.filter((a) => {
    if (filter === 'unread') return a.status === 'received' || a.status === 'needs_review';
    if (filter === 'read') return a.status === 'resolved' || a.status === 'dismissed';
    return true;
  });

  const filteredCommunityHazards = communityHazards.filter((h) => {
    if (communityKindFilter === 'all') return true;
    return h.kind === communityKindFilter;
  });

  const getRelativeTime = (isoString: string) => {
    const diff = Date.now() - new Date(isoString).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return 'Just now';
    if (mins < 60) return `${mins} min ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours} hr ago`;
    return `${Math.floor(hours / 24)} d ago`;
  };

  const handleBack = () => {
    setActiveTab(previousTab && previousTab !== 'alerts' ? previousTab : 'home');
  };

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
      setFocusedCommunityHazard((prev) => (prev?.id === hazardId ? null : prev));
    } catch {
      setCommunityDeleteError('Could not delete report. Please try again.');
    } finally {
      setDeletingHazardId(null);
    }
  };

  const handleAction = async (type: 'resolve' | 'dismiss' | 'dispute' | 'flag_abuse') => {
    if (!selectedAlert) return;
    setIsSubmitting(true);
    await takeAlertAction(selectedAlert.id, type, actionNote);
    setIsSubmitting(false);
    setSelectedAlert(null);
    setActionType(null);
    setActionNote('');
  };

  const getStatusLabel = (status: AlertItem['status']) => {
    switch (status) {
      case 'needs_review':
        return { text: 'Needs Review', className: 'text-amber-700' };
      case 'received':
        return { text: 'Unread', className: 'text-[#941329]' };
      case 'resolved':
        return { text: 'Resolved', className: 'text-emerald-700' };
      case 'disputed':
        return { text: 'Disputed', className: 'text-purple-700' };
      case 'flagged_abuse':
        return { text: 'Flagged', className: 'text-red-700' };
      default:
        return { text: 'Acknowledged', className: 'text-gray-500' };
    }
  };

  const getCategoryIcon = (cat: string) => {
    switch (cat) {
      case 'driver_behaviour':
        return {
          bg: 'bg-blue-50 text-blue-700 border-blue-200',
          icon: (
            <svg
              className="w-5 h-5"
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
          ),
        };
      case 'road_violation':
        return {
          bg: 'bg-amber-50 text-amber-700 border-amber-200',
          icon: (
            <svg
              className="w-5 h-5"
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
          ),
        };
      case 'emergency':
        return {
          bg: 'bg-red-50 text-red-600 border-red-200',
          icon: <Siren className="w-5 h-5 stroke-[2.2]" />,
        };
      case 'vehicle_condition':
      default:
        return {
          bg: 'bg-rose-50 text-[#941329] border-rose-200',
          icon: <Car className="w-5 h-5 stroke-[2.2]" />,
        };
    }
  };

  return (
    <div className="pb-28 pt-2 px-3.5 max-w-[440px] mx-auto text-gray-950">
      {/* Main Form-Style Card */}
      <div className="w-full bg-white border border-gray-200/90 text-gray-950 rounded-[30px] p-5 sm:p-6 shadow-2xl relative overflow-hidden space-y-5">
        {/* Form-style Navigation & Status Row */}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleBack}
            className="text-xs font-semibold flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap shrink-0 py-1 text-gray-500 hover:text-gray-950"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back</span>
          </button>
          <span className="text-[11px] font-semibold uppercase tracking-wider whitespace-nowrap tabular-nums text-gray-500">
            {alertsSection === 'vehicle'
              ? unreadCount > 0
                ? `${unreadCount} Unread`
                : `${alerts.length} Total`
              : `${communityHazards.length} Road Alerts`}
          </span>
        </div>

        {/* Header */}
        <div>
          <h1 className="text-xl font-bold font-display tracking-tight text-gray-950">
            Alerts &amp; Observations
          </h1>
          <p className="text-xs mt-0.5 text-gray-500 leading-relaxed">
            {alertsSection === 'vehicle'
              ? 'Observations reported by road users for your registered vehicles.'
              : 'Live road conditions, potholes, and accidents pinned by the community.'}
          </p>
        </div>

        {/* Login-Style Two-Tab Switcher: Vehicle Reports vs Community Hub */}
        <div className="flex bg-gray-100 p-1 rounded-full border border-gray-200/80">
          <button
            type="button"
            onClick={() => setAlertsSection('vehicle')}
            className={`flex-1 py-2 text-xs font-semibold rounded-full transition-all cursor-pointer whitespace-nowrap tabular-nums ${
              alertsSection === 'vehicle'
                ? 'bg-gray-950 text-white shadow-sm'
                : 'text-gray-600 hover:text-gray-950'
            }`}
          >
            Vehicle Reports ({alerts.length})
          </button>
          <button
            type="button"
            onClick={() => setAlertsSection('community')}
            className={`flex-1 py-2 text-xs font-semibold rounded-full transition-all cursor-pointer whitespace-nowrap tabular-nums ${
              alertsSection === 'community'
                ? 'bg-gray-950 text-white shadow-sm'
                : 'text-gray-600 hover:text-gray-950'
            }`}
          >
            Community Hub ({communityHazards.length})
          </button>
        </div>

        {alertsSection === 'vehicle' ? (
          <>
            {/* Secondary Filter Pills for Vehicle Reports */}
            <div className="flex bg-gray-100 p-1 rounded-full border border-gray-200/80">
              <button
                type="button"
                onClick={() => setFilter('all')}
                className={`flex-1 py-1.5 text-[11px] font-semibold rounded-full transition-all cursor-pointer whitespace-nowrap ${
                  filter === 'all'
                    ? 'bg-white text-gray-950 shadow-2xs'
                    : 'text-gray-600 hover:text-gray-950'
                }`}
              >
                All ({alerts.length})
              </button>
              <button
                type="button"
                onClick={() => setFilter('unread')}
                className={`flex-1 py-1.5 text-[11px] font-semibold rounded-full transition-all cursor-pointer whitespace-nowrap ${
                  filter === 'unread'
                    ? 'bg-white text-gray-950 shadow-2xs'
                    : 'text-gray-600 hover:text-gray-950'
                }`}
              >
                Unread ({unreadCount})
              </button>
              <button
                type="button"
                onClick={() => setFilter('read')}
                className={`flex-1 py-1.5 text-[11px] font-semibold rounded-full transition-all cursor-pointer whitespace-nowrap ${
                  filter === 'read'
                    ? 'bg-white text-gray-950 shadow-2xs'
                    : 'text-gray-600 hover:text-gray-950'
                }`}
              >
                Read ({readCount})
              </button>
            </div>

            {filteredAlerts.length === 0 ? (
              <div className="rounded-2xl bg-gray-50 border border-gray-200/90 p-7 text-center space-y-2.5">
                <div className="w-12 h-12 rounded-2xl bg-white border border-gray-200 text-emerald-600 flex items-center justify-center mx-auto shadow-2xs">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-base font-bold font-display text-gray-950">
                    No vehicle alerts found
                  </h2>
                  <p className="text-xs text-gray-500 mt-1 max-w-xs mx-auto leading-relaxed">
                    Everything is clear. When road users submit observations for your vehicles, they will appear here.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredAlerts.map((alert) => {
                  const rawPhoto = alert.photoUrl || (alert as any).photo_url;
                  const photo = isSafeMediaUrl(rawPhoto) ? rawPhoto : null;
                  const badge = getCategoryIcon(alert.category);
                  const statusInfo = getStatusLabel(alert.status);

                  return (
                    <div
                      key={alert.id}
                      onClick={() => {
                        setSelectedAlert(alert);
                        setActionType(null);
                        setActionNote('');
                      }}
                      className={`w-full p-4 rounded-2xl border flex flex-col gap-3 text-left transition-colors cursor-pointer group ${
                        alert.category === 'emergency'
                          ? 'bg-red-50/70 hover:bg-red-50 border-red-200'
                          : 'bg-gray-50 hover:bg-gray-100/80 border-gray-200/90'
                      }`}
                    >
                      {/* Unboxed Metadata + Quick Dismiss */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-500 min-w-0">
                          {alert.category === 'emergency' && (
                            <>
                              <span className="text-red-700 font-bold">Emergency SOS</span>
                              <span aria-hidden="true">·</span>
                            </>
                          )}
                          <span className={statusInfo.className}>{statusInfo.text}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums truncate">{getRelativeTime(alert.createdAt)}</span>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedAlert(alert);
                            setActionType('resolve');
                          }}
                          className="min-h-[36px] min-w-[36px] rounded-full bg-white hover:bg-gray-200 border border-gray-200 text-gray-500 hover:text-gray-950 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                          title="Resolve alert"
                          aria-label="Resolve alert"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Primary Issue Row */}
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={`w-10 h-10 rounded-2xl border ${badge.bg} flex items-center justify-center shrink-0`}>
                          {badge.icon}
                        </div>
                        <div className="min-w-0 flex-1">
                          <h2 className="text-sm font-bold font-display text-gray-950 truncate leading-tight">
                            {alert.issueTitle}
                          </h2>
                          {alert.plateDisplay === 'COMMUNITY-SOS' ? (
                            <div className="flex items-center gap-1.5 mt-1.5">
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-red-100 border border-red-200 text-[10px] font-bold text-red-800">
                                <Users className="w-3 h-3" />
                                <span>Safety Circle SOS · Emergency Map Pin</span>
                              </span>
                            </div>
                          ) : (
                            <div className="flex items-center gap-2 mt-1.5">
                              <div className="w-24 shrink-0 drop-shadow-xs">
                                <ProvincialPlate
                                  provinceCode={detectProvinceFromPlate(alert.plateDisplay)}
                                  plateText={alert.plateDisplay}
                                />
                              </div>
                              <span className="text-xs font-mono font-semibold text-gray-600 truncate">
                                {alert.plateDisplay}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>

                      {alert.location && (
                        <div className="rounded-xl bg-white border border-gray-200/90 px-3 py-2 text-xs text-gray-700 flex items-center gap-2">
                          <MapPin className="w-3.5 h-3.5 text-gray-500 shrink-0" />
                          <span className="truncate font-medium">Area: {alert.location}</span>
                        </div>
                      )}

                      {alert.customNote && (
                        <div className="rounded-xl bg-white border border-gray-200/90 px-3 py-2 text-xs text-gray-700">
                          &ldquo;{alert.customNote}&rdquo;
                        </div>
                      )}

                      {photo && (
                        <div className="relative rounded-2xl overflow-hidden border border-gray-200/90 bg-gray-900/5 w-full">
                          <img
                            src={photo}
                            alt="Observation attachment preview"
                            className="w-full h-36 object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                          />
                          <div className="absolute top-2.5 left-2.5 px-2.5 py-1 bg-black/80 rounded-full text-[10px] font-semibold text-white flex items-center gap-1.5 border border-white/15">
                            <Camera className="w-3 h-3 text-rose-400" />
                            <span>Photo Attached</span>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        ) : (
          <>
            {/* Secondary Filter Pills for Community Hub */}
            <div className="flex bg-gray-100 p-1 rounded-full border border-gray-200/80 overflow-x-auto no-scrollbar">
              {[
                { id: 'all', label: 'All' },
                { id: 'traffic', label: 'Traffic' },
                { id: 'accident', label: 'Accidents' },
                { id: 'pothole', label: 'Potholes' },
                { id: 'alert', label: 'Other' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() =>
                    setCommunityKindFilter(
                      tab.id as 'all' | 'traffic' | 'accident' | 'pothole' | 'alert'
                    )
                  }
                  className={`flex-1 py-1.5 px-2 text-[11px] font-semibold rounded-full transition-all cursor-pointer whitespace-nowrap ${
                    communityKindFilter === tab.id
                      ? 'bg-white text-gray-950 shadow-2xs'
                      : 'text-gray-600 hover:text-gray-950'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {isLoadingCommunity ? (
              <div className="rounded-2xl bg-gray-50 border border-gray-200/90 p-7 text-center">
                <p className="text-xs font-semibold text-gray-600">
                  Loading Community Hub road alerts...
                </p>
              </div>
            ) : filteredCommunityHazards.length === 0 ? (
              <div className="rounded-2xl bg-gray-50 border border-gray-200/90 p-7 text-center space-y-2.5">
                <div className="w-12 h-12 rounded-2xl bg-white border border-gray-200 text-emerald-600 flex items-center justify-center mx-auto shadow-2xs">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-base font-bold font-display text-gray-950">
                    No Community Hub alerts
                  </h2>
                  <p className="text-xs text-gray-500 mt-1 max-w-xs mx-auto leading-relaxed">
                    No public road incidents match this category right now.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredCommunityHazards.map((hazard) => (
                  <CommunityHazardCard
                    key={hazard.id}
                    hazard={hazard}
                    onOpenOnMap={setFocusedCommunityHazard}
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
            )}
          </>
        )}
      </div>

      {/* FULL-SCREEN PHOTO LIGHTBOX FOR COMMUNITY HUB IMAGES */}
      <CommunityPhotoLightbox
        photo={expandedCommunityPhoto}
        onClose={() => setExpandedCommunityPhoto(null)}
      />

      {/* FULL PAGE LIVE ROUTE MAP FOR SELECTED COMMUNITY HUB ALERT */}
      {focusedCommunityHazard && (
        <LiveRouteMap
          onClose={() => {
            setFocusedCommunityHazard(null);
            void fetchCommunityHazards();
          }}
          provinceFilter={mapProvinceFilter}
          onProvinceFilterChange={setMapProvinceFilter}
          initialHazard={focusedCommunityHazard}
          onHazardsChanged={() => void fetchCommunityHazards()}
        />
      )}

      {/* FULL ALERT DETAIL MODAL — Light Mode Login-Style Bottom Sheet / Card */}
      {selectedAlert && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/55 backdrop-blur-sm animate-in fade-in duration-150"
          role="dialog"
          aria-modal="true"
          onClick={() => setSelectedAlert(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[420px] bg-white border border-gray-200/90 text-gray-950 rounded-t-[30px] sm:rounded-[30px] p-6 shadow-2xl relative max-h-[90vh] overflow-y-auto space-y-4"
          >
            <button
              type="button"
              onClick={() => setSelectedAlert(null)}
              className="absolute top-4 right-4 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-gray-500 hover:text-gray-950 hover:bg-gray-100 transition-colors cursor-pointer"
              aria-label="Close modal"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="pr-10">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">
                {getStatusLabel(selectedAlert.status).text} · {getRelativeTime(selectedAlert.createdAt)}
              </p>
              <h3 className="text-xl font-bold font-display text-gray-950 tracking-tight mt-0.5">
                {selectedAlert.issueTitle}
              </h3>
            </div>

            {/* Plate Preview or Emergency Map Pin Row */}
            {selectedAlert.plateDisplay === 'COMMUNITY-SOS' ? (
              <div className="p-3.5 rounded-2xl bg-red-50 border border-red-200 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-red-600 text-white flex items-center justify-center shrink-0">
                    <Siren className="w-4 h-4" />
                  </div>
                  <div>
                    <span className="block text-xs font-bold text-red-950">Emergency Contact / SOS Alert</span>
                    <span className="block text-[11px] text-red-800">Dispatched via Safety Circle</span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-3.5 rounded-2xl bg-gray-50 border border-gray-200/90 flex items-center justify-between gap-3">
                <div className="w-36 max-w-full drop-shadow-xs">
                  <ProvincialPlate
                    provinceCode={detectProvinceFromPlate(selectedAlert.plateDisplay)}
                    plateText={selectedAlert.plateDisplay}
                  />
                </div>
                <span className="font-mono font-bold text-xs text-gray-900 uppercase">
                  {selectedAlert.plateDisplay}
                </span>
              </div>
            )}

            {/* Neutral Language Banner */}
            <div
              className={`p-3.5 rounded-2xl border text-xs leading-relaxed ${
                selectedAlert.category === 'emergency'
                  ? 'bg-red-50 border-red-200 text-red-950'
                  : 'bg-amber-50 border-amber-200/80 text-amber-950'
              }`}
            >
              <strong className="block mb-0.5 font-semibold">
                {selectedAlert.category === 'emergency' ? 'Emergency SOS Notice' : 'Observation notice'}
              </strong>
              {selectedAlert.category === 'emergency'
                ? 'An accident or emergency SOS alert was dispatched to the vehicle owner, emergency contacts, and emergency services (112).'
                : '"A road user reported a possible observation. Please check when safe."'}
            </div>

            {selectedAlert.location && (
              <div className="p-3.5 rounded-2xl bg-gray-50 border border-gray-200/90 text-xs text-gray-700 flex items-start gap-2.5">
                <MapPin className="w-4 h-4 text-gray-700 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold block mb-0.5 text-gray-950">Incident area</span>
                  {selectedAlert.location}
                  <span className="block text-[10px] text-gray-500 mt-0.5">
                    Area level only — exact street detail is not shared.
                  </span>
                </div>
              </div>
            )}

            {selectedAlert.customNote && (
              <div className="p-3.5 rounded-2xl bg-gray-50 border border-gray-200/90 text-xs text-gray-700">
                <span className="font-semibold block mb-0.5 text-gray-950">Reporter note</span>
                &ldquo;{selectedAlert.customNote}&rdquo;
              </div>
            )}

            {(() => {
              const rawModalPhoto = selectedAlert.photoUrl || (selectedAlert as any).photo_url;
              const modalPhoto = isSafeMediaUrl(rawModalPhoto) ? rawModalPhoto : null;
              if (!modalPhoto) return null;
              return (
                <div className="rounded-2xl overflow-hidden border border-gray-200/90 bg-gray-900/5">
                  <div className="relative">
                    <img
                      src={modalPhoto}
                      alt="Observation attachment"
                      className="w-full max-h-64 object-cover"
                    />
                    <a
                      href={modalPhoto}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="absolute bottom-2.5 right-2.5 px-3 py-1.5 bg-black/80 hover:bg-black text-white text-[11px] font-semibold rounded-full flex items-center gap-1.5 transition-colors border border-white/15"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <ImageIcon className="w-3.5 h-3.5" />
                      <span>View Full</span>
                    </a>
                  </div>
                </div>
              );
            })()}

            {/* Recorded Delivery & Privacy Rule */}
            <div className="space-y-2">
              <div className="p-3 rounded-2xl bg-gray-50 border border-gray-200/90 text-xs text-gray-700 flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold text-gray-950 block">Delivery recorded</span>
                  Delivered in-app to registered vehicle drivers.
                </div>
              </div>

              <div className="p-3 rounded-2xl bg-gray-50 border border-gray-200/90 text-[11px] text-gray-500 flex items-start gap-2.5">
                <EyeOff className="w-4 h-4 text-gray-400 shrink-0 mt-0.5" />
                <span>
                  Reporter identity is hidden from you. Restricted security records are kept by Driver Ping to protect against abuse.
                </span>
              </div>
            </div>

            {selectedAlert.recipientActionNote && (
              <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950">
                <span className="font-semibold">Your note: </span>
                {selectedAlert.recipientActionNote}
              </div>
            )}
            {selectedAlert.disputeReason && (
              <div className="p-3 rounded-2xl bg-purple-50 border border-purple-200 text-xs text-purple-950">
                <span className="font-semibold">Dispute filed: </span>
                {selectedAlert.disputeReason}
              </div>
            )}

            {/* Action Buttons */}
            {!actionType ? (
              <div className="pt-1 space-y-2.5">
                <button
                  type="button"
                  onClick={() => handleAction('resolve')}
                  disabled={isSubmitting}
                  className="w-full h-[50px] px-4 bg-gray-950 hover:bg-black text-white font-semibold text-sm rounded-full flex items-center justify-center gap-2 transition-all active:scale-[0.985] cursor-pointer disabled:opacity-50"
                >
                  <Check className="w-4 h-4" />
                  <span>Mark as Read</span>
                </button>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setActionType('dispute')}
                    className="h-[46px] px-3 bg-gray-100 hover:bg-gray-200 border border-gray-200 text-gray-900 font-semibold text-xs rounded-full flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <FileQuestion className="w-3.5 h-3.5" />
                    <span>Dispute</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActionType('flag_abuse')}
                    className="h-[46px] px-3 bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 font-semibold text-xs rounded-full flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Flag className="w-3.5 h-3.5" />
                    <span>Flag Abuse</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => handleAction('dismiss')}
                  disabled={isSubmitting}
                  className="w-full py-2 text-xs font-semibold text-gray-500 hover:text-gray-950 cursor-pointer transition-colors"
                >
                  Dismiss / Acknowledge
                </button>
              </div>
            ) : (
              <div className="pt-3 border-t border-gray-200 space-y-3">
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-gray-600">
                  {actionType === 'dispute'
                    ? 'Reason for disputing this observation'
                    : 'Explain why you are flagging this report'}
                </label>
                <textarea
                  rows={3}
                  value={actionNote}
                  onChange={(e) => setActionNote(e.target.value)}
                  placeholder={
                    actionType === 'dispute'
                      ? 'e.g. Observation is factually incorrect...'
                      : 'e.g. Repeated targeting or malicious falsehood...'
                  }
                  className="w-full px-4 py-3 bg-gray-100 border border-gray-200 rounded-2xl text-sm text-gray-950 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-900/15"
                />
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setActionType(null)}
                    className="h-[46px] px-4 rounded-full bg-gray-100 hover:bg-gray-200 border border-gray-200 text-gray-900 font-semibold text-xs cursor-pointer transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAction(actionType)}
                    disabled={isSubmitting || !actionNote.trim()}
                    className={`h-[46px] px-4 rounded-full font-semibold text-xs text-white cursor-pointer transition-all disabled:opacity-40 disabled:cursor-not-allowed ${
                      actionType === 'dispute'
                        ? 'bg-gray-950 hover:bg-black'
                        : 'bg-red-600 hover:bg-red-700'
                    }`}
                  >
                    Submit {actionType === 'dispute' ? 'Dispute' : 'Flag'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
