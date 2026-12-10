/**
 * Unit tests for the public-GPS seam — enhancement/approximate-public-gps T-4
 * Traces: FR-4 (scenarios 4.1, 4.2, 4.3) · NFR-5 · design.md §5.2 DD-4, JD-2, JD-11
 *
 * Pure over numbers and strings: this file imports nothing from `leaflet`,
 * `react`, or any component.
 */

import {
  MAX_RINGS,
  PUBLIC_GPS_CELL_DEGREES,
  SPREAD_STEP,
  spreadSharedPoints,
  type SpreadInput,
} from './public-gps';

const POINT = { lat: -6.85, long: 39.25 };

function sharing(n: number, point = POINT): SpreadInput[] {
  // Ids sort in the same order as their index, zero-padded.
  return Array.from({ length: n }, (_, i) => ({
    id: `actor-${String(i).padStart(3, '0')}`,
    gps: { ...point },
  }));
}

const key = (p: { lat: number; long: number }) =>
  `${p.lat.toFixed(9)},${p.long.toFixed(9)}`;

const offset = (p: { lat: number; long: number }) => ({
  dLat: p.lat - POINT.lat,
  dLong: p.long - POINT.long,
});

const radius = (p: { lat: number; long: number }) => {
  const { dLat, dLong } = offset(p);
  return Math.hypot(dLat, dLong);
};

describe('constants', () => {
  it('mirrors the backend cell size (0.1 degrees)', () => {
    expect(PUBLIC_GPS_CELL_DEGREES).toBe(0.1);
  });

  it('derives the spread step as 0.15 of a cell (0.015 at the default)', () => {
    expect(SPREAD_STEP).toBeCloseTo(0.015, 12);
  });

  it('caps the spread at 3 rings', () => {
    expect(MAX_RINGS).toBe(3);
  });
});

