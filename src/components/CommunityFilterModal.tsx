import React from 'react';
import { createPortal } from 'react-dom';
import {
  SlidersHorizontal,
  X,
  LocateFixed,
  Navigation,
  Loader2,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { SA_PROVINCES } from '../constants/provinces.js';
import type { MapHazardPin } from './LiveRouteMap.js';
import {
  getProvinceCityOptions,
  matchesCommunityCity,
  matchesCommunityProvince,
} from '../utils/communityFilterHelpers.js';

export interface LocationDetectStatus {
  type: 'success' | 'error';
  text: string;
}

interface CommunityFilterModalProps {
  open: boolean;
  onClose: () => void;
  hazards: MapHazardPin[];
  draftProvince: string;
  draftCity: string;
  draftCustomCity: string;
  onProvinceChange: (province: string) => void;
  onCityChange: (city: string) => void;
  onCustomCityChange: (customCity: string) => void;
  isDetectingLocation: boolean;
  autoAdjustLocation: boolean;
  locationDetectStatus: LocationDetectStatus | null;
  onDetectLocation: () => void;
  onToggleAutoAdjust: () => void;
  onApply: (e: React.FormEvent) => void;
  onReset: () => void;
}

export function CommunityFilterModal({
  open,
  onClose,
  hazards,
  draftProvince,
  draftCity,
  draftCustomCity,
  onProvinceChange,
  onCityChange,
  onCustomCityChange,
  isDetectingLocation,
  autoAdjustLocation,
  locationDetectStatus,
  onDetectLocation,
  onToggleAutoAdjust,
  onApply,
  onReset,
}: CommunityFilterModalProps) {
  if (!open) return null;

  const modalContent = (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/55 backdrop-blur-sm animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[420px] bg-white border border-gray-200/90 text-gray-950 rounded-t-[30px] sm:rounded-[30px] p-6 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-gray-100 border border-gray-200 text-gray-900 flex items-center justify-center shrink-0">
              <SlidersHorizontal className="w-4.5 h-4.5 stroke-[2.2]" />
            </div>
            <div>
              <h3 className="font-bold text-lg text-gray-950 font-display leading-tight">
                Filter Community Hub
              </h3>
              <p className="text-xs text-gray-500">
                Choose province and city for road alerts
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-gray-500 hover:text-gray-950 rounded-full hover:bg-gray-100 transition-colors cursor-pointer"
            aria-label="Close filter modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={onApply} className="space-y-3.5">
          {/* Device Location Controls (Side by Side) */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onDetectLocation}
              disabled={isDetectingLocation}
              className="p-3.5 rounded-2xl bg-gray-100 hover:bg-gray-200/80 border border-gray-200/80 text-gray-950 text-left flex flex-col justify-between gap-2 transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-wait min-h-[88px]"
            >
              <div className="flex items-center justify-between gap-1.5">
                <div className="w-7 h-7 rounded-xl bg-white border border-gray-200 flex items-center justify-center shrink-0">
                  {isDetectingLocation ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600" />
                  ) : (
                    <LocateFixed className="w-3.5 h-3.5 text-emerald-600" />
                  )}
                </div>
                <span className="px-2 py-0.5 rounded-full bg-white text-gray-600 border border-gray-200 text-[9px] font-semibold uppercase tracking-wider">
                  Once
                </span>
              </div>
              <div>
                <div className="text-xs font-semibold leading-tight text-gray-950">
                  {isDetectingLocation ? 'Detecting...' : 'Use Location'}
                </div>
                <div className="text-[10px] text-gray-500 leading-snug mt-0.5">
                  Filter from GPS now
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={onToggleAutoAdjust}
              disabled={isDetectingLocation}
              aria-pressed={autoAdjustLocation}
              className={`p-3.5 rounded-2xl border text-left flex flex-col justify-between gap-2 transition-all cursor-pointer disabled:opacity-60 min-h-[88px] ${
                autoAdjustLocation
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                  : 'bg-gray-100 hover:bg-gray-200/80 text-gray-950 border-gray-200/80'
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <div
                  className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 ${
                    autoAdjustLocation
                      ? 'bg-emerald-600 text-white'
                      : 'bg-white border border-gray-200 text-gray-700'
                  }`}
                >
                  <Navigation className="w-3.5 h-3.5" />
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[9px] font-semibold uppercase tracking-wider ${
                    autoAdjustLocation
                      ? 'bg-emerald-600 text-white'
                      : 'bg-white text-gray-600 border border-gray-200'
                  }`}
                >
                  {autoAdjustLocation ? 'On' : 'Always'}
                </span>
              </div>
              <div>
                <div className="text-xs font-semibold leading-tight text-gray-950">
                  {autoAdjustLocation ? 'Auto-Adjust On' : 'Auto-Adjust'}
                </div>
                <div
                  className={`text-[10px] leading-snug mt-0.5 ${
                    autoAdjustLocation ? 'text-emerald-700' : 'text-gray-500'
                  }`}
                >
                  {autoAdjustLocation ? 'Updates as you move' : 'Allow location always'}
                </div>
              </div>
            </button>
          </div>

          {locationDetectStatus && (
            <div
              className={`p-3 rounded-2xl text-xs flex items-start gap-2 border ${
                locationDetectStatus.type === 'success'
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border-amber-200'
              }`}
            >
              {locationDetectStatus.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
              )}
              <span className="leading-snug">{locationDetectStatus.text}</span>
            </div>
          )}

          <div>
            <label className="block text-[11px] font-semibold text-gray-600 mb-1.5">
              Province
            </label>
            <select
              value={draftProvince}
              onChange={(e) => onProvinceChange(e.target.value)}
              className="w-full px-4 py-3 bg-gray-100 border border-gray-200/90 rounded-2xl text-sm text-gray-950 focus:bg-white focus:outline-none focus:ring-2 focus:ring-gray-950/15"
            >
              <option value="ALL" className="bg-white text-gray-950">All Provinces (Nationwide)</option>
              {SA_PROVINCES.map((prov) => (
                <option key={prov.code} value={prov.code} className="bg-white text-gray-950">
                  {prov.name} ({prov.code})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-gray-600 mb-1.5">
              City / Town
            </label>
            <select
              disabled={draftProvince === 'ALL'}
              value={draftCity}
              onChange={(e) => onCityChange(e.target.value)}
              className="w-full px-4 py-3 bg-gray-100 disabled:opacity-50 rounded-2xl border border-gray-200/90 text-sm text-gray-950 focus:bg-white focus:outline-none focus:ring-2 focus:ring-gray-950/15"
            >
              <option value="ALL" className="bg-white text-gray-950">
                {draftProvince === 'ALL' ? 'Select a province first' : 'All cities in province'}
              </option>
              {getProvinceCityOptions(draftProvince, hazards).map((city) => (
                <option key={city} value={city} className="bg-white text-gray-950">
                  {city}
                </option>
              ))}
              {draftProvince !== 'ALL' && (
                <option value="__other__" className="bg-white text-gray-950">
                  Other city / town...
                </option>
              )}
            </select>
          </div>

          {draftProvince !== 'ALL' && draftCity === '__other__' && (
            <input
              type="text"
              value={draftCustomCity}
              onChange={(e) => onCustomCityChange(e.target.value)}
              placeholder="Enter city or suburb name..."
              className="w-full px-4 py-3 bg-gray-100 border border-gray-200/90 rounded-2xl text-sm text-gray-950 placeholder:text-gray-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-gray-950/15"
            />
          )}

          <div className="p-3 rounded-2xl bg-gray-100 border border-gray-200/80 text-xs text-gray-600 flex items-center justify-between">
            <span>Matching alerts</span>
            <strong className="text-gray-950 tabular-nums font-semibold">
              {
                hazards.filter((h) => {
                  const resolvedDraftCity =
                    draftProvince === 'ALL'
                      ? 'ALL'
                      : draftCity === '__other__'
                        ? draftCustomCity.trim() || 'ALL'
                        : draftCity || 'ALL';
                  return (
                    matchesCommunityProvince(h.province, draftProvince) &&
                    matchesCommunityCity(h, resolvedDraftCity)
                  );
                }).length
              }
            </strong>
          </div>

          <div className="pt-1 flex gap-2.5">
            <button
              type="button"
              onClick={onReset}
              className="flex-1 h-[50px] rounded-full bg-gray-100 hover:bg-gray-200 border border-gray-200 text-gray-900 text-sm font-semibold transition-all active:scale-[0.985] cursor-pointer"
            >
              Reset All
            </button>
            <button
              type="submit"
              className="flex-1 h-[50px] rounded-full bg-gray-950 hover:bg-black text-white text-sm font-semibold transition-all active:scale-[0.985] cursor-pointer"
            >
              Apply Filter
            </button>
          </div>
        </form>
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
}
