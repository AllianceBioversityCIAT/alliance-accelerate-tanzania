import { ConsentStatus, Prisma } from '@prisma/client';
import { CONTACT_BLOCK_FIELDS } from './pii-consent.policy';
import { RETIRED_CAPACITY_KEY, retiredCapacity } from '../test/support/retired-capacity';
import {
  PublicActorListItem,
  SerializableActor,
  toPublicDetail,
  toPublicListItem,
} from './role-aware.serializer';

/**
 * T-4/T-7/T-9 — Unit tests for the role-aware serializer (DD-2): the only
 * public exit. T-7 (`actors/public-profile-disclosure`) split the single
 * projection this file originally tested into two — {@link toPublicListItem}
 * (FR-9, the list set) and {@link toPublicDetail} (FR-1, the published set) —
 * and this file's key-set assertions were rewritten accordingly. `toPublic`
 * survived T-7 as a deprecated alias of {@link toPublicListItem} (see its
 * doc, since removed, in `role-aware.serializer.ts`) so the tests that used
 * to call it kept exercising real production code — until T-8 removed the
 * alias, which left every `toPublic(...)` call below referring to a deleted
 * export (a TS2305 compile error). T-9 re-points every one of those calls to
 * {@link toPublicListItem}, the function `toPublic` aliased, so each test
 * keeps exercising exactly the production path it always did.
 *
 * T-9 also re-points the two `for (const field of ...)` loop assertions that
 * used to iterate {@link PII_ALLOWLIST}: T-6 emptied that constant (see its
 * own doc in `pii-consent.policy.ts`), which made both loops iterate zero
 * elements and assert nothing while still reporting green (D-1c). Both now
 * iterate {@link CONTACT_BLOCK_FIELDS} instead — the list path (what
 * `toPublicListItem` computes) withholds that set unconditionally, by key,
 * regardless of consent (FR-9); `PUBLICLY_DISCLOSED_FIELDS` is deliberately
 * NOT used here even though it was `PII_ALLOWLIST`'s closer historical
 * analogue, because it is a PRESENCE set for the detail path and folding it
 * into an absence check on the list output would be self-contradictory (see
 * `NEVER_PUBLIC_FIELDS`'s doc in `pii-consent.policy.ts` for the three-way
 * polarity this file must respect).
 */

/**
 * A fully-populated actor with EVERY non-`traderId`/GPS-metadata field set —
 * list-set, contact-block, and never-public alike — so the tests below can
 * prove each field lands in exactly the projection(s) it belongs to and no
 * other.
 *
 * `SerializableActor` deliberately ACCEPTS the never-public columns
 * (`traderId`, `technicalSupport`, `gpsAltitude`, `gpsAccuracy`) so this
 * fixture is a valid input — exactly what `toPublicListItem`/`toPublicDetail`
 * receive in production — and the tests prove those fields are stripped at
 * runtime.
 */
const fullActor = (
  overrides: Partial<SerializableActor> = {},
): SerializableActor => ({
  id: 'ckactor1',
  traderId: 'TZ-0001',
  traderName: 'Mbeya Seed Traders Ltd',
  country: 'TZ',
  region: 'Mbeya',
  district: 'Mbeya Urban',
  traderType: 'seed_company',
  // FR-5 — a STORED capacity the projections must never emit (absence below is not vacuous).
  ...retiredCapacity(120),
  consentStatus: ConsentStatus.GRANTED,
  // T-7/FR-9 — list-set fields: ship on BOTH toPublicListItem and toPublicDetail.
  sex: 'F',
  otherCrops: 'chia, sesame',
  // `pabra-display-changes` FR-2/DD-2 — list-set too: ships on BOTH projections,
  // never part of the contact block.
  website: 'https://mbeyaseed.example.org/',
  // T-7/FR-1 — contact block: toPublicDetail ONLY, must never reach the list (FR-9).
  contactPerson: 'Amina Juma',
  position: 'Managing Director',
  marketLocation: 'Mwanjelwa Market',
  phone: '+255700000000',
  email: 'contact@mbeyaseed.co.tz',
  // Never-public (T-6/FR-3) — must never surface on any public path:
  technicalSupport: 'Cleaning and grading equipment',
  // GPS — the STORED point (public output is its cell centre, never this);
  // altitude/accuracy must never surface:
  gpsLatitude: new Prisma.Decimal('-8.9094000'),
  gpsLongitude: new Prisma.Decimal('33.4607000'),
  gpsAltitude: new Prisma.Decimal('1700.00'),
  gpsAccuracy: new Prisma.Decimal('4.50'),
  crops: [{ crop: { name: 'sorghum' } }, { crop: { name: 'groundnut' } }],
  ...overrides,
});

