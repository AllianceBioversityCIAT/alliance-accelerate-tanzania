/**
 * Unit tests for encodeFilters / decodeFilters — T-2
 * Traces: FR-2, NFR-7, design.md §5.3
 *
 * Covers:
 *   (a) encode→decode identity for a full filter set (all handled fields)
 *   (b) empty / undefined fields are omitted from URLSearchParams
 *   (c) a stale bookmark's retired capacityMin/capacityMax params are ignored,
 *       never an error and never a key on the parsed object (pabra-display-changes P-8)
 */

import { encodeFilters, decodeFilters } from './filters-url';
import type { ActorsQuery } from '@/lib/api/actors';

// ---------------------------------------------------------------------------
// (a) Encode → decode identity for a full filter set
// ---------------------------------------------------------------------------

describe('encodeFilters / decodeFilters round-trip', () => {
  it('round-trips a full filter set back to the original object', () => {
    const q: ActorsQuery = {
      crop: 'sorghum',
      role: 'seed_company',
      country: 'TZ',
      region: 'Dodoma',
      district: 'Dodoma Urban',
      search: 'green',
    };

    const result = decodeFilters(encodeFilters(q));
    expect(result).toEqual(q);
  });

  it('round-trips a partial filter set (only some fields set)', () => {
    const q: ActorsQuery = {
      crop: 'common_bean',
      role: 'ngo',
    };

    const result = decodeFilters(encodeFilters(q));
    expect(result).toEqual(q);
  });
});

// ---------------------------------------------------------------------------
// (b) Empty / undefined fields are omitted from URLSearchParams
// ---------------------------------------------------------------------------

describe('encodeFilters — omits empty / undefined fields', () => {
  it('produces empty URLSearchParams when the query is empty', () => {
    const params = encodeFilters({});
    expect(params.toString()).toBe('');
  });

  it('omits string fields that are empty strings', () => {
    const q: ActorsQuery = { crop: '', role: 'ngo', region: '' };
    const params = encodeFilters(q);

    expect(params.has('crop')).toBe(false);
    expect(params.has('region')).toBe(false);
    expect(params.get('role')).toBe('ngo');
  });

  it('omits string fields that are undefined', () => {
    const q: ActorsQuery = { search: undefined, district: 'Mwanza' };
    const params = encodeFilters(q);

    expect(params.has('search')).toBe(false);
    expect(params.get('district')).toBe('Mwanza');
  });

  it('does not encode the retired capacity keys even if a stale object carries them', () => {
    const params = encodeFilters({ crop: 'sorghum', capacityMin: 5, capacityMax: 100 } as ActorsQuery);

    expect(params.has('capacityMin')).toBe(false);
    expect(params.has('capacityMax')).toBe(false);
    expect(params.get('crop')).toBe('sorghum');
  });

  it('does NOT encode page or pageSize even when provided', () => {
    const q: ActorsQuery = { page: 2, pageSize: 20, crop: 'groundnut' };
    const params = encodeFilters(q);

    expect(params.has('page')).toBe(false);
    expect(params.has('pageSize')).toBe(false);
    expect(params.get('crop')).toBe('groundnut');
  });
});

// ---------------------------------------------------------------------------
// (c) Retired capacity params are ignored (P-8)
// ---------------------------------------------------------------------------

describe('decodeFilters — retired capacity params from an old bookmark', () => {
  it('ignores ?capacityMin=5 without error, leaving no capacityMin key', () => {
    let result: ActorsQuery | undefined;

    expect(() => {
      result = decodeFilters(new URLSearchParams('capacityMin=5'));
    }).not.toThrow();

    expect(result).toEqual({});
    expect(result).not.toHaveProperty('capacityMin');
  });

  it('ignores capacityMax and garbage values the same way', () => {
    for (const raw of ['capacityMax=500', 'capacityMin=abc', 'capacityMax=NaN', 'capacityMin=0']) {
      const result = decodeFilters(new URLSearchParams(raw));
      expect(result).toEqual({});
    }
  });

  it('keeps the remaining valid filters when a stale capacity param sits beside them (AND)', () => {
    const result = decodeFilters(
      new URLSearchParams('capacityMin=10&crop=sorghum&capacityMax=50&role=cooperative'),
    );

    expect(result).toEqual({ crop: 'sorghum', role: 'cooperative' });
    expect(result).not.toHaveProperty('capacityMin');
    expect(result).not.toHaveProperty('capacityMax');
  });
});

describe('decodeFilters — country/region pair', () => {
  it('drops a hand-edited region that is not in the country', () => {
    const result = decodeFilters(new URLSearchParams('country=KE&region=Arusha'));
    expect(result).toEqual({ country: 'KE' });
  });
});
