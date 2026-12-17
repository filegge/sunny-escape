import { readFileSync } from 'node:fs';
import type { Page, Route } from '@playwright/test';
import { CONFIG } from '../../src/config';
import { buildTiles, type TileLot } from '../../src/lib/parkingTiles';
import { encodeSpot, type Spot } from '../../src/lib/spots';
import type { Start } from '../../src/lib/start';
import { ALL_SPOTS } from '../dataset';

export interface Scenario {
  /** sun hours (10–16 window) at the start point */
  homeSun: number;
  /** by spot name; anything not listed: 1 h of sun, 200 min by car and train */
  spot: Record<string, { sun: number; car?: number; train?: number }>;
  failWeather?: boolean;
  failSpots?: boolean;
  failOsrm?: boolean;
  /** stop names whose connection request fails with 500 */
  failConnectionsTo?: string[];
  /** serve the build's static parking files (around Alpha car park); without it they are missing, so the page falls back to Overpass */
  parkingTiles?: boolean;
  /** change the dataset served to the page */
  mutateSpots?: (s: Spot[]) => Spot[];
}

/**
 * Grey start, results (score = sun − 1.5 × hours of the fastest mode):
 *   Alpha Peak   5.8 h  car 50  / train 110 → car 50    → 4.550
 *   Hidden Hill  5.5 h  car 55  / train 120 → car 55    → 4.125   (only found in the closer look: its area's representative, Bravo, has just 3.4 h)
 *   Charlie Inn  4.0 h  car 30  / train 65  → car 30    → 3.250   (4.0 is on the boundary → included)
 *   Delta Town   6.0 h  car 140 / train 120 → train 120 → 3.000
 *   Echo Hill    4.2 h  car 70  / train 110 → car 70    → 2.450
 * Not in the results: Bravo (3.4 h), Foxtrot (3.9 h), Golf (6 h but 160/170 min), Hotel High (6 h, but car park at 1900 m: closed in winter),
 *   Grey Peak (grey area), Far Peak (beyond 130 km).
 */
export const GREY: Scenario = {
  homeSun: 1.0,
  spot: {
    'Alpha Peak': { sun: 5.8, car: 50, train: 110 },
    'Bravo Viewpoint': { sun: 3.4, car: 60, train: 100 },
    'Hidden Hill': { sun: 5.5, car: 55, train: 120 },
    'Charlie Inn': { sun: 4.0, car: 30, train: 65 },
    'Delta Town': { sun: 6.0, car: 140, train: 120 },
    'Echo Hill': { sun: 4.2, car: 70, train: 110 },
    'Foxtrot Peak': { sun: 3.9, car: 60, train: 100 },
    'Golf Peak': { sun: 6.0, car: 160, train: 170 },
    'Hotel High': { sun: 6.0, car: 40, train: 80 },
    'Grey Peak': { sun: 1.0 },
    'Far Peak': { sun: 6.0, car: 30, train: 30 },
  },
};
export const GREY_ORDER = ['Alpha Peak', 'Hidden Hill', 'Charlie Inn', 'Delta Town', 'Echo Hill'];
/** OSRM down → trains only: Alpha 110 → 3.05 · Delta 120 → 3.00 · Hidden 120 → 2.50 · Charlie 65 → 2.375 · Echo 110 → 1.45 */
export const GREY_TRAIN_ONLY_ORDER = ['Alpha Peak', 'Delta Town', 'Hidden Hill', 'Charlie Inn', 'Echo Hill'];
/** No station → cars only: Alpha 4.55 · Hidden 4.125 · Charlie 3.25 · Delta 140 → 2.50 · Echo 2.45 */
export const GREY_CAR_ONLY_ORDER = ['Alpha Peak', 'Hidden Hill', 'Charlie Inn', 'Delta Town', 'Echo Hill'];
/** July: Hotel High's car park is open: 6 − 1.5·40/60 = 5.0 → first */
export const GREY_SUMMER_ORDER = ['Hotel High', 'Alpha Peak', 'Hidden Hill', 'Charlie Inn', 'Delta Town', 'Echo Hill'];

export const SUNNY_HOME: Scenario = { ...GREY, homeSun: 3.0 };
export const GREY_EVERYWHERE: Scenario = { homeSun: 0.5, spot: {} };

/** Neutral test start points (public squares, not anyone's home). */
export const TEST_START: Start = { label: 'Marktplatz Oerlikon, Zürich', lat: 47.4098, lon: 8.5446, elev: 440, station: 'Zürich Oerlikon' };
export const BADEN = { display_name: 'Baden, Bezirk Baden, Aargau, Schweiz', lat: '47.4733', lon: '8.3062' };

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: typeof body === 'string' ? body : JSON.stringify(body) });