/** Read the serialized output as a bag of keys for absence assertions. */
const asRecord = (a: PublicActorListItem): Record<string, unknown> =>
  a as unknown as Record<string, unknown>;

describe('toPublicListItem / toPublicDetail — PII boundary (FR-1/FR-9)', () => {
  it('toPublicListItem emits ONLY the list-set keys (design.md §6, FR-9)', () => {
    const result = toPublicListItem(fullActor());
    expect(Object.keys(result).sort()).toEqual(
      [
        'country',
        'crops',
        'district',
        'gps',
        'id',
        'otherCrops',
        'region',
        'sex',
        'traderName',
        'traderType',
        'website',
      ].sort(),
    );
  });

  it('toPublicDetail emits the list-set keys PLUS the contact block (design.md §6, FR-1)', () => {
    const result = toPublicDetail(fullActor());
    expect(Object.keys(result).sort()).toEqual(
      [
        'contactPerson',
        'country',
        'crops',
        'district',
        'email',
        'gps',
        'id',
        'marketLocation',
        'otherCrops',
        'phone',
        'position',
        'region',
        'sex',
        'traderName',
        'traderType',
        'website',
      ].sort(),
    );
  });

  // `pabra-display-changes` FR-2 Scenarios 2.1/2.4 (backend half) — `website`
  // is a list-set field (DD-2): on the list projection AND, composed by name,
  // on the detail projection, with the stored value passed through untouched
  // (validation and canonicalisation happen on write, `common/website.ts`).
  // An actor with none carries the KEY with `null`, never an omitted key.
  it('both projections emit website by value, and null when the actor has none (2.1, 2.4)', () => {
    const withSite = fullActor();
    expect(toPublicListItem(withSite).website).toBe('https://mbeyaseed.example.org/');
    expect(toPublicDetail(withSite).website).toBe('https://mbeyaseed.example.org/');

    for (const website of [null, undefined]) {
      const without = fullActor({ website });
      for (const projected of [toPublicListItem(without), toPublicDetail(without)]) {
        expect(Object.prototype.hasOwnProperty.call(projected, 'website')).toBe(true);
        expect(projected.website).toBeNull();
      }
    }
  });

  it('emits the stored country on both projections', () => {
    const actor = fullActor({ country: 'KE', region: 'Nairobi' });
    expect(toPublicListItem(actor).country).toBe('KE');
    expect(toPublicDetail(actor).country).toBe('KE');
  });

  // `pabra-display-changes` FR-3 Scenario 3.1 — additional types are admin-only
  // data. The projections ACCEPT the relation (a Prisma row loaded with it is
  // a valid input) and must not emit it: not the key, not the codes, whether
  // the actor holds some or none.
  it('R4 public list item and detail drop additionalTraderTypes, by key and by value (3.1)', () => {
    const actor = fullActor({
      additionalTypes: [{ traderType: 'offtaker' }, { traderType: 'cooperative' }],
    });
    for (const projected of [
      toPublicListItem(actor),
      toPublicDetail(actor),
      toPublicListItem(fullActor()),
      toPublicDetail(fullActor()),
    ]) {
      expect(projected).not.toHaveProperty('additionalTraderTypes');
      expect(projected).not.toHaveProperty('additionalTypes');
    }
    // By value: the `offtaker`/`cooperative` codes appear nowhere in either output.
    expect(JSON.stringify(toPublicListItem(actor))).not.toMatch(/offtaker|cooperative/);
    expect(JSON.stringify(toPublicDetail(actor))).not.toMatch(/offtaker|cooperative/);
  });

  it('toPublicListItem never carries a contact-block field (FR-9, by key)', () => {
    const result = toPublicListItem(fullActor()) as unknown as Record<
      string,
      unknown
    >;
    for (const contactField of [
      'contactPerson',
      'position',
      'phone',
      'email',
      'marketLocation',
    ]) {
      expect(result).not.toHaveProperty(contactField);
    }
  });

  it('strips EVERY CONTACT_BLOCK_FIELDS field from the list output (loop assertion)', () => {
    // Guards the loop itself against silently going vacuous again the way
    // PII_ALLOWLIST did under T-6 (D-1c) — an accidentally emptied
    // CONTACT_BLOCK_FIELDS would fail HERE, by name, instead of the loop
    // below asserting nothing and staying green.
    expect(CONTACT_BLOCK_FIELDS.length).toBeGreaterThan(0);
    const result = asRecord(toPublicListItem(fullActor()));
    for (const contactField of CONTACT_BLOCK_FIELDS) {
      expect(result).not.toHaveProperty(contactField);
    }
  });

  it('never exposes traderId, gpsAltitude, or gpsAccuracy', () => {
    const result = asRecord(toPublicListItem(fullActor()));
    expect(result).not.toHaveProperty('traderId');
    expect(result).not.toHaveProperty('gpsAltitude');
    expect(result).not.toHaveProperty('gpsAccuracy');
    expect(result).not.toHaveProperty('consentStatus');
  });

  it('passes through the allowed public scalar fields', () => {
    const result = toPublicListItem(fullActor());
    expect(result).toMatchObject<Partial<PublicActorListItem>>({
      id: 'ckactor1',
      traderName: 'Mbeya Seed Traders Ltd',
      region: 'Mbeya',
      district: 'Mbeya Urban',
      traderType: 'seed_company',
    });
    expect(result).not.toHaveProperty(RETIRED_CAPACITY_KEY);
  });
});

