/**
 * Builds public/spots.json from OpenStreetMap (Overpass) + Open-Meteo elevation.
 *   npm run discover            (needs internet; takes ~10–20 min, resumable via .cache/)
 * Set OVERPASS_URLS (comma-separated) to override the endpoints. Under a proxy: NODE_USE_ENV_PROXY=1.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { BBOX, classify, GridIndex, eleKey, finalize, mergeNear, missingElevations, pairWithParking, parkingQuery, promoteInns, spotsQuery, splitTile, tiles, type OsmElement, type RawLot, type Tile } from '../src/lib/discover';
import { encodeSpot, type SpotFile } from '../src/lib/spots';
import { buildTiles, type TileLot } from '../src/lib/parkingTiles';

// overpass-api.de is the maintained main instance. Mirrors can be added via OVERPASS_URLS, but a mirror
// whose database is down answers HTTP 200 with an XML error, so such endpoints are detected and skipped.
const ENDPOINTS = (process.env.OVERPASS_URLS ?? 'https://overpass-api.de/api/interpreter').split(',');
const CACHE = '.cache/overpass';
const UA = 'sunny-escape-dataset-builder (open-source hobby project)';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
mkdirSync(CACHE, { recursive: true });

const dead = new Set<string>();
const plain = (body: string) => body.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
let endpoint = 0;
async function overpass(query: string): Promise<OsmElement[]> {
  const file = `${CACHE}/${createHash('sha1').update(query).digest('hex')}.json`;
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  let lastErr = '';
  let gatewayTimeouts = 0;
  for (let attempt = 0; attempt < 6; attempt++) {
    const alive = ENDPOINTS.filter((u) => !dead.has(u));
    if (alive.length === 0) throw new Error(`all Overpass endpoints are down (${lastErr})`);
    const url = alive[endpoint % alive.length]!;
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': UA }, body: `data=${encodeURIComponent(query)}`, signal: AbortSignal.timeout(300_000) });
      const text = await res.text();
      if (res.status === 504) gatewayTimeouts++; // probably too much data for one request: the caller splits the tile
      if (res.status === 429 || res.status === 502 || res.status === 504) throw new Error(`HTTP ${res.status} (busy or too big)`);
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${plain(text)}`);
      if (text.trimStart().startsWith('<')) {
        const msg = plain(text);
        if (/open64|No such file|osm3s_osm_base/.test(msg)) dead.add(url); // database of this mirror is down
        throw new Error(`${new URL(url).host}: ${msg}`);
      }
      const json = JSON.parse(text) as { elements?: OsmElement[]; remark?: string };
      if (!Array.isArray(json.elements)) throw new Error(json.remark ?? 'no elements');
      if (json.remark) throw new Error(`${new URL(url).host}: ${json.remark}`); // e.g. query timed out / out of memory → partial result
      writeFileSync(file, JSON.stringify(json.elements));
      await sleep(1500);
      return json.elements;
    } catch (e) {
      lastErr = e instanceof Error ? e.message : String(e);
      const cause = e instanceof Error && e.cause instanceof Error ? e.cause.message : '';
      if (cause) lastErr += ` (${cause})`;
      console.log(`  attempt ${attempt + 1} failed: ${lastErr}`);
      endpoint++; // try the next endpoint, if any
      if (gatewayTimeouts >= 2) break;
      await sleep(Math.min(60_000, 5000 * 2 ** attempt));
    }
  }
  throw new Error(`Overpass failed: ${lastErr}`);
}

let skippedTiles = 0;
const MAX_SKIPPED_TILES = 4;

/**
 * Query a tile; if it keeps failing (too big / server busy), split it in four and try the pieces ONE AFTER
 * ANOTHER (parallel requests get us rate-limited). A piece that still fails at the smallest size is skipped
 * and counted; too many skipped pieces fail the whole run.
 */
