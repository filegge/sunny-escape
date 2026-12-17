import { CONFIG } from '../config';
import { allowedRange, formatDay, isAllowed, tomorrow } from '../lib/dates';
import { fetchElevation, geocode, nearestStation } from '../lib/geocode';
import { runSearch, type SearchResult } from '../lib/search';
import { loadDay, loadResult, loadUi, resultKey, saveDay, saveResult, saveUi } from '../lib/session';
import { loadSpots } from '../lib/spots';
import { loadStart, saveStart, type Start } from '../lib/start';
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

  // what the user has done on the current result page (survives a reload via sessionStorage)
  let key = '';
  let open = new Set<string>();
  let selected: string | null = null;
  let ready = false; // scroll positions are only recorded once results are on screen

  const { min, max } = allowedRange();
  day.min = min;
  day.max = max;
  const storedDay = loadDay();
  day.value = storedDay && isAllowed(storedDay) ? storedDay : tomorrow();

  const persistUi = () => {
    if (ready && key) saveUi({ key, open: [...open], selected, scrollY: Math.round(window.scrollY) });
  };
  history.scrollRestoration = 'manual'; // the page restores its own position once the results are drawn
  let scrollTimer: number | undefined;
  window.addEventListener('scroll', () => {
    window.clearTimeout(scrollTimer);
    scrollTimer = window.setTimeout(persistUi, 150);
  });
  window.addEventListener('pagehide', persistUi);

  const setStatus = (kind: string, ...content: Child[]) => {
    status.replaceChildren(h('div', { class: `msg ${kind}`, 'data-state': kind }, ...content));
  };
  const showError = (text: string) => {
    ready = false;
    setStatus('error', text, ' ', h('button', { type: 'button', id: 'retry', class: 'ghost' }, 'Retry'));
    $('#retry').addEventListener('click', () => void run({ force: true }));
  };
  const showStart = () => {
    startLabel.textContent = start ? start.label : 'not set';
  };
  const askForStart = () => {
    ready = false;
    results.replaceChildren();
    mapEl.classList.add('hidden');
    startDetails.open = true;
    setStatus('setup', h('b', {}, 'Where are you starting from?'), ' Enter an address or town once. This browser remembers it for next time.');
    startQ.focus();
  };

  function render(r: SearchResult, date: string, s: Start, savedAt?: number): void {
    results.replaceChildren();
    mapEl.classList.add('hidden');
    ready = false;
    if (r.state === 'stay-home') {
      setStatus('stay-home', h('b', {}, 'Stay put.'), ` It's sunny where you are: ${r.homeSun.toFixed(1)} h of sun between ${CONFIG.windowStartHour}:00 and ${CONFIG.windowEndHour}:00 on ${formatDay(date)}.`);
      ready = true;
      return;
    }
    const notices = r.notices.map((n) => h('div', { class: 'notice' }, n));
    if (r.state === 'none') {
      setStatus('none', h('b', {}, 'Nothing found.'), ` No sunny escape (≥ ${CONFIG.destSunnyHours} h of sun) within ${CONFIG.maxTravelMin / 60} h on ${formatDay(date)}.`, ...notices);
      ready = true;
      return;
    }
    const age = savedAt ? h('div', { class: 'notice', id: 'saved' }, `Saved results from ${new Date(savedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}. `, h('button', { type: 'button', id: 'refresh', class: 'ghost' }, 'Refresh')) : null;
    setStatus('ok', `Grey here (${r.homeSun.toFixed(1)} h of sun on ${formatDay(date)}). ${r.items.length} sunny ${r.items.length === 1 ? 'spot' : 'spots'} within ${CONFIG.maxTravelMin / 60} h, best first.`, ...notices, age);
    if (savedAt) $('#refresh').addEventListener('click', () => void run({ force: true }));

    const ctx = { date, startStation: s.station, startLat: s.lat, startLon: s.lon, homeSunHours: r.homeSun };
    const select = (id: string) => {
      selected = id;
      getMap().highlight(id);
      const el = document.getElementById(`card-${id}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      el?.focus({ preventScroll: true });
      persistUi();
    };
    r.items.forEach((it, i) => {
      results.append(
        renderCard(it, i + 1, ctx, select, {
          parkingOpen: open.has(it.spot.id),
          onParkingToggle: (id, isOpen) => {
            if (isOpen) open.add(id);
            else open.delete(id);
            persistUi();
          },
        }).el,
      );
    });
    mapEl.classList.remove('hidden');
    getMap().show(s, r.items, select);
    if (selected) getMap().highlight(selected);
  }

  async function run(opts: { force?: boolean } = {}): Promise<void> {
    const id = ++runId;
    const stale = () => id !== runId;
    const date = day.value;
    ready = false;
    results.replaceChildren();
    mapEl.classList.add('hidden');

    if (!start) return askForStart();
    const s = start;
    if (!isAllowed(date)) {
      setStatus('error', `Pick a day between ${formatDay(min)} and ${formatDay(max)}.`);
      return;
    }
    saveDay(date);

    const newKey = resultKey(s.lat, s.lon, date);
    const ui = loadUi(newKey);
    key = newKey;
    open = new Set(ui?.open ?? []);
    selected = ui?.selected ?? null;
    const restoreScroll = () => ui && requestAnimationFrame(() => window.scrollTo(0, ui.scrollY));

    // same start + day as before (e.g. after a reload): redraw from this tab's saved results, no API calls
    const saved = opts.force ? null : loadResult(newKey);
    if (saved) {
      render(saved.result, date, s, saved.at);
      ready = true;
      restoreScroll();
      return;
    }
    if (opts.force) {
      open = new Set();
      selected = null;
    }

    setStatus('loading', `Checking the sun for ${formatDay(date)}…`);
    let result: SearchResult;
    try {
      const spots = await loadSpots();
      result = await runSearch({ lat: s.lat, lon: s.lon, ...(s.elev !== undefined ? { elev: s.elev } : {}), station: s.station }, date, spots, (msg) => !stale() && setStatus('loading', msg));
    } catch {
      if (!stale()) showError('Could not load the weather forecast or spot list.');
      return;
    }
    if (stale()) return;
    saveResult(newKey, result);
    render(result, date, s);
    ready = true;
    restoreScroll();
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
