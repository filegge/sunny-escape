import { CONFIG } from '../config';
import type { RankedItem } from '../lib/rank';
import { clock, fmtDuration, sbbLink, type Connection } from '../lib/trains';
import { fetchParking, type ParkingLot } from '../lib/parking';
import { h } from './dom';

export interface CardCtx {
  date: string;
  /** null when the start has no station (custom start without a nearby one) */
  startStation: string | null;
  startLat: number;
  startLon: number;
  /** sun hours at the start point, to show the gain per destination */
  homeSunHours: number;
}

export interface Card {
  el: HTMLLIElement;
  setTrains(result: Connection[] | Error): void;
}

const sunClass = (hrs: number) => (hrs >= 5.5 ? 'sun-hi' : hrs >= 4 ? 'sun-mid' : 'sun-lo');
const fmtHours = (x: number) => `${x.toFixed(1)} h`;

export function sunColor(hrs: number): string {
  return hrs >= 5.5 ? '#e8890c' : '#f2b705';
}

function modeChip(kind: 'train' | 'car', minutes: number | null, fastest: boolean) {
  const label = kind === 'train' ? 'Train' : 'Car';
  return h(
    'span',
    { class: `chip${fastest ? ' fastest' : ''}`, 'data-mode': kind },
    `${label} `,
    h('b', {}, minutes === null ? '–' : fmtDuration(minutes)),
  );
}

function drivingLink(ctx: CardCtx, item: RankedItem): string {
  const q = new URLSearchParams({
    api: '1',
    origin: `${ctx.startLat},${ctx.startLon}`,
    destination: `${item.dest.carPoint.lat},${item.dest.carPoint.lon}`,
    travelmode: 'driving',
  });
  return `https://www.google.com/maps/dir/?${q.toString()}`;
}

function renderParking(box: HTMLElement, lots: ParkingLot[] | Error) {
  box.replaceChildren();
  if (lots instanceof Error) {
    box.append(h('p', { class: 'muted', 'data-state': 'error' }, 'Parking data unavailable right now. Try again in a minute.'));
    return;
  }
  if (!lots.length) {
    box.append(h('p', { class: 'muted', 'data-state': 'empty' }, `No mapped car parks within ${CONFIG.parkingRadiusM / 1000} km. Plan to park in the village.`));
    return;
  }
  const ul = h('ul', { class: 'parking' });
  for (const l of lots) {
    const fee = l.fee === 'yes' ? 'Paid' : l.fee === 'no' ? 'Free' : 'Fee unknown';
    const bits = [l.type, l.capacity ? `${l.capacity} spaces` : 'capacity unknown', fee, `${l.distanceM} m away`];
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

export function renderCard(item: RankedItem, rank: number, ctx: CardCtx, onSelect: (id: string) => void): Card {
  const d = item.dest;
  const trainsBox = h('div', { class: 'trains', 'data-state': 'loading' }, h('span', { class: 'muted' }, 'Loading connections…'));
  const parkingBox = h('div', { class: 'parking-box' }, h('span', { class: 'muted' }, 'Loading parking…'));
  let parkingLoaded = false;

  const details = h('details', { class: 'park' }, h('summary', {}, 'Parking by car'), parkingBox);
  details.addEventListener('toggle', async () => {
    if (!details.open || parkingLoaded) return;
    parkingLoaded = true;
    try {
      renderParking(parkingBox, await fetchParking(d.carPoint));
    } catch (e) {
      parkingLoaded = false; // allow retry on next open
      renderParking(parkingBox, e instanceof Error ? e : new Error(String(e)));
    }
  });

  const gain = item.sunHours - ctx.homeSunHours;
  const el = h(
    'li',
    { class: 'card', id: `card-${d.id}`, 'data-id': d.id, tabindex: '-1' },
    h(
      'div',
      { class: 'head' },
      h('span', { class: 'rank' }, String(rank)),
      h('div', { class: 'title' }, h('h2', {}, d.name), h('span', { class: 'muted' }, `${d.region}${d.country !== 'CH' ? ` · ${d.country}` : ''}`)),
      h('div', { class: `sun ${sunClass(item.sunHours)}`, 'data-sun': item.sunHours.toFixed(1) }, h('b', {}, fmtHours(item.sunHours)), h('span', { class: 'muted' }, `sun · +${gain.toFixed(1)} h vs start`)),
    ),
    d.note ? h('p', { class: 'note' }, d.note) : null,
    h(
      'div',
      { class: 'modes' },
      modeChip('train', item.trainMin, item.mode === 'train'),
      modeChip('car', item.carMin, item.mode === 'car'),
      h('a', { class: 'link', href: drivingLink(ctx, item), target: '_blank', rel: 'noopener' }, 'Route'),
    ),
    trainsBox,
    details,
  );
  el.addEventListener('click', () => onSelect(d.id));

  return {
    el,
    setTrains(result) {
      trainsBox.replaceChildren();
      const link =
        ctx.startStation !== null
          ? h('a', { class: 'link', href: sbbLink(ctx.startStation, d.station, ctx.date, CONFIG.trainDepartureTime), target: '_blank', rel: 'noopener' }, 'Open in SBB')
          : null;
      if (result instanceof Error || !result.length) {
        trainsBox.dataset.state = 'error';
        trainsBox.append(h('span', { class: 'muted' }, result instanceof Error ? 'Train connections unavailable. ' : 'No connections found. '));
        if (link) trainsBox.append(link);
        return;
      }
      trainsBox.dataset.state = 'ok';
      const ul = h('ul', { class: 'conns' });
      for (const c of result) {
        ul.append(
          h(
            'li',
            {},
            h('b', {}, `${clock(c.dep)} → ${clock(c.arr)}`),
            h('span', { class: 'muted' }, ` ${fmtDuration(c.durationMin)} · ${c.transfers === 0 ? 'direct' : `${c.transfers} change${c.transfers > 1 ? 's' : ''}`}`),
          ),
        );
      }
      trainsBox.append(ul);
      if (link) trainsBox.append(link);
    },
  };
}
