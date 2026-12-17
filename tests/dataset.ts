import { mkSpot } from './helpers';
import type { Spot } from '../src/lib/spots';

/** Synthetic spots for the browser tests. Each sits in its own 20 km cell, except Bravo + Hidden Hill (same cell, 7 km apart). */
export const SPOTS: Record<string, Spot> = {
  alpha: mkSpot({ name: 'Alpha Peak', type: 'peak', lat: 47.05, lon: 8.5, ele: 1800, near: 'Seedorf', park: { name: 'Alpha car park', lat: 47.045, lon: 8.5, ele: 1000, fee: 'free' } }),
  bravo: mkSpot({ name: 'Bravo Viewpoint', type: 'viewpoint', lat: 47.2, lon: 9.2, ele: 1500, near: 'Bravodorf', park: { name: 'Bravo car park', lat: 47.198, lon: 9.2, ele: 1300, fee: 'paid' } }),
  hidden: mkSpot({ name: 'Hidden Hill', type: 'peak', lat: 47.245, lon: 9.135, ele: 1305, near: 'Hundtal', park: { name: null, lat: 47.24, lon: 9.12, ele: 1050, fee: 'unknown' } }),
  charlie: mkSpot({ name: 'Charlie Inn', type: 'inn', lat: 47.3, lon: 8.62, ele: 900, near: 'Charlieberg', park: { name: 'Charlie lot', lat: 47.298, lon: 8.62, ele: 880, fee: 'paid' } }),
  delta: mkSpot({ name: 'Delta Town', type: 'town', lat: 46.8, lon: 9.3, ele: 600, near: '', park: { name: 'Delta P1', lat: 46.8, lon: 9.298, ele: 598, fee: 'paid' } }),
  echo: mkSpot({ name: 'Echo Hill', type: 'peak', lat: 47.55, lon: 8.9, ele: 1100, near: 'Echo', park: { name: 'Echo car park', lat: 47.548, lon: 8.9, ele: 900, fee: 'free' } }),
  foxtrot: mkSpot({ name: 'Foxtrot Peak', type: 'peak', lat: 47.5, lon: 8.15, ele: 1000, near: 'Fox', park: { name: 'Fox lot', lat: 47.498, lon: 8.15, ele: 800, fee: 'free' } }),
  golf: mkSpot({ name: 'Golf Peak', type: 'peak', lat: 46.95, lon: 8.0, ele: 1600, near: 'Golfen', park: { name: 'Golf lot', lat: 46.948, lon: 8.0, ele: 1200, fee: 'free' } }),
  hotel: mkSpot({ name: 'Hotel High', type: 'peak', lat: 46.6, lon: 8.5, ele: 2100, near: 'Hotelen', park: { name: 'Hotel pass lot', lat: 46.598, lon: 8.5, ele: 1900, fee: 'free' } }),
  grey: mkSpot({ name: 'Grey Peak', type: 'peak', lat: 47.4, lon: 9.6, ele: 1200, near: 'Greyen', park: { name: 'Grey lot', lat: 47.398, lon: 9.6, ele: 1000, fee: 'free' } }),
  far: mkSpot({ name: 'Far Peak', type: 'peak', lat: 45.9, lon: 7.0, ele: 1900, near: 'Faraway', park: { name: 'Far lot', lat: 45.898, lon: 7.0, ele: 1500, fee: 'free' } }),
};
export const ALL_SPOTS: Spot[] = Object.values(SPOTS);
