import { getJson } from './http';
import type { LatLon } from './geo';

/** OSRM demo `table` service: durations in seconds from source 0 (the start) to every other point. */
export function tableUrl(start: LatLon, dests: LatLon[]): string {
  const coords = [start, ...dests].map((p) => `${p.lon.toFixed(5)},${p.lat.toFixed(5)}`).join(';');
  return `https://router.project-osrm.org/table/v1/driving/${coords}?sources=0&annotations=duration`;
}

/** Returns car minutes per destination; null where OSRM found no route. */
export function parseTable(json: unknown, destCount: number): (number | null)[] {
  const j = json as { code?: string; durations?: (number | null)[][] };
  if (j.code !== 'Ok' || !j.durations?.[0]) throw new Error(`OSRM error: ${j.code ?? 'bad response'}`);
  const row = j.durations[0].slice(1);
  if (row.length !== destCount) throw new Error(`OSRM returned ${row.length} durations, expected ${destCount}`);
  return row.map((s) => (typeof s === 'number' && Number.isFinite(s) ? Math.round(s / 60) : null));
}

export async function fetchCarMinutes(start: LatLon, dests: LatLon[]): Promise<(number | null)[]> {
  return parseTable(await getJson(tableUrl(start, dests)), dests.length);
}
