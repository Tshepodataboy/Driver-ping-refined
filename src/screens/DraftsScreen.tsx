import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  FileText,
  MapPin,
  Plus,
  Siren,
  Trash2,
} from 'lucide-react';
import { useApp } from '../context/AppContext.js';
import { CATEGORIES } from '../constants/issues.js';
import { ProvincialPlate, detectProvinceFromPlate } from '../components/ProvincialPlate.js';
import { isSafeMediaUrl } from '../utils/safeUrl.js';
import {
  AnyDraft,
  CommunityDraft,
  ReportDraft,
  deleteDraft,
  isCommunityDraft,
  loadDrafts,
  queueCommunityDraftResume,
  queueDraftResume,
} from '../utils/reportDrafts.js';

export function DraftsScreen() {
  const { activeTab, previousTab, setActiveTab } = useApp();
  const [drafts, setDrafts] = useState<AnyDraft[]>(() => loadDrafts());
  const [draftsSection, setDraftsSection] = useState<'vehicle' | 'community'>('vehicle');

  useEffect(() => {
    const sync = () => setDrafts(loadDrafts());
    sync();
    window.addEventListener('driver-ping-drafts-changed', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('driver-ping-drafts-changed', sync);
      window.removeEventListener('storage', sync);
    };
  }, [activeTab]);

  const vehicleDrafts = drafts.filter((d): d is ReportDraft => !isCommunityDraft(d));
  const communityDrafts = drafts.filter(isCommunityDraft);

  const handleBack = () => {
    setActiveTab(previousTab && previousTab !== 'drafts' ? previousTab : 'home');
  };

  const handleResumeVehicle = (draft: ReportDraft) => {
    queueDraftResume(draft);
    setActiveTab('report');
  };

  const handleResumeCommunity = (draft: CommunityDraft) => {
    queueCommunityDraftResume(draft);
    setActiveTab('home');
  };

  const handleDelete = (draftId: string) => {
    deleteDraft(draftId);
    setDrafts(loadDrafts());
  };

  const handleStartNewVehicle = () => {
    setActiveTab('report');
  };

  const handleOpenCommunityMap = () => {
    setActiveTab('home');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('driver-ping-open-community-map'));
    }
  };

  const relativeTime = (timestamp: number) => {
    const diff = Date.now() - timestamp;
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return 'Just now';
    if (mins < 60) return `${mins} min ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours} hr ago`;
    return `${Math.floor(hours / 24)} d ago`;
  };

  const getCategoryTitle = (categoryId?: string) => {
    return CATEGORIES.find((c) => c.id === categoryId)?.title || 'Vehicle Observation';
  };

  const getCommunityKindInfo = (kind: CommunityDraft['kind']) => {
    switch (kind) {
      case 'accident':
        return {
          label: 'Accident',
          badgeClass: 'bg-rose-50 text-[#941329] border-rose-200',
          icon: <Siren className="w-4 h-4" />,
        };
      case 'pothole':
        return {
          label: 'Pothole',
          badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
          icon: <AlertTriangle className="w-4 h-4" />,
        };
      default:
        return {
          label: 'Other Hazard',
          badgeClass: 'bg-purple-50 text-purple-700 border-purple-200',
          icon: <AlertCircle className="w-4 h-4" />,
        };
    }
  };

  const activeCount = draftsSection === 'vehicle' ? vehicleDrafts.length : communityDrafts.length;

  return (
    <div className="pb-28 pt-2 px-3.5 max-w-[440px] mx-auto text-gray-950">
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
            {activeCount === 0
              ? 'No Drafts'
              : `${activeCount} ${activeCount === 1 ? 'Draft' : 'Drafts'}`}
          </span>
        </div>

        {/* Page Title & Subtitle */}
        <div>
          <h1 className="text-xl font-bold font-display tracking-tight text-gray-950">
            Saved Drafts
          </h1>
          <p className="text-xs mt-0.5 text-gray-500 leading-relaxed">
            {draftsSection === 'vehicle'
              ? 'Unfinished vehicle plate reports saved or left mid-way.'
              : 'Unfinished Community Hub road pins saved from the live map.'}
          </p>
        </div>

        {/* Login-Style Two-Tab Switcher: Vehicle Reports vs Community Hub */}
        <div className="flex bg-gray-100 p-1 rounded-full border border-gray-200/80">
          <button
            type="button"
            onClick={() => setDraftsSection('vehicle')}
            className={`flex-1 py-2 text-xs font-semibold rounded-full transition-all cursor-pointer whitespace-nowrap tabular-nums ${
              draftsSection === 'vehicle'
                ? 'bg-gray-950 text-white shadow-sm'
                : 'text-gray-600 hover:text-gray-950'
            }`}
          >
            Vehicle Reports ({vehicleDrafts.length})
          </button>
          <button
            type="button"
            onClick={() => setDraftsSection('community')}
            className={`flex-1 py-2 text-xs font-semibold rounded-full transition-all cursor-pointer whitespace-nowrap tabular-nums ${
              draftsSection === 'community'
                ? 'bg-gray-950 text-white shadow-sm'
                : 'text-gray-600 hover:text-gray-950'
            }`}
          >
            Community Hub ({communityDrafts.length})
          </button>
        </div>

        {/* VEHICLE REPORTS DRAFTS TAB */}
        {draftsSection === 'vehicle' ? (
          vehicleDrafts.length === 0 ? (
            <div className="rounded-2xl bg-gray-50 border border-gray-200/90 p-7 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-white border border-gray-200 text-gray-800 flex items-center justify-center mx-auto shadow-2xs">
                <FileText className="w-5 h-5 stroke-[2]" />
              </div>
              <div>
                <h2 className="text-base font-bold font-display text-gray-950">
                  No vehicle report drafts
                </h2>
                <p className="text-xs text-gray-500 mt-1 max-w-xs mx-auto leading-relaxed">
                  Start a vehicle plate report and save it at any step to finish later.
                </p>
              </div>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={handleStartNewVehicle}
                  className="w-full h-[50px] rounded-full bg-gray-950 hover:bg-black text-white font-semibold text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.985] cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Start Vehicle Report</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {vehicleDrafts.map((draft) => {
                const displayPlate = (draft.plate || draft.plateNumber || '').trim();
                const isSosDraft = draft.category === 'emergency';

                return (
                  <div
                    key={draft.id}
                    className="w-full p-4 rounded-2xl bg-gray-50 border border-gray-200/90 space-y-3 transition-colors"
                  >
                    {/* Unboxed Metadata Line */}
                    <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-gray-500">
                      <div className="flex items-center gap-1.5 min-w-0 truncate">
                        <span className={isSosDraft ? 'text-red-600' : 'text-gray-950'}>
                          {getCategoryTitle(draft.category)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">Step {draft.step} of 3</span>
                      </div>
                      <span className="shrink-0 tabular-nums text-gray-400">
                        {relativeTime(draft.updatedAt)}
                      </span>
                    </div>

                    {/* Plate / Vehicle Preview */}
                    <div className="flex items-center gap-3">
                      {displayPlate ? (
                        <>
                          <div className="w-24 shrink-0 drop-shadow-xs">
                            <ProvincialPlate
                              provinceCode={draft.provinceCode || detectProvinceFromPlate(displayPlate)}
                              plateText={displayPlate}
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-bold font-mono tracking-wider uppercase text-gray-950 truncate">
                              {displayPlate}
                            </p>
                            <p className="text-[11px] text-gray-500 mt-0.5 truncate">
                              Ready to continue from Step {draft.step}
                            </p>
                          </div>
                        </>
                      ) : (
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-bold text-gray-950">
                            No plate entered yet
                          </p>
                          <p className="text-[11px] text-gray-500 mt-0.5">
                            Saved on Step {draft.step}
                          </p>
                        </div>
                      )}
                    </div>

                    {/* Area or Note Preview */}
                    {(draft.incidentArea || draft.customNote || draft.customOtherText) && (
                      <div className="space-y-1.5">
                        {draft.incidentArea && (
                          <div className="rounded-xl bg-white border border-gray-200/90 px-3 py-2 text-xs text-gray-700 flex items-center gap-2">
                            <MapPin className="w-3.5 h-3.5 text-gray-500 shrink-0" />
                            <span className="truncate font-medium">
                              {draft.incidentArea}
                            </span>
                          </div>
                        )}
                        {(draft.customNote || draft.customOtherText) && (
                          <div className="rounded-xl bg-white border border-gray-200/90 px-3 py-2 text-xs text-gray-600 line-clamp-2">
                            &ldquo;{draft.customNote || draft.customOtherText}&rdquo;
                          </div>
                        )}
                      </div>
                    )}

                    {/* Form-style Pill Action Buttons */}
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleResumeVehicle(draft)}
                        className="flex-1 h-[46px] px-4 rounded-full bg-gray-950 hover:bg-black text-white font-semibold text-xs flex items-center justify-center gap-1.5 transition-all active:scale-[0.985] cursor-pointer"
                        aria-label={`Resume draft ${displayPlate || 'without a plate'}`}
                      >
                        <span>Resume Draft</span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(draft.id)}
                        className="h-[46px] min-w-[46px] px-4 rounded-full bg-gray-100 hover:bg-red-50 border border-gray-200 hover:border-red-200 text-gray-600 hover:text-red-600 font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        aria-label="Delete draft"
                        title="Delete draft"
                      >
                        <Trash2 className="w-4 h-4" />
                        <span className="sr-only sm:not-sr-only">Delete</span>
                      </button>
                    </div>
                  </div>
                );
              })}

              <div className="pt-2">
                <button
                  type="button"
                  onClick={handleStartNewVehicle}
                  className="w-full h-[50px] rounded-full bg-gray-100 hover:bg-gray-200 border border-gray-200 text-gray-900 font-semibold text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.985] cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Start New Vehicle Report</span>
                </button>
              </div>
            </div>
          )
        ) : communityDrafts.length === 0 ? (
          <div className="rounded-2xl bg-gray-50 border border-gray-200/90 p-7 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-white border border-gray-200 text-gray-800 flex items-center justify-center mx-auto shadow-2xs">
              <MapPin className="w-5 h-5 stroke-[2]" />
            </div>
            <div>
              <h2 className="text-base font-bold font-display text-gray-950">
                No Community Hub drafts
              </h2>
              <p className="text-xs text-gray-500 mt-1 max-w-xs mx-auto leading-relaxed">
                Tap the live map to pin a pothole, accident, or road hazard and save it as a draft to publish later.
              </p>
            </div>
            <div className="pt-2">
              <button
                type="button"
                onClick={handleOpenCommunityMap}
                className="w-full h-[50px] rounded-full bg-gray-950 hover:bg-black text-white font-semibold text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.985] cursor-pointer"
              >
                <MapPin className="w-4 h-4" />
                <span>Pin on Community Map</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {communityDrafts.map((draft) => {
              const kindInfo = getCommunityKindInfo(draft.kind);
              const displayTitle =
                draft.title.trim() ||
                draft.otherType.trim() ||
                `${kindInfo.label} Pin Draft`;
              const safePhoto =
                draft.imageUrl && isSafeMediaUrl(draft.imageUrl) ? draft.imageUrl : null;

              return (
                <div
                  key={draft.id}
                  className="w-full p-4 rounded-2xl bg-gray-50 border border-gray-200/90 space-y-3 transition-colors"
                >
                  {/* Unboxed Metadata Line */}
                  <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-gray-500">
                    <div className="flex items-center gap-1.5 min-w-0 truncate">
                      <span className="text-gray-950">{kindInfo.label}</span>
                      <span aria-hidden="true">·</span>
                      <span>{draft.province || 'RSA'}</span>
                    </div>
                    <span className="shrink-0 tabular-nums text-gray-400">
                      {relativeTime(draft.updatedAt)}
                    </span>
                  </div>

                  {/* Primary Pin Title & Icon */}
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-2xl border ${kindInfo.badgeClass} flex items-center justify-center shrink-0`}
                    >
                      {kindInfo.icon}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold font-display text-gray-950 truncate">
                        {displayTitle}
                      </p>
                      <p className="text-[11px] text-gray-500 mt-0.5 truncate">
                        {draft.lat !== null && draft.lon !== null
                          ? 'Map pin coordinates saved'
                          : 'Tap map to place pin coordinates'}
                      </p>
                    </div>
                  </div>

                  {/* Street Location & GPS Preview */}
                  {(draft.area || (draft.lat !== null && draft.lon !== null)) && (
                    <div className="rounded-xl bg-white border border-gray-200/90 px-3 py-2 text-xs text-gray-700 space-y-1">
                      {draft.area && (
                        <div className="flex items-start gap-2">
                          <MapPin className="w-3.5 h-3.5 text-[#941329] shrink-0 mt-0.5" />
                          <span className="font-medium break-words">{draft.area}</span>
                        </div>
                      )}
                      {draft.lat !== null && draft.lon !== null && (
                        <p className="text-[10px] font-mono tabular-nums font-semibold text-gray-500 pl-5">
                          GPS: {draft.lat.toFixed(5)}, {draft.lon.toFixed(5)}
                        </p>
                      )}
                    </div>
                  )}

                  {draft.description && (
                    <div className="rounded-xl bg-white border border-gray-200/90 px-3 py-2 text-xs text-gray-600 line-clamp-2">
                      &ldquo;{draft.description}&rdquo;
                    </div>
                  )}

                  {safePhoto && (
                    <div className="relative rounded-2xl overflow-hidden border border-gray-200/90 bg-gray-900/5">
                      <img
                        src={safePhoto}
                        alt="Community draft attachment"
                        className="w-full h-32 object-cover"
                      />
                      <div className="absolute top-2 left-2 px-2.5 py-1 bg-black/80 rounded-full text-[10px] font-semibold text-white flex items-center gap-1.5 border border-white/15">
                        <Camera className="w-3 h-3 text-rose-400" />
                        <span>Photo Attached</span>
                      </div>
                    </div>
                  )}

                  {/* Form-style Pill Action Buttons */}
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handleResumeCommunity(draft)}
                      className="flex-1 h-[46px] px-4 rounded-full bg-gray-950 hover:bg-black text-white font-semibold text-xs flex items-center justify-center gap-1.5 transition-all active:scale-[0.985] cursor-pointer"
                    >
                      <span>Resume on Map</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(draft.id)}
                      className="h-[46px] min-w-[46px] px-4 rounded-full bg-gray-100 hover:bg-red-50 border border-gray-200 hover:border-red-200 text-gray-600 hover:text-red-600 font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      aria-label="Delete draft"
                      title="Delete draft"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span className="sr-only sm:not-sr-only">Delete</span>
                    </button>
                  </div>
                </div>
              );
            })}

            <div className="pt-2">
              <button
                type="button"
                onClick={handleOpenCommunityMap}
                className="w-full h-[50px] rounded-full bg-gray-100 hover:bg-gray-200 border border-gray-200 text-gray-900 font-semibold text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.985] cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Pin on Community Map</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
