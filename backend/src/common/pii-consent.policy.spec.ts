import { ConsentStatus, Prisma } from '@prisma/client';
import {
  CONTACT_BLOCK_FIELDS,
  NEVER_PUBLIC_FIELDS,
  PII_ALLOWLIST,
  PUBLIC_GPS_CELL_DEGREES,
  PUBLICLY_DISCLOSED_FIELDS,
  isPublic,
  publicGps,
} from './pii-consent.policy';

/**
 * T-4/T-6 — Unit tests for the single PII/consent policy (DD-1). Pure, no
 * DB/Nest. This is the security boundary: consent gates the public GPS
 * point (FR-5/DD-3), which is only ever the centre of its grid cell
 * (`enhancement/approximate-public-gps`), and the four constants below are the
 * one legal-ratifiable disclosure policy (NFR-5).
 *
 * T-6 (design.md §7.1, DD-1, DD-2): each constant gets a by-value pin —
 * `expect([...X]).toEqual([...])` against a literal — so a member silently
 * added, removed, or reordered fails a NAMED test. Two tests below are
 * DELIBERATELY VACUOUS after this restructuring (PII_ALLOWLIST emptied per
 * DD-2/OQ-1); each is annotated in place rather than deleted, per the
 * instruction that the record of a deliberate change must survive it.
 */
describe('PII_ALLOWLIST', () => {
  it(
    'is exactly [] — VACUOUS BY DESIGN (DD-2/OQ-1): this constant was ' +
      'emptied on purpose when disclosure moved to PUBLICLY_DISCLOSED_FIELDS ' +
      '/ CONTACT_BLOCK_FIELDS. This assertion cannot catch a real regression ' +
      '— only PUBLICLY_DISCLOSED_FIELDS, CONTACT_BLOCK_FIELDS, and ' +
      'NEVER_PUBLIC_FIELDS below can. Kept as the by-value pin DD-1 requires ' +
      'on every constant, including the empty one, and as the record that ' +
      'the emptying was deliberate.',
    () => {
      expect([...PII_ALLOWLIST]).toEqual([]);
    },
  );
});

describe('PUBLICLY_DISCLOSED_FIELDS', () => {
  it('is exactly the detail-path disclosure set for a GRANTED actor (FR-1, DD-1)', () => {
    expect([...PUBLICLY_DISCLOSED_FIELDS]).toEqual([
      'phone',
      'email',
      'sex',
      'position',
      'marketLocation',
      'contactPerson',
      'otherCrops',
      'website',
    ]);
  });

  // `pabra-display-changes` FR-2, DD-2, DD-4 (gate P-12: YES) — `website` is
  // disclosed on the list AND the detail read, so it is a member of this set
  // and of NEITHER of the other two. Named separately from the by-value pin
  // above so the classification, not only the array, is what a future edit
  // answers to: moving it into CONTACT_BLOCK_FIELDS would pull it off the list
  // path (the map and dashboard could no longer show it); moving it into
  // NEVER_PUBLIC_FIELDS would pull it off every public path.
  it('classifies website as disclosed outside the contact block and outside the never-public set (DD-2)', () => {
    expect(PUBLICLY_DISCLOSED_FIELDS as readonly string[]).toContain('website');
    expect(CONTACT_BLOCK_FIELDS as readonly string[]).not.toContain('website');
    expect(NEVER_PUBLIC_FIELDS as readonly string[]).not.toContain('website');
  });
});

describe('CONTACT_BLOCK_FIELDS', () => {
  it('is exactly the bulk-exposure boundary set — never on the list path (FR-9, DD-3)', () => {
    expect([...CONTACT_BLOCK_FIELDS]).toEqual([
      'contactPerson',
      'position',
      'phone',
      'email',
      'marketLocation',
    ]);
  });

  it('is a STRICT subset of PUBLICLY_DISCLOSED_FIELDS, not merely a subset (design.md §7.1)', () => {
    const disclosed: readonly string[] = PUBLICLY_DISCLOSED_FIELDS;
    for (const field of CONTACT_BLOCK_FIELDS) {
      expect(disclosed).toContain(field);
    }
    // `toContain` in a loop only proves ⊆; it passes even if the two sets
    // are equal. Prove the strictness the test's name promises: the sets
    // are different sizes, and name a witness — `sex` — that is disclosed
    // on detail but deliberately excluded from the contact block (it also
    // ships on the list path, per CONTACT_BLOCK_FIELDS's doc).
    expect(CONTACT_BLOCK_FIELDS.length).toBeLessThan(
      PUBLICLY_DISCLOSED_FIELDS.length,
    );
    expect(disclosed).toContain('sex');
    expect(CONTACT_BLOCK_FIELDS as readonly string[]).not.toContain('sex');
  });
});

