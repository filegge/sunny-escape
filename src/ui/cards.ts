import { CONFIG } from '../config';
import type { ResultItem } from '../lib/search';
import { approach, TYPE_LABEL, type Fee } from '../lib/spots';
import { clock, fmtDuration, sbbLink } from '../lib/trains';
import { fetchParking, type ParkingLot } from '../lib/parking';
import { h } from './dom';

export interface CardCtx {
  date: string;
  startStation: string | null;
  startLat: number;
  startLon: number;
  homeSunHours: number;
}

export interface CardOpts {
  /** parking list was open before a reload */
  parkingOpen?: boolean;
  onParkingToggle?: (id: string, open: boolean) => void;
}

const sunClass = (hrs: number) => (hrs >= 5.5 ? 'sun-hi' : 'sun-mid');
export const sunColor = (hrs: number): string => (hrs >= 5.5 ? '#e8890c' : '#f2b705');
const FEE: Record<Fee, string> = { free: 'Free', paid: 'Paid', unknown: 'Fee unknown' };
const LOT_FEE: Record<ParkingLot['fee'], string> = { no: 'Free', yes: 'Paid', unknown: 'Fee unknown' };

function chip(kind: 'train' | 'car', minutes: number | null, fastest: boolean) {
  return h('span', { class: `chip${fastest ? ' fastest' : ''}`, 'data-mode': kind }, `${kind === 'train' ? 'Train' : 'Car'} `, h('b', {}, minutes === null ? '–' : fmtDuration(minutes)));
}

function renderParking(box: HTMLElement, lots: ParkingLot[] | Error) {
  box.replaceChildren();
  if (lots instanceof Error) {
    box.append(h('p', { class: 'muted', 'data-state': 'error' }, 'Parking data unavailable right now. Try again in a minute.'));
    return;
  }
  if (!lots.length) {
    box.append(h('p', { class: 'muted', 'data-state': 'empty' }, `No other mapped car parks within ${CONFIG.parkingRadiusM / 1000} km.`));
    return;
  }
  const ul = h('ul', { class: 'parking' });
  for (const l of lots) {
    const bits = [l.type, l.capacity ? `${l.capacity} spaces` : 'capacity unknown', LOT_FEE[l.fee], `${l.distanceM} m away`];
    ul.append(
      h(
        'li',
        { 'data-fee': l.fee },
        h('a', { href: `https://www.openstreetmap.org/?mlat=${l.lat}&mlon=${l.lon}#map=18/${l.lat}/${l.lon}`, target: '_blank', rel: 'noopener' }, l.name ?? 'Car park'),
        h('span', { class: 'muted' }, ` ${bits.join(' · ')}`),
      ),
    );
  }
  box.append(ul);
}

export interface Card {
  el: HTMLLIElement;
}

export function renderCard(item: ResultItem, rank: number, ctx: CardCtx, onSelect: (id: string) => void, opts: CardOpts = {}): Card {
  const s = item.spot;
  const a = approach(s);

  // — car park the trip is planned around
  const parkLine = h(
    'p',
    { class: 'park-main', 'data-fee': s.park.fee },
    h('b', {}, s.park.name ?? 'Car park'),
    ` · ${FEE[s.park.fee]} · ${a.walkMin} min walk (${(a.distM / 1000).toFixed(1)} km${a.climbM > 5 ? `, +${a.climbM} m` : ''})`,
  );

  // — trains
  const trains = h('div', { class: 'trains', 'data-state': 'ok' });
  const sbb = ctx.startStation && item.stop ? h('a', { class: 'link', href: sbbLink(ctx.startStation, item.stop, ctx.date, CONFIG.trainDepartureTime), target: '_blank', rel: 'noopener' }, 'Open in SBB') : null;
  if (!item.conns || !item.conns.length) {
    trains.dataset.state = 'error';
    trains.append(h('span', { class: 'muted' }, !ctx.startStation ? 'No station near your start. ' : item.conns ? 'No connections found. ' : 'Train connections unavailable. '));
    if (sbb) trains.append(sbb);
  } else {
    if (item.stop) trains.append(h('div', { class: 'muted' }, `To ${item.stop}, nearest stop to the car park`));
    const ul = h('ul', { class: 'conns' });
    for (const c of item.conns) {
      ul.append(h('li', {}, h('b', {}, `${clock(c.dep)} → ${clock(c.arr)}`), h('span', { class: 'muted' }, ` ${fmtDuration(c.durationMin)} · ${c.transfers === 0 ? 'direct' : `${c.transfers} change${c.transfers > 1 ? 's' : ''}`}`)));
    }
    trains.append(ul);
    if (sbb) trains.append(sbb);
  }

  // — more parking, loaded on demand
  const box = h('div', { class: 'parking-box' }, h('span', { class: 'muted' }, 'Loading parking…'));
  const details = h('details', { class: 'park' }, h('summary', {}, 'More parking nearby'), box);
  let loaded = false;
  details.addEventListener('toggle', async () => {
    opts.onParkingToggle?.(s.id, details.open);
    if (!details.open || loaded) return;
    loaded = true;
    try {
      renderParking(box, await fetchParking(s.park));
    } catch (e) {
      loaded = false; // retry on next open
      renderParking(box, e instanceof Error ? e : new Error(String(e)));
    }
  });
  if (opts.parkingOpen) details.open = true;

  const drive = new URLSearchParams({ api: '1', origin: `${ctx.startLat},${ctx.startLon}`, destination: `${s.park.lat},${s.park.lon}`, travelmode: 'driving' });
  const el = h(
    'li',
    { class: 'card', id: `card-${s.id}`, 'data-id': s.id, 'data-type': s.type, tabindex: '-1' },
    h(
      'div',
      { class: 'head' },
      h('span', { class: 'rank' }, String(rank)),
      h('div', { class: 'title' }, h('h2', {}, s.name), h('span', { class: 'muted' }, `${TYPE_LABEL[s.type]}${s.near ? ` · near ${s.near}` : ''} · ${s.ele} m`)),
      h('div', { class: `sun ${sunClass(item.sunHours)}`, 'data-sun': item.sunHours.toFixed(1) }, h('b', {}, `${item.sunHours.toFixed(1)} h`), h('span', { class: 'muted' }, `sun · +${(item.sunHours - ctx.homeSunHours).toFixed(1)} h vs start`)),
    ),
    parkLine,
    h(
      'div',
      { class: 'modes' },
      chip('train', item.trainMin, item.mode === 'train'),
      chip('car', item.carMin, item.mode === 'car'),
      h('a', { class: 'link', href: `https://www.google.com/maps/dir/?${drive.toString()}`, target: '_blank', rel: 'noopener' }, 'Route to car park'),
      h('a', { class: 'link', href: `https://www.openstreetmap.org/?mlat=${s.lat}&mlon=${s.lon}#map=15/${s.lat}/${s.lon}`, target: '_blank', rel: 'noopener' }, 'Spot on map'),
    ),
    trains,
    details,
  );
  el.addEventListener('click', () => onSelect(s.id));
  return { el };
}