describe('spreadSharedPoints', () => {
  it('keeps a lone actor exactly on its point (scenario 4.3)', () => {
    const out = spreadSharedPoints(sharing(1));
    expect(out.get('actor-000')).toEqual(POINT);
  });

  it('leaves singletons unchanged while spreading a pair elsewhere', () => {
    const lone = { id: 'z-lone', gps: { lat: 1.05, long: 30.05 } };
    const out = spreadSharedPoints([...sharing(2), lone]);
    expect(out.get('z-lone')).toEqual({ lat: 1.05, long: 30.05 });
    expect(out.size).toBe(3);
  });

  it('skips actors without gps', () => {
    const out = spreadSharedPoints([
      { id: 'a', gps: null },
      { id: 'b' },
      { id: 'c', gps: { lat: 1, long: 2 } },
    ]);
    expect([...out.keys()]).toEqual(['c']);
  });

  it('places two actors 180 degrees apart on ring 1', () => {
    const out = spreadSharedPoints(sharing(2));
    const a = offset(out.get('actor-000')!);
    const b = offset(out.get('actor-001')!);
    expect(Math.hypot(a.dLat, a.dLong)).toBeCloseTo(0.015, 9);
    expect(Math.hypot(b.dLat, b.dLong)).toBeCloseTo(0.015, 9);
    expect(a.dLat + b.dLat).toBeCloseTo(0, 9);
    expect(a.dLong + b.dLong).toBeCloseTo(0, 9);
    expect(key(out.get('actor-000')!)).not.toBe(key(out.get('actor-001')!));
  });

  it.each([3, 6, 7, 36])('gives %i sharing actors distinct positions', (n) => {
    const out = spreadSharedPoints(sharing(n));
    expect(out.size).toBe(n);
    expect(new Set([...out.values()].map(key)).size).toBe(n);
  });

  it('fills ring 1 with 6 and puts the 7th alone on ring 2, then fills rings inner to outer', () => {
    const out = spreadSharedPoints(sharing(7));
    const radii = [...out.values()].map(radius).map((r) => Math.round(r / 0.015));
    expect(radii.sort()).toEqual([1, 1, 1, 1, 1, 1, 2]);
  });

  it('uses 6 + 12 + 18 positions on rings 1, 2, 3 for 36 actors', () => {
    const out = spreadSharedPoints(sharing(36));
    const counts: Record<number, number> = {};
    for (const p of out.values()) {
      const ring = Math.round(radius(p) / 0.015);
      counts[ring] = (counts[ring] ?? 0) + 1;
    }
    expect(counts).toEqual({ 1: 6, 2: 12, 3: 18 });
  });

  it('reuses ring-3 positions beyond capacity: 40 actors, first 36 distinct (scenario 3.2 keeps every marker)', () => {
    const out = spreadSharedPoints(sharing(40));
    expect(out.size).toBe(40);
    const ids = [...out.keys()].sort();
    const first36 = ids.slice(0, 36).map((id) => key(out.get(id)!));
    expect(new Set(first36).size).toBe(36);
    const ring3 = new Set(
      ids
        .slice(0, 36)
        .map((id) => out.get(id)!)
        .filter((p) => Math.round(radius(p) / 0.015) === 3)
        .map(key),
    );
    for (const id of ids.slice(36)) {
      const p = out.get(id)!;
      expect(Math.round(radius(p) / 0.015)).toBe(3);
      expect(ring3.has(key(p))).toBe(true);
    }
  });

  it('stays within 0.45 cells of the shared point on each axis (scenario 4.1)', () => {
    const limit = 0.45 * PUBLIC_GPS_CELL_DEGREES + 1e-9;
    for (const n of [2, 3, 7, 36, 40, 100]) {
      for (const p of spreadSharedPoints(sharing(n)).values()) {
        const { dLat, dLong } = offset(p);
        expect(Math.abs(dLat)).toBeLessThanOrEqual(limit);
        expect(Math.abs(dLong)).toBeLessThanOrEqual(limit);
      }
    }
  });

  it('gives the same output when the input order is shuffled (scenario 4.2)', () => {
    const forward: SpreadInput[] = ['c', 'a', 'e', 'b', 'd'].map((id) => ({
      id,
      gps: { ...POINT },
    }));
    const shuffled = [forward[3], forward[0], forward[4], forward[2], forward[1]];
    const a = spreadSharedPoints(forward);
    const b = spreadSharedPoints(shuffled);
    expect([...a.entries()].sort()).toEqual([...b.entries()].sort());
    for (const id of ['a', 'b', 'c', 'd', 'e']) {
      expect(a.get(id)).toEqual(b.get(id));
    }
  });

  it('orders ring slots by id, not by array position', () => {
    const out = spreadSharedPoints([
      { id: 'b', gps: { ...POINT } },
      { id: 'a', gps: { ...POINT } },
    ]);
    const reversed = spreadSharedPoints([
      { id: 'a', gps: { ...POINT } },
      { id: 'b', gps: { ...POINT } },
    ]);
    expect(out.get('a')).toEqual(reversed.get('a'));
    expect(out.get('b')).toEqual(reversed.get('b'));
  });

  it('is deterministic across calls (no randomness)', () => {
    expect([...spreadSharedPoints(sharing(20)).entries()]).toEqual([
      ...spreadSharedPoints(sharing(20)).entries(),
    ]);
  });

  it('groups only by identical gps pairs', () => {
    const out = spreadSharedPoints([
      { id: 'a', gps: { lat: 1, long: 2 } },
      { id: 'b', gps: { lat: 1, long: 3 } },
    ]);
    expect(out.get('a')).toEqual({ lat: 1, long: 2 });
    expect(out.get('b')).toEqual({ lat: 1, long: 3 });
  });

  it('derives every distance from the cell size: cell 0.05 puts the outer ring at 0.0225 (NFR-5)', () => {
    const out = spreadSharedPoints(sharing(36), 0.05);
    const radii = [...out.values()].map(radius);
    expect(Math.max(...radii)).toBeCloseTo(0.0225, 9);
    expect(Math.min(...radii)).toBeCloseTo(0.0075, 9);
  });
});