describe('NEVER_PUBLIC_FIELDS', () => {
  it('is exactly the never-public field set, including technicalSupport (FR-3, DD-1)', () => {
    expect([...NEVER_PUBLIC_FIELDS]).toEqual([
      'traderId',
      'gpsAltitude',
      'gpsAccuracy',
      'registrationSource',
      'consentMethod',
      'consentObtainedAt',
      'consentReference',
      'technicalSupport',
    ]);
  });

  it(
    'shares no member with PII_ALLOWLIST — VACUOUS BY DESIGN: PII_ALLOWLIST ' +
      'is now [] (DD-2/OQ-1), so this can never fail no matter what ' +
      'NEVER_PUBLIC_FIELDS contains — an empty set is disjoint from ' +
      'everything by construction. Kept as the record that the disjointness ' +
      'these two constants once meaningfully maintained still holds, not as ' +
      'evidence of anything. Real coverage against a wrong overlap is the ' +
      'by-value pin above plus the subset assertion on CONTACT_BLOCK_FIELDS.',
    () => {
      const overlap = NEVER_PUBLIC_FIELDS.filter((f) =>
        (PII_ALLOWLIST as readonly string[]).includes(f),
      );
      expect(overlap).toEqual([]);
    },
  );
});

describe('isPublic', () => {
  it('is true ONLY for GRANTED consent (FR-4)', () => {
    expect(isPublic({ consentStatus: ConsentStatus.GRANTED })).toBe(true);
    expect(isPublic({ consentStatus: ConsentStatus.DENIED })).toBe(false);
    expect(isPublic({ consentStatus: ConsentStatus.UNKNOWN })).toBe(false);
  });
});

/**
 * @akili-spec enhancement/approximate-public-gps
 *
 * `publicGps` returns the CENTRE OF THE CELL containing the stored point, never
 * the point itself (FR-1, DD-1/DD-2). The table below is literal: every
 * expected value was computed with the DD-2 integer method (10⁻⁷ units, floor
 * division) and is written out here, NOT recomputed by the code under test,
 * so a test cannot pass by construction (NFR-1).
 *
 * Rows 36.3 and 39.9 are the float-breaking edges (JD-1): a naive
 * `Math.floor(x / 0.1)` lands them in cells 362 and 398 (outputs 36.25 /
 * 39.85) instead of 363 and 399. They exist to turn that mutation red.
 */
