/**
 * Builds public/spots.json from OpenStreetMap (Overpass) + Open-Meteo elevation.
 *   npm run discover            (needs internet; takes ~10–20 min, resumable via .cache/)
 * Set OVERPASS_URLS (comma-separated) to override the endpoints. Under a proxy: NODE_USE_ENV_PROXY=1.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { BBOX, classify, eleKey, finalize, mergeNear, missingElevations, pairWithParking, parkingQuery, promoteInns, spotsQuery, splitTile, tiles, type OsmElement, type Tile } from '../src/lib/discover';
import { encodeSpot, type SpotFile } from '../src/lib/spots';

const ENDPOINTS = (process.env.OVERPASS_URLS ?? 'https://overpass-api.de/api/interpreter,https://overpass.kumi.systems/api/interpreter,https://overpass.private.coffee/api/interpreter').split(',');
const CACHE = '.cache/overpass';
const UA = 'sunny-escape-dataset-builder (open-source hobby project)';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
mkdirSync(CACHE, { recursive: true });

let endpoint = 0;
async function overpass(query: string): Promise<OsmElement[]> {
  const file = `${CACHE}/${createHash('sha1').update(query).digest('hex')}.json`;
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  let lastErr = '';
  for (let attempt = 0; attempt < 6; attempt++) {
    const url = ENDPOINTS[endpoint % ENDPOINTS.length]!;
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': UA }, body: `data=${encodeURIComponent(query)}`, signal: AbortSignal.timeout(240_000) });
      const text = await res.text();
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = JSON.parse(text) as { elements?: OsmElement[]; remark?: string };
      if (json.remark?.includes('error') || !Array.isArray(json.elements)) throw new Error(json.remark ?? 'no elements');
      writeFileSync(file, JSON.stringify(json.elements));
      await sleep(1500);
      return json.elements;
    } catch (e) {
      lastErr = e instanceof Error ? e.message : String(e);
      endpoint++; // try the next mirror
      await sleep(Math.min(30_000, 2000 * 2 ** attempt));
    }
  }
  throw new Error(`Overpass failed: ${lastErr}`);
}

/** Query a tile; if it keeps failing (too big/timeouts), split it in four and try again. */
async function tileElements(t: Tile, build: (t: Tile) => string, depth = 0): Promise<OsmElement[]> {
  try {
    return await overpass(build(t));
  } catch (e) {
    if (depth >= 3) throw e;
    console.log(`  splitting tile ${JSON.stringify(t)} (${(e as Error).message})`);
    return (await Promise.all(splitTile(t).map((q) => tileElements(q, build, depth + 1)))).flat();
  }
}

async function fetchAll(build: (t: Tile) => string, label: string): Promise<OsmElement[]> {
  const seen = new Map<string, OsmElement>();
  const all = tiles(BBOX);
  for (const [i, t] of all.entries()) {
    const els = await tileElements(t, build);
    for (const e of els) seen.set(`${e.type}/${e.id}`, e);
    console.log(`${label} tile ${i + 1}/${all.length}: ${els.length} elements (total ${seen.size})`);
  }
  return [...seen.values()];
}

async function elevations(points: { lat: number; lon: number }[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (let i = 0; i < points.length; i += 100) {
    const batch = points.slice(i, i + 100);
    const url = `https://api.open-meteo.com/v1/elevation?latitude=${batch.map((p) => p.lat.toFixed(4)).join(',')}&longitude=${batch.map((p) => p.lon.toFixed(4)).join(',')}`;
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(url, { headers: { 'user-agent': UA } });
      if (res.ok) {
        const { elevation } = (await res.json()) as { elevation: number[] };
        batch.forEach((p, j) => typeof elevation[j] === 'number' && out.set(eleKey(p), elevation[j]!));
        break;
      }
      if (attempt >= 5) throw new Error(`elevation API HTTP ${res.status}`);
      await sleep(5000 * (attempt + 1));
    }
    if ((i / 100) % 10 === 0) console.log(`elevations ${Math.min(i + 100, points.length)}/${points.length}`);
    await sleep(300);
  }
  return out;
}

const spotEls = await fetchAll(spotsQuery, 'spots  ');
const lotEls = await fetchAll(parkingQuery, 'parking');

const a = classify(spotEls);
const b = classify(lotEls);
const inns = promoteInns(a.eateries, a.spots);
const merged = mergeNear([...a.spots, ...inns]);
const { pending, noParking } = pairWithParking(merged, b.lots, a.places);
const missing = missingElevations(pending);
console.log(`raw spots ${a.spots.length} + inns ${inns.length} → merged ${merged.length}; no public car park ≤ 3 km: ${noParking}; paired ${pending.length}; car parks ${b.lots.length}; elevations to fetch ${missing.length}`);
const fetched = await elevations(missing);
const { spots, droppedNoEle, droppedTooHigh } = finalize(pending, fetched);

const byType: Record<string, number> = {};
for (const s of spots) byType[s.type] = (byType[s.type] ?? 0) + 1;
console.log(`final ${spots.length} spots`, byType, `(dropped: no elevation ${droppedNoEle}, above 2200 m ${droppedTooHigh})`);

const file: SpotFile = { v: 1, generated: new Date().toISOString().slice(0, 10), spots: spots.map(encodeSpot) };
mkdirSync('public', { recursive: true });
writeFileSync('public/spots.json', JSON.stringify(file));
console.log(`wrote public/spots.json (${(JSON.stringify(file).length / 1024).toFixed(0)} KB)`);

const h = spots.find((s) => /hundwiler/i.test(s.name));
console.log(h ? `Hundwiler Höhi: ${h.name} ${h.ele} m, car park "${h.park.name ?? '(unnamed)'}" ${h.park.fee} at ${h.park.lat},${h.park.lon}` : 'Hundwiler Höhi NOT found');
