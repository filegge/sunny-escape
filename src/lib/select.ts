import { haversineM, type LatLon } from './geo';
import { SPOT_TYPES, type Spot } from './spots';

export const CELL_KM = 20;
const LAT_STEP = CELL_KM / 111.2;
const LON_STEP = CELL_KM / (111.2 * Math.cos((47 * Math.PI) / 180));

export const cellKey = (p: LatLon): string => `${Math.floor(p.lat / LAT_STEP)}:${Math.floor(p.lon / LON_STEP)}`;

export function withinKm(spots: Spot[], from: LatLon, km: number): Spot[] {
  return spots.filter((s) => haversineM(from, s) <= km * 1000);
}

/** Mountain roads to high car parks are closed Nov–Apr. `date` is YYYY-MM-DD. */
export function winterBlocked(s: Spot, date: string, maxParkEle = 1800): boolean {
  const month = Number(date.slice(5, 7));
  return (month >= 11 || month <= 4) && s.park.ele > maxParkEle;
}

export interface Cell {
  key: string;
  spots: Spot[];
  /** highest spot: the cheap stand-in for "is it sunny up here?" */
  rep: Spot;
}

export function groupCells(spots: Spot[]): Cell[] {
  const m = new Map<string, Spot[]>();
  for (const s of spots) {
    const k = cellKey(s);
    const a = m.get(k);
    if (a) a.push(s);
    else m.set(k, [s]);
  }
  return [...m].map(([key, list]) => ({ key, spots: list, rep: list.reduce((a, b) => (b.ele > a.ele ? b : a)) }));
}

/**
 * Stage 2: up to `total` spots from the cells that looked sunny, spread over the four types
 * (round-robin, highest first) and over the cells (equal share each, at most `maxPerCell`).
 */
export function fineSelection(cells: Cell[], total = 250, maxPerCell = 40): Spot[] {
  if (!cells.length) return [];
  const perCell = Math.min(maxPerCell, Math.max(4, Math.ceil(total / cells.length)));
  const out: Spot[] = [];
  for (const c of cells) {
    const byType = SPOT_TYPES.map((t) => c.spots.filter((s) => s.type === t).sort((a, b) => b.ele - a.ele));
    const picked: Spot[] = [];
    for (let i = 0; picked.length < perCell && byType.some((l) => i < l.length); i++) {
      for (const l of byType) if (l[i] && picked.length < perCell) picked.push(l[i] as Spot);
    }
    out.push(...picked);
  }
  return out.slice(0, total);
}

export interface WithSun {
  spot: Spot;
  sun: number;
}

/** Sunny enough, sunniest first, at most `perCell` per cell, at most `top` overall. */
export function pickSunny(list: WithSun[], minSun: number, perCell = 3, top = 60): WithSun[] {
  const count = new Map<string, number>();
  const out: WithSun[] = [];
  for (const x of [...list].filter((x) => x.sun >= minSun).sort((a, b) => b.sun - a.sun || b.spot.ele - a.spot.ele)) {
    const k = cellKey(x.spot);
    const n = count.get(k) ?? 0;
    if (n >= perCell) continue;
    count.set(k, n + 1);
    out.push(x);
    if (out.length >= top) break;
  }
  return out;
}

/** Keeps the best-ranked entry of every group of results closer than `km` to each other. Input must be best-first. */
export function dedupeByDistance<T extends { spot: Spot }>(items: T[], km = 5): T[] {
  const out: T[] = [];
  for (const it of items) if (!out.some((k) => haversineM(k.spot, it.spot) < km * 1000)) out.push(it);
  return out;
}
