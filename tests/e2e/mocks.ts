import type { Page, Route } from '@playwright/test';
import { CONFIG } from '../../src/config';
import { DESTINATIONS } from '../../src/data/destinations';
import type { Start } from '../../src/lib/start';
import { readFileSync } from 'node:fs';

export interface Scenario {
  /** sun hours (10–16 window) at the start point */
  homeSun: number;
  /** per destination id: sun hours, car minutes, fastest train minutes. Everything else: 1 h of sun, 200 min either way. */
  dest: Record<string, { sun: number; car: number; train: number }>;
  failWeather?: boolean;
  failOsrm?: boolean;
  /** station names whose connection request fails with 500 */
  failConnectionsTo?: string[];
  /** nearest-station lookup returns nothing */
  noStation?: boolean;
}

/**
 * Grey start + 5 qualifying destinations (score = sun − 1.5 × hours of the fastest mode):
 *   rigi      5.8 h, car 50 / train 110  → car 50    → 4.550
 *   pilatus   5.5 h, car 55 / train 120  → car 55    → 4.125
 *   bachtel   4.0 h, car 30 / train 65   → car 30    → 3.250   (4.0 h is on the boundary → included)
 *   lugano    6.0 h, car 140 / train 120 → train 120 → 3.000
 *   engelberg 4.2 h, car 70 / train 110  → car 70    → 2.450
 * Not looked up at all: saentis (3.9 h < 4). Looked up but excluded: davos (car 160 / train 170 > 150).
 */
export const GREY: Scenario = {
  homeSun: 1.0,
  dest: {
    rigi: { sun: 5.8, car: 50, train: 110 },
    pilatus: { sun: 5.5, car: 55, train: 120 },
    bachtel: { sun: 4.0, car: 30, train: 65 },
    lugano: { sun: 6.0, car: 140, train: 120 },
    engelberg: { sun: 4.2, car: 70, train: 110 },
    saentis: { sun: 3.9, car: 60, train: 100 },
    davos: { sun: 6.0, car: 160, train: 170 },
  },
};
export const GREY_ORDER = ['rigi', 'pilatus', 'bachtel', 'lugano', 'engelberg'];
/** OSRM down → trains only: rigi 110 → 3.05 · lugano 120 → 3.00 · pilatus 120 → 2.50 · bachtel 65 → 2.375 · engelberg 110 → 1.45 */
export const GREY_TRAIN_ONLY_ORDER = ['rigi', 'lugano', 'pilatus', 'bachtel', 'engelberg'];
/** No station → cars only: rigi 4.55 · pilatus 4.125 · bachtel 3.25 · lugano 140 → 2.50 · engelberg 2.45 */
export const GREY_CAR_ONLY_ORDER = ['rigi', 'pilatus', 'bachtel', 'lugano', 'engelberg'];

export const SUNNY_HOME: Scenario = { ...GREY, homeSun: 3.0 };
export const GREY_EVERYWHERE: Scenario = { homeSun: 0.5, dest: {} };

/** A neutral test start point (a public square, not anyone's home). */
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

const byCarPoint = new Map(DESTINATIONS.map((d) => [`${d.carPoint.lon.toFixed(5)},${d.carPoint.lat.toFixed(5)}`, d.id]));
const byStation = new Map(DESTINATIONS.map((d) => [d.station, d.id]));

export interface Calls {
  weather: string[];
  osrm: string[];
  connections: string[];
  overpass: string[];
  nominatim: string[];
  stations: string[];
}

export async function mockApis(page: Page, sc: Scenario): Promise<Calls> {
  const calls: Calls = { weather: [], osrm: [], connections: [], overpass: [], nominatim: [], stations: [] };
  const get = (id: string | undefined) => (id && sc.dest[id]) || { sun: 1, car: 200, train: 200 };

  await page.route('**/tile.openstreetmap.org/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: PNG }));

  await page.route('https://api.open-meteo.com/v1/forecast?*', (route) => {
    const url = new URL(route.request().url());
    calls.weather.push(url.toString());
    if (sc.failWeather) return json(route, { error: true }, 500);
    const date = url.searchParams.get('start_date')!;
    const n = url.searchParams.get('latitude')!.split(',').length;
    return json(route, Array.from({ length: n }, (_, i) => ({ hourly: hourly(date, i === 0 ? sc.homeSun : get(DESTINATIONS[i - 1]?.id).sun) })));
  });

  await page.route('https://api.open-meteo.com/v1/elevation?*', (r) => json(r, { elevation: [385] }));

  await page.route('https://router.project-osrm.org/table/v1/driving/**', (route) => {
    calls.osrm.push(route.request().url());
    if (sc.failOsrm) return json(route, { code: 'Error' }, 500);
    const coords = decodeURIComponent(new URL(route.request().url()).pathname.split('/').pop()!).split(';');
    return json(route, { code: 'Ok', durations: [[0, ...coords.slice(1).map((c) => get(byCarPoint.get(c)).car * 60)]] });
  });

  await page.route('https://transport.opendata.ch/v1/connections?*', (route) => {
    const url = new URL(route.request().url());
    calls.connections.push(url.toString());
    const to = url.searchParams.get('to')!;
    if (sc.failConnectionsTo?.includes(to)) return json(route, { error: 'boom' }, 500);
    return json(route, connections(url.searchParams.get('date')!, get(byStation.get(to)).train));
  });

  await page.route('https://transport.opendata.ch/v1/locations?*', (route) => {
    calls.stations.push(route.request().url());
    return json(route, { stations: sc.noStation ? [] : [{ name: 'Baden' }] });
  });

  await page.route('https://overpass-api.de/api/interpreter?*', (route) => {
    calls.overpass.push(route.request().url());
    return json(route, readFileSync('tests/fixtures/overpass.json', 'utf8'));
  });

  await page.route('https://nominatim.openstreetmap.org/search?*', (route) => {
    calls.nominatim.push(route.request().url());
    return json(route, [BADEN]);
  });

  return calls;
}

/** Freeze "now" at 2026-12-17 10:00 Zurich so date limits are deterministic. */
export async function freezeTime(page: Page): Promise<void> {
  await page.clock.setFixedTime(new Date('2026-12-17T10:00:00+01:00'));
}

/** Pre-store a start point once per tab (reloads keep whatever the app saved since). */
export async function seedStart(page: Page, start: Start | string = TEST_START): Promise<void> {
  const value = typeof start === 'string' ? start : JSON.stringify(start);
  await page.addInitScript(
    ([key, v]) => {
      if (!sessionStorage.getItem('__seeded')) {
        localStorage.setItem(key, v);
        sessionStorage.setItem('__seeded', '1');
      }
    },
    [CONFIG.startStorageKey, value] as const,
  );
}
