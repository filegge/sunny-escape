import { CONFIG } from '../config';
import { getJson } from './http';
import { haversineM, type LatLon } from './geo';

export interface ParkingLot {
  name: string | null;
  capacity: number | null;
  fee: 'yes' | 'no' | 'unknown';
  type: string;
  distanceM: number;
  lat: number;
  lon: number;
}

export function overpassQuery(c: LatLon, radiusM: number = CONFIG.parkingRadiusM): string {
  return `[out:json][timeout:15];nwr["amenity"="parking"](around:${radiusM},${c.lat.toFixed(5)},${c.lon.toFixed(5)});out center tags 60;`;
}

export function overpassUrl(c: LatLon): string {
  return `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(overpassQuery(c))}`;
}

const TYPE_LABEL: Record<string, string> = {
  surface: 'Surface lot',
  'multi-storey': 'Multi-storey',
  underground: 'Underground',
  street_side: 'Street-side',
  lane: 'Street-side',
  rooftop: 'Rooftop',
};
const EXCLUDED_ACCESS = new Set(['private', 'no', 'customers', 'permit', 'delivery']);

/** Public, car-relevant parking: not private, customers-only, permit-only or delivery. Shared with the dataset builder. */
export const isPublicParking = (tags: Record<string, string> | undefined): boolean => !EXCLUDED_ACCESS.has(tags?.access ?? '');

interface OsmElement {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

/** Public, car-relevant parking only, nearest first. */
export function parseParking(json: unknown, center: LatLon, max: number = CONFIG.maxParking): ParkingLot[] {
  const els = (json as { elements?: OsmElement[] }).elements;
  if (!Array.isArray(els)) throw new Error('Unexpected Overpass response');
  const lots: ParkingLot[] = [];
  for (const e of els) {
    const tags = e.tags ?? {};
    if (!isPublicParking(tags)) continue;
    const pos = e.center ?? (typeof e.lat === 'number' && typeof e.lon === 'number' ? { lat: e.lat, lon: e.lon } : null);
    if (!pos) continue;
    const cap = Number.parseInt(tags.capacity ?? '', 10);
    lots.push({
      name: tags.name ?? null,
      capacity: Number.isFinite(cap) && cap > 0 ? cap : null,
      fee: tags.fee === 'yes' ? 'yes' : tags.fee === 'no' ? 'no' : 'unknown',
      type: TYPE_LABEL[tags.parking ?? ''] ?? 'Car park',
      distanceM: Math.round(haversineM(center, pos)),
      lat: pos.lat,
      lon: pos.lon,
    });
  }
  return lots.sort((a, b) => a.distanceM - b.distanceM).slice(0, max);
}

export async function fetchParking(center: LatLon): Promise<ParkingLot[]> {
  const key = `park:${center.lat.toFixed(4)},${center.lon.toFixed(4)}`;
  try {
    const hit = sessionStorage.getItem(key);
    if (hit) return JSON.parse(hit) as ParkingLot[];
  } catch {
    /* storage unavailable */
  }
  const lots = parseParking(await getJson(overpassUrl(center)), center);
  try {
    sessionStorage.setItem(key, JSON.stringify(lots));
  } catch {
    /* ignore */
  }
  return lots;
}
