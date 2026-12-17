import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../src/config';
import { NoStartForecast, runSearch, type Deps, type StartPoint } from '../../src/lib/search';
import type { Spot } from '../../src/lib/spots';
import type { Connection } from '../../src/lib/trains';
import type { WeatherPoint } from '../../src/lib/weather';
import { mkSpot } from '../helpers';

const START: StartPoint = { lat: 47.3779, lon: 8.5403, station: 'Zürich HB' };
const DATE = '2026-12-17';
const conn = (min: number): Connection[] => [{ dep: `${DATE}T08:07:00+0100`, arr: `${DATE}T09:57:00+0100`, durationMin: min, transfers: 0, products: ['IR'] }];

interface Plan {
  sun?: Record<string, number>; // by spot id
  homeSun?: number | null;
  carMin?: Record<string, number | null>;
  trainMin?: Record<string, number>; // by stop name (= `stop-<id>`)
  failCar?: boolean;
  failConns?: boolean;
  noStopFor?: string[];
}
function fakes(spots: Spot[], plan: Plan) {
  const calls = { sun: [] as WeatherPoint[][], car: [] as number[], station: 0, conns: [] as { from: string; to: string }[] };
  const byPoint = new Map(spots.map((s) => [`${s.lat},${s.lon}`, s]));
  const byPark = new Map(spots.map((s) => [`${s.park.lat},${s.park.lon}`, s]));
  const deps: Deps = {
    sun: async (points) => {
      calls.sun.push(points);
      return points.map((p, i) => {
        if (calls.sun.length === 1 && i === 0) return plan.homeSun === undefined ? 1 : plan.homeSun;
        const s = byPoint.get(`${p.lat},${p.lon}`);
        return s ? (plan.sun?.[s.id] ?? 1) : 1;
      });
    },
    car: async (_from, to) => {
      calls.car.push(to.length);
      if (plan.failCar) throw new Error('osrm');
      return to.map((p) => {
        const s = byPark.get(`${p.lat},${p.lon}`)!;
        return plan.carMin && s.id in plan.carMin ? plan.carMin[s.id]! : 60;
      });
    },
    station: async (lat, lon) => {
      calls.station++;
      const s = byPark.get(`${lat},${lon}`)!;
      return plan.noStopFor?.includes(s.id) ? null : `stop-${s.id}`;
    },
    conns: async (from, to) => {
      calls.conns.push({ from, to });
      if (plan.failConns) throw new Error('sbb');
      return conn(plan.trainMin?.[to] ?? 200);
    },
  };
  return { deps, calls };
}

// area A (sunny), area B (grey, ≈ 40 km away), one spot beyond 130 km
const A1 = mkSpot({ lat: 47.3, lon: 8.8, ele: 1500, name: 'A1' });
const A2 = mkSpot({ lat: 47.3, lon: 8.9, ele: 1200, name: 'A2', type: 'viewpoint' });
const A3 = mkSpot({ lat: 47.29, lon: 8.82, ele: 900, name: 'A3', type: 'inn' });
const B1 = mkSpot({ lat: 47.0, lon: 9.0, ele: 1800, name: 'B1' });
const FAR = mkSpot({ lat: 45.9, lon: 7.0, ele: 1800, name: 'FAR' });
const ALL = [A1, A2, A3, B1, FAR];

