import { CONFIG } from '../config';
import type { LatLon } from './geo';
import { nearestStation } from './geocode';
import { decide, type Candidate, type RankedItem } from './rank';
import { fetchCarMinutes } from './routing';
import { dedupeByDistance, fineSelection, groupCells, pickSunny, winterBlocked, withinKm, type WithSun } from './select';
import type { Spot } from './spots';
import { fastest, fetchConnections, mapLimit, type Connection } from './trains';
import { fetchSunHours, type WeatherPoint } from './weather';

export interface StartPoint extends LatLon {
  elev?: number;
  /** nearest station of the start, for train lookups; null = none */
  station: string | null;
}

/** One ranked place plus everything the card needs, JSON-safe so it can be cached in sessionStorage. */
export interface ResultItem extends Omit<RankedItem, 'spot'> {
  spot: Spot;
  /** stop nearest to the car park, null when none found */
  stop: string | null;
  /** null = the lookup failed or there is no station */
  conns: Connection[] | null;
}

export type SearchResult =
  | { state: 'stay-home'; homeSun: number }
  | { state: 'none'; homeSun: number; notices: string[] }
  | { state: 'results'; homeSun: number; notices: string[]; totalSunny: number; items: ResultItem[] };

export interface Deps {
  sun: (points: WeatherPoint[], date: string) => Promise<(number | null)[]>;
  car: (from: LatLon, to: LatLon[]) => Promise<(number | null)[]>;
  station: (lat: number, lon: number) => Promise<string | null>;
  conns: (from: string, to: string, date: string) => Promise<Connection[]>;
}
export const realDeps: Deps = { sun: fetchSunHours, car: fetchCarMinutes, station: nearestStation, conns: fetchConnections };

const asPoint = (s: Spot): WeatherPoint => ({ lat: s.lat, lon: s.lon, elev: s.ele });

export interface Progress {
  (msg: string): void;
}

/**
 * 1. coarse forecast (one point per 20 km cell + the start)  2. fine forecast inside the sunny cells
 * 3. drive times for the sunny spots  4. live train connections for the best of them  5. final ranking.
 */
export async function runSearch(start: StartPoint, date: string, spots: Spot[], progress: Progress = () => {}, deps: Deps = realDeps): Promise<SearchResult> {
  const nearby = withinKm(spots, start, CONFIG.searchRadiusKm).filter((s) => !winterBlocked(s, date, CONFIG.winterMaxParkEle));
  const cells = groupCells(nearby);

  // 1 — one request: the start plus one representative per cell
  const startPoint: WeatherPoint = { lat: start.lat, lon: start.lon, ...(start.elev !== undefined ? { elev: start.elev } : {}) };
  const coarse = await deps.sun([startPoint, ...cells.map((c) => asPoint(c.rep))], date);
  const homeSun = coarse[0];
  if (homeSun === null || homeSun === undefined) throw new NoStartForecast();
  if (decide(homeSun, []).state === 'stay-home') return { state: 'stay-home', homeSun };

  const sunnyCells = cells.filter((_, i) => (coarse[i + 1] ?? 0) >= CONFIG.coarseSunnyHours);
  if (!sunnyCells.length) return { state: 'none', homeSun, notices: [] };

  // 2 — one request: many spots inside those cells
  progress(`${sunnyCells.length} sunny ${sunnyCells.length === 1 ? 'area' : 'areas'}. Looking closer…`);
  const fine = fineSelection(sunnyCells, CONFIG.fineSpots);
  const fineSun = await deps.sun(fine.map(asPoint), date);
  const sunny = pickSunny(
    fine.map((spot, i): WithSun => ({ spot, sun: fineSun[i] ?? -1 })),
    CONFIG.destSunnyHours,
    CONFIG.maxPerCell,
    CONFIG.maxTravelLookups,
  );
  if (!sunny.length) return { state: 'none', homeSun, notices: [] };

  // 3 — drive times to the car parks (one request). Failure is survivable.
  progress(`${sunny.length} sunny ${sunny.length === 1 ? 'spot' : 'spots'}. Checking drive times and trains…`);
  const notices: string[] = [];
  const car = await deps.car(start, sunny.map((x) => x.spot.park)).catch(() => null);
  if (!car) notices.push('Drive times are unavailable right now, so results use train times only.');

  // provisional ranking picks who gets the (expensive) train lookups: a little slack on the car limit, since trains can win
  const provisional = sunny
    .map((x, i) => ({ ...x, carMin: car?.[i] ?? null }))
    .filter((x) => (car ? x.carMin !== null && x.carMin <= CONFIG.maxTravelMin * 1.25 : true))
    .sort((a, b) => (car ? provisionalScore(b) - provisionalScore(a) : b.sun - a.sun))
    .slice(0, CONFIG.trainLookups);

  // 4 — live connections: nearest stop to each car park, then from the start station.
  // A failed connections request keeps the stop (so the card can still link to SBB).
  const trains = start.station
    ? await mapLimit(provisional, CONFIG.trainConcurrency, async (x) => {
        const stop = await deps.station(x.spot.park.lat, x.spot.park.lon);
        if (!stop) return { stop: null, conns: [] as Connection[] | null };
        const conns = await deps.conns(start.station as string, stop, date).catch(() => null);
        return { stop, conns };
      })
    : null;
  if (!start.station) notices.push('No train station found near your start point, so results use drive times only.');
  else if (trains?.every((t) => 'error' in t || t.conns === null)) notices.push('Train connections are unavailable right now, so results use drive times only.');

  // 5 — rank on the real fastest mode, one result per 5 km
  const info = new Map<string, { stop: string | null; conns: Connection[] | null }>();
  const candidates: Candidate[] = provisional.map((x, i) => {
    const t = trains?.[i];
    const ok = t && !('error' in t) ? t : null;
    info.set(x.spot.id, { stop: ok?.stop ?? null, conns: ok?.conns ?? null });
    return { spot: x.spot, sunHours: x.sun, trainMin: ok?.conns ? fastest(ok.conns) : null, carMin: x.carMin };
  });
  const decision = decide(homeSun, candidates);
  if (decision.state !== 'results') return { state: 'none', homeSun, notices };
  const items = dedupeByDistance(decision.items, CONFIG.dedupeKm)
    .slice(0, CONFIG.maxResults)
    .map((it): ResultItem => ({ ...it, stop: info.get(it.spot.id)?.stop ?? null, conns: info.get(it.spot.id)?.conns ?? null }));
  return { state: 'results', homeSun, notices, totalSunny: sunny.length, items };
}

const provisionalScore = (x: { sun: number; carMin: number | null }): number => x.sun - (CONFIG.penaltyPerHour * (x.carMin ?? CONFIG.maxTravelMin)) / 60;

export class NoStartForecast extends Error {
  constructor() {
    super('No forecast available for the start point');
  }
}