function hourly(date: string, sunHours: number) {
  const time: string[] = [`${date}T10:00`]; // decoy: covers 09–10h, must NOT count
  const sec: number[] = [3600];
  let left = sunHours * 3600;
  for (let h = 11; h <= 16; h++) {
    time.push(`${date}T${h}:00`);
    const v = Math.min(3600, left);
    sec.push(v);
    left -= v;
  }
  time.push(`${date}T17:00`); // decoy: covers 16–17h, must NOT count
  sec.push(3600);
  return { time, sunshine_duration: sec };
}

const pad = (n: number) => String(n).padStart(2, '0');
function connections(date: string, minutes: number) {
  return {
    connections: [7, 37, 67].map((depMin, i) => {
      const dur = minutes + i * 5; // first one is the fastest
      const dep = 8 * 60 + depMin;
      const arr = dep + dur;
      return {
        from: { departure: `${date}T${pad(Math.floor(dep / 60))}:${pad(dep % 60)}:00+0100` },
        to: { arrival: `${date}T${pad(Math.floor(arr / 60) % 24)}:${pad(arr % 60)}:00+0100` },
        duration: `00d${pad(Math.floor(dur / 60))}:${pad(dur % 60)}:00`,
        transfers: i,
        products: ['IR'],
      };
    }),
  };
}

export interface Calls {
  spots: string[];
  weather: string[];
  osrm: string[];
  connections: string[];
  stops: string[];
  overpass: string[];
  nominatim: string[];
  /** requests for the static parking files */
  tiles: string[];
  /** every API call except the dataset itself */
  total: () => number;
}

const key4 = (lat: number | string, lon: number | string) => `${Number(lat).toFixed(4)},${Number(lon).toFixed(4)}`;

