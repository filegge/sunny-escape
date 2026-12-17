import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { RankedItem } from '../lib/rank';
import { sunColor } from './cards';

export interface MapView {
  show(start: { lat: number; lon: number; label: string }, items: RankedItem[], onSelect: (id: string) => void): void;
  clear(): void;
  highlight(id: string): void;
}

export function createMap(container: HTMLElement): MapView {
  const map = L.map(container, { zoomControl: true, scrollWheelZoom: false }).setView([47.2, 8.5], 8);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 17,
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);

  const layer = L.layerGroup().addTo(map);
  const markers = new Map<string, L.CircleMarker>();

  return {
    show(start, items, onSelect) {
      layer.clearLayers();
      markers.clear();
      const pts: L.LatLngExpression[] = [[start.lat, start.lon]];
      L.circleMarker([start.lat, start.lon], { radius: 8, color: '#1d3557', fillColor: '#1d3557', fillOpacity: 1, className: 'home-marker' })
        .bindTooltip(`Start: ${start.label}`)
        .addTo(layer);
      items.forEach((it, i) => {
        const p: L.LatLngTuple = [it.dest.sunPoint.lat, it.dest.sunPoint.lon];
        pts.push(p);
        const m = L.circleMarker(p, { radius: 10, color: '#7a4a00', weight: 1.5, fillColor: sunColor(it.sunHours), fillOpacity: 0.95, className: 'sun-marker' })
          .bindTooltip(`${i + 1}. ${it.dest.name} · ${it.sunHours.toFixed(1)} h sun`)
          .on('click', () => onSelect(it.dest.id))
          .addTo(layer);
        markers.set(it.dest.id, m);
      });
      map.invalidateSize();
      map.fitBounds(L.latLngBounds(pts), { padding: [28, 28], maxZoom: 11 });
    },
    clear() {
      layer.clearLayers();
      markers.clear();
    },
    highlight(id) {
      markers.forEach((m, k) => m.setStyle({ weight: k === id ? 4 : 1.5, color: k === id ? '#c1121f' : '#7a4a00' }));
      const m = markers.get(id);
      if (m) m.bringToFront();
    },
  };
}
