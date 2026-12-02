import React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Car,
  Loader2,
  MapPin,
  Siren,
  Trash2,
  X,
} from 'lucide-react';
import { MapHazardPin } from './LiveRouteMap.js';
import { isSafeMediaUrl } from '../utils/safeUrl.js';

export function getHazardTilePreview(lat: number, lon: number, zoom = 16) {
  const n = Math.pow(2, zoom);
  const xExact = ((lon + 180) / 360) * n;
  const latRad = (lat * Math.PI) / 180;
  const yExact =
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  const x = Math.floor(xExact);
  const y = Math.floor(yExact);
  const fx = xExact - x;
  const fy = yExact - y;
  const baseX = fx < 0.5 ? x - 1 : x;
  const baseY = fy < 0.5 ? y - 1 : y;
  const u = xExact - baseX; // Always in [0.5, 1.5)
  const v = yExact - baseY; // Always in [0.5, 1.5)

  // Each tile is 150% of the thumbnail box (2x2 grid = 300%), putting exact (lat, lon) at (50%, 50%)
  const gridLeftPct = 50 - u * 150;
  const gridTopPct = 50 - v * 150;

  const tileUrls = [
    `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${zoom}/${baseY}/${baseX}`,
    `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${zoom}/${baseY}/${baseX + 1}`,
    `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${zoom}/${baseY + 1}/${baseX}`,
    `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${zoom}/${baseY + 1}/${baseX + 1}`,
  ];

  return {
    tileUrl: `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${zoom}/${y}/${x}`,
    tileUrls,
    gridLeftPct,
    gridTopPct,
  };
}