export async function mockApis(page: Page, sc: Scenario): Promise<Calls> {
  const calls: Calls = {
    spots: [],
    weather: [],
    osrm: [],
    connections: [],
    stops: [],
    overpass: [],
    nominatim: [],
    tiles: [],
    total() {
      return this.weather.length + this.osrm.length + this.connections.length + this.stops.length + this.overpass.length + this.nominatim.length;
    },
  };
  const spots = sc.mutateSpots ? sc.mutateSpots(ALL_SPOTS) : ALL_SPOTS;
  const bySun = new Map(spots.map((s) => [key4(s.lat, s.lon), s]));
  const byPark = new Map(spots.map((s) => [`${s.park.lon.toFixed(5)},${s.park.lat.toFixed(5)}`, s]));
  const byParkLat = new Map(spots.map((s) => [key4(s.park.lat, s.park.lon), s]));
  const byStop = new Map(spots.map((s) => [`Stop ${s.name}`, s]));
  // scenario entries are keyed by the ORIGINAL names (mutateSpots may rename for display)
  const orig = new Map(spots.map((s, i) => [s.id, ALL_SPOTS[i]!.name]));
  const get = (s: Spot | undefined) => (s && sc.spot[orig.get(s.id) ?? s.name]) || { sun: 1 };
  const starts = [TEST_START, { lat: Number(BADEN.lat), lon: Number(BADEN.lon) }].map((p) => key4(p.lat, p.lon));

  await page.route('**/tile.openstreetmap.org/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: PNG }));

  await page.route('**/spots.json', (route) => {
    calls.spots.push(route.request().url());
    if (sc.failSpots) return route.fulfill({ status: 404, body: 'nope' });
    return json(route, { v: 1, generated: '2026-12-01', spots: spots.map(encodeSpot) });
  });

  await page.route('https://api.open-meteo.com/v1/forecast?*', (route) => {
    const url = new URL(route.request().url());
    calls.weather.push(url.toString());
    if (sc.failWeather) return json(route, { error: true }, 500);
    const date = url.searchParams.get('start_date')!;
    const lats = url.searchParams.get('latitude')!.split(',');
    const lons = url.searchParams.get('longitude')!.split(',');
    return json(
      route,
      lats.map((lat, i) => {
        const k = key4(lat, lons[i]!);
        const isStart = starts.includes(k);
        return { hourly: hourly(date, isStart ? sc.homeSun : get(bySun.get(k)).sun) };
      }),
    );
  });

  await page.route('https://api.open-meteo.com/v1/elevation?*', (r) => json(r, { elevation: [385] }));

  await page.route('https://router.project-osrm.org/table/v1/driving/**', (route) => {
    calls.osrm.push(route.request().url());
    if (sc.failOsrm) return json(route, { code: 'Error' }, 500);
    const coords = decodeURIComponent(new URL(route.request().url()).pathname.split('/').pop()!).split(';');
    return json(route, { code: 'Ok', durations: [[0, ...coords.slice(1).map((c) => (get(byPark.get(c)).car ?? 200) * 60)]] });
  });

  await page.route('https://transport.opendata.ch/v1/connections?*', (route) => {
    const url = new URL(route.request().url());
    calls.connections.push(url.toString());
    const to = url.searchParams.get('to')!;
    if (sc.failConnectionsTo?.includes(to)) return json(route, { error: 'boom' }, 500);
    return json(route, connections(url.searchParams.get('date')!, get(byStop.get(to)).train ?? 200));
  });

  await page.route('https://transport.opendata.ch/v1/locations?*', (route) => {
    const url = new URL(route.request().url());
    calls.stops.push(url.toString());
    const p = byParkLat.get(key4(url.searchParams.get('x')!, url.searchParams.get('y')!));
    return json(route, { stations: [{ name: p ? `Stop ${p.name}` : 'Baden' }] });
  });

  // the build's static parking files: around Alpha car park (47.045, 8.5) when the scenario has them, otherwise missing
  const alphaLots: TileLot[] = [
    { lat: 47.0452, lon: 8.5003, name: 'Tile lot north', fee: 'no', capacity: 80, kind: 1 },
    { lat: 47.047, lon: 8.502, name: 'Tile garage', fee: 'yes', capacity: null, kind: 2 },
    { lat: 47.0441, lon: 8.4995, name: null, fee: 'unknown', capacity: null, kind: 0 },
    { lat: 47.0545, lon: 8.5, name: 'Tile lot far', fee: 'no', capacity: 10, kind: 1 }, // 1.06 km away: outside the 1 km radius
  ];
  const built = buildTiles(alphaLots);
  await page.route('**/parking/*.json', (route) => {
    calls.tiles.push(route.request().url());
    if (!sc.parkingTiles) return route.fulfill({ status: 404, body: 'not found' });
    const name = /parking\/(.+)\.json/.exec(route.request().url())![1]!;
    if (name === 'index') return json(route, built.index);
    const rows = built.tiles.get(name);
    return rows ? json(route, rows) : route.fulfill({ status: 404, body: 'not found' });
  });

  await page.route('https://overpass-api.de/api/interpreter?*', (route) => {
    calls.overpass.push(route.request().url());
    // the fixture lots sit around (47.0498, 8.5441); move them to wherever the page is asking
    const q = decodeURIComponent(new URL(route.request().url()).search);
    const at = /around:\d+,(-?[\d.]+),(-?[\d.]+)/.exec(q);
    const fx = JSON.parse(readFileSync('tests/fixtures/overpass.json', 'utf8')) as { elements: { lat?: number; lon?: number; center?: { lat: number; lon: number } }[] };
    if (at) {
      const dLat = Number(at[1]) - 47.0498;
      const dLon = Number(at[2]) - 8.5441;
      for (const e of fx.elements) {
        if (e.lat !== undefined && e.lon !== undefined) {
          e.lat += dLat;
          e.lon += dLon;
        }
        if (e.center) {
          e.center.lat += dLat;
          e.center.lon += dLon;
        }
      }
    }
    return json(route, fx);
  });

  await page.route('https://nominatim.openstreetmap.org/search?*', (route) => {
    calls.nominatim.push(route.request().url());
    return json(route, [BADEN]);
  });

  return calls;
}

/** Freeze "now" (default 2026-12-17 10:00 Zurich) so date limits and the winter rule are deterministic. */
export async function freezeTime(page: Page, iso = '2026-12-17T10:00:00+01:00'): Promise<void> {
  await page.clock.setFixedTime(new Date(iso));
}

/** Pre-store a start point once per tab (a reload keeps whatever the app saved since). */
export async function seedStart(page: Page, start: Start | string = TEST_START): Promise<void> {
  const value = typeof start === 'string' ? start : JSON.stringify(start);
  await page.addInitScript(
    ([key, v]) => {
      if (!sessionStorage.getItem('__seeded-start')) {
        localStorage.setItem(key, v);
        sessionStorage.setItem('__seeded-start', '1');
      }
    },
    [CONFIG.startStorageKey, value] as const,
  );
}

/** Pre-store a selected day in this tab's session (once per tab). */
export async function seedDay(page: Page, day: string): Promise<void> {
  await page.addInitScript((d) => {
    if (!sessionStorage.getItem('__seeded-day')) {
      sessionStorage.setItem('sunny-escape:s1:day', JSON.stringify(d));
      sessionStorage.setItem('__seeded-day', '1');
    }
  }, day);
}
