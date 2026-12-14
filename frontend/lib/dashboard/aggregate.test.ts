/**
 * Unit tests for lib/dashboard/aggregate.ts
 *
 * Covers FR-4, FR-5, OQ-3:
 *  (a) empty input → zeros + empty arrays, no throw
 *  (b) capacity is retired: the aggregate exposes no capacity KPI or series
 *      (pabra-display-changes FR-5 5.5)
 *  (e) distinct regionsCovered / actorTypes
 *  (f) byCrop counts an actor under each of its crops (multi-crop actor)
 *  (g) main type only: an additional type is neither charted nor counted
 */

import { aggregate } from './aggregate';
import type { PublicActor } from '@/lib/api/actors';
import { withStaleAdditionalTypes } from '@/test-utils/stale-additional-types';

// ── Helpers ──────────────────────────────────────────────────────────────────

function makeActor(overrides: Partial<PublicActor> & Pick<PublicActor, 'id'>): PublicActor {
  return {
    traderName: `Actor ${overrides.id}`,
    region: 'Dodoma',
    country: 'TZ',
    traderType: 'cooperative',
    website: null,
    crops: ['sorghum'],
    sex: null,
    otherCrops: null,
    ...overrides,
  };
}

// ── (a) Empty input ───────────────────────────────────────────────────────────

describe('aggregate — empty input', () => {
  it('returns all-zero KPIs and empty series without throwing', () => {
    const result = aggregate([]);
    expect(result.kpis.matchingCount).toBe(0);
    expect(result.kpis.regionsCovered).toBe(0);
    expect(result.kpis.actorTypes).toBe(0);
    expect(result.byCrop).toEqual([]);
    expect(result.byType).toEqual([]);
  });
});

// ── additional types are not counted (pabra-display-changes FR-3 3.3) ────────

describe('aggregate — main type only', () => {
  // A stale response: the runtime object still carries an additional type
  // (see test-utils/stale-additional-types.ts). A typed fixture cannot, and an
  // actor with no additional type would make these assertions inert.
  const actors: PublicActor[] = [
    withStaleAdditionalTypes(makeActor({ id: '1', traderType: 'cooperative' })),
  ];

  it('counts an actor under its main type only: byType is [main]', () => {
    expect(aggregate(actors).byType.map((p) => [p.label, p.value])).toEqual([['cooperative', 1]]);
  });

  it('counts only the main type in the distinct actor-types KPI', () => {
    expect(aggregate(actors).kpis.actorTypes).toBe(1);
  });

  it('bars sum to the number of actors', () => {
    const mixed = [
      withStaleAdditionalTypes(makeActor({ id: '1', traderType: 'cooperative' })),
      makeActor({ id: '2', traderType: 'seed_company' }),
    ];
    const result = aggregate(mixed);
    expect(result.byType.reduce((s, p) => s + p.value, 0)).toBe(2);
    expect(result.kpis.matchingCount).toBe(2);
  });
});

// ── (b) Capacity is retired ───────────────────────────────────────────────────

describe('aggregate — capacity retired', () => {
  // A stale response: the runtime objects still carry capacityTons. The
  // aggregate must neither read it nor surface a capacity figure.
  const actors = [
    { ...makeActor({ id: '1', country: 'TZ', traderType: 'ngo' }), capacityTons: 100 },
    { ...makeActor({ id: '2', country: 'KE', traderType: 'cooperative' }), capacityTons: null },
  ] as unknown as PublicActor[];

  it('exposes exactly the three remaining KPIs', () => {
    expect(Object.keys(aggregate(actors).kpis).sort()).toEqual(
      ['actorTypes', 'matchingCount', 'regionsCovered'],
    );
  });

  it('exposes only the crop and type series beside the KPIs', () => {
    expect(Object.keys(aggregate(actors)).sort()).toEqual(['byCrop', 'byType', 'kpis']);
  });

  it('still counts every actor, whatever its stale capacity', () => {
    const result = aggregate(actors);
    expect(result.kpis.matchingCount).toBe(2);
    expect(result.byType.reduce((sum, p) => sum + p.value, 0)).toBe(2);
  });
});

