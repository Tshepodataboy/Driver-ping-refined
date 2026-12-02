import { ReportCategory } from '../types/index.js';

/**
 * Saved report drafts.
 *
 * Every report attempt is kept here until it is either sent or deleted, so an
 * abandoned report never blocks a new one: pressing Report always starts from
 * a blank step 1 and the previous attempt waits in the drafts list.
 */
export interface ReportDraft {
  id: string;
  draftType?: 'vehicle';
  step: 1 | 2 | 3;
  provinceCode: string;
  plateNumber: string;
  plate: string;
  category: ReportCategory;
  issueCode: string;
  customOtherText: string;
  customNote: string;
  incidentArea: string;
  photo: string | null;
  updatedAt: number;
}

export interface CommunityDraft {
  id: string;
  draftType: 'community';
  kind: 'pothole' | 'accident' | 'alert';
  otherType: string;
  title: string;
  description: string;
  area: string;
  province: string;
  lat: number | null;
  lon: number | null;
  imageUrl: string | null;
  updatedAt: number;
}

export type AnyDraft = ReportDraft | CommunityDraft;

export function isCommunityDraft(draft: AnyDraft): draft is CommunityDraft {
  return draft.draftType === 'community';
}

const STORAGE_KEY = 'driver_ping_report_drafts_v1';
const MAX_DRAFTS = 20;

export const createDraftId = () =>
  `draft_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

function isValidDraft(value: unknown): value is AnyDraft {
  if (!value || typeof value !== 'object') return false;
  const draft = value as Partial<AnyDraft>;
  return typeof draft.id === 'string' && typeof draft.updatedAt === 'number';
}

function notifyDraftsChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('driver-ping-drafts-changed'));
  }
}

function persist(drafts: AnyDraft[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(drafts));
    notifyDraftsChanged();
  } catch {
    // Photo data urls can blow the storage quota: keep the drafts, drop the photos.
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(
          drafts.map((draft) =>
            isCommunityDraft(draft)
              ? { ...draft, imageUrl: null }
              : { ...draft, photo: null }
          )
        )
      );
      notifyDraftsChanged();
    } catch {
      // Storage unavailable: drafts simply stay in memory for this session.
    }
  }
}

export function loadDrafts(): AnyDraft[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(isValidDraft)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export function upsertDraft(draft: AnyDraft): void {
  const others = loadDrafts().filter((item) => item.id !== draft.id);
  persist([draft, ...others].slice(0, MAX_DRAFTS));
}

export function deleteDraft(id: string): void {
  persist(loadDrafts().filter((draft) => draft.id !== id));
}

export function draftHasProgress(draft: AnyDraft): boolean {
  if (isCommunityDraft(draft)) {
    return Boolean(
      draft.otherType.trim() ||
        draft.title.trim() ||
        draft.description.trim() ||
        draft.area.trim() ||
        draft.imageUrl ||
        (draft.lat !== null && draft.lon !== null)
    );
  }
  return Boolean(
    draft.plateNumber.trim() ||
      draft.plate.trim() ||
      draft.issueCode.trim() ||
      draft.customNote.trim() ||
      draft.incidentArea.trim() ||
      draft.customOtherText.trim() ||
      draft.photo
  );
}

// Draft queued from the drafts list; the report screen picks it up when it opens.
let pendingResumeDraft: ReportDraft | null = null;

export function queueDraftResume(draft: ReportDraft): void {
  pendingResumeDraft = draft;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('driver-ping-resume-draft'));
  }
}

export function takePendingResumeDraft(): ReportDraft | null {
  const draft = pendingResumeDraft;
  pendingResumeDraft = null;
  return draft;
}

// Community draft queued from the drafts list; HomeScreen opens LiveRouteMap with it.
let pendingCommunityDraft: CommunityDraft | null = null;

export function queueCommunityDraftResume(draft: CommunityDraft): void {
  pendingCommunityDraft = draft;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('driver-ping-resume-community-draft'));
  }
}

export function takePendingCommunityDraft(): CommunityDraft | null {
  const draft = pendingCommunityDraft;
  pendingCommunityDraft = null;
  return draft;
}
