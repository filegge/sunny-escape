/**
 * Pure building blocks for the spot dataset (public/spots.json). The network part lives in scripts/discover.ts.
 * Raw OpenStreetMap elements in → compact, car-park-paired spots out.
 */
import { kindCode } from './parkingTiles';
import { haversineM, type LatLon } from './geo';
import { isPublicParking } from './parking';
import { spotId, type Fee, type Spot, type SpotType } from './spots';

export const BBOX = { south: 45.8, west: 5.9, north: 48.3, east: 10.6 };
export const MAX_PARK_M = 3000;
export const MAX_SPOT_ELE = 2200;
export const MERGE_M = 300;
export const INN_RADIUS_M = 300;
export const NEAR_PLACE_M = 8000;

export interface OsmElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

export interface RawSpot extends LatLon {
  type: SpotType;
  name: string; // '' for unnamed viewpoints
  ele: number | null;
}
export interface RawLot extends LatLon {
  name: string | null;
  fee: Fee;
  ele: number | null;
  capacity?: number | null;
  kind?: number; // index into KINDS (surface, multi-storey, …)
}
export interface Place extends LatLon {
  name: string;
}

export const position = (e: OsmElement): LatLon | null =>
  e.center ?? (typeof e.lat === 'number' && typeof e.lon === 'number' ? { lat: e.lat, lon: e.lon } : null);

/** OSM `ele`: "1305", "1305.5", "1305 m". Anything odd → null (the elevation API fills the gap). */
export function parseEle(s: string | undefined): number | null {
  if (!s) return null;
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*(?:m|meter|metres?)?\s*$/i.exec(s);
  if (!m) return null;
  const n = Number(m[1]);
  return n > -100 && n < 5000 ? n : null;
}

export interface Classified {
  spots: RawSpot[];
  /** restaurants/cafés: only become spots when they sit within INN_RADIUS_M of a peak or viewpoint */
  eateries: RawSpot[];
  lots: RawLot[];
  places: Place[];
}

export function classify(elements: OsmElement[]): Classified {
  const out: Classified = { spots: [], eateries: [], lots: [], places: [] };
  for (const e of elements) {
    const p = position(e);
    const t = e.tags;
    if (!p || !t) continue;
    const ele = parseEle(t.ele);
    const name = (t.name ?? '').trim();
    if (t.natural === 'peak' && name) out.spots.push({ ...p, type: 'peak', name, ele });
    else if (t.tourism === 'viewpoint') out.spots.push({ ...p, type: 'viewpoint', name, ele });
    else if (t.tourism === 'alpine_hut' && name) out.spots.push({ ...p, type: 'inn', name, ele });
    else if ((t.amenity === 'restaurant' || t.amenity === 'cafe') && name) out.eateries.push({ ...p, type: 'inn', name, ele });
    if ((t.place === 'town' || t.place === 'city') && name) out.spots.push({ ...p, type: 'town', name, ele });
    if (['town', 'city', 'village', 'hamlet', 'suburb'].includes(t.place ?? '') && name) out.places.push({ ...p, name });
    if (t.amenity === 'parking' && isPublicParking(t)) {
      const cap = Number.parseInt(t.capacity ?? '', 10);
      out.lots.push({ ...p, name: name || null, fee: t.fee === 'yes' ? 'paid' : t.fee === 'no' ? 'free' : 'unknown', ele, capacity: Number.isFinite(cap) && cap > 0 ? cap : null, kind: kindCode(t.parking) });
    }
  }
  return out;
}

/** Bucket index for "what is within r metres of here" without comparing everything with everything. */
export class GridIndex<T extends LatLon> {
  private cells = new Map<string, T[]>();
  constructor(private step = 0.05) {}
  private key(i: number, j: number) {
    return `${i}:${j}`;
  }
  add(item: T): void {
    const k = this.key(Math.floor(item.lat / this.step), Math.floor(item.lon / this.step));
    const a = this.cells.get(k);
    if (a) a.push(item);
    else this.cells.set(k, [item]);
  }
  near(p: LatLon, radiusM: number): { item: T; d: number }[] {
    const dLat = radiusM / 111_200;
    const dLon = radiusM / (111_200 * Math.cos((p.lat * Math.PI) / 180));
    const out: { item: T; d: number }[] = [];
    for (let i = Math.floor((p.lat - dLat) / this.step); i <= Math.floor((p.lat + dLat) / this.step); i++) {
      for (let j = Math.floor((p.lon - dLon) / this.step); j <= Math.floor((p.lon + dLon) / this.step); j++) {
        for (const item of this.cells.get(this.key(i, j)) ?? []) {
          const d = haversineM(p, item);
          if (d <= radiusM) out.push({ item, d });
        }
      }
    }
    return out;
  }
  nearest(p: LatLon, radiusM: number): { item: T; d: number } | null {
    let best: { item: T; d: number } | null = null;
    for (const c of this.near(p, radiusM)) if (!best || c.d < best.d) best = c;
    return best;
  }
}

const index = <T extends LatLon>(items: T[]): GridIndex<T> => {
  const g = new GridIndex<T>();
  items.forEach((i) => g.add(i));
  return g;
};

export function promoteInns(eateries: RawSpot[], anchors: RawSpot[]): RawSpot[] {
  const g = index(anchors.filter((a) => a.type === 'peak' || a.type === 'viewpoint'));
  return eateries.filter((e) => g.nearest(e, INN_RADIUS_M) !== null);
}

const PRIORITY: Record<SpotType, number> = { peak: 0, viewpoint: 1, inn: 2, town: 3 };

/**
 * One spot per 300 m. Peak beats viewpoint beats inn beats town; named beats unnamed.
 * A kept spot without a name adopts the name of what it swallowed (a viewpoint next to "Berggasthaus X").
 */