describe('runSearch', () => {
  it('two-stage forecast: coarse = start + one per area; fine = only spots of sunny areas; far spots never queried', async () => {
    const { deps, calls } = fakes(ALL, { sun: { [A1.id]: 6, [A2.id]: 5, [A3.id]: 3.9 }, carMin: { [A1.id]: 50, [A2.id]: 70 } });
    const r = await runSearch(START, DATE, ALL, () => {}, deps);

    expect(calls.sun).toHaveLength(2);
    const coarse = calls.sun[0]!;
    expect(coarse[0]).toMatchObject({ lat: START.lat, lon: START.lon });
    expect(coarse).toHaveLength(1 + 2); // start + area A + area B (FAR is outside the radius)
    expect(coarse.some((p) => p.lat === FAR.lat)).toBe(false);
    // B's representative is grey → its spots are not forecast again; A's are
    const fine = calls.sun[1]!;
    expect(fine.map((p) => p.lat).sort()).toEqual([A1.lat, A2.lat, A3.lat].sort());
    expect(fine.every((p) => typeof p.elev === 'number')).toBe(true);

    // A3 is under 4 h → no travel lookups for it
    expect(calls.car).toEqual([2]);
    expect(calls.station).toBe(2);

    expect(r.state).toBe('results');
    if (r.state !== 'results') return;
    expect(r.items.map((i) => i.spot.name)).toEqual(['A1', 'A2']); // 6 − 1.5·50/60 = 4.75 > 5 − 1.5·70/60 = 3.25
    expect(r.items[0]).toMatchObject({ mode: 'car', travelMin: 50, stop: `stop-${A1.id}` });
    expect(r.items[0]?.conns).toHaveLength(1);
  });

  it('coarse threshold is 3 h (below the final 4 h): a 3.5 h representative still earns a closer look, 2.9 h does not', async () => {
    // A1 is the highest spot of its area, so it represents the area in the coarse step
    const lower = fakes(ALL, { sun: { [A1.id]: 3.5, [A2.id]: 5.5 }, carMin: { [A2.id]: 60 } });
    const r = await runSearch(START, DATE, ALL, () => {}, lower.deps);
    expect(lower.calls.sun).toHaveLength(2);
    expect(r.state === 'results' && r.items.map((i) => i.spot.name)).toEqual(['A2']);

    const grey = fakes(ALL, { sun: { [A1.id]: 2.9, [A2.id]: 5.5 } });
    expect((await runSearch(START, DATE, ALL, () => {}, grey.deps)).state).toBe('none');
    expect(grey.calls.sun).toHaveLength(1);
  });

  it('start already sunny → stay put after ONE request', async () => {
    const { deps, calls } = fakes(ALL, { homeSun: 3.0 });
    expect(await runSearch(START, DATE, ALL, () => {}, deps)).toEqual({ state: 'stay-home', homeSun: 3 });
    expect(calls.sun).toHaveLength(1);
    expect(calls.car).toHaveLength(0);
  });

  it('grey everywhere → none after one request', async () => {
    const { deps, calls } = fakes(ALL, {});
    expect(await runSearch(START, DATE, ALL, () => {}, deps)).toMatchObject({ state: 'none' });
    expect(calls.sun).toHaveLength(1);
  });

  it('sunny area but no spot reaches 4 h → none, no travel lookups', async () => {
    const { deps, calls } = fakes(ALL, { sun: { [A1.id]: 3.2, [A2.id]: 3.0 } });
    expect(await runSearch(START, DATE, ALL, () => {}, deps)).toMatchObject({ state: 'none' });
    expect(calls.car).toHaveLength(0);
  });

  it('a spot whose forecast is missing is ignored', async () => {
    const { deps } = fakes(ALL, { sun: { [A1.id]: 6, [A2.id]: 5 } });
    const orig = deps.sun;
    deps.sun = async (p, d) => (await orig(p, d)).map((v, i, a) => (a.length === 3 && i === 1 ? null : v));
    const r = await runSearch(START, DATE, ALL, () => {}, deps);
    expect(r.state).toBe('none'); // the single coarse rep for A came back null
  });

  it('drive times down → notice, ranks on live train times', async () => {
    const { deps } = fakes(ALL, { sun: { [A1.id]: 6, [A2.id]: 5 }, failCar: true, trainMin: { [`stop-${A1.id}`]: 100, [`stop-${A2.id}`]: 60 } });
    const r = await runSearch(START, DATE, ALL, () => {}, deps);
    expect(r.state === 'results' && r.notices.join()).toContain('train times only');
    // A1: 6 − 1.5·100/60 = 3.5 ; A2: 5 − 1.5 = 3.5 → tie broken by the shorter trip: A2 first
    expect(r.state === 'results' && r.items.map((i) => i.spot.name)).toEqual(['A2', 'A1']);
    expect(r.state === 'results' && r.items.every((i) => i.mode === 'train')).toBe(true);
  });

  it('no station at the start → notice, drive times only, no station or connection calls', async () => {
    const { deps, calls } = fakes(ALL, { sun: { [A1.id]: 6, [A2.id]: 5 }, carMin: { [A1.id]: 50, [A2.id]: 70 } });
    const r = await runSearch({ ...START, station: null }, DATE, ALL, () => {}, deps);
    expect(calls.station).toBe(0);
    expect(calls.conns).toHaveLength(0);
    expect(r.state === 'results' && r.notices.join()).toContain('No train station found near your start point');
    expect(r.state === 'results' && r.items.map((i) => [i.spot.name, i.conns])).toEqual([['A1', null], ['A2', null]]);
  });

  it('every train lookup fails → notice, ranked by car; a spot with no stop keeps no connections', async () => {
    const { deps } = fakes(ALL, { sun: { [A1.id]: 6, [A2.id]: 5 }, failConns: true, carMin: { [A1.id]: 50, [A2.id]: 70 } });
    const r = await runSearch(START, DATE, ALL, () => {}, deps);
    expect(r.state === 'results' && r.notices.join()).toContain('Train connections are unavailable');
    expect(r.state === 'results' && r.items).toHaveLength(2);
    // the stop is kept, so the card can still offer the SBB link
    expect(r.state === 'results' && r.items.map((i) => [i.stop, i.conns])).toEqual([[`stop-${A1.id}`, null], [`stop-${A2.id}`, null]]);

    const { deps: d2 } = fakes(ALL, { sun: { [A1.id]: 6, [A2.id]: 5 }, noStopFor: [A1.id], carMin: { [A1.id]: 50, [A2.id]: 70 } });
    const r2 = await runSearch(START, DATE, ALL, () => {}, d2);
    expect(r2.state === 'results' && r2.items[0]).toMatchObject({ stop: null, trainMin: null });
  });

  it('train beats car when it is faster, and can lift a car-slow spot over the limit', async () => {
    const { deps } = fakes(ALL, { sun: { [A1.id]: 6, [A2.id]: 5 }, carMin: { [A1.id]: 170, [A2.id]: 60 }, trainMin: { [`stop-${A1.id}`]: 90 } });
    const r = await runSearch(START, DATE, ALL, () => {}, deps);
    expect(r.state === 'results' && r.items.find((i) => i.spot.name === 'A1')).toMatchObject({ mode: 'train', travelMin: 90 });
  });

  it('start forecast missing → NoStartForecast', async () => {
    const { deps } = fakes(ALL, { homeSun: null });
    await expect(runSearch(START, DATE, ALL, () => {}, deps)).rejects.toBeInstanceOf(NoStartForecast);
  });

  it('a forecast failure propagates (the UI shows Retry)', async () => {
    const deps: Deps = { ...fakes(ALL, {}).deps, sun: async () => Promise.reject(new Error('down')) };
    await expect(runSearch(START, DATE, ALL, () => {}, deps)).rejects.toThrow('down');
  });

  it('winter: a high car park is excluded in December, allowed in July', async () => {
    const high = mkSpot({ lat: 47.31, lon: 8.81, ele: 2100, name: 'HIGH', park: { ele: 1900 } });
    const set = [A1, high];
    const plan: Plan = { sun: { [A1.id]: 5, [high.id]: 6 }, carMin: { [A1.id]: 60, [high.id]: 50 } };
    const dec = await runSearch(START, '2026-12-17', set, () => {}, fakes(set, plan).deps);
    expect(dec.state === 'results' && dec.items.map((i) => i.spot.name)).toEqual(['A1']);
    const jul = await runSearch(START, '2026-07-15', set, () => {}, fakes(set, plan).deps);
    expect(jul.state === 'results' && jul.items.map((i) => i.spot.name)).toEqual(['HIGH']); // 5 km dedupe keeps the better one
  });

  it('one result per 5 km: the better spot wins', async () => {
    const { deps } = fakes([A1, A3], { sun: { [A1.id]: 6, [A3.id]: 5.5 } });
    const r = await runSearch(START, DATE, [A1, A3], () => {}, deps);
    expect(r.state === 'results' && r.items.map((i) => i.spot.name)).toEqual(['A1']);
  });

  it('big datasets stay inside the API budget', async () => {
    const lots: Spot[] = [];
    for (let i = 0; i < 40; i++) for (let j = 0; j < 40; j++) lots.push(mkSpot({ lat: 46.9 + i * 0.03, lon: 8.0 + j * 0.04, ele: 800 + ((i * j) % 900), type: (['peak', 'viewpoint', 'inn', 'town'] as const)[(i + j) % 4] }));
    const sun = Object.fromEntries(lots.map((s) => [s.id, 5.5]));
    const { deps, calls } = fakes(lots, { sun, carMin: {} });
    const r = await runSearch(START, DATE, lots, () => {}, deps);
    expect(calls.sun).toHaveLength(2);
    expect(calls.sun[0]!.length).toBeLessThanOrEqual(200);
    expect(calls.sun[1]!.length).toBeLessThanOrEqual(CONFIG.fineSpots);
    expect(calls.sun[0]!.length + calls.sun[1]!.length).toBeLessThanOrEqual(400);
    expect(calls.car[0]).toBeLessThanOrEqual(CONFIG.maxTravelLookups);
    expect(calls.station).toBeLessThanOrEqual(CONFIG.trainLookups);
    expect(calls.conns.length).toBeLessThanOrEqual(CONFIG.trainLookups);
    expect(r.state === 'results' && r.items.length).toBeLessThanOrEqual(CONFIG.maxResults);
  });
});