function getCommunityRelativeTime(isoString: string) {
  const diff = Date.now() - new Date(isoString).getTime();
  const mins = Math.max(1, Math.floor(diff / 60000));
  if (mins < 2) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export interface CommunityHazardCardProps {
  hazard: MapHazardPin;
  onOpenOnMap: (hazard: MapHazardPin) => void;
  confirmDeleteHazardId: string | null;
  deletingHazardId: string | null;
  communityDeleteError: string | null;
  onToggleConfirmDelete: (hazardId: string) => void;
  onCancelDelete: () => void;
  onConfirmDelete: (e: React.MouseEvent, hazardId: string) => void;
  onExpandPhoto: (photo: { url: string; title: string }) => void;
}

export function CommunityHazardCard({
  hazard,
  onOpenOnMap,
  confirmDeleteHazardId,
  deletingHazardId,
  communityDeleteError,
  onToggleConfirmDelete,
  onCancelDelete,
  onConfirmDelete,
  onExpandPhoto,
}: CommunityHazardCardProps) {
  const preview = getHazardTilePreview(hazard.lat, hazard.lon, 16);
  const kindMeta =
    hazard.kind === 'accident'
      ? {
          label: 'Accident',
          icon: <Siren className="w-3 h-3 text-[#941329]" />,
          pinIcon: <Siren className="w-3.5 h-3.5 text-[#F87171] rotate-45" />,
        }
      : hazard.kind === 'pothole'
        ? {
            label: 'Pothole',
            icon: <AlertTriangle className="w-3 h-3 text-amber-600" />,
            pinIcon: <AlertTriangle className="w-3.5 h-3.5 text-[#FBBF24] rotate-45" />,
          }
        : hazard.kind === 'alert'
          ? {
              label: 'Other',
              icon: <AlertCircle className="w-3 h-3 text-purple-600" />,
              pinIcon: <AlertCircle className="w-3.5 h-3.5 text-[#C084FC] rotate-45" />,
            }
          : {
              label: 'Traffic',
              icon: <Car className="w-3 h-3 text-blue-600" />,
              pinIcon: <Car className="w-3.5 h-3.5 text-[#60A5FA] rotate-45" />,
            };

  return (
    <div className="w-full bg-white rounded-2xl p-3.5 shadow-md border border-gray-200/80 text-gray-950 transition-all">
      {/* Top Incident Summary + Map Preview (click to inspect on full map) */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => onOpenOnMap(hazard)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onOpenOnMap(hazard);
          }
        }}
        className="flex items-stretch gap-3 cursor-pointer group"
      >
        {/* Left Metadata & Copy Column */}
        <div className="flex-1 min-w-0 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-gray-500 min-w-0 flex-wrap">
                <span className="font-semibold text-gray-700">{hazard.province}</span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 text-gray-700">
                  {kindMeta.icon}
                  <span>{kindMeta.label}</span>
                </span>
                <span aria-hidden="true">·</span>
                <span>{getCommunityRelativeTime(hazard.createdAt)}</span>
              </div>
              {hazard.canDelete && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleConfirmDelete(hazard.id);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold text-rose-700 hover:bg-rose-50 border border-rose-200/80 transition-colors cursor-pointer shrink-0"
                  title="Delete your report"
                  aria-label={`Delete report ${hazard.title}`}
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Delete</span>
                </button>
              )}
            </div>

            <h3 className="text-[14px] font-bold font-display text-gray-950 leading-snug mt-1 line-clamp-2 group-hover:text-[#941329] transition-colors">
              {hazard.title}
            </h3>

            <p className="text-[11px] font-medium text-gray-600 mt-1 flex items-start gap-1 leading-snug">
              <MapPin className="w-3 h-3 text-[#941329] shrink-0 mt-0.5" />
              <span className="break-words">{hazard.area}</span>
            </p>
            <p className="text-[10px] font-mono tabular-nums text-gray-400 mt-0.5 pl-4">
              {hazard.lat.toFixed(5)}, {hazard.lon.toFixed(5)}
            </p>

            {hazard.description && hazard.description !== `Reported near ${hazard.area}` && (
              <p className="text-[11px] text-gray-500 line-clamp-2 mt-0.5 leading-snug">
                {hazard.description}
              </p>
            )}
          </div>
        </div>

        {/* Right Square Map Tile Thumbnail */}
        <div className="w-[84px] h-[84px] sm:w-[92px] sm:h-[92px] rounded-xl overflow-hidden shrink-0 relative bg-[#E8EEF0] border border-gray-200 self-center">
          <div
            className="absolute grid grid-cols-2 grid-rows-2 pointer-events-none select-none"
            style={{
              width: '300%',
              height: '300%',
              left: `${preview.gridLeftPct}%`,
              top: `${preview.gridTopPct}%`,
            }}
          >
            {preview.tileUrls.map((url, idx) => (
              <img
                key={idx}
                src={url}
                alt={idx === 0 ? `${hazard.area} map location` : ''}
                loading="lazy"
                className="w-full h-full object-cover block"
              />
            ))}
          </div>
          <div className="absolute inset-0 bg-gradient-to-t from-black/25 via-transparent to-transparent pointer-events-none" />
          <div
            className="absolute left-1/2 top-1/2 pointer-events-none"
            style={{ transform: 'translate(-50%, calc(-100% - 4px))' }}
          >
            <div className="w-7 h-7 rounded-full rounded-bl-[3px] -rotate-45 bg-[#1C241E] border-2 border-white shadow-md flex items-center justify-center">
              {kindMeta.pinIcon}
            </div>
          </div>
        </div>
      </div>

      {/* Reporter-Only Delete Confirmation Bar */}
      {hazard.canDelete && confirmDeleteHazardId === hazard.id && (
        <div
          className="mt-2.5 p-2.5 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-between gap-2"
          onClick={(e) => e.stopPropagation()}
        >
          <span className="text-[11px] font-bold text-rose-900">
            Delete your report permanently?
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onCancelDelete();
              }}
              disabled={deletingHazardId === hazard.id}
              className="px-2.5 py-1 rounded-lg bg-white hover:bg-gray-100 border border-gray-200 text-gray-700 text-[11px] font-bold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={(e) => onConfirmDelete(e, hazard.id)}
              disabled={deletingHazardId === hazard.id}
              className="px-2.5 py-1 rounded-lg bg-[#941329] hover:bg-[#7A0F21] disabled:opacity-60 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              {deletingHazardId === hazard.id ? (
                <>
                  <Loader2 className="w-3 h-3 animate-spin" />
                  <span>Deleting...</span>
                </>
              ) : (
                <span>Confirm</span>
              )}
            </button>
          </div>
        </div>
      )}

      {hazard.canDelete && confirmDeleteHazardId === hazard.id && communityDeleteError && (
        <p className="mt-1.5 text-[11px] font-semibold text-[#941329]">{communityDeleteError}</p>
      )}

      {/* Shared Community Photo */}
      {hazard.imageUrl && isSafeMediaUrl(hazard.imageUrl) && (
        <button
          type="button"
          onClick={() =>
            onExpandPhoto({
              url: hazard.imageUrl!,
              title: hazard.title,
            })
          }
          className="mt-2.5 block w-full rounded-2xl overflow-hidden border border-gray-200/80 bg-gray-100 cursor-pointer group/photo"
        >
          <img
            src={hazard.imageUrl}
            alt={hazard.title}
            loading="lazy"
            className="w-full h-44 object-cover group-hover/photo:scale-[1.02] transition-transform duration-300"
          />
        </button>
      )}
    </div>
  );
}

export function CommunityPhotoLightbox({
  photo,
  onClose,
}: {
  photo: { url: string; title: string } | null;
  onClose: () => void;
}) {
  if (!photo || !isSafeMediaUrl(photo.url)) return null;

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/90 flex items-center justify-center p-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Close photo preview"
        className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center border border-white/20 cursor-pointer transition-colors"
      >
        <X className="w-5 h-5" />
      </button>
      <div
        className="max-w-lg w-full flex flex-col items-center gap-3"
        onClick={(e) => e.stopPropagation()}
      >
        <img
          src={photo.url}
          alt={photo.title}
          className="w-full max-h-[78vh] object-contain rounded-2xl shadow-2xl"
        />
        <p className="text-xs font-bold text-white/90 text-center px-3">{photo.title}</p>
      </div>
    </div>
  );
}