export function mergeNear(spots: RawSpot[], radiusM = MERGE_M): RawSpot[] {
  const sorted = [...spots].sort((a, b) => PRIORITY[a.type] - PRIORITY[b.type] || Number(!!b.name) - Number(!!a.name) || Number(b.ele !== null) - Number(a.ele !== null) || a.name.localeCompare(b.name));
  const kept = new GridIndex<RawSpot>();
  const out: RawSpot[] = [];
  for (const s of sorted) {
    const hit = kept.nearest(s, radiusM);
    if (hit) {
      if (!hit.item.name && s.name) hit.item.name = s.name;
      if (hit.item.ele === null && s.ele !== null) hit.item.ele = s.ele;
      continue;
    }
    const copy = { ...s };
    kept.add(copy);
    out.push(copy);
  }
  return out;
}

export interface Pending {
  spot: RawSpot;
  lot: RawLot;
  /** nearest village/town */
  near: string;
}

/** Keeps only spots with a public car park within MAX_PARK_M; adds the car park and the nearest place name. */
export function pairWithParking(spots: RawSpot[], lots: RawLot[], places: Place[], maxParkM = MAX_PARK_M): { pending: Pending[]; noParking: number } {
  const lotIdx = index(lots);
  const placeIdx = index(places);
  const pending: Pending[] = [];
  let noParking = 0;
  for (const spot of spots) {
    const hit = lotIdx.nearest(spot, maxParkM);
    if (!hit) {
      noParking++;
      continue;
    }
    const place = placeIdx.nearest(spot, NEAR_PLACE_M);
    pending.push({ spot, lot: hit.item, near: spot.type === 'town' ? '' : (place?.item.name ?? '') });
  }
  return { pending, noParking };
}

export const eleKey = (p: LatLon): string => `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`;

/** Points whose elevation OSM didn't give us. */
export function missingElevations(pending: Pending[]): LatLon[] {
  const seen = new Map<string, LatLon>();
  for (const p of pending) {
    if (p.spot.ele === null) seen.set(eleKey(p.spot), p.spot);
    if (p.lot.ele === null) seen.set(eleKey(p.lot), p.lot);
  }
  return [...seen.values()];
}

export function finalize(pending: Pending[], fetched: Map<string, number>): { spots: Spot[]; droppedNoEle: number; droppedTooHigh: number } {
  const byId = new Map<string, Spot>();
  let droppedNoEle = 0;
  let droppedTooHigh = 0;
  for (const { spot, lot, near } of pending) {
    const ele = spot.ele ?? fetched.get(eleKey(spot)) ?? null;
    const parkEle = lot.ele ?? fetched.get(eleKey(lot)) ?? null;
    if (ele === null || parkEle === null) {
      droppedNoEle++;
      continue;
    }
    if (ele > MAX_SPOT_ELE) {
      droppedTooHigh++;
      continue;
    }
    const name = spot.name || (near ? `Viewpoint above ${near}` : 'Viewpoint');
    const id = spotId(spot.lat, spot.lon);
    byId.set(id, {
      id,
      type: spot.type,
      name,
      near,
      lat: spot.lat,
      lon: spot.lon,
      ele,
      park: { name: lot.name, lat: lot.lat, lon: lot.lon, ele: parkEle, fee: lot.fee },
    });
  }
  return { spots: [...byId.values()].sort((a, b) => a.lat - b.lat || a.lon - b.lon), droppedNoEle, droppedTooHigh };
}

// ── Overpass query building ─────────────────────────────────────────────────────────────

export interface Tile {
  south: number;
  west: number;
  north: number;
  east: number;
}

export function tiles(b: Tile = BBOX, dLat = 0.5, dLon = 1): Tile[] {
  const out: Tile[] = [];
  for (let s = b.south; s < b.north - 1e-9; s += dLat) {
    for (let w = b.west; w < b.east - 1e-9; w += dLon) {
      out.push({ south: round(s), west: round(w), north: round(Math.min(s + dLat, b.north)), east: round(Math.min(w + dLon, b.east)) });
    }
  }
  return out;
}
const round = (n: number) => Math.round(n * 1e6) / 1e6;

export function splitTile(t: Tile): Tile[] {
  const midLat = round((t.south + t.north) / 2);
  const midLon = round((t.west + t.east) / 2);
  return [
    { south: t.south, west: t.west, north: midLat, east: midLon },
    { south: t.south, west: midLon, north: midLat, east: t.east },
    { south: midLat, west: t.west, north: t.north, east: midLon },
    { south: midLat, west: midLon, north: t.north, east: t.east },
  ];
}

const bb = (t: Tile) => `(${t.south},${t.west},${t.north},${t.east})`;

/** Peaks, viewpoints, huts, towns/cities, nearby place names, and eateries within 300 m of a peak or viewpoint. */
export function spotsQuery(t: Tile): string {
  return `[out:json][timeout:180];
(nwr["natural"="peak"]["name"]${bb(t)};nwr["tourism"="viewpoint"]${bb(t)};)->.anchors;
(
  .anchors;
  nwr["tourism"="alpine_hut"]["name"]${bb(t)};
  nwr["place"~"^(town|city|village|hamlet|suburb)$"]["name"]${bb(t)};
  nwr["amenity"~"^(restaurant|cafe)$"]["name"](around.anchors:${INN_RADIUS_M})${bb(t)};
);
out center tags qt;`;
}

export function parkingQuery(t: Tile): string {
  return `[out:json][timeout:180];
nwr["amenity"="parking"]["access"!~"^(private|no|customers|permit|delivery)$"]${bb(t)};
out center tags qt;`;
}