describe('toPublicListItem — consent-gated GPS (FR-5/DD-3)', () => {
  it('includes gps {lat,long} as the CELL CENTRE of the stored point, ONLY when consent is GRANTED (FR-1)', () => {
    // Stored (-8.9094, 33.4607) -> centre of its 0.1-degree cell (-8.95, 33.45).
    // Literal on purpose: the stored value must never reach the wire.
    expect(
      toPublicListItem(fullActor({ consentStatus: ConsentStatus.GRANTED })).gps,
    ).toEqual({ lat: -8.95, long: 33.45 });
  });

  it('returns gps: null for UNKNOWN and DENIED even with GPS populated', () => {
    expect(
      toPublicListItem(fullActor({ consentStatus: ConsentStatus.UNKNOWN })).gps,
    ).toBeNull();
    expect(
      toPublicListItem(fullActor({ consentStatus: ConsentStatus.DENIED })).gps,
    ).toBeNull();
  });

  it('a non-granted actor with all PII populated leaks neither the contact block nor any GPS point', () => {
    expect(CONTACT_BLOCK_FIELDS.length).toBeGreaterThan(0);
    const projected = toPublicListItem(
      fullActor({ consentStatus: ConsentStatus.DENIED }),
    );
    const result = asRecord(projected);
    for (const contactField of CONTACT_BLOCK_FIELDS) {
      expect(result).not.toHaveProperty(contactField);
    }
    expect(projected.gps).toBeNull();
  });
});

describe('toPublicListItem — crops mapping', () => {
  it('maps the crop relation to a string[] of names', () => {
    expect(toPublicListItem(fullActor()).crops).toEqual(['sorghum', 'groundnut']);
  });

  it('yields [] for a missing or empty crop relation', () => {
    expect(toPublicListItem(fullActor({ crops: undefined })).crops).toEqual([]);
    expect(toPublicListItem(fullActor({ crops: null })).crops).toEqual([]);
    expect(toPublicListItem(fullActor({ crops: [] })).crops).toEqual([]);
  });

  it('drops relation rows without a resolvable crop name', () => {
    expect(
      toPublicListItem(
        fullActor({ crops: [{ crop: { name: 'sorghum' } }, { crop: null }] }),
      ).crops,
    ).toEqual(['sorghum']);
  });
});

describe('toPublicListItem — district nullability', () => {
  it('normalizes a missing district to null', () => {
    const result = toPublicListItem(fullActor({ district: undefined }));
    expect(result.district).toBeNull();
  });
});
