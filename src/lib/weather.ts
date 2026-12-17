import { CONFIG } from '../config';
import { getJson } from './http';

export interface WeatherPoint {
  lat: number;
  lon: number;
  elev?: number;
}

export interface Hourly {
  time: string[];
  sunshine_duration: (number | null)[];
}

export function buildUrl(points: WeatherPoint[], date: string): string {
  const q = new URLSearchParams({
    latitude: points.map((p) => p.lat.toFixed(4)).join(','),
    longitude: points.map((p) => p.lon.toFixed(4)).join(','),
    hourly: 'sunshine_duration',
    timezone: 'Europe/Zurich',
    start_date: date,
    end_date: date,
  });
  // Elevation steers the downscaling (matters for summits above the fog). Only send it when known for every point.
  if (points.every((p) => typeof p.elev === 'number')) {
    q.set('elevation', points.map((p) => Math.round(p.elev as number)).join(','));
  }
  // commas must stay literal for Open-Meteo's list params
  return `https://api.open-meteo.com/v1/forecast?${q.toString().replace(/%2C/g, ',')}`;
}

/** Open-Meteo returns an object for one location and an array for several. */
export function parse(json: unknown, expected: number): Hourly[] {
  const arr = Array.isArray(json) ? json : [json];
  if (arr.length !== expected) throw new Error(`Weather response had ${arr.length} locations, expected ${expected}`);
  return arr.map((r) => {
    const h = (r as { hourly?: Hourly }).hourly;
    if (!h || !Array.isArray(h.time) || !Array.isArray(h.sunshine_duration)) throw new Error('Weather response missing hourly data');
    return h;
  });
}

/**
 * Sun hours between `startHour` and `endHour` on `date`.
 * Open-Meteo's `sunshine_duration` at timestamp HH:00 covers the PRECEDING hour (seconds),
 * so the window 10:00–16:00 is the stamps 11:00 … 16:00.
 * Returns null when the window has no data at all.
 */
export function sunHoursInWindow(
  h: Hourly,
  date: string,
  startHour: number = CONFIG.windowStartHour,
  endHour: number = CONFIG.windowEndHour,
): number | null {
  let seconds = 0;
  let seen = 0;
  h.time.forEach((t, i) => {
    if (!t.startsWith(date)) return;
    const hour = Number(t.slice(11, 13));
    if (hour < startHour + 1 || hour > endHour) return;
    const v = h.sunshine_duration[i];
    if (typeof v === 'number') {
      seconds += v;
      seen++;
    }
  });
  return seen === 0 ? null : seconds / 3600;
}

/** One request for all points; returns sun hours in the same order (null = no data). */
export async function fetchSunHours(points: WeatherPoint[], date: string): Promise<(number | null)[]> {
  const json = await getJson(buildUrl(points, date));
  return parse(json, points.length).map((h) => sunHoursInWindow(h, date));
}
