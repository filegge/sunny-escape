import { CONFIG } from '../config';
import type { Destination } from '../data/destinations';

export interface Candidate {
  dest: Destination;
  sunHours: number | null;
  /** Door-to-door train minutes from the start, or null (e.g. custom start: no stored times). */
  trainMin: number | null;
  carMin: number | null;
}

export interface RankedItem {
  dest: Destination;
  sunHours: number;
  trainMin: number | null;
  carMin: number | null;
  travelMin: number;
  mode: 'train' | 'car';
  score: number;
}

export type Decision =
  | { state: 'stay-home'; homeSun: number }
  | { state: 'none'; homeSun: number }
  | { state: 'results'; homeSun: number; items: RankedItem[] };

interface Rules {
  homeSunnyHours: number;
  destSunnyHours: number;
  maxTravelMin: number;
  penaltyPerHour: number;
}

export const score = (sun: number, travelMin: number, penaltyPerHour: number): number => sun - (penaltyPerHour * travelMin) / 60;

const ok = (n: number | null): n is number => typeof n === 'number' && Number.isFinite(n);

export function decide(homeSun: number, candidates: Candidate[], rules: Rules = CONFIG): Decision {
  if (homeSun >= rules.homeSunnyHours) return { state: 'stay-home', homeSun };

  const items: RankedItem[] = [];
  for (const c of candidates) {
    if (c.sunHours === null || c.sunHours < rules.destSunnyHours) continue;
    const opts = [
      ok(c.trainMin) ? ({ mode: 'train', min: c.trainMin } as const) : null,
      ok(c.carMin) ? ({ mode: 'car', min: c.carMin } as const) : null,
    ].filter((o) => o !== null);
    if (!opts.length) continue;
    const best = opts.reduce((a, b) => (b.min < a.min ? b : a)); // tie keeps train (listed first)
    if (best.min > rules.maxTravelMin) continue;
    items.push({
      dest: c.dest,
      sunHours: c.sunHours,
      trainMin: c.trainMin,
      carMin: c.carMin,
      travelMin: best.min,
      mode: best.mode,
      score: score(c.sunHours, best.min, rules.penaltyPerHour),
    });
  }
  items.sort((a, b) => b.score - a.score || a.travelMin - b.travelMin || a.dest.name.localeCompare(b.dest.name));
  return items.length ? { state: 'results', homeSun, items } : { state: 'none', homeSun };
}
