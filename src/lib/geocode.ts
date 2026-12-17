import { getJson } from './http';

export interface Place {
  label: string;
  lat: number;
  lon: number;
}

export function searchUrl(q: string): string {
  const p = new URLSearchParams({ q, format: 'jsonv2', limit: '1', countrycodes: 'ch,de,at,it,fr' });
  return `https://nominatim.openstreetmap.org/search?${p.toString()}`;
}

export function parseSearch(json: unknown): Place | null {
  const first = Array.isArray(json) ? (json[0] as { display_name?: string; lat?: string; lon?: string } | undefined) : undefined;
  if (!first) return null;
  const lat = Number(first.lat);
  const lon = Number(first.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const label = (first.display_name ?? '').split(',').slice(0, 3).join(',').trim() || `${lat.toFixed(3)}, ${lon.toFixed(3)}`;
  return { label, lat, lon };
}

export async function geocode(q: string): Promise<Place | null> {
  return parseSearch(await getJson(searchUrl(q)));
}

/** transport.opendata.ch takes x = latitude, y = longitude (yes, that way round). */
export function nearestStationUrl(lat: number, lon: number): string {
  return `https://transport.opendata.ch/v1/locations?x=${lat}&y=${lon}&type=station`;
}

export function parseStation(json: unknown): string | null {
  const s = (json as { stations?: { name?: string | null }[] }).stations;
  const name = Array.isArray(s) ? s.find((x) => x?.name)?.name : null;
  return name ?? null;
}

export async function nearestStation(lat: number, lon: number): Promise<string | null> {
  return parseStation(await getJson(nearestStationUrl(lat, lon)));
}

export function elevationUrl(lat: number, lon: number): string {
  return `https://api.open-meteo.com/v1/elevation?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}`;
}

export function parseElevation(json: unknown): number | null {
  const e = (json as { elevation?: number[] }).elevation?.[0];
  return typeof e === 'number' && Number.isFinite(e) ? e : null;
}

export async function fetchElevation(lat: number, lon: number): Promise<number | null> {
  return parseElevation(await getJson(elevationUrl(lat, lon)));
}