describe('publicGps', () => {
  const lat = new Prisma.Decimal('-8.9094000');
  const long = new Prisma.Decimal('33.4607000');

  const granted = (
    gpsLatitude: Prisma.Decimal | number | string | null,
    gpsLongitude: Prisma.Decimal | number | string | null,
  ) => publicGps({ consentStatus: ConsentStatus.GRANTED, gpsLatitude, gpsLongitude });

  // [stored lat, stored long, expected lat, expected long, why this row exists]
  const CELL_CENTRE_TABLE: ReadonlyArray<
    readonly [number, number, number, number, string]
  > = [
    [-6.8123, 39.2876, -6.85, 39.25, 'Scenario 1.1: both coordinates negative-lat / positive-long'],
    [36.3, 39.9, 36.35, 39.95, 'float-breaking edges: naive float floor gives cells 362 / 398'],
    [-6.9, 39.2876, -6.85, 39.25, 'negative latitude exactly on a cell edge: lower edge included'],
    [-6.8123, -17.4467, -6.85, -17.45, 'negative longitude (Scenario 1.5)'],
    [-3.3869, 36.683, -3.35, 36.65, 'actors.service fixture point'],
    [-8.9094, 33.4607, -8.95, 33.45, 'role-aware serializer fixture point'],
    [36.2999999, 39.8999999, 36.25, 39.85, 'one unit below an edge: upper edge excluded, previous cell'],
    [-6.9000001, 39.2876, -6.95, 39.25, 'negative, one unit below an edge: previous cell'],
  ];

  it.each(CELL_CENTRE_TABLE)(
    'projects (%s, %s) to the cell centre (%s, %s) — %s',
    (storedLat, storedLong, expectedLat, expectedLong) => {
      expect(granted(storedLat, storedLong)).toEqual({
        lat: expectedLat,
        long: expectedLong,
      });
    },
  );

  it('projects a Prisma.Decimal pair to the cell centre, not the stored value (Scenario 1.1)', () => {
    expect(
      publicGps({
        consentStatus: ConsentStatus.GRANTED,
        gpsLatitude: lat,
        gpsLongitude: long,
      }),
    ).toEqual({ lat: -8.95, long: 33.45 });
  });

  it('is deterministic: repeated calls on the same actor are deep-equal (Scenario 1.4, NFR-1)', () => {
    const actor = {
      consentStatus: ConsentStatus.GRANTED,
      gpsLatitude: lat,
      gpsLongitude: long,
    };
    const first = publicGps(actor);
    for (let i = 0; i < 25; i += 1) {
      expect(publicGps(actor)).toEqual(first);
    }
  });

  it('never returns a point more than half a cell from the stored point (Scenario 1.5)', () => {
    // Measured in integer 10⁻⁷ units so the half-cell bound has no float
    // noise. The sweep is deterministic (fixed stride, no randomness) and
    // crosses zero on both axes; the table's edge rows are added explicitly.
    const UNITS = 1e7;
    const halfCellUnits = Math.round((PUBLIC_GPS_CELL_DEGREES * UNITS) / 2);
    const stored: Array<[number, number]> = [
      ...CELL_CENTRE_TABLE.map(([a, b]): [number, number] => [a, b]),
    ];
    for (let units = -899_999_999; units <= 899_999_999; units += 7_654_321) {
      stored.push([units / UNITS, (units * 2) / UNITS]);
    }
    expect(stored.length).toBeGreaterThan(CELL_CENTRE_TABLE.length);

    for (const [storedLat, storedLong] of stored) {
      const out = granted(storedLat, storedLong);
      expect(out).not.toBeNull();
      expect(
        Math.abs(Math.round(out!.lat * UNITS) - Math.round(storedLat * UNITS)),
      ).toBeLessThanOrEqual(halfCellUnits);
      expect(
        Math.abs(Math.round(out!.long * UNITS) - Math.round(storedLong * UNITS)),
      ).toBeLessThanOrEqual(halfCellUnits);
    }
  });

  it('PUBLIC_GPS_CELL_DEGREES is a whole, even number of 10⁻⁷ degrees (DD-2 constraint, NFR-5)', () => {
    const units = PUBLIC_GPS_CELL_DEGREES * 1e7;
    // `0.1 * 1e7`-style products can carry float noise far below one unit; the
    // constraint is that the value IS a whole number of units, not that the
    // float product is bit-exact.
    expect(Math.abs(units - Math.round(units))).toBeLessThan(1e-6);
    expect(Math.round(units)).toBeGreaterThan(0);
    expect(Math.round(units) % 2).toBe(0);
  });

  it('returns null for non-GRANTED consent even with GPS present (FR-5/DD-3, Scenario 1.6)', () => {
    for (const consentStatus of [ConsentStatus.UNKNOWN, ConsentStatus.DENIED]) {
      expect(
        publicGps({ consentStatus, gpsLatitude: lat, gpsLongitude: long }),
      ).toBeNull();
    }
  });

  it('returns null when EITHER coordinate is missing even if GRANTED (Scenario 1.6)', () => {
    expect(granted(lat, null)).toBeNull();
    expect(granted(null, long)).toBeNull();
    expect(granted(null, null)).toBeNull();
    expect(publicGps({ consentStatus: ConsentStatus.GRANTED })).toBeNull();
  });

  it('accepts numeric and string coordinates, projects them to the cell centre, and never leaks NaN', () => {
    expect(
      publicGps({
        consentStatus: ConsentStatus.GRANTED,
        gpsLatitude: -8.9094,
        gpsLongitude: '33.4607',
      }),
    ).toEqual({ lat: -8.95, long: 33.45 });

    expect(
      publicGps({
        consentStatus: ConsentStatus.GRANTED,
        gpsLatitude: 'not-a-number',
        gpsLongitude: long,
      }),
    ).toBeNull();
  });
});