// ── (e) Distinct regionsCovered and actorTypes ───────────────────────────────

describe('aggregate — regionsCovered and actorTypes', () => {
  it('counts distinct regions across all actors', () => {
    const actors: PublicActor[] = [
      makeActor({ id: '1', region: 'Dodoma'   }),
      makeActor({ id: '2', region: 'Arusha'   }),
      makeActor({ id: '3', region: 'Dodoma'   }),  // duplicate
      makeActor({ id: '4', region: 'Mwanza'   }),
    ];
    expect(aggregate(actors).kpis.regionsCovered).toBe(3);
  });

  it('counts same-named regions of different countries as separate regions', () => {
    const actors: PublicActor[] = [
      makeActor({ id: '1', country: 'GH', region: 'Northern' }),
      makeActor({ id: '2', country: 'UG', region: 'Northern' }),
    ];
    expect(aggregate(actors).kpis.regionsCovered).toBe(2);
  });

  it('counts distinct traderTypes across all actors', () => {
    const actors: PublicActor[] = [
      makeActor({ id: '1', traderType: 'cooperative'        }),
      makeActor({ id: '2', traderType: 'ngo'                }),
      makeActor({ id: '3', traderType: 'cooperative'        }),  // duplicate
      makeActor({ id: '4', traderType: 'seed_company'       }),
    ];
    expect(aggregate(actors).kpis.actorTypes).toBe(3);
  });
});

// ── (f) byCrop — multi-crop actor ────────────────────────────────────────────

describe('aggregate — byCrop multi-crop counting', () => {
  it('counts an actor under each of its crops', () => {
    const actors: PublicActor[] = [
      makeActor({ id: '1', crops: ['sorghum', 'common_bean', 'groundnut'] }),
      makeActor({ id: '2', crops: ['sorghum', 'groundnut']                }),
      makeActor({ id: '3', crops: ['common_bean']                         }),
    ];
    const { byCrop } = aggregate(actors);

    const get = (label: string) => byCrop.find((p) => p.label === label)?.value ?? 0;
    expect(get('sorghum')).toBe(2);
    expect(get('common_bean')).toBe(2);
    expect(get('groundnut')).toBe(2);
  });

  it('includes only crops that actually occur', () => {
    const actors: PublicActor[] = [
      makeActor({ id: '1', crops: ['sorghum'] }),
    ];
    const { byCrop } = aggregate(actors);
    expect(byCrop.map((p) => p.label)).toEqual(['sorghum']);
  });

  it('sorts byCrop descending by value', () => {
    const actors: PublicActor[] = [
      makeActor({ id: '1', crops: ['groundnut']                }),
      makeActor({ id: '2', crops: ['sorghum', 'groundnut']    }),
      makeActor({ id: '3', crops: ['sorghum', 'groundnut']    }),
      makeActor({ id: '4', crops: ['common_bean']             }),
    ];
    // groundnut:3, sorghum:2, common_bean:1
    const { byCrop } = aggregate(actors);
    expect(byCrop[0].label).toBe('groundnut');
    expect(byCrop[0].value).toBe(3);
    expect(byCrop[1].label).toBe('sorghum');
    expect(byCrop[2].label).toBe('common_bean');
  });
});

// ── byType sort order ─────────────────────────────────────────────────────────

describe('aggregate — byType sort order', () => {
  it('sorts byType descending by count', () => {
    const actors: PublicActor[] = [
      makeActor({ id: '1', traderType: 'ngo'           }),
      makeActor({ id: '2', traderType: 'cooperative'   }),
      makeActor({ id: '3', traderType: 'cooperative'   }),
      makeActor({ id: '4', traderType: 'ngo'           }),
      makeActor({ id: '5', traderType: 'seed_company'  }),
    ];
    const { byType } = aggregate(actors);
    // cooperative:2, ngo:2, seed_company:1 (stable desc)
    expect(byType[byType.length - 1].label).toBe('seed_company');
    expect(byType[byType.length - 1].value).toBe(1);
  });
});