async function tileElements(t: Tile, build: (t: Tile) => string, depth = 0): Promise<OsmElement[]> {
  try {
    return await overpass(build(t));
  } catch (e) {
    const msg = (e as Error).message;
    if (depth >= 3) {
      skippedTiles++;
      console.log(`  SKIPPING tile ${JSON.stringify(t)}: ${msg} (${skippedTiles}/${MAX_SKIPPED_TILES} allowed)`);
      if (skippedTiles > MAX_SKIPPED_TILES) throw e;
      return [];
    }
    console.log(`  splitting tile ${JSON.stringify(t)} (${msg}); pausing 60 s first`);
    await sleep(60_000);
    const out: OsmElement[] = [];
    for (const q of splitTile(t)) out.push(...(await tileElements(q, build, depth + 1)));
    return out;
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

type Pt = { lat: number; lon: number };
const ELE_CACHE = '.cache/elevation.json';

/** One batch of ≤100 points. OpenTopoData (EU-DEM 25 m) first, Open-Meteo for what it could not answer. */
async function elevationBatch(batch: Pt[]): Promise<(number | null)[]> {
  const get = async (url: string, key: (j: any) => (number | null)[]) => {
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const res = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(60_000) });
        if (res.ok) return key(await res.json());
        console.log(`  elevation HTTP ${res.status} (attempt ${attempt + 1})`);
      } catch (e) {
        console.log(`  elevation ${(e as Error).message} (attempt ${attempt + 1})`);
      }
      await sleep(3000 * 2 ** attempt);
    }
    return null;
  };
  const locs = batch.map((p) => `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`).join('|');
  let out = (await get(`https://api.opentopodata.org/v1/eudem25m?locations=${locs}`, (j) => (j.results as { elevation: number | null }[]).map((r) => r.elevation))) ?? batch.map(() => null);
  const gaps = out.flatMap((v, i) => (typeof v === 'number' ? [] : [i]));
  if (gaps.length > 0) {
    const sub = gaps.map((i) => batch[i]!);
    const alt = await get(`https://api.open-meteo.com/v1/elevation?latitude=${sub.map((p) => p.lat.toFixed(4)).join(',')}&longitude=${sub.map((p) => p.lon.toFixed(4)).join(',')}`, (j) => j.elevation as number[]);
    out = out.slice();
    gaps.forEach((i, k) => (out[i] = alt?.[k] ?? null));
  }
  return out;
}

async function elevations(points: Pt[]): Promise<Map<string, number>> {
  const out = new Map<string, number>(existsSync(ELE_CACHE) ? (Object.entries(JSON.parse(readFileSync(ELE_CACHE, 'utf8'))) as [string, number][]) : []);
  const todo = points.filter((p) => !out.has(eleKey(p)));
  for (let i = 0; i < todo.length; i += 100) {
    const batch = todo.slice(i, i + 100);
    (await elevationBatch(batch)).forEach((v, j) => typeof v === 'number' && out.set(eleKey(batch[j]!), v));
    if ((i / 100) % 10 === 0) {
      console.log(`elevations ${Math.min(i + 100, todo.length)}/${todo.length}`);
      writeFileSync(ELE_CACHE, JSON.stringify(Object.fromEntries(out)));
    }
    await sleep(1100); // public instances: be gentle (OpenTopoData allows 1 request/s)
  }
  writeFileSync(ELE_CACHE, JSON.stringify(Object.fromEntries(out)));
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

// Car parks for the "More parking nearby" list: only those within 1.1 km of a spot's car park are shipped.
const near = new GridIndex<RawLot>();
for (const l of b.lots) near.add(l);
const wanted = new Set<RawLot>();
for (const sp of spots) for (const { item } of near.near(sp.park, 1100)) wanted.add(item);
const tileLots: TileLot[] = [...wanted].map((l) => ({ lat: l.lat, lon: l.lon, name: l.name, fee: l.fee === 'paid' ? 'yes' : l.fee === 'free' ? 'no' : 'unknown', capacity: l.capacity ?? null, kind: l.kind ?? 0 }));
const { index, tiles: parkingTiles } = buildTiles(tileLots);
rmSync('public/parking', { recursive: true, force: true });
mkdirSync('public/parking', { recursive: true });
let tileBytes = 0;
for (const [cell, rows] of parkingTiles) {
  const body = JSON.stringify(rows);
  tileBytes += body.length;
  writeFileSync(`public/parking/${cell}.json`, body);
}
writeFileSync('public/parking/index.json', JSON.stringify(index));
console.log(`wrote ${parkingTiles.size} parking tiles, ${tileLots.length} car parks (${(tileBytes / 1024).toFixed(0)} KB)`);

const h = spots.find((s) => s.name === 'Hundwiler Höhi') ?? spots.find((s) => /hundwiler/i.test(s.name));
console.log(h ? `Hundwiler Höhi: ${h.name} ${h.ele} m, car park "${h.park.name ?? '(unnamed)'}" ${h.park.fee} at ${h.park.lat},${h.park.lon}` : 'Hundwiler Höhi NOT found');
