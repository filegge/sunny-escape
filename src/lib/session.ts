/**
 * Page state that survives a reload (sessionStorage: lives as long as the tab).
 * Everything here is best-effort: a missing, corrupt, old or blocked storage just means "search again".
 */
import type { SearchResult } from './search';

const P = 'sunny-escape:s1:';
type Store = Pick<Storage, 'getItem' | 'setItem'> | undefined;
const store = (): Store => {
  try {
    return globalThis.sessionStorage;
  } catch {
    return undefined;
  }
};

function read<T>(key: string, ok: (x: unknown) => x is T, st: Store = store()): T | null {
  try {
    const raw = st?.getItem(P + key);
    if (!raw) return null;
    const v: unknown = JSON.parse(raw);
    return ok(v) ? v : null;
  } catch {
    return null;
  }
}
function write(key: string, value: unknown, st: Store = store()): void {
  try {
    st?.setItem(P + key, JSON.stringify(value));
  } catch {
    /* quota or disabled */
  }
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

// ── selected day ──
export const loadDay = (st?: Store): string | null => read('day', (x): x is string => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x), st);
export const saveDay = (day: string, st?: Store): void => write('day', day, st);

// ── last results, one entry per (start, day) ──
export const resultKey = (lat: number, lon: number, date: string): string => `res:${date}:${lat.toFixed(4)},${lon.toFixed(4)}`;

export interface Stored {
  at: number;
  result: SearchResult;
}
const isStored = (x: unknown): x is Stored => {
  if (!isObj(x) || typeof x.at !== 'number' || !isObj(x.result)) return false;
  const r = x.result;
  if (typeof r.homeSun !== 'number') return false;
  if (r.state === 'stay-home') return true;
  if (r.state === 'none') return Array.isArray(r.notices);
  return r.state === 'results' && Array.isArray(r.notices) && Array.isArray(r.items) && r.items.every((i) => isObj(i) && isObj(i.spot) && typeof i.spot.id === 'string');
};
export const loadResult = (key: string, st?: Store): Stored | null => read(key, isStored, st);
export const saveResult = (key: string, result: SearchResult, now = Date.now(), st?: Store): void => write(key, { at: now, result } satisfies Stored, st);

// ── what the user was doing on the page ──
export interface Ui {
  /** the start+day the rest refers to; ignored for a different search */
  key: string;
  open: string[];
  selected: string | null;
  scrollY: number;
}
const isUi = (x: unknown): x is Ui =>
  isObj(x) && typeof x.key === 'string' && Array.isArray(x.open) && x.open.every((o) => typeof o === 'string') && (x.selected === null || typeof x.selected === 'string') && typeof x.scrollY === 'number' && Number.isFinite(x.scrollY);
export const loadUi = (key: string, st?: Store): Ui | null => {
  const u = read('ui', isUi, st);
  return u && u.key === key ? u : null;
};
export const saveUi = (ui: Ui, st?: Store): void => write('ui', ui, st);
