import { haversineM } from './geo';

export type SpotType = 'peak' | 'viewpoint' | 'inn' | 'town';
/** index = code stored in spots.json */
export const SPOT_TYPES: SpotType[] = ['peak', 'viewpoint', 'inn', 'town'];
export const TYPE_LABEL: Record<SpotType, string> = { peak: 'Peak', viewpoint: 'Viewpoint', inn: 'Mountain inn', town: 'Town' };

export type Fee = 'free' | 'paid' | 'unknown';
const FEE_CODES: Fee[] = ['unknown', 'free', 'paid'];

export interface Park {
  name: string | null;
  lat: number;
  lon: number;
  ele: number;
  fee: Fee;
}

export interface Spot {
  /** stable across dataset refreshes: derived from the coordinates */
  id: string;
  type: SpotType;
  name: string;
  /** nearest village/town, may be '' */
  near: string;
  lat: number;
  lon: number;
  ele: number;
  park: Park;
}

/** [type, name, lat, lon, ele, near, parkName, parkLat, parkLon, parkEle, fee] */
export type Row = [number, string, number, number, number, string, string, number, number, number, number];

export interface SpotFile {
  v: 1;
  generated: string;
  spots: Row[];
}

export const spotId = (lat: number, lon: number): string => `s${Math.round(lat * 1e4)}_${Math.round(lon * 1e4)}`;

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

export function decodeRow(r: unknown): Spot | null {
  if (!Array.isArray(r) || r.length !== 11) return null;
  const [t, name, lat, lon, ele, near, pName, pLat, pLon, pEle, fee] = r as unknown[];
  if (!isNum(t) || !isNum(lat) || !isNum(lon) || !isNum(ele) || !isNum(pLat) || !isNum(pLon) || !isNum(pEle) || !isNum(fee)) return null;
  if (typeof name !== 'string' || !name || typeof near !== 'string' || typeof pName !== 'string') return null;
  const type = SPOT_TYPES[t];
  if (!type) return null;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180 || Math.abs(pLat) > 90 || Math.abs(pLon) > 180) return null;
  return {
    id: spotId(lat, lon),
    type,
    name,
    near,
    lat,
    lon,
    ele,
    park: { name: pName || null, lat: pLat, lon: pLon, ele: pEle, fee: FEE_CODES[fee] ?? 'unknown' },
  };
}

export function encodeSpot(s: Spot): Row {
  return [SPOT_TYPES.indexOf(s.type), s.name, s.lat, s.lon, Math.round(s.ele), s.near, s.park.name ?? '', s.park.lat, s.park.lon, Math.round(s.park.ele), FEE_CODES.indexOf(s.park.fee)];
}

/** Skips malformed rows instead of failing the whole dataset. */
export function decodeSpots(json: unknown): Spot[] {
  const rows = (json as Partial<SpotFile> | null)?.spots;
  if (!Array.isArray(rows)) throw new Error('Unexpected spots file');
  const out: Spot[] = [];
  for (const r of rows) {
    const s = decodeRow(r);
    if (s) out.push(s);
  }
  return out;
}

let cache: Promise<Spot[]> | null = null;
/** Loads the bundled dataset once per page. */
export function loadSpots(url = `${import.meta.env.BASE_URL}spots.json`): Promise<Spot[]> {
  cache ??= fetch(url, { signal: AbortSignal.timeout(20000) })
    .then((r) => {
      if (!r.ok) throw new Error(`spots.json HTTP ${r.status}`);
      return r.json();
    })
    .then(decodeSpots)
    .catch((e) => {
      cache = null; // allow a retry
      throw e;
    });
  return cache;
}

/** Straight-line distance spot ↔ its car park, climb from car park to spot, and a rough walking time. */
export function approach(s: Spot): { distM: number; climbM: number; walkMin: number } {
  const distM = Math.round(haversineM(s, s.park));
  const climbM = Math.round(s.ele - s.park.ele);
  return { distM, climbM, walkMin: walkMinutes(distM, climbM) };
}

/** 15 min per km flat (straight line, so optimistic) plus 1 min per 10 m climbed. */
export function walkMinutes(distM: number, climbM: number): number {
  return Math.round((distM / 1000) * 15 + Math.max(0, climbM) / 10);
}
