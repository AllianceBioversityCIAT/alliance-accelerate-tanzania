/**
 * enhancement/approximate-public-gps T-4 — FR-3 scenario 3.1 (zoom cap), design §5.2 JD-10.
 *
 * Leaflet behaviour (the real zoom clamp, tiles) is unevaluable in jsdom, so
 * the gate is: (a) the constants relate correctly; (b) a static read of the
 * REAL `LeafletMap.tsx` source locks that the cap is wired into `L.map(`
 * and that markers are placed from the spread output. Leaflet is NOT mocked.
 */

import * as fs from 'fs';
import * as path from 'path';
import {
  ACTOR_ZOOM,
  FIT_MAX_ZOOM,
  PUBLIC_MAP_MAX_ZOOM,
} from './map-constants';

const LEAFLET_MAP_SOURCE = fs.readFileSync(
  path.join(__dirname, 'LeafletMap.tsx'),
  'utf8',
);

/** Returns the text of the object literal passed as 2nd argument of the first `L.map(` call. */
function lMapOptions(source: string): string {
  const call = source.indexOf('L.map(');
  expect(call).toBeGreaterThanOrEqual(0);
  const open = source.indexOf('{', call);
  expect(open).toBeGreaterThan(call);
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(open, i + 1);
    }
  }
  throw new Error('unbalanced braces after L.map(');
}

describe('public map zoom constants', () => {
  it('caps the public map at zoom 11', () => {
    expect(PUBLIC_MAP_MAX_ZOOM).toBe(11);
  });

  it('keeps the selection zoom within the cap', () => {
    expect(ACTOR_ZOOM).toBeLessThanOrEqual(PUBLIC_MAP_MAX_ZOOM);
  });

  it('keeps the fit-to-actors zoom within the cap', () => {
    expect(FIT_MAX_ZOOM).toBeLessThanOrEqual(PUBLIC_MAP_MAX_ZOOM);
  });
});

describe('LeafletMap.tsx source (static read of the real file)', () => {
  it('passes maxZoom: PUBLIC_MAP_MAX_ZOOM in the L.map( options', () => {
    expect(lMapOptions(LEAFLET_MAP_SOURCE)).toContain('maxZoom: PUBLIC_MAP_MAX_ZOOM');
  });

  it('keeps the tile layer at maxZoom: 18 (the tile server limit)', () => {
    const tile = LEAFLET_MAP_SOURCE.slice(LEAFLET_MAP_SOURCE.indexOf('L.tileLayer('));
    expect(tile.slice(0, tile.indexOf('}')) ).toContain('maxZoom: 18');
  });

  it('imports the zoom constants from map-constants instead of declaring them', () => {
    expect(LEAFLET_MAP_SOURCE).not.toMatch(/^const (ACTOR_ZOOM|FIT_MAX_ZOOM)\b/m);
    expect(LEAFLET_MAP_SOURCE).toMatch(/PUBLIC_MAP_MAX_ZOOM/);
  });

  it('places markers from the spread output', () => {
    expect(LEAFLET_MAP_SOURCE).toMatch(
      /import \{[^}]*\bspreadSharedPoints\b[^}]*\} from '@\/lib\/geo\/public-gps'/,
    );
    expect(LEAFLET_MAP_SOURCE).toMatch(/spreadSharedPoints\(/);
    expect(LEAFLET_MAP_SOURCE).toMatch(/displayPositions\.get\(/);
  });

  it('keeps fitBounds on the unspread gps', () => {
    const fit = LEAFLET_MAP_SOURCE.slice(
      LEAFLET_MAP_SOURCE.indexOf('Fit the view to the displayed actors'),
      LEAFLET_MAP_SOURCE.indexOf('Fly-to on selection change'),
    );
    expect(fit).toContain('a.gps!.lat');
    expect(fit).not.toContain('displayPositions');
  });
});
