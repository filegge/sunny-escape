/**
 * Car parks as small static files, one per 0.1° cell (about 11 × 8 km), written by the monthly build
 * (`npm run discover`) and read by the "More parking nearby" list. This keeps the browser independent of
 * the public Overpass servers, which are often at capacity.
 *
 *   public/parking/index.json   { v: 1, cells: ["473_85", ...] }   cells that have at least one car park
 *   public/parking/473_85.json  [[dy, dx, fee, capacity, kind, name], ...]
 *
 * dy/dx are offsets from the cell's south-west corner in 1e-5° (≈ 1 m) units; fee 0 unknown / 1 free / 2 paid;
 * capacity 0 = unknown; kind indexes KINDS.
 */
export interface TileLot {
  lat: number;
  lon: number;
  name: string | null;
  fee: 'yes' | 'no' | 'unknown';
  capacity: number | null;
  kind: number;
}

export type TileRow = [number, number, number, number, number, string];
export interface TileIndex {
  v: 1;
  cells: string[];
}

export const KINDS = ['Car park', 'Surface lot', 'Multi-storey', 'Underground', 'Street-side', 'Rooftop'] as const;
const KIND_BY_TAG: Record<string, number> = { surface: 1, 'multi-storey': 2, underground: 3, street_side: 4, lane: 4, rooftop: 5 };
export const kindCode = (parkingTag: string | undefined): number => KIND_BY_TAG[parkingTag ?? ''] ?? 0;

const UNIT = 1e5; // 1e-5° per unit
const CELL_UNITS = 10_000; // 0.1°
const FEE_CODE = { unknown: 0, no: 1, yes: 2 } as const;
const FEE_FROM = ['unknown', 'no', 'yes'] as const;
const MAX_NAME = 40;

const units = (deg: number) => Math.round(deg * UNIT);
export const cellKey = (i: number, j: number): string => `${i}_${j}`;
export function cellOf(lat: number, lon: number): string {
  return cellKey(Math.floor(units(lat) / CELL_UNITS), Math.floor(units(lon) / CELL_UNITS));
}

/** Every cell that can contain a point within radiusM of c. */
export function cellsAround(c: { lat: number; lon: number }, radiusM: number): string[] {
  const dLat = radiusM / 111_200;
  const dLon = radiusM / (111_200 * Math.cos((c.lat * Math.PI) / 180));
  const out: string[] = [];
  for (let i = Math.floor(units(c.lat - dLat) / CELL_UNITS); i <= Math.floor(units(c.lat + dLat) / CELL_UNITS); i++) {
    for (let j = Math.floor(units(c.lon - dLon) / CELL_UNITS); j <= Math.floor(units(c.lon + dLon) / CELL_UNITS); j++) out.push(cellKey(i, j));
  }
  return out;
}

export function encodeLot(l: TileLot): [string, TileRow] {
  const la = units(l.lat);
  const lo = units(l.lon);
  const i = Math.floor(la / CELL_UNITS);
  const j = Math.floor(lo / CELL_UNITS);
  return [cellKey(i, j), [la - i * CELL_UNITS, lo - j * CELL_UNITS, FEE_CODE[l.fee], l.capacity ?? 0, l.kind, (l.name ?? '').slice(0, MAX_NAME)]];
}

export function decodeTile(cell: string, rows: unknown): TileLot[] {
  const m = /^(-?\d+)_(-?\d+)$/.exec(cell);
  if (!m || !Array.isArray(rows)) throw new Error('Bad parking tile');
  const i = Number(m[1]);
  const j = Number(m[2]);
  const out: TileLot[] = [];
  for (const r of rows as unknown[]) {
    if (!Array.isArray(r) || r.length < 6) continue;
    const [dy, dx, fee, cap, kind, name] = r as [number, number, number, number, number, string];
    if (![dy, dx, fee, cap, kind].every(Number.isFinite)) continue;
    out.push({
      lat: (i * CELL_UNITS + dy) / UNIT,
      lon: (j * CELL_UNITS + dx) / UNIT,
      name: typeof name === 'string' && name ? name : null,
      fee: FEE_FROM[fee] ?? 'unknown',
      capacity: cap > 0 ? cap : null,
      kind: kind >= 0 && kind < KINDS.length ? kind : 0,
    });
  }
  return out;
}

/** Group lots into cells (build time). */
export function buildTiles(lots: TileLot[]): { index: TileIndex; tiles: Map<string, TileRow[]> } {
  const tiles = new Map<string, TileRow[]>();
  for (const l of lots) {
    const [cell, row] = encodeLot(l);
    const a = tiles.get(cell);
    if (a) a.push(row);
    else tiles.set(cell, [row]);
  }
  return { index: { v: 1, cells: [...tiles.keys()].sort() }, tiles };
}
