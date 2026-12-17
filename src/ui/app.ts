import { CONFIG } from '../config';
import { DESTINATIONS, type Destination } from '../data/destinations';
import { allowedRange, formatDay, isAllowed, tomorrow } from '../lib/dates';
import { fetchElevation, geocode, nearestStation } from '../lib/geocode';
import { fetchCarMinutes } from '../lib/routing';
import { decide, type Candidate } from '../lib/rank';
import { loadStart, saveStart, type Start } from '../lib/start';
import { fastest, fetchConnections, mapLimit, type Connection } from '../lib/trains';
import { fetchSunHours } from '../lib/weather';
import { renderCard } from './cards';
import { $, h, type Child } from './dom';
import { createMap, type MapView } from './map';

export function initApp(): void {
  const day = $<HTMLInputElement>('#day');
  const tomorrowBtn = $<HTMLButtonElement>('#tomorrow');
  const status = $('#status');
  const results = $('#results');
  const startLabel = $('#start-label');
  const startForm = $<HTMLFormElement>('#start-form');
  const startQ = $<HTMLInputElement>('#start-q');
  const startDetails = $<HTMLDetailsElement>('#start-details');
  const mapEl = $('#map');

  let start: Start | null = loadStart(CONFIG.startStorageKey);
  let runId = 0;
  let map: MapView | null = null;
  const getMap = (): MapView => (map ??= createMap(mapEl));

  const { min, max } = allowedRange();
  day.min = min;
  day.max = max;
  day.value = tomorrow();

  const setStatus = (kind: string, ...content: Child[]) => {
    status.replaceChildren(h('div', { class: `msg ${kind}`, 'data-state': kind }, ...content));
  };
  const showError = (text: string) => {
    setStatus('error', text, ' ', h('button', { type: 'button', id: 'retry', class: 'ghost' }, 'Retry'));
    $('#retry').addEventListener('click', () => void run());
  };
  const showStart = () => {
    startLabel.textContent = start ? start.label : 'not set';
  };
  const askForStart = () => {
    results.replaceChildren();
    mapEl.classList.add('hidden');
    startDetails.open = true;
    setStatus('setup', h('b', {}, 'Where are you starting from?'), ' Enter an address or town once. This browser remembers it for next time.');
    startQ.focus();
  };

  async function run(): Promise<void> {
    const id = ++runId;
    const stale = () => id !== runId;
    const date = day.value;
    results.replaceChildren();
    mapEl.classList.add('hidden');

    if (!start) return askForStart();
    const s = start;
    if (!isAllowed(date)) {
      setStatus('error', `Pick a day between ${formatDay(min)} and ${formatDay(max)}.`);
      return;
    }
    setStatus('loading', `Checking the sun for ${formatDay(date)}…`);

    // 1 — forecast for start + every destination, one request
    let sun: (number | null)[];
    try {
      sun = await fetchSunHours([{ lat: s.lat, lon: s.lon, ...(s.elev !== undefined ? { elev: s.elev } : {}) }, ...DESTINATIONS.map((d) => d.sunPoint)], date);
    } catch {
      if (!stale()) showError('Could not load the weather forecast.');
      return;
    }
    if (stale()) return;
    const homeSun = sun[0];
    if (homeSun === null || homeSun === undefined) return showError('No forecast available for your start point.');

    // 2 — sunny at the start? Then just say so.
    if (decide(homeSun, []).state === 'stay-home') {
      setStatus('stay-home', h('b', {}, 'Stay put.'), ` It's sunny where you are: ${homeSun.toFixed(1)} h of sun between ${CONFIG.windowStartHour}:00 and ${CONFIG.windowEndHour}:00 on ${formatDay(date)}.`);
      return;
    }

    // 3 — travel lookups only for destinations that are sunny enough (sunniest first, capped)
    const sunny = DESTINATIONS.map((dest, i) => ({ dest, sun: sun[i + 1] ?? null }))
      .filter((x): x is { dest: Destination; sun: number } => x.sun !== null && x.sun >= CONFIG.destSunnyHours)
      .sort((a, b) => b.sun - a.sun)
      .slice(0, CONFIG.maxTravelLookups);
    const nothing = (extra = '') =>
      setStatus('none', h('b', {}, 'Nothing found.'), ` No sunny escape (≥ ${CONFIG.destSunnyHours} h of sun) within ${CONFIG.maxTravelMin / 60} h on ${formatDay(date)}.${extra ? ` ${extra}` : ''}`);
    if (!sunny.length) return nothing();

    setStatus('loading', `${sunny.length} sunny ${sunny.length === 1 ? 'place' : 'places'} on ${formatDay(date)}. Checking trains and drive times…`);
    const station = s.station;
    const [car, trains] = await Promise.all([
      fetchCarMinutes(s, sunny.map((x) => x.dest.carPoint)).catch(() => null),
      station
        ? mapLimit(sunny, CONFIG.trainConcurrency, (x) => fetchConnections(station, x.dest.station, date))
        : Promise.resolve(sunny.map(() => ({ error: new Error('No station near your start point') }))),
    ]);
    if (stale()) return;

    const notices: string[] = [];
    if (!car) notices.push('Drive times are unavailable right now, so results use train times only.');
    if (!station) notices.push('No train station found near your start point, so results use drive times only.');
    else if (trains.every((t) => 'error' in t)) notices.push('Train connections are unavailable right now, so results use drive times only.');

    // 4 — rank on the real fastest mode
    const candidates: Candidate[] = sunny.map((x, i) => {
      const t = trains[i];
      return { dest: x.dest, sunHours: x.sun, trainMin: t && !('error' in t) ? fastest(t) : null, carMin: car?.[i] ?? null };
    });
    const decision = decide(homeSun, candidates);
    if (decision.state !== 'results') return nothing(notices.join(' '));
    const items = decision.items.slice(0, CONFIG.maxResults);

    setStatus(
      'ok',
      `Grey here (${homeSun.toFixed(1)} h of sun on ${formatDay(date)}). ${decision.items.length} sunny ${decision.items.length === 1 ? 'place' : 'places'} within ${CONFIG.maxTravelMin / 60} h.`,
      ...notices.map((n) => h('div', { class: 'notice' }, n)),
    );

    // 5 — render
    const ctx = { date, startStation: station, startLat: s.lat, startLon: s.lon, homeSunHours: homeSun };
    const select = (cid: string) => {
      getMap().highlight(cid);
      const el = document.getElementById(`card-${cid}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      el?.focus({ preventScroll: true });
    };
    const byId = new Map(sunny.map((x, i) => [x.dest.id, trains[i]]));
    items.forEach((it, i) => {
      const card = renderCard(it, i + 1, ctx, select);
      const t = byId.get(it.dest.id);
      card.setTrains(!t ? new Error('missing') : 'error' in t ? t.error : (t as Connection[]));
      results.append(card.el);
    });
    mapEl.classList.remove('hidden');
    getMap().show(s, items, select);
  }

  day.addEventListener('change', () => void run());
  tomorrowBtn.addEventListener('click', () => {
    day.value = tomorrow();
    void run();
  });
  startForm.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const q = startQ.value.trim();
    if (!q) return;
    setStatus('loading', 'Looking up address…');
    try {
      const place = await geocode(q);
      if (!place) {
        setStatus('error', `Couldn't find "${q}". Try a town or full address in CH, DE, AT, IT or FR.`);
        return;
      }
      // station + elevation are best-effort; both degrade gracefully
      const [stationName, elev] = await Promise.all([nearestStation(place.lat, place.lon).catch(() => null), fetchElevation(place.lat, place.lon).catch(() => null)]);
      start = { label: place.label, lat: place.lat, lon: place.lon, ...(elev !== null ? { elev } : {}), station: stationName };
      saveStart(CONFIG.startStorageKey, start);
      startQ.value = '';
      startDetails.open = false;
      showStart();
      void run();
    } catch {
      setStatus('error', 'Address lookup failed. Please try again.');
    }
  });

  showStart();
  void run();
}
