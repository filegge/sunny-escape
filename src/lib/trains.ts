import { CONFIG } from '../config';
import { getJson } from './http';

export interface Connection {
  dep: string; // ISO
  arr: string; // ISO
  durationMin: number;
  transfers: number;
  products: string[];
}

export function connectionsUrl(from: string, to: string, date: string, time: string, limit: number): string {
  const q = new URLSearchParams({ from, to, date, time, limit: String(limit) });
  return `https://transport.opendata.ch/v1/connections?${q.toString()}`;
}

/** "00d01:23:00" → 83 */
export function parseDuration(s: string | undefined): number | null {
  const m = /^(\d+)d(\d+):(\d+):(\d+)$/.exec(s ?? '');
  if (!m) return null;
  return Number(m[1]) * 1440 + Number(m[2]) * 60 + Number(m[3]) + Math.round(Number(m[4]) / 60);
}

interface RawSection {
  journey?: unknown;
  walk?: unknown;
}
interface RawConnection {
  from?: { departure?: string | null };
  to?: { arrival?: string | null };
  duration?: string;
  transfers?: number;
  products?: string[];
  sections?: RawSection[];
}

export function parseConnections(json: unknown): Connection[] {
  const list = (json as { connections?: RawConnection[] }).connections;
  if (!Array.isArray(list)) throw new Error('Unexpected connections response');
  const out: Connection[] = [];
  for (const c of list) {
    const dep = c.from?.departure;
    const arr = c.to?.arrival;
    const durationMin = parseDuration(c.duration);
    if (!dep || !arr || durationMin === null) continue;
    // Prefer the API's own count; otherwise count rides (walk-only sections are not rides).
    const rides = (c.sections ?? []).filter((s) => s.journey && !s.walk).length;
    const transfers = typeof c.transfers === 'number' ? c.transfers : Math.max(0, rides - 1);
    out.push({ dep, arr, durationMin, transfers, products: c.products ?? [] });
  }
  return out;
}

/** Fastest duration among connections, or null when there are none. */
export function fastest(conns: Connection[]): number | null {
  return conns.length ? Math.min(...conns.map((c) => c.durationMin)) : null;
}

export const clock = (iso: string): string => iso.slice(11, 16);

export function fmtDuration(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? `${h}h ${String(m).padStart(2, '0')}` : `${m} min`;
}

/** Deep link into the SBB timetable for the same search. */
export function sbbLink(from: string, to: string, date: string, time: string): string {
  const [y, m, d] = date.split('-');
  const q = new URLSearchParams({ von: from, nach: to, datum: `${d}.${m}.${y}`, zeit: time, suche: 'true' });
  return `https://www.sbb.ch/en/buying/pages/fahrplan/fahrplan.xhtml?${q.toString()}`;
}

export async function fetchConnections(from: string, to: string, date: string): Promise<Connection[]> {
  const url = connectionsUrl(from, to, date, CONFIG.trainDepartureTime, CONFIG.trainsPerDest);
  return parseConnections(await getJson(url));
}

/** Run `fn` over `items` with at most `limit` in flight. Results keep input order; errors become `{error}` entries. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (x: T, i: number) => Promise<R>): Promise<(R | { error: Error })[]> {
  const out: (R | { error: Error })[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      try {
        out[i] = await fn(items[i] as T, i);
      } catch (e) {
        out[i] = { error: e instanceof Error ? e : new Error(String(e)) };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
