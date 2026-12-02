import type { MapHazardPin } from '../components/LiveRouteMap.js';
import type { HazardVoteSelection } from './hazardVotes.js';

let demoAddedHazards: MapHazardPin[] = [];
const demoDeletedHazardIds = new Set<string>();
const demoHazardOverrides = new Map<string, MapHazardPin>();
const demoHazardVotes = new Map<string, HazardVoteSelection>();

export function clearDemoSessionOverlay(): void {
  demoAddedHazards = [];
  demoDeletedHazardIds.clear();
  demoHazardOverrides.clear();
  demoHazardVotes.clear();
}

export function addDemoSessionHazard(hazard: MapHazardPin): void {
  demoDeletedHazardIds.delete(hazard.id);
  demoAddedHazards = [hazard, ...demoAddedHazards.filter((h) => h.id !== hazard.id)];
  demoHazardOverrides.set(hazard.id, hazard);
}

export function removeDemoSessionHazard(hazardId: string): void {
  demoDeletedHazardIds.add(hazardId);
  demoAddedHazards = demoAddedHazards.filter((h) => h.id !== hazardId);
  demoHazardOverrides.delete(hazardId);
  demoHazardVotes.delete(hazardId);
}

export function recordDemoSessionHazardVote(
  hazardId: string,
  userVote: HazardVoteSelection,
  updatedHazard: MapHazardPin
): void {
  demoHazardVotes.set(hazardId, userVote);
  demoHazardOverrides.set(hazardId, updatedHazard);
  if (demoAddedHazards.some((h) => h.id === hazardId)) {
    demoAddedHazards = demoAddedHazards.map((h) => (h.id === hazardId ? updatedHazard : h));
  }
}

export function getDemoSessionHazardVote(hazardId: string): HazardVoteSelection | undefined {
  return demoHazardVotes.get(hazardId);
}

export function getDemoSessionHazardSnapshot(hazardId: string): MapHazardPin | undefined {
  return demoHazardOverrides.get(hazardId) || demoAddedHazards.find((h) => h.id === hazardId);
}

export function applyDemoOverlayToHazards(
  dbHazards: MapHazardPin[],
  dbUserVotes: Record<string, HazardVoteSelection> = {}
): {
  hazards: MapHazardPin[];
  userVotes: Record<string, HazardVoteSelection>;
} {
  const mergedMap = new Map<string, MapHazardPin>();

  for (const h of demoAddedHazards) {
    if (!demoDeletedHazardIds.has(h.id)) {
      mergedMap.set(h.id, demoHazardOverrides.get(h.id) || h);
    }
  }

  for (const h of dbHazards) {
    if (demoDeletedHazardIds.has(h.id)) continue;
    if (!mergedMap.has(h.id)) {
      mergedMap.set(h.id, demoHazardOverrides.get(h.id) || h);
    }
  }

  const mergedVotes: Record<string, HazardVoteSelection> = { ...dbUserVotes };
  for (const [id, vote] of demoHazardVotes.entries()) {
    if (!demoDeletedHazardIds.has(id)) {
      mergedVotes[id] = vote;
    }
  }

  return {
    hazards: Array.from(mergedMap.values()),
    userVotes: mergedVotes,
  };
}
