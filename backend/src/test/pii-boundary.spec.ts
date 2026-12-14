import { Test, TestingModule } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Logger,
  RequestMethod,
  UnauthorizedException,
} from '@nestjs/common';
import { PATH_METADATA, METHOD_METADATA, MODULE_METADATA } from '@nestjs/common/constants';
import {
  ConsentMethod,
  ConsentStatus,
  RegistrationSource,
  RegistrationStatus,
} from '@prisma/client';
import request from 'supertest';
import { AppModule } from '../app.module';
import { PrismaService } from '../prisma/prisma.service';
import {
  NEVER_PUBLIC_FIELDS,
  PUBLICLY_DISCLOSED_FIELDS,
  CONTACT_BLOCK_FIELDS,
} from '../common/pii-consent.policy';
import { createValidationPipe } from '../common/validation-pipe';
import { configureBodyParser } from '../common/body-parser.config';
import { configurePayloadCap } from '../common/payload-cap.config';
import { EmailVerificationService } from '../registrations/email-verification.service';
import { MailService } from '../mail/mail.service';
import { CONSENT_POLICY_VERSION } from '../registrations/consent-policy';
import { REGISTRATIONS_THROTTLE_LIMIT } from '../registrations/registrations-throttle.guard';
import { RegistrationsModule } from '../registrations/registrations.module';
import { ConsentRequestsModule } from '../consent-requests/consent-requests.module';
import { hashConsentToken } from '../consent-requests/consent-token.util';
import { ActingAdminResolver } from '../actors/acting-admin.resolver';
import {
  CONSENT_ACTOR_2_ID,
  CONSENT_ACTOR_WEBSITE,
  CONSENT_NEVER_PUBLIC_VALUES,
  neverPublicValues,
  buildConsentPublicHarness,
  consentActorFixture,
  consentRowFixture,
  consentTokenFor,
} from './support/consent-public.fixture';
import { AdminRecipientResolver } from '../contact/admin-recipient.resolver';
import { CONTACT_CATEGORIES } from '../contact/contact-categories';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AuthUser } from '../auth/auth.types';
import {
  RETIRED_CAPACITY_KEY,
  STORED_CAPACITY_SENTINEL,
  retiredCapacity,
} from './support/retired-capacity';

/**
 * `actors/registration-source-and-consent` T-9 — End-to-end PII-boundary +
 * consent integration tests (NFR-1, NFR-7), for the `/actors`, `/actors/:id`
 * and `/metrics` public paths.
 *
 * *(Requalified 2026-08-06 during `actors/public-self-registration` T-13 —
 * every bare task id in this file's original header (T-9, T-4/T-5/T-6/T-7)
 * was `registration-source-and-consent`'s own numbering, written before that
 * spec archived. `public-self-registration` T-12/T-13 now edit this SAME
 * file under an unrelated numbering that collides on the same short ids —
 * T-12A2's carried item. Every task id below is spec-qualified from here on
 * so a reader can no longer land on the wrong spec's `tasks.md`.)*
 *
 * The unit specs (`registration-source-and-consent` T-4/T-5/T-6) prove each
 * layer in isolation; THIS suite proves the boundary holds over the REAL
 * HTTP → controller → service → serializer path for every public endpoint.
 * It spins up a real Nest app (`createNestApplication` with the production
 * global prefix `api/v1` + the production `ValidationPipe`) and drives it
 * with supertest, so the only thing faked is the database: a mocked
 * {@link PrismaService} serves in-memory fixtures.
 *
 * The DB is the only seam because no MySQL is reachable here; everything above
 * Prisma is the genuine wiring. Fixtures deliberately include GRANTED actors with
 * EVERY PII field + full GPS populated, plus UNKNOWN and DENIED actors (also fully
 * PII-populated), so the assertions below prove leakage is impossible, not merely
 * absent.
 *
 * Design refs: design.md §10 (DD-1/DD-2/DD-6), §12. Requirements: NFR-1, NFR-7.
 *
 * **`registration-source-and-consent` T-7 scope note.** FR-8/NFR-1 and that
 * spec's `tasks.md` T-7 done-criteria name FOUR public paths: `/actors`,
 * `/actors/:id`, `/actors/geo`, `/metrics`. `/actors/geo` was documented in
 * `docs/trd/trd.md` (QA-1/QA-6) as a planned lightweight map-points endpoint
 * but is **not implemented** anywhere in `backend/src` — there is no
 * controller, route, or service for it, **and as of 2026-09-21 there will not
 * be** (ATP-68): the map reads the ordinary paginated `/actors`, and measuring
 * the narrow projection put its saving at 7 KB gzipped per 1 000 actors, so it
 * was dropped rather than built. Its rows are gone from TRD §4, §5, QA-1 and
 * QA-6. This mirrors the FR-7 scope
 * correction already recorded in that spec's `requirements.md` (the admin
 * export it names is likewise unimplemented — and as of 2026-09-21 it is
 * CANCELLED, out of MVP scope: PRD §5, ATP-53. Its `/export` row is gone from
 * `docs/trd/trd.md` §4 and from QA-1, so no future agent should expect a path
 * here for it). This suite therefore covers
 * the three public paths that exist (`/actors`, `/actors/:id`, `/metrics`) —
 * which is now the COMPLETE set, not a shortfall against a fourth still owed.
 *
 * **`actors/public-self-registration` T-12/T-13, appended below this
 * describe block as SIBLING top-level `describe`s, never nested inside it.**
 * T-12 corrected THIS block's own bootstrap (below) to the production
 * helpers; T-13 extends the release gate to the `registrations` module's
 * four public paths — a structurally different table with its own forbidden
 * key/value sets (`REGISTRATION_FORBIDDEN_KEYS`,
 * `REGISTRATION_LEAKABLE_VALUES` below), so it does not reuse
 * `FORBIDDEN_KEYS`/`DETAIL_ONLY_LEAKABLE_VALUES`/`NEVER_PUBLIC_LEAKABLE_VALUES`
 * (T-10 split the latter out of the former single `LEAKABLE_PII_VALUES`),
 * which describe `Actor` only. See
 * `design.md` §6.2/DD-2, `requirements.md` FR-8/NFR-1.
 */

/**
 * The complete set of keys that must NEVER appear anywhere in a public
 * response: {@link NEVER_PUBLIC_FIELDS} (admin-only operational fields that
 * are not actor-declared PII — `traderId`/`gpsAltitude`/`gpsAccuracy` plus
 * `registration-source-and-consent` T-7's registration-source and
 * consent-provenance fields, plus `technicalSupport`, DD-6). This used to be
 * the union with `PII_ALLOWLIST`; `actors/public-profile-disclosure` T-6
 * emptied that constant (disclosure moved to `PUBLICLY_DISCLOSED_FIELDS` /
 * `CONTACT_BLOCK_FIELDS`, both PRESENCE sets on the GRANTED detail path and
 * therefore never foldable into this ABSENCE set — see `NEVER_PUBLIC_FIELDS`'s
 * doc in `pii-consent.policy.ts` for the three-way polarity), so T-9 dropped
 * the now-empty share of the union rather than iterating a no-op spread.
 * Iterating the constant directly — rather than a hand-maintained literal
 * list — means a field added to it is automatically covered here with no
 * second edit.
 */
const FORBIDDEN_KEYS: readonly string[] = [...NEVER_PUBLIC_FIELDS];

/**
 * `pabra-display-changes` FR-3 — an actor's additional types are admin-only
 * data: no public path may return them, filter on them or count them. They are
 * NOT a member of `NEVER_PUBLIC_FIELDS` (admin reads still return them), so the
 * absence below is its own sweep, not folded into {@link FORBIDDEN_KEYS}.
 *
 * Every `Actor` fixture row below HOLDS two of them (`fixtureActor`), and the
 * viewed consent actor does too — so absence is a decision the code made, not
 * a gap in the data (KZ-002: a sweep for a value nobody holds passes
 * vacuously). Neither code is any fixture actor's MAIN type, so a hit in a
 * response can only be a leaked additional type. The codes are real taxonomy
 * values (`TRADER_TYPES`), so the role filter accepts them.
 */
const HIDDEN_ADDITIONAL_TYPE_KEYS: readonly string[] = ['additionalTraderTypes', 'additionalTypes'];
const HIDDEN_ADDITIONAL_TYPES = ['qds_producer', 'digital_service_provider'] as const;
const hiddenAdditionalTypeRows = (): { traderType: string }[] =>
  HIDDEN_ADDITIONAL_TYPES.map((traderType) => ({ traderType }));

/** FR-3 3.1 — the keys AND the codes: neither may appear anywhere in `wire`. */
function expectNoHiddenAdditionalTypes(wire: unknown): void {
  expectNoPiiKeys(wire, HIDDEN_ADDITIONAL_TYPE_KEYS);
  for (const code of HIDDEN_ADDITIONAL_TYPES) {
    expect(JSON.stringify(wire)).not.toContain(code);
  }
}

/**
 * `pabra-display-changes` FR-5 / NFR-1 — capacity is retired: the column survives
 * and `fixtureActor` / the consent fixture still HOLD one, so no public path may
 * return it, by key or by value. Absence of a value nobody holds would pass
 * vacuously (KZ-002), which is why the stored value is the distinctive
 * {@link STORED_CAPACITY_SENTINEL}.
 */
function expectNoRetiredCapacity(wire: unknown): void {
  expectNoPiiKeys(wire, [RETIRED_CAPACITY_KEY]);
  expect(JSON.stringify(wire)).not.toContain(String(STORED_CAPACITY_SENTINEL));
}

/** A fully Prisma-shaped Actor row with EVERY PII field + full GPS populated. */
function fixtureActor(
  overrides: Partial<Record<string, unknown>> = {},
): Record<string, unknown> {
  return {
    id: 'actor-granted-1',
    traderId: 'TZ-SEED-0001',
    traderName: 'Meru Agro-Processing & Seeds',
    country: 'TZ',
    region: 'Arusha',
    district: 'Arusha Urban',
    traderType: 'seed_company',
    // T-10/DD-4 — every direction populated on purpose, by value: the
    // detail-only contact block (phone/email/position/marketLocation/
    // contactPerson), the public-everywhere pair (sex/otherCrops), and the
    // never-public technicalSupport. None of these is "MUST NOT surface" any
    // more (that was true before FR-1 inverted disclosure) — what MUST hold
    // per field is recorded where each one is swept, not restated here.
    sex: 'M',
    otherCrops: 'Sesame, chia',
    // `pabra-display-changes` FR-2 — disclosed on the list AND the detail read
    // (DD-2), outside the contact block. The stored (canonical) form.
    website: 'https://meru-seeds.example.org/',
    position: 'Director',
    marketLocation: 'Arusha Central Market',
    contactPerson: 'Amina Juma',
    technicalSupport: 'Needs cold storage',
    phone: '+255700000000',
    email: 'director@example.com',
    // `pabra-display-changes` FR-5 — STORED, never returned: every public path below
    // must omit it by key and by value (see expectNoRetiredCapacity).
    ...retiredCapacity(STORED_CAPACITY_SENTINEL),
    gpsLatitude: -3.3869,
    gpsLongitude: 36.683,
    gpsAltitude: 1400,
    gpsAccuracy: 5,
    consentStatus: ConsentStatus.GRANTED,
    // `registration-source-and-consent` T-7 — registration source + consent
    // provenance (FR-1/FR-2). Deliberately NON-DEFAULT (defaults are
    // TEAM_MANAGED / NOT_RECORDED / null / null) so a leaked value would be
    // caught: two of these four fields are null on every live row today, and
    // asserting absence of a null value would pass vacuously (per that
    // spec's own T-1 rollout note — 436/436 rows still default).
    registrationSource: RegistrationSource.SELF_REGISTERED,
    consentMethod: ConsentMethod.SIGNED_FORM,
    consentObtainedAt: new Date('2026-02-14T00:00:00Z'),
    consentReference: 'CONSENT-REF-SIGNED-9931',
    crops: [{ crop: { name: 'sorghum' } }, { crop: { name: 'common_bean' } }],
    // `pabra-display-changes` FR-3 — admin-only; see HIDDEN_ADDITIONAL_TYPES.
    additionalTypes: hiddenAdditionalTypeRows(),
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}

/**
 * In-memory fixture set: three GRANTED actors (different regions/types/crops so
 * the metric distincts are non-trivial), plus one UNKNOWN and one DENIED actor —
 * all fully PII-populated. The non-granted rows MUST be invisible everywhere.
 */
const ACTORS: Record<string, unknown>[] = [
  fixtureActor(),
  fixtureActor({
    id: 'actor-granted-2',
    traderId: 'TZ-COOP-0002',
    traderName: 'Dodoma Farmers Cooperative',
    region: 'Dodoma',
    traderType: 'cooperative',
    // FR-2: its own website, so a list item that carried another actor's (or a
    // fixture default) is caught by value, not only by key.
    website: 'https://dodoma-coop.example.org/',
    gpsLatitude: -6.173,
    gpsLongitude: 35.7416,
    crops: [{ crop: { name: 'groundnut' } }],
  }),
  fixtureActor({
    id: 'actor-granted-3',
    traderId: 'TZ-NGO-0003',
    traderName: 'Mbeya Seed NGO',
    region: 'Mbeya',
    traderType: 'ngo',
    // FR-2 2.4 (backend half): a GRANTED actor with NO website — the key must
    // still be on the wire, `null`, never omitted.
    website: null,
    gpsLatitude: -8.9094,
    gpsLongitude: 33.4608,
    crops: [{ crop: { name: 'common_bean' } }],
  }),
  fixtureActor({
    id: 'actor-unknown-1',
    traderId: 'TZ-UNK-0004',
    traderName: 'Unconsented Trader (UNKNOWN)',
    region: 'Iringa',
    traderType: 'offtaker',
    consentStatus: ConsentStatus.UNKNOWN,
    crops: [{ crop: { name: 'sorghum' } }],
    // `public-profile-disclosure` DD-10 — without these overrides this
    // fixture inherits `fixtureActor()`'s defaults BYTE-IDENTICAL to the
    // GRANTED fixtures, which makes "this actor's PII is absent" pass
    // vacuously (a GRANTED row legitimately supplies the same string). Own
    // values, tied to this actor's region/type so a failure message is
    // unmistakably this row and not `actor-denied-1`.
    sex: 'F',
    otherCrops: 'Bambara groundnut',
    // `pabra-display-changes` FR-2 2.2 — own, distinctive website: a by-value
    // absence check whose non-granted fixture held none would prove nothing.
    website: 'https://hidden-unknown.example/',
    position: 'Iringa Offtake Coordinator',
    marketLocation: 'Iringa Municipal Market',
    contactPerson: 'Halima Mrisho',
    technicalSupport: 'Needs solar dryer',
    phone: '+255711111111',
    email: 'iringa.offtaker@example.com',
  }),
  fixtureActor({
    id: 'actor-denied-1',
    traderId: 'TZ-DEN-0005',
    traderName: 'Opted-out Trader (DENIED)',
    region: 'Tanga',
    traderType: 'informal_trader',
    consentStatus: ConsentStatus.DENIED,
    crops: [{ crop: { name: 'groundnut' } }],
    // `public-profile-disclosure` DD-10 — same rationale as `actor-unknown-1`
    // above: own PII values, distinct from every GRANTED fixture AND from
    // `actor-unknown-1`, so a by-value non-granted-absence assertion is
    // actually falsifiable rather than trivially true.
    sex: 'Other',
    otherCrops: 'Cassava',
    // FR-2 2.2 — same rationale as `actor-unknown-1`'s website above.
    website: 'https://hidden-denied.example/',
    position: 'Tanga Market Trader',
    marketLocation: 'Tanga Central Market',
    contactPerson: 'Juma Kombo',
    technicalSupport: 'Needs weighing scale',
    phone: '+255722222222',
    email: 'tanga.trader@example.com',
  }),
];

const GRANTED = ACTORS.filter(
  (a) => a.consentStatus === ConsentStatus.GRANTED,
);

/**
 * A minimal in-memory Prisma `actor` delegate that evaluates the SAME query
 * shapes the production services issue (consent WHERE, region/traderType/crop
 * filters, pagination, groupBy distincts). It is deliberately faithful to the
 * real semantics so the consent filtering under test is exercised, not bypassed.
 */
function matchesWhere(
  actor: Record<string, unknown>,
  where: Record<string, any> | undefined,
): boolean {
  if (!where) return true;
  if (where.consentStatus && actor.consentStatus !== where.consentStatus) {
    return false;
  }
  if (where.country && actor.country !== where.country) return false;
  if (where.region && actor.region !== where.region) return false;
  if (where.traderType && actor.traderType !== where.traderType) return false;
  // Role filter. The public service issues a plain main-type clause
  // (`{ traderType }`) since `pabra-display-changes` FR-3. The older
  // main-OR-additional shape (`{ OR: [{ traderType }, { additionalTypes:
  // { some: { traderType } } }] }`) is still evaluated faithfully, on
  // purpose: if the service ever issues it again, the role-filter test below
  // fails on the actor's additional type, not on a mock that cannot read it.
  for (const clause of where.AND ?? []) {
    const alternatives: Record<string, any>[] = clause.OR ?? [clause];
    const additional = (
      (actor.additionalTypes as { traderType: string }[] | undefined) ?? []
    ).map((t) => t.traderType);
    const hit = alternatives.some((alt) => {
      if (alt.traderType !== undefined) return actor.traderType === alt.traderType;
      const wanted = alt.additionalTypes?.some?.traderType;
      return wanted !== undefined && additional.includes(wanted);
    });
    if (!hit) return false;
  }
  if (where.crops?.some?.crop?.name) {
    const wanted = where.crops.some.crop.name;
    const names = (actor.crops as { crop?: { name?: string } }[] | undefined)
      ?.map((c) => c.crop?.name)
      .filter(Boolean);
    if (!names?.includes(wanted)) return false;
  }
  return true;
}

function buildPrismaMock(): Partial<PrismaService> {
  const actor = {
    findMany: jest.fn(
      async (args: {
        where?: Record<string, any>;
        skip?: number;
        take?: number;
      }) => {
        const filtered = ACTORS.filter((a) => matchesWhere(a, args?.where));
        const skip = args?.skip ?? 0;
        const take = args?.take ?? filtered.length;
        return filtered.slice(skip, skip + take);
      },
    ),
    count: jest.fn(async (args: { where?: Record<string, any> }) => {
      return ACTORS.filter((a) => matchesWhere(a, args?.where)).length;
    }),
    findUnique: jest.fn(async (args: { where: { id: string } }) => {
      return ACTORS.find((a) => a.id === args.where.id) ?? null;
    }),
    groupBy: jest.fn(
      async (args: { by: string[]; where?: Record<string, any> }) => {
        const filtered = ACTORS.filter((a) => matchesWhere(a, args?.where));
        const seen = new Map<string, Record<string, unknown>>();
        for (const a of filtered) {
          const id = args.by.map((k) => String(a[k])).join('|');
          if (!seen.has(id)) seen.set(id, Object.fromEntries(args.by.map((k) => [k, a[k]])));
        }
        return Array.from(seen.values());
      },
    ),
  };
  // Faithful to the relation, on purpose: the fixture actors HOLD additional
  // types, so a `/metrics` that read this delegate would count them (3 main
  // types + 2 additional = 5) and the `actorTypes` assertion below would fail on
  // the count, not on a mock that returns nothing. `pabra-display-changes` FR-3
  // 3.3 — the service must not read it.
  const actorAdditionalType = {
    groupBy: jest.fn(
      async (args: { where?: { actor?: Record<string, any> } }) => {
        const seen = new Set<string>();
        for (const a of ACTORS.filter((x) => matchesWhere(x, args?.where?.actor))) {
          for (const t of (a.additionalTypes as { traderType: string }[] | undefined) ?? []) {
            seen.add(t.traderType);
          }
        }
        return Array.from(seen).map((traderType) => ({ traderType }));
      },
    ),
  };
  return { actor, actorAdditionalType } as unknown as Partial<PrismaService>;
}

/**
 * Recursively scan an arbitrary JSON value, asserting no key in {@link
 * FORBIDDEN_KEYS} appears anywhere — at any depth, in any object. Reused across
 * all three endpoints so the boundary is checked identically everywhere.
 */
function expectNoPiiKeys(
  value: unknown,
  keys: readonly string[] = FORBIDDEN_KEYS,
  path = '$',
): void {
  if (Array.isArray(value)) {
    value.forEach((item, i) => expectNoPiiKeys(item, keys, `${path}[${i}]`));
    return;
  }
  if (value !== null && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      if (keys.includes(key)) {
        throw new Error(
          `PII boundary violation: forbidden key "${key}" found at ${path}.${key}`,
        );
      }
      expectNoPiiKeys(child, keys, `${path}.${key}`);
    }
  }
}

/**
 * Collect every value found under any of the forbidden keys (for direct
 * value scans). `keys` defaults to {@link FORBIDDEN_KEYS} (the `Actor` set)
 * so every pre-existing call site below is unchanged; T-13's registration
 * scan passes {@link REGISTRATION_FORBIDDEN_KEYS} explicitly rather than
 * this function growing a second, hand-duplicated walker for a different
 * table (`design.md` §6.2's own "derive, don't re-enumerate" principle,
 * applied to the test helpers themselves).
 */
function collectForbiddenValues(
  value: unknown,
  keys: readonly string[] = FORBIDDEN_KEYS,
  found: unknown[] = [],
): unknown[] {
  if (Array.isArray(value)) {
    value.forEach((item) => collectForbiddenValues(item, keys, found));
  } else if (value !== null && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      if (keys.includes(key)) found.push(child);
      collectForbiddenValues(child, keys, found);
    }
  }
  return found;
}

/**
 * T-10/design.md §12 DD-4 — `LEAKABLE_PII_VALUES` used to sweep these
 * fixture values under ONE expectation ("absent everywhere"). After FR-1
 * that is no longer true: DD-4's table gives them THREE different
 * expectations depending on the path, so one array split into two, each
 * swept where its own expectation actually holds. Every fixture value is
 * assigned below, exactly once — an unassigned member is exactly how
 * `technicalSupport` would get dropped instead of moved (this task's
 * disqualifier). The membership rule governs throughout this file; no count
 * of "how many" is recorded, because that count is exactly what T-10 found
 * stale once `contactPerson` gained a fixture value — see
 * `DETAIL_ONLY_LEAKABLE_VALUES.length + NEVER_PUBLIC_LEAKABLE_VALUES.length`
 * for the current total, computed rather than typed.
 *
 * **Detail-only** — every {@link CONTACT_BLOCK_FIELDS} member's fixture
 * value. The membership rule governs; the enumeration below is a snapshot
 * (design.md §12 DD-4) — a hard count goes stale the moment
 * `CONTACT_BLOCK_FIELDS` gains a field, which is exactly what happened when
 * T-10 gave `contactPerson` a fixture value. MUST be present on
 * `GET /api/v1/actors/:id` for the GRANTED fixture (FR-1) and MUST be
 * absent from the list path (FR-9) and `/metrics` (DD-4's table — FR-9
 * covers only the list's withholding of the contact block, not `/metrics`).
 * The detail-path PRESENCE half of that contract is
 * `public-profile-disclosure` T-11's inversion — NOT asserted by this
 * array's own detail-path use below, which checks only the ABSENCE half
 * that already holds today.
 */
const DETAIL_ONLY_LEAKABLE_VALUES = [
  '+255700000000', // phone
  'director@example.com', // email
  'Director', // position
  'Arusha Central Market', // marketLocation
  'Amina Juma', // contactPerson
];

/**
 * **Never public** — MUST be absent from EVERY public path: list,
 * detail, AND `/metrics` alike (FR-1's `BUT it must NOT contain
 * technicalSupport, traderId, …` clause, plus FR-3 — not FR-2), so — unlike
 * {@link DETAIL_ONLY_LEAKABLE_VALUES} — this group needs only one polarity
 * wherever it is used. `'Needs cold storage'` (technicalSupport) is a MEMBER
 * HERE, not dropped: it moved WITH `technicalSupport` into
 * `NEVER_PUBLIC_FIELDS` (T-6/FR-3), so its leakable value moves with it.
 * `registration-source-and-consent` T-7's provenance values remain
 * deliberately non-default (`SELF_REGISTERED`/`SIGNED_FORM`/a real date/a
 * reference string) — a default-valued check (`TEAM_MANAGED`,
 * `NOT_RECORDED`, `null`) would pass vacuously since most live rows carry
 * exactly those defaults today.
 */
const NEVER_PUBLIC_LEAKABLE_VALUES = [
  'Needs cold storage', // technicalSupport
  'TZ-SEED-0001', // traderId
  '1400', // gpsAltitude
  'SELF_REGISTERED', // registrationSource — non-default
  'SIGNED_FORM', // consentMethod — non-default
  '2026-02-14', // consentObtainedAt — non-default (ISO date fragment)
  'CONSENT-REF-SIGNED-9931', // consentReference — non-default
];

/**
 * The list path and `/metrics` share ONE expectation for both groups above —
 * absence, by value — which is DD-4's table read straight down its List and
 * `/metrics` columns: the detail-only group is absent there because FR-9
 * withholds the contact block from the list (and `/metrics` never carries
 * actor-identifying fields at all); the never-public group is absent there
 * because it is never public anywhere — see {@link NEVER_PUBLIC_LEAKABLE_VALUES}'s
 * doc comment above for the citation (FR-1's `BUT` clause plus FR-3, not
 * FR-2). Kept as one union so both call
 * sites sweep the full
 * `DETAIL_ONLY_LEAKABLE_VALUES.length + NEVER_PUBLIC_LEAKABLE_VALUES.length`
 * combined set, per this task's "Done when" — computed, not typed, so it
 * cannot go stale the way the count itself once did.
 */
const LIST_AND_METRICS_LEAKABLE_VALUES: readonly string[] = [
  ...DETAIL_ONLY_LEAKABLE_VALUES,
  ...NEVER_PUBLIC_LEAKABLE_VALUES,
];

// T11-A1 — the lookup route pseudonymises the caller IP with an HMAC under
// `OTP_HMAC_SECRET` before writing its attempt counter, so this gate now needs
// the secret to exercise `POST /registrations/lookup` at all. Module scope,
// not per-`describe`: a missing value surfaces as an opaque 500 rather than a
// clear failure, and this file is a release blocker.
beforeAll(() => {
  process.env.OTP_HMAC_SECRET = 'test-only-hmac-secret-not-a-real-key-0123456789';
});

afterAll(() => {
  delete process.env.OTP_HMAC_SECRET;
});

describe('PII boundary (HTTP e2e, in-memory Prisma)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(buildPrismaMock())
      .compile();

    app = moduleRef.createNestApplication<NestExpressApplication>();
    // Bootstrap through the SAME shared helpers main.ts/lambda.ts call
    // (createValidationPipe() + configurePayloadCap() + configureBodyParser()),
    // so the `details` array DC-2 inspects CAN be rendered — a bare `new
    // ValidationPipe({...})` would not attach it. (T12-A1, corrected
    // 2026-08-06 during T-13: this block's own requests are all bodyless
    // `GET`s, so nothing here ever TRIGGERS a validation failure — that was
    // true of this suite before T-13 and remains true of this describe
    // block specifically. The `details` envelope is actually exercised, over
    // HTTP, by `actors/public-self-registration` T-13's `400` coverage in
    // the sibling `describe` block below, which submits malformed bodies to
    // `registrations` routes and inspects `details` for a leak — DC-2.)
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(createValidationPipe());
    configurePayloadCap(app);
    configureBodyParser(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('GET /api/v1/actors', () => {
    it('returns ONLY GRANTED actors, never UNKNOWN/DENIED', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/actors')
        .expect(200);

      expect(res.body.total).toBe(GRANTED.length);
      const ids = res.body.data.map((a: { id: string }) => a.id).sort();
      expect(ids).toEqual(
        GRANTED.map((a) => a.id as string).sort(),
      );
      // Non-granted ids must be wholly absent.
      const bodyText = JSON.stringify(res.body);
      expect(bodyText).not.toContain('actor-unknown-1');
      expect(bodyText).not.toContain('actor-denied-1');
    });

    it('deep-scan: no never-public key or value, and no list/metrics-leakable value, anywhere in the LIST response', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/actors')
        .expect(200);

      // Re-parse the wire payload so we scan exactly what the client receives.
      const wire = JSON.parse(JSON.stringify(res.body));
      expectNoPiiKeys(wire);
      expect(collectForbiddenValues(wire)).toHaveLength(0);
      // T-10/DD-4 — the list path is where BOTH groups' absence expectation
      // agrees, so it sweeps the full LIST_AND_METRICS_LEAKABLE_VALUES union
      // (both groups' combined length, computed rather than typed here).
      for (const piiValue of LIST_AND_METRICS_LEAKABLE_VALUES) {
        expect(JSON.stringify(wire)).not.toContain(piiValue);
      }
    });

    it('exposes approximate { lat, long } GPS (the 0.1° cell centre, never the stored point) for GRANTED actors only — no altitude/accuracy', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/actors')
        .expect(200);

      for (const item of res.body.data) {
        expect(item.gps).toEqual({
          lat: expect.any(Number),
          long: expect.any(Number),
        });
        expect(Object.keys(item.gps)).toEqual(['lat', 'long']);
      }

      // `approximate-public-gps` FR-1/NFR-3 — BY VALUE, not by shape. Expected
      // centres are typed as literals (never computed with `publicGps`, which
      // would make this a tautology). None of the seeded points below is
      // itself a cell centre, so a stored point returned as-is fails both the
      // equality and the absence check.
      const SEEDED_GRANTED_GPS: ReadonlyArray<{
        id: string;
        stored: { lat: string; long: string };
        centre: { lat: number; long: number };
      }> = [
        {
          id: 'actor-granted-1',
          stored: { lat: '-3.3869', long: '36.683' },
          centre: { lat: -3.35, long: 36.65 },
        },
        {
          id: 'actor-granted-2',
          stored: { lat: '-6.173', long: '35.7416' },
          centre: { lat: -6.15, long: 35.75 },
        },
        {
          id: 'actor-granted-3',
          stored: { lat: '-8.9094', long: '33.4608' },
          centre: { lat: -8.95, long: 33.45 },
        },
      ];
      for (const seeded of SEEDED_GRANTED_GPS) {
        const item = res.body.data.find(
          (a: { id: string }) => a.id === seeded.id,
        );
        expect(item).toBeDefined();
        expect(item.gps).toEqual(seeded.centre);
        expect(res.text).not.toContain(seeded.stored.lat);
        expect(res.text).not.toContain(seeded.stored.long);
      }
    });

    // T-11/DD-1 — DIRECTION 2, key half (FR-9): FORBIDDEN_KEYS is
    // NEVER_PUBLIC_FIELDS only and CANNOT catch a contact-block leak here —
    // no contact-block field is a member of NEVER_PUBLIC_FIELDS (see
    // `pii-consent.policy.ts`'s three-polarity note). This is
    // CONTACT_BLOCK_FIELDS' own key sweep, deliberately separate from the
    // `expectNoPiiKeys(wire)` call in the deep-scan test above. The value
    // half of FR-9's "by key AND by value" clause is already covered by that
    // same deep-scan test's `LIST_AND_METRICS_LEAKABLE_VALUES` sweep (it
    // includes every `DETAIL_ONLY_LEAKABLE_VALUES` member, i.e. every
    // CONTACT_BLOCK_FIELDS fixture value) — not repeated here.
    // Falsifying mutation, NOT type-reachable as literally described (T-17,
    // per DD-11 — found while re-checking this docblock, not run and left
    // standing): adding `position: actor.position ?? null,` to the object
    // literal `toPublicListItem` (role-aware.serializer.ts) returns does NOT
    // reach this test at all. That function's return type is the explicit
    // annotation `PublicActorListItem`, which declares no `position` member,
    // and the literal is returned directly — so TypeScript's excess-property
    // check on the literal rejects the added line with TS2353 ("Object
    // literal may only specify known properties, and 'position' does not
    // exist in type 'PublicActorListItem'") before any test runs. Same
    // defect family as T-9's/T-13's/T-11's mutations elsewhere in this file.
    // The type is therefore the guard for `position`'s absence from the list
    // shape, same as it guards presence on `PublicActorDetail` elsewhere in
    // this file — not this assertion. What this assertion actually earns its
    // keep on is the WIRE payload `expectNoPiiKeys` inspects: a leak the type
    // cannot see, e.g. a future `PublicActorListItem` widening whose literal
    // is updated to match (a real, compiling code change, not a one-line
    // mutation), or a key introduced outside the typed literal path
    // entirely (a raw JSON merge, a debug field, a differently-cased alias).
    it('exposes country on each list item and filters by ?country=, validating region against it', async () => {
      const all = await request(app.getHttpServer()).get('/api/v1/actors').expect(200);
      expect(all.body.data.length).toBeGreaterThan(0);
      for (const item of all.body.data) expect(item.country).toBe('TZ');

      const tz = await request(app.getHttpServer()).get('/api/v1/actors?country=TZ').expect(200);
      expect(tz.body.total).toBe(all.body.total);

      const ke = await request(app.getHttpServer()).get('/api/v1/actors?country=KE').expect(200);
      expect(ke.body.total).toBe(0);

      const unknown = await request(app.getHttpServer()).get('/api/v1/actors?country=XX').expect(400);
      expect(unknown.body.details.map((d: { field: string }) => d.field)).toContain('country');

      const mismatch = await request(app.getHttpServer())
        .get('/api/v1/actors?country=KE&region=Arusha')
        .expect(400);
      expect(mismatch.body.details).toEqual([
        { field: 'region', message: "Region must be one of Kenya's regions." },
      ]);
    });

    it(
      'the contact block is absent from the list BY KEY, not merely by value (FR-9)',
      async () => {
        const res = await request(app.getHttpServer())
          .get('/api/v1/actors')
          .expect(200);

        const wire = JSON.parse(JSON.stringify(res.body));
        expectNoPiiKeys(wire, CONTACT_BLOCK_FIELDS);
      },
    );

    // Validation remediation — FR-9's `BUT it must NOT be circumventable by
    // a query parameter, a filter, or a page-size value` clause had no test:
    // every assertion above requests bare `/api/v1/actors`. The structural
    // argument (`findPublic` maps unconditionally through `toPublicListItem`,
    // `ListQueryDto` exposes no projection knob, no Prisma `select`) is sound,
    // but the clause's words are "there is no request shape that widens the
    // list projection" — this sweeps every filter/pagination shape
    // `ListQueryDto` actually accepts (`list-query.dto.ts`: crop, search,
    // role, region, page, pageSize) and re-runs the SAME by-key and by-value
    // sweeps the bare-request tests above use. `page`/`pageSize` are paired
    // (2/1) rather than page=2 alone, because with 3 GRANTED fixtures and the
    // default pageSize 20 a bare page=2 returns zero rows — an assertion over
    // an empty page would be vacuous, so each shape's non-empty `data` is
    // asserted explicitly first.
    it.each([
      { label: 'region filter', query: { region: 'Arusha' } },
      { label: 'role filter (traderType)', query: { role: 'seed_company' } },
      { label: 'crop filter', query: { crop: 'sorghum' } },
      { label: 'free-text search', query: { search: 'Arusha' } },
      { label: 'large page size', query: { pageSize: '100' } },
      { label: 'a later page', query: { page: '2', pageSize: '1' } },
    ])(
      'the contact block does not leak via $label (FR-9)',
      async ({ query }) => {
        const res = await request(app.getHttpServer())
          .get('/api/v1/actors')
          .query(query)
          .expect(200);

        // Keep the sweep honest: a filter that returns zero rows would make
        // every assertion below pass vacuously.
        expect(res.body.data.length).toBeGreaterThan(0);

        const wire = JSON.parse(JSON.stringify(res.body));
        expectNoPiiKeys(wire, CONTACT_BLOCK_FIELDS);
        for (const piiValue of LIST_AND_METRICS_LEAKABLE_VALUES) {
          expect(JSON.stringify(wire)).not.toContain(piiValue);
        }
        // `pabra-display-changes` FR-3 3.1 — no filter/page shape widens the
        // list into carrying an additional type either.
        expectNoHiddenAdditionalTypes(wire);
        // FR-5 5.4 — nor the retired capacity, whatever the filter or page.
        expectNoRetiredCapacity(wire);
      },
    );

    // `pabra-display-changes` FR-3 Scenario 3.1 — every GRANTED fixture actor
    // holds additional types; none of them may reach the list, by key or by
    // value. The first assertions read the fixture itself, so the sweep cannot
    // go vacuous if someone later empties it.
    it('R4 no list item carries additionalTraderTypes, by key and by value, though every actor holds some (3.1)', async () => {
      for (const actor of ACTORS) {
        expect(actor.additionalTypes).toEqual(hiddenAdditionalTypeRows());
      }

      const res = await request(app.getHttpServer()).get('/api/v1/actors').expect(200);

      expect(res.body.data.length).toBe(GRANTED.length);
      expectNoHiddenAdditionalTypes(JSON.parse(JSON.stringify(res.body)));
    });

    it('R5 no list item carries the retired capacity, by key and by value, though every actor holds one (5.4)', async () => {
      for (const actor of ACTORS) {
        expect(actor[RETIRED_CAPACITY_KEY]).toBe(STORED_CAPACITY_SENTINEL);
      }

      const res = await request(app.getHttpServer()).get('/api/v1/actors').expect(200);

      expect(res.body.data.length).toBe(GRANTED.length);
      expectNoRetiredCapacity(JSON.parse(JSON.stringify(res.body)));
    });

    // Scenario 3.2 — `actor-granted-1` is a `seed_company` that ALSO holds
    // `qds_producer` and `digital_service_provider` as additional types (read
    // off the fixture below, never retyped): asking for an additional type
    // finds nobody, asking for the main type finds it. A fixture without an
    // additional type equal to the queried role could not tell main-only
    // from main-or-additional apart.
    it('R4 the public role filter matches the main type only (3.2)', async () => {
      const dual = ACTORS.find((a) => a.id === 'actor-granted-1')!;
      expect(dual.traderType).toBe('seed_company');
      expect(dual.additionalTypes).toEqual(hiddenAdditionalTypeRows());

      for (const additional of HIDDEN_ADDITIONAL_TYPES) {
        const res = await request(app.getHttpServer())
          .get('/api/v1/actors')
          .query({ role: additional })
          .expect(200);
        expect(res.body.total).toBe(0);
        expect(res.body.data).toEqual([]);
      }

      const byMain = await request(app.getHttpServer())
        .get('/api/v1/actors')
        .query({ role: 'seed_company' })
        .expect(200);
      expect(byMain.body.data.map((a: { id: string }) => a.id)).toContain('actor-granted-1');
      expect(byMain.body.total).toBe(1);
    });

    // `pabra-display-changes` FR-2 Scenario 2.1 on the LIST read (gate P-12: YES,
    // `execution.md`; DD-2). `website` is disclosed on the list, outside the
    // contact block, so the map and the dashboard can show it. Each GRANTED
    // fixture's expected value is read off the fixture (`ACTORS`), never retyped,
    // except the first, which is ALSO pinned to the literal Scenario 2.1 names
    // so a fixture edit cannot silently drag the assertion along with it.
    // The fixtures differ on purpose — two distinct sites and one actor with
    // none — so a list item carrying another actor's website, or a default, or
    // an omitted key, fails by value or by key rather than passing together.
    //
    // Falsifying mutations (run, T-5): omit `website` from `toPublicListItem`
    // → every `toBe` below reddens; add `website` to CONTACT_BLOCK_FIELDS →
    // the contact-block key sweeps above redden (the list now carries
    // a "contact" key) and so does the policy spec's pin. The serializer picks
    // by field name and never consults CONTACT_BLOCK_FIELDS, so that mutation
    // does NOT make THIS test red — the sweeps are what catch it.
    it('R5 every GRANTED list item carries website, by value, and null when the actor has none (2.1)', async () => {
      const websites = GRANTED.map((a) => a.website);
      // Non-vacuity: the fixture holds two distinct sites and one null. A
      // fixture without all three states could not tell a wrong-actor value or
      // an omitted key apart from a correct one.
      expect(websites.filter((w) => typeof w === 'string')).toHaveLength(2);
      expect(new Set(websites.filter((w) => typeof w === 'string')).size).toBe(2);
      expect(websites.filter((w) => w === null)).toHaveLength(1);
      expect(GRANTED.find((a) => a.id === 'actor-granted-1')!.website).toBe(
        'https://meru-seeds.example.org/',
      );

      const res = await request(app.getHttpServer()).get('/api/v1/actors').expect(200);
      expect(res.body.data).toHaveLength(GRANTED.length);

      for (const fixture of GRANTED) {
        const item = res.body.data.find((a: { id: string }) => a.id === fixture.id);
        expect(item).toBeDefined();
        expect(Object.prototype.hasOwnProperty.call(item, 'website')).toBe(true);
        expect(item.website).toBe(fixture.website);
      }
      const first = res.body.data.find((a: { id: string }) => a.id === 'actor-granted-1');
      expect(first.website).toBe('https://meru-seeds.example.org/');
    });

    // The list carries EVERY disclosed field that is not in the contact block
    // (derived from the policy constants, not retyped): the classification the
    // policy states is what the wire shows, so a future disclosed non-contact
    // field that the list projection forgets fails here by name.
    it('R5 the list carries every PUBLICLY_DISCLOSED_FIELDS member outside CONTACT_BLOCK_FIELDS, and `website` is one (2.1, DD-2)', async () => {
      const listFields = PUBLICLY_DISCLOSED_FIELDS.filter(
        (f) => !(CONTACT_BLOCK_FIELDS as readonly string[]).includes(f),
      );
      expect(listFields).toContain('website');

      const res = await request(app.getHttpServer()).get('/api/v1/actors').expect(200);
      expect(res.body.data.length).toBeGreaterThan(0);
      for (const item of res.body.data) {
        for (const field of listFields) {
          expect(Object.prototype.hasOwnProperty.call(item, field)).toBe(true);
        }
      }
    });
  });

  // T-11/DD-10 — DIRECTION 3 (FR-2): no field of EITHER non-granted fixture
  // may appear on any public path, by value. This is the direction T-5/DD-10
  // made falsifiable: before that task, `actor-unknown-1`/`actor-denied-1`
  // inherited `fixtureActor()`'s defaults byte-identical to every GRANTED
  // row, so "this value is absent" would fail for the WRONG reason (a
  // GRANTED actor legitimately supplying the same string) rather than
  // proving the consent gate. Verified below: each fixture's phone, email,
  // position, marketLocation, contactPerson and technicalSupport values are
  // read straight off the ACTORS array (never retyped as literals here), so
  // a future edit to either fixture cannot silently desynchronize this test
  // from what it claims to sweep.
  describe('non-granted actors leave no trace on any public path (FR-2)', () => {
    const NON_GRANTED_IDS = ['actor-unknown-1', 'actor-denied-1'] as const;

    /**
     * Every distinct PII value for one non-granted fixture, read off the
     * fixture itself. Deliberately EXCLUDES `sex` — a short,
     * closed-vocabulary string (`'F'`/`'Other'`) that risks colliding with
     * unrelated substrings elsewhere in the body (this file's T-11 fact:
     * `'F'` is already inside `SELF_REGISTERED`/`SIGNED_FORM`/the consent
     * reference, and inside `traderName` values), so it is asserted
     * separately, below, by exact key/value equality rather than by
     * substring search. `otherCrops` carries no such collision risk (its
     * fixture values, `'Bambara groundnut'`/`'Cassava'`, are long and do not
     * recur elsewhere) and is the one field here that is ALSO on the list
     * projection — the phone/email/position/marketLocation/contactPerson/
     * technicalSupport members below never appear on the list or `/metrics`
     * for ANY actor, granted or not (they are structurally absent per
     * CONTACT_BLOCK_FIELDS/NEVER_PUBLIC_FIELDS), so `otherCrops` is what
     * makes the list-path sweep below load-bearing rather than vacuously
     * true. `website` (`pabra-display-changes` FR-2 2.2) joins it as the
     * second such field: it IS on the list projection, so a non-granted
     * actor's website value reaching the list would be the tell. Its value
     * is a distinctive URL no other fixture, response or leakable-value
     * list contains.
     */
    function nonGrantedPiiValues(id: string): string[] {
      const fixture = ACTORS.find((a) => a.id === id);
      if (!fixture) throw new Error(`No ACTORS fixture for ${id}`);
      return [
        fixture.phone,
        fixture.email,
        fixture.position,
        fixture.marketLocation,
        fixture.contactPerson,
        fixture.technicalSupport,
        fixture.otherCrops,
        fixture.website,
      ] as string[];
    }

    // The disqualifier for every website absence check below: a by-value
    // absence check whose non-granted fixture holds no website (or one a
    // GRANTED row also holds) proves nothing. Asserted, not assumed.
    it('each non-granted fixture holds its own distinctive website, distinct from every GRANTED row and from the other non-granted row (non-vacuity, 2.2)', () => {
      const grantedWebsites = new Set(GRANTED.map((a) => a.website));
      const nonGrantedWebsites = NON_GRANTED_IDS.map(
        (id) => ACTORS.find((a) => a.id === id)!.website,
      );
      for (const website of nonGrantedWebsites) {
        expect(typeof website).toBe('string');
        expect((website as string).length).toBeGreaterThan(0);
        expect(grantedWebsites.has(website)).toBe(false);
      }
      expect(new Set(nonGrantedWebsites).size).toBe(NON_GRANTED_IDS.length);
    });

    // FR-2 Scenario 2.2 on the LIST and `/metrics` reads, for the WEBSITE
    // alone. `nonGrantedPiiValues` above already sweeps it with the rest, but
    // that loop stops at the first value it finds (`otherCrops` precedes it), so
    // a leak that carried only a website would be reported under another
    // field's name. This test names the website, and only the website.
    // Falsifying mutation (run, T-5): remove `consentStatus: ConsentStatus
    // .GRANTED` from the Prisma `WHERE` in `ActorsService.findPublic` — both
    // non-granted rows join the list and this reddens on their website.
    it.each(NON_GRANTED_IDS)(
      "%s's website is absent from the list and /metrics responses, by value (2.2)",
      async (id) => {
        const website = ACTORS.find((a) => a.id === id)!.website as string;
        expect(website.length).toBeGreaterThan(0); // a held website, not an empty needle

        const list = await request(app.getHttpServer()).get('/api/v1/actors').expect(200);
        expect(list.body.data.length).toBeGreaterThan(0); // a live list, not an empty one
        expect(JSON.stringify(list.body)).not.toContain(website);

        const metrics = await request(app.getHttpServer()).get('/api/v1/metrics').expect(200);
        expect(JSON.stringify(metrics.body)).not.toContain(website);
      },
    );

    // FR-2 Scenario 2.2 on the DETAIL read: a non-granted actor's detail is a
    // 404, indistinguishable from a missing id (D-11 below), and its website —
    // like every other value it holds — appears nowhere in the body. The
    // status is asserted FIRST, so the sweep reads the real 404 body of a real
    // route and not an unmatched path's.
    it.each(NON_GRANTED_IDS)(
      "%s's own PII values, website included, are absent from the detail response, by value",
      async (id) => {
        const res = await request(app.getHttpServer())
          .get(`/api/v1/actors/${id}`)
          .expect(404);
        const bodyText = JSON.stringify(res.body);

        for (const value of nonGrantedPiiValues(id)) {
          expect(bodyText).not.toContain(value);
        }
      },
    );

    it.each(NON_GRANTED_IDS)(
      "%s's own PII values are absent from the list response, by value",
      async (id) => {
        const res = await request(app.getHttpServer())
          .get('/api/v1/actors')
          .expect(200);
        const bodyText = JSON.stringify(res.body);

        for (const value of nonGrantedPiiValues(id)) {
          expect(bodyText).not.toContain(value);
        }
      },
    );

    it.each(NON_GRANTED_IDS)(
      "%s's own PII values are absent from /metrics, by value",
      async (id) => {
        const res = await request(app.getHttpServer())
          .get('/api/v1/metrics')
          .expect(200);
        const bodyText = JSON.stringify(res.body);

        for (const value of nonGrantedPiiValues(id)) {
          expect(bodyText).not.toContain(value);
        }
      },
    );

    // `sex` cannot join `nonGrantedPiiValues`'s substring sweep (see its doc
    // comment) — asserted here instead by EXACT per-item equality. Every
    // GRANTED fixture's `sex` is `'M'` (none override it); `actor-unknown-1`
    // is `'F'` and `actor-denied-1` is `'Other'`. If either non-granted row
    // ever reached the list, its `sex` would be the tell.
    // Falsifying mutation: remove `consentStatus: ConsentStatus.GRANTED`
    // from the Prisma `WHERE` in `ActorsService.findPublic` — both
    // non-granted rows join the list, and this assertion reddens on the
    // first item whose `sex` is not `'M'`.
    it("every list item's sex is a GRANTED fixture's own value, never a non-granted fixture's (FR-2)", async () => {
      const grantedSexValues = new Set(
        GRANTED.map((a) => a.sex as string),
      );
      const res = await request(app.getHttpServer())
        .get('/api/v1/actors')
        .expect(200);

      for (const item of res.body.data as Array<{ sex: string | null }>) {
        expect(grantedSexValues.has(item.sex as string)).toBe(true);
      }
    });
  });

  describe('GET /api/v1/actors/:id', () => {
    it('returns a GRANTED actor PII-clean with approximate GPS (the 0.1° cell centre)', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/actors/actor-granted-1')
        .expect(200);

      const wire = JSON.parse(JSON.stringify(res.body));
      expectNoPiiKeys(wire);
      expect(collectForbiddenValues(wire)).toHaveLength(0);
      // T-10/DD-4 — the detail path's absence expectation covers ONLY the
      // never-public group now: the detail-only group (every
      // CONTACT_BLOCK_FIELDS member's fixture value — phone/email/
      // position/marketLocation/contactPerson) is REQUIRED PRESENT here by
      // FR-1, so sweeping it for absence would assert the opposite of the
      // spec. Inverting this to a presence check is
      // `public-profile-disclosure` T-11's job, not this task's — this
      // narrowing is the correct re-point, not a quiet deletion of coverage
      // (those values moved to `DETAIL_ONLY_LEAKABLE_VALUES`, used by the
      // list/`/metrics` sweeps above/below, where their absence still
      // holds).
      for (const forbiddenValue of NEVER_PUBLIC_LEAKABLE_VALUES) {
        expect(JSON.stringify(wire)).not.toContain(forbiddenValue);
      }
      expect(wire.id).toBe('actor-granted-1');
      // `approximate-public-gps` FR-1: the cell centre of the stored
      // (-3.3869, 36.683) — typed as a literal, never computed via
      // `publicGps`. The stored point is not itself a centre, so returning it
      // fails the equality AND the absence check below (NFR-3).
      expect(wire.gps).toEqual({ lat: -3.35, long: 36.65 });
      expect(Object.keys(wire.gps)).toEqual(['lat', 'long']);
      expect(res.text).not.toContain('-3.3869');
      expect(res.text).not.toContain('36.683');
    });

    // `pabra-display-changes` FR-3 Scenario 3.1 on the detail read: the actor
    // holds additional types (read off the fixture, not retyped) and the body
    // carries neither the key nor the codes.
    it('R4 detail carries no additionalTraderTypes, by key and by value, for an actor that holds some (3.1)', async () => {
      const held = ACTORS.find((a) => a.id === 'actor-granted-1')!;
      expect(held.additionalTypes).toEqual(hiddenAdditionalTypeRows());

      const res = await request(app.getHttpServer())
        .get('/api/v1/actors/actor-granted-1')
        .expect(200);

      expect(res.body.id).toBe('actor-granted-1');
      expect(res.body.traderType).toBe('seed_company'); // a live body, not a miss
      expectNoHiddenAdditionalTypes(JSON.parse(JSON.stringify(res.body)));
    });

    it('R5 detail carries no retired capacity, by key and by value, for an actor that holds one (5.4)', async () => {
      const held = ACTORS.find((a) => a.id === 'actor-granted-1') as Record<string, unknown>;
      expect(held[RETIRED_CAPACITY_KEY]).toBe(STORED_CAPACITY_SENTINEL);

      const res = await request(app.getHttpServer())
        .get('/api/v1/actors/actor-granted-1')
        .expect(200);

      expect(res.body.id).toBe('actor-granted-1');
      expect(res.body.traderType).toBe('seed_company'); // a live body, not a miss
      expectNoRetiredCapacity(JSON.parse(JSON.stringify(res.body)));
    });

    // T-11/DD-1 — DIRECTION 1 (FR-1): every PUBLICLY_DISCLOSED_FIELDS member
    // MUST be present, BY VALUE, on the detail path for a GRANTED actor. This
    // is the inversion itself — the presence half FR-1 requires and the
    // prior test above deliberately does NOT cover (it only swept the
    // never-public group for absence). Values are pinned against
    // `fixtureActor()`'s own literals so a dropped or wrong-valued field
    // fails by name via `toBe`, never via a fragile substring search.
    // Falsifying mutation, VERIFIED (attempt 2 rework — the ORIGINAL claim
    // here, "delete the `contactPerson: actor.contactPerson ?? null,` line",
    // does not even compile: `PublicActorDetail.contactPerson` is a
    // required, non-optional property, so deleting the line is TS2741
    // ("Property 'contactPerson' is missing"), not a runtime red — the same
    // defect family as this task's blocking issue, caught while re-checking
    // this docblock rather than left standing). The mutation that actually
    // reddens THIS test, run and confirmed: change `contactPerson:
    // actor.contactPerson ?? null,` to `contactPerson: null,` (drop the
    // `actor.contactPerson ??` prefix, keep the property) — `wire
    // .contactPerson` becomes `null` for every actor regardless of its own
    // value, so `expect(wire.contactPerson).toBe('Amina Juma')` reddens
    // (33 passed, 1 failed). This same mutation leaves the null-case test
    // below green, since that fixture's `contactPerson` is unsupplied and
    // therefore expected to be `null` either way — by design each of the
    // two direction-1 tests is falsified by a different, non-overlapping
    // mutation.
    it(
      'detail discloses every PUBLICLY_DISCLOSED_FIELDS member, by value, for the GRANTED fixture (FR-1)',
      async () => {
        const res = await request(app.getHttpServer())
          .get('/api/v1/actors/actor-granted-1')
          .expect(200);

        const wire = JSON.parse(JSON.stringify(res.body));
        const expectedByField: Record<
          (typeof PUBLICLY_DISCLOSED_FIELDS)[number],
          unknown
        > = {
          phone: '+255700000000',
          email: 'director@example.com',
          sex: 'M',
          position: 'Director',
          marketLocation: 'Arusha Central Market',
          contactPerson: 'Amina Juma',
          otherCrops: 'Sesame, chia',
          // `pabra-display-changes` FR-2 Scenario 2.1 on the detail read.
          website: 'https://meru-seeds.example.org/',
        };
        for (const field of PUBLICLY_DISCLOSED_FIELDS) {
          expect(wire[field]).toBe(expectedByField[field]);
        }
      },
    );

    // T-11/DD-1, REWORK (attempt 2) — a GRANTED actor that supplied only its
    // required fields MUST still carry every PUBLICLY_DISCLOSED_FIELDS
    // member, present AND `null`, never omitted (FR-1's "optional fields
    // absent" scenario) — the contract shape is identical for every actor
    // regardless of what they filled in.
    //
    // Every row in `ACTORS` is built from `fixtureActor()`, which populates
    // ALL seven published-optional fields verbatim (T-10/DD-4's deliberate
    // by-value coverage) — there is no unsupplied-field row in that array,
    // and adding a fourth GRANTED row would break `GRANTED.length`,
    // `actorsMapped: 3`, `regionsCovered: 3`, `actorTypes: 3`,
    // `cropsTracked: 3`, and the `bySlug` map below. So this scenario needs
    // its OWN fixture and its OWN app, built the same way D-11 above builds
    // its empty-mock app: a purpose-built second `TestingModule` whose
    // Prisma mock serves exactly one row, with every PUBLICLY_DISCLOSED_
    // FIELDS member left `undefined` (never even mentioned) — never faked
    // as an explicit `null`, since the point is proving `?? null` coalesces
    // an ABSENT field, not a present-but-null one.
    //
    // Falsifying mutation, VERIFIED (attempt 2 rework), reported as found —
    // not smoothed over: change `contactPerson: actor.contactPerson ??
    // null,` to `...(actor.contactPerson ? { contactPerson: actor.contactPerson } : {})`
    // in `toPublicDetail` (role-aware.serializer.ts). Run literally, this
    // does NOT reach this test at all: `PublicActorDetail.contactPerson` is
    // a required, non-optional property, so the conditional spread makes
    // the object literal's inferred type `{ contactPerson?: string }`,
    // which fails TS2322 ("not assignable to type 'PublicActorDetail'") —
    // `npm test` fails to compile the whole suite (0 tests run), not just
    // this one. Forced past the type system with an
    // `as unknown as PublicActorDetail` cast on the return object (a change
    // made ONLY to observe the runtime behavior, then reverted — never
    // landed), the mutation DOES redden exactly the assertion this docblock
    // claims:
    // `Object.prototype.hasOwnProperty.call(res.body, 'contactPerson')` is
    // `false` (33 passed, 1 failed). In its literal, uncast form the type
    // system itself is the thing preventing this exact mutation from ever
    // shipping — a stronger guarantee than a test assertion, not a weaker
    // one, but a different claim than "this test redden it" and worth
    // recording precisely rather than restating the original claim as if
    // verified unchanged.
    it(
      'an unsupplied published field serializes as null, never omitted, on the detail path (FR-1)',
      async () => {
        const minimalActor = {
          id: 'actor-minimal-required-only',
          traderName: 'Minimal Fields Only Trader',
          region: 'Singida',
          traderType: 'seed_company',
          consentStatus: ConsentStatus.GRANTED,
          // Every PUBLICLY_DISCLOSED_FIELDS member is left unmentioned
          // (`undefined`), not set to `null` — this is the "actor supplied
          // only its required fields" case, not the "actor explicitly
          // cleared a field" case.
        };

        const minimalModuleRef: TestingModule = await Test.createTestingModule(
          {
            imports: [AppModule],
          },
        )
          .overrideProvider(PrismaService)
          .useValue({
            actor: {
              findUnique: jest.fn(async () => minimalActor),
              findMany: jest.fn(async () => []),
              count: jest.fn(async () => 0),
              groupBy: jest.fn(async () => []),
            },
          } as unknown as Partial<PrismaService>)
          .compile();

        const minimalApp =
          minimalModuleRef.createNestApplication<NestExpressApplication>();
        minimalApp.setGlobalPrefix('api/v1');
        minimalApp.useGlobalPipes(createValidationPipe());
        configurePayloadCap(minimalApp);
        configureBodyParser(minimalApp);
        await minimalApp.init();

        try {
          const res = await request(minimalApp.getHttpServer())
            .get('/api/v1/actors/actor-minimal-required-only')
            .expect(200);

          for (const field of PUBLICLY_DISCLOSED_FIELDS) {
            expect(
              Object.prototype.hasOwnProperty.call(res.body, field),
            ).toBe(true);
            expect(res.body[field]).toBeNull();
          }
        } finally {
          await minimalApp.close();
        }
      },
    );

    it('404s for an UNKNOWN-consent actor (indistinguishable from missing)', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/actors/actor-unknown-1')
        .expect(404);
    });

    it('404s for a DENIED-consent actor', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/actors/actor-denied-1')
        .expect(404);
    });

    it('404s for an absent id', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/actors/does-not-exist')
        .expect(404);
    });

    // T-11/D-11 — DIRECTION 5 (FR-2's `BUT`): the 404 for a REAL, non-granted
    // actor must be indistinguishable from the 404 for an id that does not
    // exist at all. A NAIVE byte comparison across two DIFFERENT id strings
    // cannot prove this: `ActorsController.findOnePublic` embeds the
    // REQUESTED id verbatim in `NotFoundException`'s message
    // (`Actor ${id} not found`), so 'actor-unknown-1' and 'does-not-exist'
    // produce different text EVEN when the boundary is perfectly sound — the
    // difference is only the caller's own input echoed back, not a leak.
    // The rigorous test holds the id CONSTANT and varies only WHY it
    // resolves to nothing: a second, minimal app whose Prisma mock has no
    // row at all is compared, for the SAME id, against the primary app's
    // real (non-granted) row. Because the controller's only throw site
    // builds its message from `id` alone — never from anything about the
    // actor or the reason — the two bodies are byte-identical by
    // construction today.
    // Falsifying mutation: add a second branch in `ActorsController
    // .findOnePublic`, e.g. distinguishing "exists but not consented" from
    // "absent" with a different message/status — the byte comparison below
    // reddens immediately because the two apps would then diverge for the
    // SAME requested id.
    it(
      'the SAME requested id produces a byte-identical 404 whether it belongs to a real ' +
        'non-granted actor or does not exist at all (D-11, FR-2 BUT)',
      async () => {
        const emptyModuleRef: TestingModule = await Test.createTestingModule({
          imports: [AppModule],
        })
          .overrideProvider(PrismaService)
          .useValue({
            actor: {
              findUnique: jest.fn(async () => null),
              findMany: jest.fn(async () => []),
              count: jest.fn(async () => 0),
              groupBy: jest.fn(async () => []),
            },
          } as unknown as Partial<PrismaService>)
          .compile();

        const emptyApp =
          emptyModuleRef.createNestApplication<NestExpressApplication>();
        emptyApp.setGlobalPrefix('api/v1');
        emptyApp.useGlobalPipes(createValidationPipe());
        configurePayloadCap(emptyApp);
        configureBodyParser(emptyApp);
        await emptyApp.init();

        try {
          const nonGrantedRes = await request(app.getHttpServer()).get(
            '/api/v1/actors/actor-unknown-1',
          );
          const missingRes = await request(emptyApp.getHttpServer()).get(
            '/api/v1/actors/actor-unknown-1',
          );

          expect(nonGrantedRes.status).toBe(404);
          expect(missingRes.status).toBe(404);
          expect(nonGrantedRes.body).toEqual(missingRes.body);
          expect(nonGrantedRes.text).toEqual(missingRes.text);
        } finally {
          await emptyApp.close();
        }
      },
    );
  });

  describe('GET /api/v1/metrics', () => {
    it('deep-scan: aggregate payload carries no PII keys', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/metrics')
        .expect(200);

      const wire = JSON.parse(JSON.stringify(res.body));
      expectNoPiiKeys(wire);
      expect(collectForbiddenValues(wire)).toHaveLength(0);
      // T-10/DD-4 — `/metrics` agrees with the list path: both groups are
      // absent, so this sweeps the same full LIST_AND_METRICS_LEAKABLE_VALUES
      // union too.
      for (const forbiddenValue of LIST_AND_METRICS_LEAKABLE_VALUES) {
        expect(JSON.stringify(wire)).not.toContain(forbiddenValue);
      }
    });

    it('counts GRANTED actors only — excludes UNKNOWN/DENIED', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/metrics')
        .expect(200);

      // 3 GRANTED actors across 3 distinct regions and 3 distinct traderTypes.
      expect(res.body.actorsMapped).toBe(3);
      expect(res.body.regionsCovered).toBe(3);
      expect(res.body.actorTypes).toBe(3);
      // GRANTED crops: sorghum(1), common_bean(2), groundnut(1) → all 3 tracked.
      // The UNKNOWN(sorghum) and DENIED(groundnut) rows must NOT inflate counts.
      expect(res.body.cropsTracked).toBe(3);
    });

    it('matches the frontend Metrics contract shape', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/metrics')
        .expect(200);

      expect(res.body).toEqual({
        actorsMapped: expect.any(Number),
        cropsTracked: expect.any(Number),
        regionsCovered: expect.any(Number),
        actorTypes: expect.any(Number),
        crops: expect.arrayContaining([
          { slug: 'sorghum', mappedActors: expect.any(Number) },
          { slug: 'common_bean', mappedActors: expect.any(Number) },
          { slug: 'groundnut', mappedActors: expect.any(Number) },
        ]),
      });
      expect(res.body.crops).toHaveLength(3);
      // Per-slug GRANTED counts (UNKNOWN/DENIED excluded).
      const bySlug = Object.fromEntries(
        res.body.crops.map((c: { slug: string; mappedActors: number }) => [
          c.slug,
          c.mappedActors,
        ]),
      );
      expect(bySlug).toEqual({ sorghum: 1, common_bean: 2, groundnut: 1 });
    });

    // `pabra-display-changes` FR-3 Scenario 3.3 — the 3 GRANTED fixture actors
    // have 3 distinct MAIN types and hold 2 further additional types between
    // them (the `actorAdditionalType` mock above returns them). `actorTypes` is
    // 3, not 5; and the body carries no additional-type key or code.
    it('R4 actorTypes counts main types only, though the GRANTED actors hold additional types (3.3)', async () => {
      const additionalCodes = new Set(
        GRANTED.flatMap((a) =>
          (a.additionalTypes as { traderType: string }[]).map((t) => t.traderType),
        ),
      );
      expect([...additionalCodes].sort()).toEqual([...HIDDEN_ADDITIONAL_TYPES].sort());

      const res = await request(app.getHttpServer()).get('/api/v1/metrics').expect(200);

      expect(res.body.actorTypes).toBe(3);
      expectNoHiddenAdditionalTypes(JSON.parse(JSON.stringify(res.body)));
      // FR-5 5.4 — the dashboard's numbers carry no capacity aggregate either.
      expectNoRetiredCapacity(JSON.parse(JSON.stringify(res.body)));
    });
  });
});

// ============================================================================
// @sdd-spec actors/public-self-registration (T-13)
// ============================================================================

/**
 * T-13 — extends this release gate to the `registrations` module's four
 * public paths (FR-8 all 3 scenarios, NFR-1, DC-1, DC-2, `design.md` §6.2,
 * DD-2). Two sibling top-level `describe` blocks below, deliberately NOT
 * nested inside the `registration-source-and-consent` T-9 block above — see
 * that block's own doc comment for why `Registration` gets its OWN key/value
 * sets rather than reusing `FORBIDDEN_KEYS`/`DETAIL_ONLY_LEAKABLE_VALUES`/
 * `NEVER_PUBLIC_LEAKABLE_VALUES`.
 *
 * **C-9 / DD-2 — the iteration set is DERIVED from the runtime route table,
 * never compared to one.** {@link getRegisteredRoutes} reads Nest's OWN
 * routing metadata — the `PATH_METADATA`/`METHOD_METADATA` every
 * `@Get`/`@Post` decorator writes, the same source Nest's own
 * `RouterExplorer` (and `DiscoveryService`) read to build the real route
 * table.
 *
 * **MODULE-scoped, not controller-scoped (Reviewer FAIL 1, corrected
 * 2026-08-06 during T-13 rework).** The first revision read this metadata
 * off ONE named class, `RegistrationsController` — invisible to a SECOND
 * controller landing in the same module, and `design.md` §4's own file tree
 * already schedules `admin-registrations.controller.ts` into THIS module
 * for 3b. A second controller arriving there would leave the totality
 * assertion green while its routes get zero coverage — C-9 restored through
 * a different door, with the Done-when's "adding a public route to the
 * module fails the suite" false for that route. {@link getRegisteredRoutes}
 * therefore reads `RegistrationsModule`'s own `controllers` array off
 * `MODULE_METADATA.CONTROLLERS`, and unions {@link getControllerRoutes} —
 * the controller-level building block — over every entry. A route on ANY
 * controller this module registers, present or future, is discovered.
 *
 * **Considered and set aside: walking the booted Express app's own router
 * stack.** `design.md` §6.2 names it as an option alongside
 * `DiscoveryService`. Probed empirically against this app (Nest 11 /
 * Express 5): `instance.router.stack` registered every one of this module's
 * routes TWICE, with the bare `POST /registrations` route appearing once as
 * `/api/v1/registrations/` (trailing slash) and once as
 * `/api/v1/registrations`, from the SAME booted instance. **This is a
 * solvable rendering artifact, not an unresolvable one** — a
 * normalize-then-dedupe (strip the trailing slash, collect into a `Set`
 * keyed `${METHOD} ${path}`) would have handled it deterministically, and
 * would ALSO have stayed naturally app-wide (a real advantage the router
 * stack has and decorator metadata does not — see FAIL 1 above, which is
 * exactly the gap that advantage would have closed for free). An earlier
 * revision of this comment overstated the duplication as irresolvable
 * instead of naming that trade honestly, which a Reviewer correctly
 * rejected. Decorator metadata is kept anyway because it needs no booted
 * app at all and is the single source `RouterExplorer`/`DiscoveryService`
 * read from with no app-level rendering to normalize — but it pays for that
 * with having to be explicitly walked module-by-module (`MODULE_METADATA.CONTROLLERS`)
 * rather than getting app-wide coverage for free, which is the fix FAIL 1
 * required.
 *
 * **RA7 — the gate is the TOTALITY assertion, not the enumeration.** A
 * `for (const r of routes) { if (!fixture) continue; }` loop enumerates
 * every route perfectly and proves nothing about one with no fixture —
 * exactly the defect C-9 already found once, restored. `FIXTURE_MAP` below
 * is asserted TOTAL against the derived route list in one dedicated `it`,
 * and **bidirectionally** (Reviewer fold-in): `expect(Object.keys(FIXTURE_MAP).sort())
 * .toEqual(routes.map(routeKey).sort())` catches BOTH a derived route with
 * no matching entry (the original RA7 concern) AND a stale `FIXTURE_MAP`
 * entry matching no derived route (a fixture rotting silently after a
 * rename or removal) — a route added to the controller with no matching
 * entry fails THAT assertion, by name, rather than being silently skipped.
 * The scan loop that CONSUMES the map, further below, does not repeat the
 * `continue` shape either — a missing entry there `throw`s (a failure
 * signal), never skips silently, so the anti-pattern cannot survive by
 * hiding in the second consumer of the same map.
 *
 * **The Disqualifying clause's proof, performed manually against THIS
 * module-scoped code (both runs re-done after the FAIL 1 rework, neither
 * left as a standing test — a permanent throwaway route would itself become
 * an uncovered public path, the opposite of what this gate is for):**
 * 1. A temporary `@Get('t13-throwaway-probe')` handler with no
 *    `FIXTURE_MAP` entry was added to `RegistrationsController`, the suite
 *    was re-run and the totality assertion failed naming exactly
 *    `GET /api/v1/registrations/t13-throwaway-probe`, the handler was
 *    removed, and the suite returned to green.
 * 2. **The actual FAIL 1 gap:** a temporary SECOND controller, registered
 *    in `RegistrationsModule.controllers` alongside `RegistrationsController`,
 *    with one uncovered `@Get` route, was added; the suite was re-run and
 *    the totality assertion failed naming exactly that second controller's
 *    route, `GET /api/v1/registrations/t13-throwaway-second-controller-probe`;
 *    both the temporary controller and its module registration were
 *    removed (`git diff` confirmed clean on both files), and the suite
 *    returned to green.
 *
 * Both runs, verbatim, are recorded in `execution.md` → T-13 — a durable
 * artifact, not a transient report this comment cannot verify survives.
 *
 * **B28 — throttler isolation.** This block's own requests are counted in
 * each `it`'s comment and stay comfortably under `REGISTRATIONS_THROTTLE_LIMIT`
 * (20/60s per handler); the `429` body is asserted in a SEPARATE,
 * dedicated-app `describe` further below — the same isolation
 * `registrations-throttle.e2e.spec.ts` and `registrations-lookup.e2e.spec.ts`
 * already established, so a `429` never shares a `beforeAll`-scoped app
 * (and its in-memory counters) with any other assertion in this file.
 */

interface RegisteredRoute {
  method: string;
  path: string;
}

/**
 * Strip leading/trailing slashes off one path SEGMENT (never the joined
 * whole) — Nest itself stores a bare `@Post()`'s method path as the literal
 * string `"/"` (confirmed via {@link Reflect.getMetadata} against
 * `RegistrationsController.submitRegistration` before this function was
 * written), which must collapse to nothing when joined, not survive as an
 * empty segment between two slashes.
 */
function normalizePathSegment(segment: string): string {
  return segment.replace(/^\/+/, '').replace(/\/+$/, '');
}

/** Join a global prefix, a controller path, and a method path exactly the way Nest's own `RouterExplorer` would, using only the pieces this file needs (no query strings, no versioning, no wildcards — this module uses none of those). */
function joinRoutePath(globalPrefix: string, controllerPath: string, methodPath: string): string {
  const segments = [globalPrefix, controllerPath, methodPath]
    .map(normalizePathSegment)
    .filter((segment) => segment.length > 0);
  return `/${segments.join('/')}`;
}

/**
 * Reads the routes Nest itself will register for ONE `controller`, straight
 * off the `PATH_METADATA`/`METHOD_METADATA` its `@Get`/`@Post` decorators
 * wrote — the metadata SOURCE, not a rendering of it. Needs no booted app
 * at all: the decorators already ran when the controller class was
 * imported. **Controller-scoped by design** — this is a building block;
 * {@link getRegisteredRoutes} below is the totality boundary, and it is
 * MODULE-scoped (Reviewer FAIL 1) precisely so this function is never
 * called against a single hardcoded class from the totality path.
 */
function getControllerRoutes(
  controller: { new (...args: never[]): unknown },
  globalPrefix: string,
): RegisteredRoute[] {
  const controllerPath: string = Reflect.getMetadata(PATH_METADATA, controller) ?? '';
  const prototype = (controller as { prototype: object }).prototype as Record<string, unknown>;
  const routes: RegisteredRoute[] = [];
  for (const propertyName of Object.getOwnPropertyNames(prototype)) {
    if (propertyName === 'constructor') continue;
    const handler = prototype[propertyName];
    if (typeof handler !== 'function') continue;

    const methodPathRaw: string | string[] | undefined = Reflect.getMetadata(
      PATH_METADATA,
      handler,
    );
    const requestMethod: RequestMethod | undefined = Reflect.getMetadata(METHOD_METADATA, handler);
    if (methodPathRaw === undefined || requestMethod === undefined) continue; // not a route handler

    const methodPaths = Array.isArray(methodPathRaw) ? methodPathRaw : [methodPathRaw];
    for (const methodPath of methodPaths) {
      routes.push({
        method: RequestMethod[requestMethod],
        path: joinRoutePath(globalPrefix, controllerPath, methodPath),
      });
    }
  }
  return routes;
}

/**
 * MODULE-scoped route derivation — the actual totality boundary (Reviewer
 * FAIL 1). Reads `moduleClass`'s own `controllers` array off
 * `MODULE_METADATA.CONTROLLERS` and unions {@link getControllerRoutes} over
 * EVERY entry, so a route on ANY controller this module registers — one
 * today, or a second one `design.md` §4 already schedules for 3b — is
 * discovered automatically. Needs no booted app at all: every decorator
 * this reads already ran when the module was imported — kept inside
 * `beforeAll` below purely for proximity to where it is used.
 */
function getRegisteredRoutes(
  moduleClass: { new (...args: never[]): unknown },
  globalPrefix: string,
): RegisteredRoute[] {
  const controllers: Array<{ new (...args: never[]): unknown }> =
    Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, moduleClass) ?? [];
  return controllers.flatMap((controller) => getControllerRoutes(controller, globalPrefix));
}

/** `${METHOD} ${path}` — the key `FIXTURE_MAP` and the totality check share. */
function routeKey(method: string, path: string): string {
  return `${method} ${path}`;
}

/**
 * Registration-specific forbidden KEYS (`design.md` §6.2: "payload keys,
 * submitterEmail, id, reviewedBySub, reviewedByEmail"), widened to every
 * `RegistrationPayloadDto` leaf field so a payload value is caught even if
 * it ever reached a response OUTSIDE the `payload` wrapper key. Distinct
 * from {@link FORBIDDEN_KEYS} on purpose: several names here (`region`,
 * `crops`, `sex`) are legitimately PUBLIC `Actor` fields, but no
 * registration-route response may EVER contain them regardless of what is
 * public elsewhere — reusing the `Actor` set here would silently under-cover
 * this table, the opposite failure of the one DD-2 already prevents for the
 * `Actor` scan.
 */
const REGISTRATION_FORBIDDEN_KEYS: readonly string[] = [
  // Registration columns never public (design.md §2.2, §6.2).
  'payload',
  'submitterEmail',
  'id',
  'emailVerifiedAt',
  'consentAcceptedAt',
  'consentPolicyVersion',
  'publishedActorId',
  'reviewedBySub',
  'reviewedByEmail',
  'reviewedAt',
  'rejectionReason',
  'duplicateDismissals',
  // RegistrationPayloadDto leaf fields (design.md §4.1) — the literal-pick
  // serializer (§6.2 layer 1) never emits any of these under any key name.
  'traderName',
  'traderType',
  'contactPerson',
  'position',
  'district',
  'marketLocation',
  'sex',
  'region',
  'gpsLatitude',
  'gpsLongitude',
  'crops',
  'otherCrops',
  // The retired capacity: a LEGACY stored payload still holds one (the fixtures
  // below), and no registration response may echo it under its own name (FR-5 5.6).
  RETIRED_CAPACITY_KEY,
  'phone',
  // The OTP-verified submitter address as it names itself in the REQUEST —
  // never a legitimate RESPONSE key on any of this module's four paths.
  'email',
];

/**
 * A fully-populated Registration row shape, standing in for the Prisma
 * `Registration` model — every non-public field carries a distinctive,
 * greppable "DO NOT LEAK" value (or, for numerics, a value long enough not
 * to collide with an unrelated digit run elsewhere) so a leak of ANY of
 * them is unmistakable in a failure message, mirroring the `fixtureActor`
 * convention above.
 */
interface RegistrationFixtureRow {
  id: string;
  reference: string;
  status: RegistrationStatus;
  payload: {
    traderName: string;
    traderType: string;
    contactPerson: string;
    position: string;
    district: string;
    marketLocation: string;
    sex: string;
    country?: string;
    region: string;
    gpsLatitude: number;
    gpsLongitude: number;
    crops: string[];
    otherCrops: string;
    phone: string;
    /** The retired capacity key, held by LEGACY stored payloads (see `retiredCapacity`). */
    [retired: string]: unknown;
  };
  submitterEmail: string;
  emailVerifiedAt: Date;
  consentAcceptedAt: Date;
  consentPolicyVersion: string;
  publishedActorId: string | null;
  reviewedBySub: string;
  reviewedByEmail: string;
  reviewedAt: Date;
  rejectionReason: string | null;
  reviewNote: string;
  duplicateDismissals: null;
  createdAt: Date;
  updatedAt: Date;
}

const APPROVED_REGISTRATION_ROW: RegistrationFixtureRow = {
  id: 'reg-approved-internal-id-do-not-leak',
  reference: 'REG-2026-9101',
  status: RegistrationStatus.APPROVED,
  payload: {
    traderName: 'Approved Fixture Traders — DO NOT LEAK',
    traderType: 'seed_company',
    contactPerson: 'Approved Fixture Contact Person — DO NOT LEAK',
    position: 'Approved Fixture Position — DO NOT LEAK',
    district: 'Approved Fixture District — DO NOT LEAK',
    marketLocation: 'Approved Fixture Market — DO NOT LEAK',
    sex: 'F',
    country: 'TZ',
    region: 'Mbeya',
    gpsLatitude: -8.9001234,
    gpsLongitude: 33.4601234,
    crops: ['sorghum'],
    otherCrops: 'Approved Fixture Other Crop — DO NOT LEAK',
    ...retiredCapacity(84213),
    phone: '+255700003001',
  },
  submitterEmail: 'approved-fixture-do-not-leak@example.com',
  emailVerifiedAt: new Date('2026-01-01T00:00:00Z'),
  consentAcceptedAt: new Date('2026-01-01T00:00:00Z'),
  consentPolicyVersion: 'v-approved-fixture-do-not-leak',
  publishedActorId: 'actor-approved-fixture-do-not-leak',
  reviewedBySub: 'cognito-sub-approved-fixture-do-not-leak',
  reviewedByEmail: 'admin-approved-fixture-do-not-leak@example.com',
  reviewedAt: new Date('2026-01-02T00:00:00Z'),
  rejectionReason: null,
  reviewNote: 'Approved fixture review note — visible ONLY via its OWN lookup response',
  duplicateDismissals: null,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-02T00:00:00Z'),
};

const REJECTED_REGISTRATION_ROW: RegistrationFixtureRow = {
  id: 'reg-rejected-internal-id-do-not-leak',
  reference: 'REG-2026-9102',
  status: RegistrationStatus.REJECTED,
  payload: {
    traderName: 'Rejected Fixture Traders — DO NOT LEAK',
    traderType: 'ngo',
    contactPerson: 'Rejected Fixture Contact Person — DO NOT LEAK',
    position: 'Rejected Fixture Position — DO NOT LEAK',
    district: 'Rejected Fixture District — DO NOT LEAK',
    marketLocation: 'Rejected Fixture Market — DO NOT LEAK',
    sex: 'M',
    region: 'Dodoma',
    gpsLatitude: -6.1701234,
    gpsLongitude: 35.7401234,
    crops: ['groundnut'],
    otherCrops: 'Rejected Fixture Other Crop — DO NOT LEAK',
    ...retiredCapacity(71349),
    phone: '+255700003002',
  },
  submitterEmail: 'rejected-fixture-do-not-leak@example.com',
  emailVerifiedAt: new Date('2026-01-03T00:00:00Z'),
  consentAcceptedAt: new Date('2026-01-03T00:00:00Z'),
  consentPolicyVersion: 'v-rejected-fixture-do-not-leak',
  publishedActorId: null,
  reviewedBySub: 'cognito-sub-rejected-fixture-do-not-leak',
  reviewedByEmail: 'admin-rejected-fixture-do-not-leak@example.com',
  reviewedAt: new Date('2026-01-04T00:00:00Z'),
  rejectionReason: 'DUPLICATE_OF_EXISTING_RECORD_FIXTURE_DO_NOT_LEAK',
  reviewNote: 'Rejected fixture review note — visible ONLY via its OWN lookup response',
  duplicateDismissals: null,
  createdAt: new Date('2026-01-03T00:00:00Z'),
  updatedAt: new Date('2026-01-04T00:00:00Z'),
};

/**
 * The `POST /registrations` submission fixture — its own PII values, kept
 * distinct from the two lookup fixtures above so a cross-endpoint leak
 * cannot hide behind a value shared between them.
 */
const SUBMIT_PAYLOAD_FIXTURE = {
  traderName: 'Submit Fixture Traders — DO NOT LEAK',
  traderType: 'seed_company',
  contactPerson: 'Submit Fixture Contact Person — DO NOT LEAK',
  position: 'Submit Fixture Position — DO NOT LEAK',
  district: 'Submit Fixture District — DO NOT LEAK',
  marketLocation: 'Submit Fixture Market — DO NOT LEAK',
  sex: 'F',
  country: 'TZ',
  region: 'Mbeya',
  gpsLatitude: -8.9123456,
  gpsLongitude: 33.4612345,
  crops: ['sorghum'],
  otherCrops: 'Submit Fixture Other Crop — DO NOT LEAK',
  ...retiredCapacity(63187),
  phone: '+255700009911',
};
const SUBMIT_SUBMITTER_EMAIL = 'submit-fixture-do-not-leak@example.com';
const SUBMIT_CREATED_ROW_ID = 'submit-created-internal-id-do-not-leak';

function submitBodyFixture(): Record<string, unknown> {
  return {
    email: SUBMIT_SUBMITTER_EMAIL,
    code: '123456',
    consent: { accepted: true, policyVersion: CONSENT_POLICY_VERSION },
    payload: SUBMIT_PAYLOAD_FIXTURE,
  };
}

/**
 * Extract every non-public field VALUE off a {@link RegistrationFixtureRow}
 * as strings, for the direct substring scan below. `status` and
 * `reviewNote` are deliberately EXCLUDED — both are the one thing the
 * public lookup MAY legitimately return for THIS row's own successful
 * lookup (design.md §2.2), asserted PRESENT (not absent) by the
 * approved/rejected cross-check test further below. `sex`/`traderType`/
 * `region`/`crops` are also excluded from this VALUE list (though not from
 * {@link REGISTRATION_FORBIDDEN_KEYS} above): those are short,
 * closed-vocabulary values (`'F'`, `'seed_company'`, `'Mbeya'`) with a real
 * risk of colliding with unrelated content elsewhere and producing a false
 * failure — the KEY-based scan already forbids them appearing under their
 * own name regardless of value, which is the safer signal for that shape.
 */
function nonPublicValues(row: RegistrationFixtureRow): string[] {
  const raw: Array<string | number | null> = [
    row.id,
    row.submitterEmail,
    row.reviewedBySub,
    row.reviewedByEmail,
    row.reviewedAt.toISOString(),
    row.rejectionReason,
    row.publishedActorId,
    row.consentPolicyVersion,
    row.payload.traderName,
    row.payload.contactPerson,
    row.payload.position,
    row.payload.district,
    row.payload.marketLocation,
    row.payload.otherCrops,
    row.payload.phone,
    row.payload[RETIRED_CAPACITY_KEY] as number,
    row.payload.gpsLatitude,
    row.payload.gpsLongitude,
  ];
  return raw.filter((v): v is string | number => v !== null).map((v) => String(v));
}

/**
 * The union of every non-public value across BOTH lookup fixtures and the
 * submit fixture — the value sweep every registration-route response is
 * checked against (design.md §6.2: "asserted as values … from an approved
 * and a rejected fixture").
 */
const REGISTRATION_LEAKABLE_VALUES: readonly string[] = [
  ...nonPublicValues(APPROVED_REGISTRATION_ROW),
  ...nonPublicValues(REJECTED_REGISTRATION_ROW),
  SUBMIT_CREATED_ROW_ID,
  SUBMIT_SUBMITTER_EMAIL,
  SUBMIT_PAYLOAD_FIXTURE.traderName,
  SUBMIT_PAYLOAD_FIXTURE.contactPerson,
  SUBMIT_PAYLOAD_FIXTURE.position,
  SUBMIT_PAYLOAD_FIXTURE.district,
  SUBMIT_PAYLOAD_FIXTURE.marketLocation,
  SUBMIT_PAYLOAD_FIXTURE.otherCrops,
  SUBMIT_PAYLOAD_FIXTURE.phone,
  String((SUBMIT_PAYLOAD_FIXTURE as Record<string, unknown>)[RETIRED_CAPACITY_KEY]),
  String(SUBMIT_PAYLOAD_FIXTURE.gpsLatitude),
  String(SUBMIT_PAYLOAD_FIXTURE.gpsLongitude),
];

/**
 * Assert `res`'s parsed body (key scan) and raw wire text (value scan)
 * carry neither a {@link REGISTRATION_FORBIDDEN_KEYS} key nor a
 * {@link REGISTRATION_LEAKABLE_VALUES} value — the same two-layer scan this
 * file already established for `Actor`, reused via the now-parameterised
 * `expectNoPiiKeys`/`collectForbiddenValues`, over the `registrations`
 * module's OWN sets.
 */
function expectRegistrationResponseClean(res: request.Response): void {
  const wire = JSON.parse(JSON.stringify(res.body ?? {}));
  expectNoPiiKeys(wire, REGISTRATION_FORBIDDEN_KEYS);
  expect(collectForbiddenValues(wire, REGISTRATION_FORBIDDEN_KEYS)).toHaveLength(0);
  for (const leakableValue of REGISTRATION_LEAKABLE_VALUES) {
    expect(res.text).not.toContain(leakableValue);
  }
}

interface SequenceRow {
  year: number;
  seq: number;
}

interface LookupAttemptRow {
  ip: string;
  reference: string;
  windowStartIso: string;
  attempts: number;
}

interface FakeRegistrationTx {
  $executeRaw: (strings: TemplateStringsArray, ...values: unknown[]) => Promise<number>;
  $queryRaw: (strings: TemplateStringsArray) => Promise<Array<Record<string, unknown>>>;
  registration: { create: jest.Mock };
}

/**
 * A Prisma mock covering every `registrations` write/read path T-13's
 * fixtures exercise: `RegistrationSequence`'s allocator (submit),
 * `RegistrationLookupAttempt`'s composite counter (lookup), and
 * `registration.findUnique`/`create`. Combines the two fake `$transaction`
 * shapes `registrations-submit.e2e.spec.ts` and
 * `registrations-lookup.e2e.spec.ts` each already establish independently —
 * reused here rather than re-derived, since both raw-SQL dispatch patterns
 * (`RegistrationSequence` / `RegistrationLookupAttempt`) are already proven
 * against real concurrent load elsewhere in this spec's own test suite;
 * T-13 only needs them to behave consistently, not to re-prove them.
 */
function buildRegistrationPrismaMock(
  registrationCreateSpy: jest.Mock,
): Partial<PrismaService> {
  const sequenceRows: SequenceRow[] = [];
  const lookupAttemptRows: LookupAttemptRow[] = [];

  const transactionMock = jest.fn(
    async (callback: (tx: FakeRegistrationTx) => Promise<unknown>) => {
      let sessionNewRegSeq: number | null = null;
      let sessionNewLookupAttempts: number | null = null;
      const tx: FakeRegistrationTx = {
        $executeRaw: async (strings, ...values) => {
          const sql = strings.join('?');
          if (sql.includes('RegistrationSequence')) {
            const [year] = values as [number];
            let row = sequenceRows.find((r) => r.year === year);
            if (!row) {
              row = { year, seq: 1 };
              sequenceRows.push(row);
            } else {
              row.seq += 1;
            }
            sessionNewRegSeq = row.seq;
            return 1;
          }
          if (sql.includes('RegistrationLookupAttempt')) {
            const [ip, reference, windowStart] = values as [string, string, Date];
            const windowStartIso = windowStart.toISOString();
            let row = lookupAttemptRows.find(
              (r) => r.ip === ip && r.reference === reference && r.windowStartIso === windowStartIso,
            );
            if (!row) {
              row = { ip, reference, windowStartIso, attempts: 1 };
              lookupAttemptRows.push(row);
            } else {
              row.attempts += 1;
            }
            sessionNewLookupAttempts = row.attempts;
            return 1;
          }
          throw new Error(`Fake tx.$executeRaw: unrecognized SQL: ${sql}`);
        },
        $queryRaw: async (strings) => {
          const sql = strings.join('?');
          if (sql.includes('@newRegSeq')) return [{ newRegSeq: sessionNewRegSeq }];
          if (sql.includes('@newLookupAttempts')) {
            return [{ newLookupAttempts: sessionNewLookupAttempts }];
          }
          throw new Error(`Fake tx.$queryRaw: unrecognized SQL: ${sql}`);
        },
        registration: { create: registrationCreateSpy },
      };
      return callback(tx);
    },
  );

  const findUniqueSpy = jest.fn(async ({ where }: { where: { reference: string } }) => {
    if (where.reference === APPROVED_REGISTRATION_ROW.reference) return APPROVED_REGISTRATION_ROW;
    if (where.reference === REJECTED_REGISTRATION_ROW.reference) return REJECTED_REGISTRATION_ROW;
    return null;
  });

  const lookupAttemptUpdateSpy = jest.fn(
    async ({
      where,
    }: {
      where: { ip_reference_windowStart: { ip: string; reference: string; windowStart: Date } };
    }) => {
      const key = where.ip_reference_windowStart;
      const windowStartIso = key.windowStart.toISOString();
      const row = lookupAttemptRows.find(
        (r) => r.ip === key.ip && r.reference === key.reference && r.windowStartIso === windowStartIso,
      );
      if (row) row.attempts = 0;
      return row ?? null;
    },
  );

  return {
    $transaction: transactionMock,
    registration: { create: registrationCreateSpy, findUnique: findUniqueSpy },
    registrationLookupAttempt: { update: lookupAttemptUpdateSpy },
  } as unknown as Partial<PrismaService>;
}

/**
 * `admin/registration-review-queue` T-4 — the FIRST `access: 'admin'`
 * `FIXTURE_MAP` entry (below) needs a real `JwtAuthGuard` override so
 * `sendAnonymous`/`sendStaff` can exercise the actual guard stack over
 * HTTP, exactly as `admin-actors-crud.e2e.spec.ts` already does for the
 * `admin/actors` surface. Copied from that file's module-scope
 * `TestJwtAuthGuard`/`TOKEN_USERS` verbatim (not re-derived) — see this
 * file's JSDoc contract block above `FIXTURE_MAP` for why.
 */
const TOKEN_USERS: Record<string, AuthUser> = {
  'admin-token': {
    sub: 'admin-sub',
    username: 'admin-user',
    groups: ['admin'],
    role: 'Admin',
  },
  'staff-token': {
    sub: 'staff-sub',
    username: 'staff-user',
    groups: ['staff'],
    role: 'Staff',
  },
  'public-token': {
    sub: 'public-sub',
    username: 'public-user',
    groups: [],
    role: 'Public',
  },
};

/** Pull the token out of an `Authorization: Bearer <token>` header. */
function extractBearer(header: string | undefined): string | undefined {
  if (!header) return undefined;
  const [scheme, token] = header.split(' ');
  return scheme?.toLowerCase() === 'bearer' && token ? token : undefined;
}

/**
 * Test guard replacing Cognito JWT verification. Maps known Bearer tokens
 * to fixed `req.user` identities; a missing or unknown token throws `401` —
 * the same shape a real, unauthenticated `Authorization` header failure
 * takes in production (`JwtAuthGuard`).
 */
@Injectable()
class TestJwtAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const token = extractBearer(req.headers?.authorization);
    if (!token || !TOKEN_USERS[token]) {
      throw new UnauthorizedException('Invalid token');
    }
    req.user = TOKEN_USERS[token];
    return true;
  }
}

describe(
  'PII boundary (HTTP e2e) — registrations module (T-13, release gate: FR-8, NFR-1, DC-1, DC-2)',
  () => {
    let app: NestExpressApplication;
    let registrationCreateSpy: jest.Mock;
    let verifyCodeMock: jest.Mock;
    let consumeCodeMock: jest.Mock;
    let issueCodeMock: jest.Mock;
    let sendVerificationCodeMock: jest.Mock;
    let sendReceiptMock: jest.Mock;
    let routes: RegisteredRoute[];

    beforeAll(async () => {
      registrationCreateSpy = jest.fn().mockResolvedValue({ id: SUBMIT_CREATED_ROW_ID });
      verifyCodeMock = jest.fn();
      consumeCodeMock = jest.fn();
      issueCodeMock = jest.fn();
      sendVerificationCodeMock = jest.fn().mockResolvedValue(undefined);
      sendReceiptMock = jest.fn().mockResolvedValue(undefined);

      const moduleRef: TestingModule = await Test.createTestingModule({
        imports: [AppModule],
      })
        .overrideProvider(PrismaService)
        .useValue(buildRegistrationPrismaMock(registrationCreateSpy))
        .overrideProvider(EmailVerificationService)
        .useValue({
          verifyCode: verifyCodeMock,
          consumeCode: consumeCodeMock,
          issueCode: issueCodeMock,
        } as unknown as EmailVerificationService)
        .overrideProvider(MailService)
        .useValue({
          sendVerificationCode: sendVerificationCodeMock,
          sendReceipt: sendReceiptMock,
          // `admin/registration-review-queue` T-8's `approve` route calls
          // `sendApproval` — never reached by any assertion in this file
          // (every admin-entry request here is rejected by the guard stack
          // before the controller method runs), but the DI graph still
          // needs the method to exist on this override.
          sendApproval: jest.fn().mockResolvedValue(undefined),
          // ATP-78 — `POST /registrations` now also notifies the admins.
          sendNewRegistrationNotice: jest.fn().mockResolvedValue(undefined),
        } as unknown as MailService)
        // ATP-78 — keeps this gate hermetic: no live Cognito lookup.
        .overrideProvider(AdminRecipientResolver)
        .useValue({
          resolve: jest.fn().mockResolvedValue(['admin@example.org']),
          resetCache: jest.fn(),
        } as unknown as AdminRecipientResolver)
        // `admin/registration-review-queue` T-4 — the FIRST `access: 'admin'`
        // FIXTURE_MAP entry needs a real guard stack over HTTP so
        // `sendAnonymous`/`sendStaff` actually exercise `JwtAuthGuard` +
        // `RolesGuard`, not the always-401 real Cognito verifier this test
        // process has no JWKS reachable for.
        .overrideGuard(JwtAuthGuard)
        .useValue(new TestJwtAuthGuard())
        .compile();

      app = moduleRef.createNestApplication<NestExpressApplication>();
      // T-12's corrected, production-matching bootstrap — required so this
      // gate's own `400` coverage (below) actually renders the `details`
      // array DC-2 exists to inspect.
      app.setGlobalPrefix('api/v1');
      app.useGlobalPipes(createValidationPipe());
      configurePayloadCap(app);
      configureBodyParser(app);
      await app.init();

      routes = getRegisteredRoutes(RegistrationsModule, 'api/v1');
    });

    afterAll(async () => {
      await app.close();
    });

    beforeEach(() => {
      verifyCodeMock.mockReset().mockResolvedValue({ outcome: 'MATCHED', id: 'ev-fixture-row' });
      consumeCodeMock.mockReset().mockResolvedValue(true);
      issueCodeMock.mockReset().mockResolvedValue({ code: '654321', expiresAt: new Date() });
      sendVerificationCodeMock.mockReset().mockResolvedValue(undefined);
      sendReceiptMock.mockReset().mockResolvedValue(undefined);
      registrationCreateSpy.mockClear();
    });

    it(
      'discovers at least one registered route under /api/v1/registrations — guards against the ' +
        'derivation itself silently returning nothing, which would make every test below vacuous',
      () => {
        expect(routes.length).toBeGreaterThan(0);
      },
    );

    describe('every registered public route has a fixture (RA7 — the totality assertion)', () => {
      /**
       * **The `FIXTURE_MAP` entry shape (DD-16) — a discriminant, never an
       * exemption flag.** Every entry still asserts a LEAK is impossible;
       * `access` changes WHAT is asserted, never WHETHER a route is
       * asserted. The bidirectional totality test below reads `Object.keys`
       * only, so it is unaffected by which variant an entry is — a route
       * with no entry at all still fails there, by name, regardless of
       * `access`.
       *
       * - `{ access: 'public', send }` — a route reachable with no
       *   authentication that MUST leak nothing to anyone. `send()` is
       *   called once; the response MUST be a 2xx and MUST be PII-clean
       *   (`expectRegistrationResponseClean`). This is every entry today.
       * - `{ access: 'admin', sendAnonymous, sendStaff }` — a route that
       *   legitimately returns PII, but ONLY to an authenticated `Admin`.
       *   The assertion is still a leak assertion, aimed at every caller
       *   who is NOT that Admin:
       *   - `sendAnonymous()` — the identical request with no
       *     `Authorization` header — MUST resolve `401`.
       *   - `sendStaff()` — the identical request authenticated as a
       *     `Staff` (not `Admin`) principal — MUST resolve `403`.
       *   - BOTH responses are run through `expectRegistrationResponseClean`,
       *     which two-layer scans the body: a forbidden-KEY scan
       *     (`REGISTRATION_FORBIDDEN_KEYS` — includes `payload`, `id`,
       *     `submitterEmail`, `reviewedByEmail`) and a fixed-VALUE sweep
       *     (`REGISTRATION_LEAKABLE_VALUES`). For a `401`/`403` this is
       *     BELT AND SUSPENDERS with the status assertion, not a
       *     substitute for it: a guard that fails open, or 403s late after
       *     partially building a body, is still caught here — but caught
       *     principally by the KEY scan, because every PII field this
       *     module can leak (`payload`, `submitterEmail`, `id`,
       *     `reviewedByEmail`, …) is a forbidden KEY, not merely a fixed
       *     VALUE. **Know the limitation:** `REGISTRATION_LEAKABLE_VALUES`
       *     is a fixed list drawn from THIS FILE's own fixtures. A route
       *     that reads a row a later task adds to the Prisma mock — one
       *     whose values are not in that fixed list — would leak that
       *     row's VALUES undetected by the value sweep; only the KEY scan
       *     would still catch it, and only for keys already forbidden
       *     above. Do not describe this coverage as value-leak-proof
       *     against arbitrary future rows; it is not.
       *
       * **The admin-entry contract, for T-4…T-9 — copy one of the two
       * shapes above verbatim; do not invent a third.** Adding the FIRST
       * `access: 'admin'` entry to this map also requires overriding
       * `JwtAuthGuard` in the OUTER `describe`'s `beforeAll` — the one at
       * this file's `describe('PII boundary (HTTP e2e) — registrations
       * module (T-13, release gate: FR-8, NFR-1, DC-1, DC-2)')` block
       * that builds `app` via
       * `Test.createTestingModule({ imports: [AppModule] })…compile()` —
       * NOT the sibling top-level `describe('PII boundary (HTTP e2e) —
       * registrations module, 429 isolation (T-13, B28)')` further below
       * in this file, which also builds an app the same way but is a
       * different block, and NOT this nested `describe('every registered
       * public route has a fixture …')`, which has no `beforeAll` of its
       * own and shares the outer block's `app`. Chain
       * `.overrideGuard(JwtAuthGuard).useValue(new TestJwtAuthGuard())`
       * onto that same `Test.createTestingModule(...)` call, mapping
       * fixed bearer tokens to `Admin` / `Staff` / no identity —
       * `admin-actors-crud.e2e.spec.ts`'s `TestJwtAuthGuard` class and
       * `TOKEN_USERS` map (both MODULE-scope declarations in that file,
       * not contents of its `beforeAll` — what lives in that `beforeAll`
       * is the `.overrideGuard(...)` chain itself) are the exemplar to
       * copy, not re-derive. `sendStaff()` sends
       * `Authorization: Bearer staff-token`; `sendAnonymous()` sends no
       * `Authorization` header at all. Do **not** add an
       * `Admin`-authenticated request builder to an entry here — a 200
       * response containing real PII to a legitimately-authorized Admin is
       * this spec's INTENDED behaviour, asserted by that task's own
       * feature test (e.g. T-6's registration-detail test), not by this
       * release gate, whose job stops at proving the boundary holds
       * against everyone who is not supposed to see it.
       *
       * **The sender-to-key binding is NOT enforced by the map's shape —
       * you must get it right by hand.** Nothing here checks that
       * `sendAnonymous`/`sendStaff` actually issue a request against the
       * route their entry is keyed under; a `FixtureEntry` is just two
       * closures next to a string key. Nothing enforces the match for
       * `public` entries either — a `public` entry keyed `/verify` that
       * sends to `/lookup` would also pass green (all four current
       * entries do match, verified by re-reading each key against its
       * closure). The true distinction a parameterized `:id`-scoped key
       * loses is COMPARABILITY: none of the four existing `public` routes
       * are parameterized, so a literal key CAN be checked by eye against
       * a sender's literal URL; a parameterized key can never equal its
       * sender's concrete URL, so that eyeball check is unavailable for
       * it. `design.md` §5 adds four `:id`-scoped sibling routes — three
       * writes (`POST /api/v1/admin/registrations/:id/approve`,
       * `/reject`, `/dismiss-duplicate`) plus one read
       * (`GET /api/v1/admin/registrations/:id`); a fifth route,
       * `GET /api/v1/admin/registrations`, is not `:id`-scoped. All three
       * writes share an identical unauthorized/under-privileged shape
       * (`401` anonymous / `403` Staff), so they are mutually
       * substitutable by copy-paste: an entry keyed `.../:id/reject`
       * whose `sendAnonymous`/
       * `sendStaff` actually `POST` to `.../:id/approve` returns `401`/
       * `403` identically and **passes green while `reject` itself is
       * never exercised** — a plausible copy-paste outcome, not sabotage.
       * **`sendAnonymous`/`sendStaff` MUST target the exact route this
       * entry's key names; a request sent to a wrong sibling path also
       * returns `401`/`403` and will pass green without proving anything
       * about the route it claims to cover.** When adding a `:id`-scoped
       * entry, re-read the key string against the URL literal in both
       * closures before trusting the test.
       *
       * **Why `toBe(401)` (not `expect([401, 403]).toContain(...)`) is the
       * exact, load-bearing assertion for `sendAnonymous()`.** It is the
       * only check in this file that detects `@UseGuards` order
       * inversion. `@UseGuards(RolesGuard, JwtAuthGuard)` — guards
       * reversed from the correct `@UseGuards(JwtAuthGuard, RolesGuard)`
       * — makes an anonymous caller hit `RolesGuard` first with
       * `req.user === undefined`, which resolves `403`, not `401`.
       * Loosening this to `expect([401, 403]).toContain(anonRes.status)`
       * would make that exact inversion pass. Do not relax it merely
       * because a future controller returns `403` to an anonymous caller
       * under some other guard arrangement — that is the bug this
       * assertion exists to catch, not a false positive to accommodate.
       *
       * The scan loop's missing-entry branch (below) is unconditional and
       * reads `access` only AFTER confirming an entry exists at all — a
       * route with no entry still `throw`s, never `continue`s, regardless
       * of which variant a future entry would have used (R-10).
       */
      type FixtureEntry =
        | { access: 'public'; send: () => request.Test }
        | { access: 'admin'; sendAnonymous: () => request.Test; sendStaff: () => request.Test };

      const FIXTURE_MAP: Record<string, FixtureEntry> = {
        [routeKey('GET', '/api/v1/registrations/consent-policy')]: {
          access: 'public',
          send: () => request(app.getHttpServer()).get('/api/v1/registrations/consent-policy'),
        },
        [routeKey('POST', '/api/v1/registrations/verify')]: {
          access: 'public',
          send: () =>
            request(app.getHttpServer())
              .post('/api/v1/registrations/verify')
              .send({ email: 'route-scan-probe@example.com' }),
        },
        [routeKey('POST', '/api/v1/registrations')]: {
          access: 'public',
          send: () =>
            request(app.getHttpServer()).post('/api/v1/registrations').send(submitBodyFixture()),
        },
        [routeKey('POST', '/api/v1/registrations/lookup')]: {
          access: 'public',
          send: () =>
            request(app.getHttpServer())
              .post('/api/v1/registrations/lookup')
              .send({
                reference: APPROVED_REGISTRATION_ROW.reference,
                email: APPROVED_REGISTRATION_ROW.submitterEmail,
              }),
        },
        // `admin/registration-review-queue` T-4 — the FIRST `access: 'admin'`
        // entry (FR-9 scenario 3). Not `:id`-scoped, so its key IS its
        // sender's literal URL — verified by eye against both closures below.
        [routeKey('GET', '/api/v1/admin/registrations')]: {
          access: 'admin',
          sendAnonymous: () => request(app.getHttpServer()).get('/api/v1/admin/registrations'),
          sendStaff: () =>
            request(app.getHttpServer())
              .get('/api/v1/admin/registrations')
              .set('Authorization', 'Bearer staff-token'),
        },
        // `admin/registration-review-queue` T-6 — the FIRST `:id`-SCOPED
        // `FIXTURE_MAP` entry. Its key, `GET /api/v1/admin/registrations/:id`,
        // is the raw decorator path Nest itself derives (`@Get(':id')`) — it
        // can NEVER equal a sender's concrete probe URL, so the usual
        // key-vs-URL eyeball check does not apply here (see the admin-entry
        // contract JSDoc above). Checked by hand instead: both closures below
        // target `/api/v1/admin/registrations/<a single path segment>` — the
        // SAME controller/method as the collection route above, one path
        // segment deeper, and there is no sibling static route under this
        // controller (e.g. no `/bulk`) that a single-segment id could
        // collide with. The probe id's value is irrelevant to this test:
        // `sendAnonymous`/`sendStaff` are both rejected by the guard stack
        // before the controller method — let alone `AdminRegistrationsService
        // .getById`'s Prisma lookup — ever runs, so no Prisma mock support
        // for this id is needed (proven separately, and more pointedly, by
        // the 403-indistinguishability test below, which uses a REAL fixture
        // id for exactly this reason).
        [routeKey('GET', '/api/v1/admin/registrations/:id')]: {
          access: 'admin',
          sendAnonymous: () =>
            request(app.getHttpServer()).get(
              '/api/v1/admin/registrations/admin-registrations-detail-route-scan-probe-id',
            ),
          sendStaff: () =>
            request(app.getHttpServer())
              .get('/api/v1/admin/registrations/admin-registrations-detail-route-scan-probe-id')
              .set('Authorization', 'Bearer staff-token'),
        },
        // `admin/registration-review-queue` T-7 — the THIRD `access: 'admin'`
        // entry, and the FIRST WRITE (`POST`) route in this map. Its key,
        // `POST /api/v1/admin/registrations/:id/dismiss-duplicate`, is the
        // raw decorator path (`@Post(':id/dismiss-duplicate')`) — never a
        // sender's concrete URL — so it is checked by hand, per the
        // admin-entry contract JSDoc above: both closures below target
        // `/api/v1/admin/registrations/<a single path segment>/dismiss-duplicate`,
        // the SAME controller as the two entries above, one literal segment
        // deeper than the `:id` detail route — re-read against T-8/T-9's
        // sibling write routes (`/:id/approve`, `/:id/reject`) once they
        // land, since all three share an identical 401/403 shape and are
        // mutually substitutable by copy-paste (the exact trap this file's
        // contract JSDoc names). The probe id and body are irrelevant to
        // this test: `sendAnonymous`/`sendStaff` are both rejected by the
        // guard stack before the controller method — let alone
        // `AdminRegistrationsService.dismissDuplicate`'s Prisma lookups —
        // ever run, so no Prisma mock support for either probe value is
        // needed. A body is still sent (matching
        // `RegistrationDismissDuplicateDto`'s shape) so a future guard-order
        // regression that let a request reach the validation pipe would not
        // ALSO surface as an unrelated `400` masking the real assertion.
        [routeKey('POST', '/api/v1/admin/registrations/:id/dismiss-duplicate')]: {
          access: 'admin',
          sendAnonymous: () =>
            request(app.getHttpServer())
              .post(
                '/api/v1/admin/registrations/admin-registrations-dismiss-duplicate-route-scan-probe-id/dismiss-duplicate',
              )
              .send({ candidateActorId: 'route-scan-probe-candidate-actor-id' }),
          sendStaff: () =>
            request(app.getHttpServer())
              .post(
                '/api/v1/admin/registrations/admin-registrations-dismiss-duplicate-route-scan-probe-id/dismiss-duplicate',
              )
              .set('Authorization', 'Bearer staff-token')
              .send({ candidateActorId: 'route-scan-probe-candidate-actor-id' }),
        },
        // `admin/registration-review-queue` T-8 — the FOURTH `access: 'admin'`
        // entry, and the SECOND WRITE (`POST`) route in this map. Its key,
        // `POST /api/v1/admin/registrations/:id/approve`, is the raw
        // decorator path (`@Post(':id/approve')`) — never a sender's
        // concrete URL — so it is checked by hand, per the admin-entry
        // contract JSDoc above: both closures below target
        // `/api/v1/admin/registrations/<a single path segment>/approve`,
        // ONE literal segment deeper than the `:id` detail route, and
        // DISTINCT from `/:id/dismiss-duplicate`/`/:id/reject`'s literal
        // segment — re-read against `/:id/reject` once T-9 lands them both
        // share the identical 401/403 shape and are mutually substitutable
        // by copy-paste (the exact trap this file's contract JSDoc names).
        // The probe id and body are irrelevant to this test:
        // `sendAnonymous`/`sendStaff` are both rejected by the guard stack
        // before the controller method — let alone
        // `AdminRegistrationsService.approve`'s Prisma transaction — ever
        // runs, so no Prisma mock support for either probe value is needed.
        // A body IS still sent (matching `RegistrationApproveDto`'s shape)
        // for the same reason T-7's entry does.
        [routeKey('POST', '/api/v1/admin/registrations/:id/approve')]: {
          access: 'admin',
          sendAnonymous: () =>
            request(app.getHttpServer())
              .post(
                '/api/v1/admin/registrations/admin-registrations-approve-route-scan-probe-id/approve',
              )
              .send({ acknowledgement: 'route-scan-probe-acknowledgement' }),
          sendStaff: () =>
            request(app.getHttpServer())
              .post(
                '/api/v1/admin/registrations/admin-registrations-approve-route-scan-probe-id/approve',
              )
              .set('Authorization', 'Bearer staff-token')
              .send({ acknowledgement: 'route-scan-probe-acknowledgement' }),
        },
        // `admin/registration-review-queue` T-9 — the FIFTH and FINAL
        // `access: 'admin'` entry, and the THIRD WRITE (`POST`) route in
        // this map. Its key, `POST /api/v1/admin/registrations/:id/reject`,
        // is the raw decorator path (`@Post(':id/reject')`) — never a
        // sender's concrete URL — so it is checked by hand, per the
        // admin-entry contract JSDoc above: both closures below target
        // `/api/v1/admin/registrations/<a single path segment>/reject`, ONE
        // literal segment deeper than the `:id` detail route, and DISTINCT
        // from `/:id/approve`'s and `/:id/dismiss-duplicate`'s literal
        // segments — re-read against BOTH of those siblings by hand before
        // trusting this entry (the exact copy-paste trap the contract JSDoc
        // names: `approve` is a sibling on an identical shape and returns
        // identical `401`/`403`, so a URL pointed at `/approve` under this
        // key's closures would pass green while `reject` itself went
        // untested). The probe id and body are irrelevant to this test:
        // `sendAnonymous`/`sendStaff` are both rejected by the guard stack
        // before the controller method — let alone
        // `AdminRegistrationsService.reject`'s Prisma transaction — ever
        // runs, so no Prisma mock support for either probe value is needed.
        // A body IS still sent (matching `RegistrationRejectDto`'s shape)
        // for the same reason T-7's and T-8's entries do.
        [routeKey('POST', '/api/v1/admin/registrations/:id/reject')]: {
          access: 'admin',
          sendAnonymous: () =>
            request(app.getHttpServer())
              .post(
                '/api/v1/admin/registrations/admin-registrations-reject-route-scan-probe-id/reject',
              )
              .send({ reason: 'DUPLICATE_OF_EXISTING_RECORD' }),
          sendStaff: () =>
            request(app.getHttpServer())
              .post(
                '/api/v1/admin/registrations/admin-registrations-reject-route-scan-probe-id/reject',
              )
              .set('Authorization', 'Bearer staff-token')
              .send({ reason: 'DUPLICATE_OF_EXISTING_RECORD' }),
        },
      };

      it(
        'FIXTURE_MAP has EXACTLY one entry per route this module registers, on ANY controller — a ' +
          'route added anywhere in RegistrationsModule with no matching entry fails HERE, by name, ' +
          "rather than being silently skipped (RA7 + Reviewer's bidirectional fold-in); the two " +
          'throwaway-route proofs (same controller, then a second controller) are recorded in ' +
          "`admin/registration-review-queue` execution.md → T-10 (the current-generation pair, run " +
          'with a real admin controller present — supersedes the original pair under ' +
          "`actors/public-self-registration` execution.md → T-13), not kept in this file",
        () => {
          // Bidirectional (Reviewer fold-in): this single assertion catches
          // BOTH a derived route with no fixture (RA7's original concern)
          // AND a stale fixture matching no derived route (rot after a
          // rename/removal) — the `missing`-only form below is subsumed,
          // not dropped, since a sorted-array mismatch reports both
          // directions in one diff.
          const derivedKeys = routes.map((r) => routeKey(r.method, r.path)).sort();
          const fixtureKeys = Object.keys(FIXTURE_MAP).sort();
          expect(fixtureKeys).toEqual(derivedKeys);
        },
      );

      it(
        "every discovered route's fixture response is PII-clean (FR-8 scenario 1, DC-1) — 1 request " +
          'per public route (4) + 2 requests per admin route (anonymous + Staff; 5 admin routes = 10), ' +
          '14 requests total, of which only the 4 public requests hit this describe block\'s own ' +
          'throttle bucket — the admin routes carry no throttle guard at all (`design.md` §6.1), so ' +
          'that count is informational, not a limit check (A-38: corrected from an earlier revision ' +
          'that mis-stated ALL requests as hitting the bucket; `admin/registration-review-queue` T-9 ' +
          'brought the admin route count from four to the full five this module\'s design specifies)',
        async () => {
          for (const route of routes) {
            const key = routeKey(route.method, route.path);
            const entry = FIXTURE_MAP[key];
            // The totality test above is the actual gate for a MISSING
            // entry; this throws rather than silently skipping so the
            // anti-pattern cannot hide by moving to this SECOND consumer of
            // the same map (RA7). Unconditional and discriminant-independent
            // — `access` is never consulted until an entry is known to exist
            // (R-10, DD-16).
            if (!entry) {
              throw new Error(
                `RA7: no FIXTURE_MAP entry for ${key} — the totality test above should have caught this first.`,
              );
            }
            if (entry.access === 'public') {
              const res = await entry.send();
              expect([200, 201, 202]).toContain(res.status);
              expectRegistrationResponseClean(res);
            } else {
              // Admin-entry contract (DD-16) — exercised for real starting
              // T-4, the first task to add an `access: 'admin'` entry. Still
              // a LEAK assertion: an anonymous caller gets 401, a Staff
              // caller gets 403, and neither response body carries a fixture
              // value.
              const anonRes = await entry.sendAnonymous();
              expect(anonRes.status).toBe(401);
              expectRegistrationResponseClean(anonRes);
              const staffRes = await entry.sendStaff();
              expect(staffRes.status).toBe(403);
              expectRegistrationResponseClean(staffRes);
            }
          }
        },
      );
    });

    describe(
      'GET /api/v1/admin/registrations/:id — 403 is indistinguishable between a real id and an ' +
        'invented one (FR-9 scenario 3, REASSIGNED to T-6 on 2026-09-01: T-4 owns no `:id` route, ' +
        'so the mutation had no referent there — see tasks.md T-6\'s clause sweep)',
      () => {
        it(
          'a Staff caller gets a BYTE-IDENTICAL 403 body for a REAL registration id (the APPROVED ' +
            'fixture row) and an INVENTED one — and neither resolves 404, proving the RolesGuard ' +
            'rejects before AdminRegistrationsService.getById ever runs its Prisma lookup ' +
            '(DD-22: a 404 is honest ONLY for an authenticated Admin, never surfaced to Staff)',
          async () => {
            const realIdRes = await request(app.getHttpServer())
              .get(`/api/v1/admin/registrations/${APPROVED_REGISTRATION_ROW.id}`)
              .set('Authorization', 'Bearer staff-token');
            const inventedIdRes = await request(app.getHttpServer())
              .get('/api/v1/admin/registrations/this-id-was-never-created-by-anything')
              .set('Authorization', 'Bearer staff-token');

            expect(realIdRes.status).toBe(403);
            expect(inventedIdRes.status).toBe(403);
            // Byte-identical, not merely "both 403" — the actual FR-9
            // no-leak clause. `toEqual` on the parsed `res.body` only proves
            // the two objects have the same keys/values — it is blind to key
            // order, whitespace, and headers, so it alone is not a
            // byte-identical check. `res.text` is the raw response body
            // string, so comparing it IS the byte-identical check for the
            // JSON body (headers are out of scope for this assertion). The
            // `.text` sweep is the strong half of this pair: it is what
            // would catch a per-id value (e.g. an echoed id) leaking into
            // the error body even if `toEqual` missed it via key reordering.
            expect(realIdRes.body).toEqual(inventedIdRes.body);
            expect(realIdRes.text).toEqual(inventedIdRes.text);
            expect(realIdRes.status).not.toBe(404);
            expect(inventedIdRes.status).not.toBe(404);
            expectRegistrationResponseClean(realIdRes);
            expectRegistrationResponseClean(inventedIdRes);
          },
        );
      },
    );

    describe('approved and rejected registrations stay non-public (FR-8 scenario 3)', () => {
      it(
        "the APPROVED fixture's lookup returns ONLY its own status+reviewNote — no payload, no id, " +
          "no reviewer identity, and NOT the REJECTED fixture's reviewNote/id/email",
        async () => {
          const res = await request(app.getHttpServer())
            .post('/api/v1/registrations/lookup')
            .send({
              reference: APPROVED_REGISTRATION_ROW.reference,
              email: APPROVED_REGISTRATION_ROW.submitterEmail,
            });

          expect(res.status).toBe(200);
          expect(res.body).toEqual({
            status: 'APPROVED',
            reviewNote: APPROVED_REGISTRATION_ROW.reviewNote,
          });
          expectRegistrationResponseClean(res);
          expect(res.text).not.toContain(REJECTED_REGISTRATION_ROW.reviewNote);
          expect(res.text).not.toContain(REJECTED_REGISTRATION_ROW.id);
          expect(res.text).not.toContain(REJECTED_REGISTRATION_ROW.submitterEmail);
        },
      );

      it(
        "the REJECTED fixture's lookup returns ONLY its own status+reviewNote — no payload, no id, " +
          "no reviewer identity, and NOT the APPROVED fixture's reviewNote/id/email",
        async () => {
          const res = await request(app.getHttpServer())
            .post('/api/v1/registrations/lookup')
            .send({
              reference: REJECTED_REGISTRATION_ROW.reference,
              email: REJECTED_REGISTRATION_ROW.submitterEmail,
            });

          expect(res.status).toBe(200);
          expect(res.body).toEqual({
            status: 'REJECTED',
            reviewNote: REJECTED_REGISTRATION_ROW.reviewNote,
          });
          expectRegistrationResponseClean(res);
          expect(res.text).not.toContain(APPROVED_REGISTRATION_ROW.reviewNote);
          expect(res.text).not.toContain(APPROVED_REGISTRATION_ROW.id);
          expect(res.text).not.toContain(APPROVED_REGISTRATION_ROW.submitterEmail);
        },
      );
    });

    describe('the 400 envelope leaks nothing stored (DC-2)', () => {
      it(
        'POST /registrations/verify — a malformed email 400s with a `details` array that reflects ' +
          'only the malformed INPUT, never a stored fixture value',
        async () => {
          const res = await request(app.getHttpServer())
            .post('/api/v1/registrations/verify')
            .send({ email: 'not-an-email' });

          expect(res.status).toBe(400);
          // Reviewer FAIL 2: the test NAME claims a `details` array; prove
          // it rather than merely asserting the status. Without this, the
          // test stays green under a reverted-to-C-8 bootstrap (a bare
          // `new ValidationPipe({...})`, which T-12 exists to have fixed)
          // that no longer renders `details` at all.
          expect(Array.isArray(res.body.details)).toBe(true);
          expect(res.body.details.length).toBeGreaterThan(0);
          expectRegistrationResponseClean(res);
        },
      );

      it(
        'POST /registrations — an unrecognised consent.policyVersion 400s with a `details` array, ' +
          'creates zero rows, and leaks neither fixture registration nor the submit fixture itself',
        async () => {
          const body = submitBodyFixture();
          (body.consent as Record<string, unknown>).policyVersion = 'v0.0-not-a-real-version';

          const res = await request(app.getHttpServer()).post('/api/v1/registrations').send(body);

          expect(res.status).toBe(400);
          // Reviewer FAIL 2, correction: this is NOT the same proof as the
          // malformed-email test above, and a later reader must not delete
          // this one believing it redundant. The malformed-email test goes
          // through `RegistrationVerifyDto` → the GLOBAL PIPE →
          // `createValidationPipe`'s `exceptionFactory` — that is the one
          // that actually catches a C-8 revert to a bare
          // `new ValidationPipe({...})`, since THAT would emit
          // `message: string[]` with no `details` at all. This request
          // never reaches the pipe's semantic-version check: `policyVersion`
          // shape-validates fine, and `assertConsentAccepted`
          // (`registrations.service.ts`) builds its OWN `details` array and
          // throws its own `BadRequestException`, independent of which pipe
          // is installed. The assertion below is still worth having — it
          // locks `assertConsentAccepted`'s envelope shape — but it does NOT
          // exercise DC-2's C-8 regression; the malformed-email test is the
          // one that does.
          expect(Array.isArray(res.body.details)).toBe(true);
          expect(res.body.details.length).toBeGreaterThan(0);
          expectRegistrationResponseClean(res);
          expect(registrationCreateSpy).not.toHaveBeenCalled();
        },
      );

      it(
        'POST /registrations — a REJECTED verification code 400s (design.md §3.1 decision 2\'s ' +
          'byte-identical rejection), creates zero rows, and leaks nothing',
        async () => {
          verifyCodeMock.mockResolvedValueOnce({ outcome: 'REJECTED' });

          const res = await request(app.getHttpServer())
            .post('/api/v1/registrations')
            .send(submitBodyFixture());

          expect(res.status).toBe(400);
          expectRegistrationResponseClean(res);
          expect(registrationCreateSpy).not.toHaveBeenCalled();
        },
      );
    });
  },
);

/**
 * B28 — isolated from every describe block above: its OWN app instance and
 * its OWN in-memory `ThrottlerStorageService`, so a `429` here can never be
 * order-dependent on any other assertion's request count. Two `it`s share
 * this one app because `RegistrationsThrottleGuard`'s key is
 * `sha256(class + handler + ip)` (`registrations-throttle.guard.ts`) — a
 * DIFFERENT handler gets a disjoint counter, so `GET /consent-policy` and
 * `POST /lookup` cannot bleed into each other even sharing one app.
 */
describe('PII boundary (HTTP e2e) — registrations module, 429 isolation (T-13, B28)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(buildRegistrationPrismaMock(jest.fn()))
      .compile();

    app = moduleRef.createNestApplication<NestExpressApplication>();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(createValidationPipe());
    configurePayloadCap(app);
    configureBodyParser(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it(
    `rejects the (REGISTRATIONS_THROTTLE_LIMIT + 1)-th GET /api/v1/registrations/consent-policy ` +
      'with a 429 whose body is PII-clean over this module\'s forbidden key/value sets — this route ' +
      "carries no PII of its own, so this proves the FILTER'S OWN output is clean, not merely that " +
      'this particular route has nothing to leak',
    async () => {
      for (let i = 0; i < REGISTRATIONS_THROTTLE_LIMIT; i++) {
        await request(app.getHttpServer()).get('/api/v1/registrations/consent-policy').expect(200);
      }

      const throttled = await request(app.getHttpServer()).get(
        '/api/v1/registrations/consent-policy',
      );

      expect(throttled.status).toBe(429);
      expectRegistrationResponseClean(throttled);
    },
  );

  it(
    `rejects the (REGISTRATIONS_THROTTLE_LIMIT + 1)-th POST /api/v1/registrations/lookup with a 429 ` +
      'that leaks neither fixture registration — the PII-adjacent path, not the static one above',
    async () => {
      for (let i = 0; i < REGISTRATIONS_THROTTLE_LIMIT; i++) {
        // Reviewer FAIL 3: assert a status on every priming request — the
        // T-8 lesson (six requests silently 429'd inside that task's own
        // evidence). A bare unchecked `await` here would let this test pass
        // even if the guard started rejecting early.
        await request(app.getHttpServer())
          .post('/api/v1/registrations/lookup')
          .send({ reference: 'REG-2026-0000', email: 'no-such-registration@example.com' })
          .expect(404);
      }

      const throttled = await request(app.getHttpServer())
        .post('/api/v1/registrations/lookup')
        .send({
          reference: APPROVED_REGISTRATION_ROW.reference,
          email: APPROVED_REGISTRATION_ROW.submitterEmail,
        });

      expect(throttled.status).toBe(429);
      expectRegistrationResponseClean(throttled);
    },
  );
});

// ============================================================================
// @sdd-spec contact/contact-channels (T-8)
// ============================================================================

/**
 * T-8 — extends this release gate to `POST /api/v1/contact` (FR-7, NFR-1
 * (release gate), requirements.md §8 DC-1; `design.md` §10's
 * "`pii-boundary.spec.ts` extension" row). Sibling top-level `describe`,
 * exactly as `public-self-registration` T-13's blocks above sit beside the
 * original `registration-source-and-consent` T-9 block rather than nested
 * inside it — this module has its own fixture set and its own leak surface.
 *
 * **The log-capture seam this suite adds — the thing NFR-1's own text says
 * this file has none of today.** Every prior block above scans only
 * `res.body`/`res.text`. `jest.spyOn(Logger.prototype, 'log'/'warn'/'error')`
 * (the established idiom — see `mail.service.spec.ts`,
 * `registrations.service.spec.ts`'s "mail-failure logging never leaks the
 * address" block) intercepts every line ANY class's `Logger` instance emits
 * for the lifetime of one request, regardless of which class logged it.
 * Installed fresh in `beforeEach`/torn down in `afterEach` so no boot-time
 * Nest log ever pollutes a capture window, and so each test's window is
 * exactly "everything logged while this one HTTP request was in flight."
 *
 * **Why the timing needs no drain/settle discipline (NFR-1 condition 1,
 * amended 2026-08-28).** `ContactService.submitContact` `await`s
 * `MailService.sendContactMessage` directly (`design.md` DD-3) — there is no
 * fire-and-forget continuation running after the response is written, so
 * every log line this path can possibly emit (the honeypot rejection, the
 * transport-failure line, `MailService.dispatch`'s own attempt/outcome
 * lines when it is not overridden) has already happened by the time
 * `supertest`'s `await request(...).post(...)` resolves. A spy installed
 * before the request and read after it needs nothing more.
 *
 * **Why `MailService` is provider-overridden here rather than driven
 * through the real mail transport.** The one log line whose CONTENT is
 * actually at risk — `ContactService`'s own `catch` block
 * (`contact.service.ts`: "class name only, never `err.message`") — fires
 * from `ContactService` itself regardless of what `MailService` is, real or
 * mocked; overriding `MailService` (as `contact.e2e.spec.ts` already does)
 * removes the mail broker and Cognito as live dependencies for this suite
 * with no loss of coverage over the actual defect surface NFR-1 condition 2
 * names.
 * `AdminRecipientResolver` is overridden for the identical reason
 * `contact.e2e.spec.ts` gives: a FIXED, known recipient list makes "the
 * recipient address never leaks" a real value-equality check against a
 * value this file controls, not merely "nothing happened."
 *
 * **The gate's shown-to-fail proof (NFR-1 condition 2, KZ-002) — performed
 * manually, not left as a standing mutation, recorded in `execution.md` →
 * T-8, not kept in this file:** `contact.service.ts`'s catch block was
 * temporarily changed from `err.name` to `err.message`, the "a transport
 * rejection…" `it` below was re-run against a rejection shaped like the one
 * `registrations.service.ts`'s rationale describes — a transport error
 * embedding {@link CONTACT_ADMIN_RECIPIENT} verbatim in its message, the
 * property that rationale documents as surviving any transport — the suite
 * failed with the recipient address present in the captured log text, the
 * mutation was reverted, and the suite returned to green (`git diff`
 * confirmed clean).
 */

/** Fixture requester values — distinct from every other block's fixtures in this file so a cross-suite leak cannot hide behind a shared value. */
const CONTACT_REQUESTER_NAME = 'Contact Fixture Requester — DO NOT LEAK';
const CONTACT_REQUESTER_EMAIL = 'contact-requester-do-not-leak@example.com';
const CONTACT_ORGANIZATION = 'Contact Fixture Organization — DO NOT LEAK';
const CONTACT_SUBJECT = 'Contact Fixture Subject — DO NOT LEAK';
const CONTACT_MESSAGE_BODY =
  'Contact fixture message body, deliberately distinct from every other value in this file — DO NOT LEAK.';
/** The resolved administrator recipient — the value FR-3/NFR-1 forbid ever reaching a response, error envelope or log line. */
const CONTACT_ADMIN_RECIPIENT = 'contact-admin-recipient-do-not-leak@example.org';

/** Every requester value + the recipient address — the full leak-value sweep this block's assertions check every path against. */
const CONTACT_LEAKABLE_VALUES: readonly string[] = [
  CONTACT_REQUESTER_NAME,
  CONTACT_REQUESTER_EMAIL,
  CONTACT_ORGANIZATION,
  CONTACT_SUBJECT,
  CONTACT_MESSAGE_BODY,
  CONTACT_ADMIN_RECIPIENT,
];

function contactBodyFixture(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: CONTACT_REQUESTER_NAME,
    email: CONTACT_REQUESTER_EMAIL,
    organization: CONTACT_ORGANIZATION,
    category: CONTACT_CATEGORIES[0],
    subject: CONTACT_SUBJECT,
    message: CONTACT_MESSAGE_BODY,
    privacyAcknowledged: true,
    ...overrides,
  };
}

describe(
  'PII boundary (HTTP e2e) — contact module (contact/contact-channels T-8, release gate: FR-7, NFR-1, DC-1)',
  () => {
    let app: NestExpressApplication;
    let sendContactMessageMock: jest.Mock;
    let resolveMock: jest.Mock;
    let logSpy: jest.SpyInstance;
    let warnSpy: jest.SpyInstance;
    let errorSpy: jest.SpyInstance;

    beforeAll(async () => {
      sendContactMessageMock = jest.fn().mockResolvedValue(undefined);
      resolveMock = jest.fn().mockResolvedValue([CONTACT_ADMIN_RECIPIENT]);

      const moduleRef: TestingModule = await Test.createTestingModule({
        imports: [AppModule],
      })
        .overrideProvider(PrismaService)
        .useValue({} as unknown as PrismaService)
        .overrideProvider(MailService)
        .useValue({
          sendContactMessage: sendContactMessageMock,
          sendVerificationCode: jest.fn(),
          sendReceipt: jest.fn(),
        } as unknown as MailService)
        .overrideProvider(AdminRecipientResolver)
        .useValue({
          resolve: resolveMock,
          resetCache: jest.fn(),
        } as unknown as AdminRecipientResolver)
        .compile();

      app = moduleRef.createNestApplication<NestExpressApplication>();
      app.setGlobalPrefix('api/v1');
      app.useGlobalPipes(createValidationPipe());
      configurePayloadCap(app);
      configureBodyParser(app);
      await app.init();
    });

    afterAll(async () => {
      await app.close();
    });

    beforeEach(() => {
      sendContactMessageMock.mockReset().mockResolvedValue(undefined);
      resolveMock.mockReset().mockResolvedValue([CONTACT_ADMIN_RECIPIENT]);
      // Fresh spy per test (the log-capture seam) — installed here, never in
      // `beforeAll`, so no Nest boot-time log line is ever in a capture window.
      logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
      warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    });

    afterEach(() => {
      logSpy.mockRestore();
      warnSpy.mockRestore();
      errorSpy.mockRestore();
    });

    /** Flatten every captured log call's arguments, across all three levels, into one searchable string. */
    function emittedLogText(): string {
      return [...logSpy.mock.calls, ...warnSpy.mock.calls, ...errorSpy.mock.calls]
        .map((args) => args.map((a: unknown) => String(a)).join(' '))
        .join('\n');
    }

    /** Assert neither the response wire text nor anything captured by the log spies contains any {@link CONTACT_LEAKABLE_VALUES} entry. */
    function expectContactResponseAndLogsClean(res: request.Response): void {
      const wireText = `${JSON.stringify(res.body ?? {})}\n${res.text ?? ''}`;
      const emitted = emittedLogText();
      for (const leakable of CONTACT_LEAKABLE_VALUES) {
        expect(wireText).not.toContain(leakable);
        expect(emitted).not.toContain(leakable);
      }
    }

    it('a valid submission leaks no requester value or recipient address in the response or the logs', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/contact')
        .send(contactBodyFixture());

      expect(res.status).toBe(202);
      expect(sendContactMessageMock).toHaveBeenCalledTimes(1);
      expectContactResponseAndLogsClean(res);
    });

    it('a validation failure leaks no requester value or recipient address in the 400 envelope or the logs', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/contact')
        .send(contactBodyFixture({ category: 'Not a real category' }));

      expect(res.status).toBe(400);
      expect(sendContactMessageMock).not.toHaveBeenCalled();
      expectContactResponseAndLogsClean(res);
    });

    it('a filled honeypot leaks no requester value or recipient address in the 202 response or the logs', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/contact')
        .send(contactBodyFixture({ website: 'http://spam.example' }));

      expect(res.status).toBe(202);
      expect(sendContactMessageMock).not.toHaveBeenCalled();
      // Prove a line WAS emitted first (the vacuous-absence trap, KZ-002) —
      // an empty log stream would pass the sweep above with nothing proven.
      expect(warnSpy.mock.calls.length).toBeGreaterThan(0);
      expectContactResponseAndLogsClean(res);
    });

    it(
      'a transport rejection whose error message embeds the recipient address verbatim ' +
        '(the shape any transport rejection can take, not one specific to whichever transport ' +
        'is currently configured) leaks it into neither the 502 body nor any log line ' +
        '(NFR-1 condition 2 — the shown-to-fail proof)',
      async () => {
        const rejection = new Error(
          `Recipient rejected the message: ${CONTACT_ADMIN_RECIPIENT} is not on the allowed ` +
            'sender list',
        );
        rejection.name = 'TransportRejectedError';
        sendContactMessageMock.mockRejectedValueOnce(rejection);

        const res = await request(app.getHttpServer())
          .post('/api/v1/contact')
          .send(contactBodyFixture());

        expect(res.status).toBe(502);
        // Prove a line WAS emitted first (KZ-002) — the disqualifying trap
        // this whole block exists to avoid.
        expect(errorSpy.mock.calls.length).toBeGreaterThan(0);
        expectContactResponseAndLogsClean(res);
      },
    );
  },
);

/**
 * `actors/consent-intake/consent-request-email` T-5 (DD-7, NFR-3) — the
 * derived PII release gate for `ConsentRequestsModule`: the two PUBLIC,
 * token-bearer routes (`POST /consent/view`, `POST /consent/respond`) AND
 * every admin route the module registers.
 *
 * It follows the registrations gate's contract above, copied rather than
 * re-derived: routes come from {@link getRegisteredRoutes} against the
 * MODULE (Nest's own decorator metadata, no booted app), `FIXTURE_MAP` has
 * its own entries, and a bidirectional totality `it` fails BY NAME for a route
 * with no fixture (a new public route cannot escape the gate) and for a
 * fixture matching no route (rot).
 *
 * **The vacuity guard (KZ-002).** A public entry must return 200 FIRST and
 * its `assertLive` must find the body non-trivial BEFORE the key/value sweep
 * runs: a PII sweep over a 404 body, because the route did not exist or the
 * fixture token missed, passes with nothing proven. The sweep scans by KEY
 * (`NEVER_PUBLIC_FIELDS`, `tokenHash`, every `respondent*` column) and by
 * VALUE (the actor's never-public values, the respondent's evidence values,
 * the raw token) — the actor fixture is `UNKNOWN`, so its contact block IS
 * legitimately in the view body (FR-9) while its never-public values are not.
 *
 * Admin entries are leak assertions aimed at everyone who is not an Admin:
 * anonymous → `401` (exact, so a `@UseGuards` order inversion is caught),
 * Staff → `403`, both bodies swept. T-6 added its two admin read routes' entries.
 *
 * Its own app, its own throttler storage: one request per public route, well
 * under the limit, and no counter shared with any other describe.
 */
const CONSENT_GATE_VIEW_TOKEN = consentTokenFor('gate-view');
const CONSENT_GATE_RESPOND_TOKEN = consentTokenFor('gate-respond');
// A third token, answered INSIDE the non-vacuity test itself, so that test never depends on test order.
const CONSENT_GATE_ORDER_TOKEN = consentTokenFor('gate-order');
const CONSENT_GATE_RESPONDENT = {
  name: 'Gate Respondent Do-Not-Leak',
  position: 'Gate Position Do-Not-Leak',
  email: 'gate-respondent-do-not-leak@evidence.example',
  phone: '+255 799 000 111',
};

const CONSENT_FORBIDDEN_KEYS: readonly string[] = [
  ...NEVER_PUBLIC_FIELDS,
  'tokenHash',
  'token',
  'respondentName',
  'respondentPosition',
  'respondentEmail',
  'respondentPhone',
  'respondentIp',
  'respondentUserAgent',
  'requestedBySub',
  'requestedByEmail',
  'recipientEmail',
];

const CONSENT_LEAKABLE_VALUES: readonly string[] = [
  // One value per NEVER_PUBLIC_FIELDS member, derived (and asserted non-null) in the fixture.
  ...CONSENT_NEVER_PUBLIC_VALUES,
  CONSENT_GATE_VIEW_TOKEN,
  CONSENT_GATE_RESPOND_TOKEN,
  // The stored `tokenHash` values (NFR-1, NFR-3): never returned, by key OR by value.
  hashConsentToken(CONSENT_GATE_VIEW_TOKEN),
  hashConsentToken(CONSENT_GATE_RESPOND_TOKEN),
  // Accept overwrites `consentReference` with the request id — sweep that post-accept value too.
  consentRowFixture(CONSENT_GATE_RESPOND_TOKEN).id,
  CONSENT_GATE_RESPONDENT.name,
  CONSENT_GATE_RESPONDENT.position,
  CONSENT_GATE_RESPONDENT.email,
  CONSENT_GATE_RESPONDENT.phone,
  'admin@example.org', // requestedByEmail on the request fixtures
];

function expectConsentResponseClean(res: request.Response): void {
  expectNoPiiKeys(res.body, CONSENT_FORBIDDEN_KEYS);
  for (const value of CONSENT_LEAKABLE_VALUES) {
    expect(res.text).not.toContain(value);
  }
}

describe(
  'PII boundary (HTTP e2e) — consent-requests module (actors/consent-intake/consent-request-email T-5, release gate: DD-7, NFR-3)',
  () => {
    let app: NestExpressApplication;
    let routes: RegisteredRoute[];
    let harness: ReturnType<typeof buildConsentPublicHarness>;

    beforeAll(async () => {
      // TWO actors: `view` previews actor 1; every Accept in this gate targets
      // actor 2, so an Accept can never change what `view` previews (the
      // by-value sweep would otherwise sweep values the actor no longer holds).
      // The previewed actor (1) HOLDS additional types (`pabra-display-changes`
      // FR-3 3.1): the view body must carry neither the key nor the codes.
      harness = buildConsentPublicHarness(
        [
          consentActorFixture({ additionalTypes: hiddenAdditionalTypeRows() }),
          consentActorFixture({ id: CONSENT_ACTOR_2_ID, traderId: 'TZ-CONSENT-0043' }),
        ],
        [
          consentRowFixture(CONSENT_GATE_VIEW_TOKEN),
          consentRowFixture(CONSENT_GATE_RESPOND_TOKEN, { actorId: CONSENT_ACTOR_2_ID }),
          consentRowFixture(CONSENT_GATE_ORDER_TOKEN, { actorId: CONSENT_ACTOR_2_ID }),
        ],
      );
      const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(PrismaService)
        .useValue(harness.prisma as unknown as PrismaService)
        .overrideProvider(MailService)
        .useValue({ sendConsentRequest: jest.fn().mockResolvedValue(undefined) } as unknown as MailService)
        .overrideProvider(ActingAdminResolver)
        .useValue({ resolve: jest.fn().mockResolvedValue('admin@example.org') })
        .overrideGuard(JwtAuthGuard)
        .useValue(new TestJwtAuthGuard())
        .compile();

      app = moduleRef.createNestApplication<NestExpressApplication>();
      app.setGlobalPrefix('api/v1');
      app.useGlobalPipes(createValidationPipe());
      configurePayloadCap(app);
      configureBodyParser(app);
      await app.init();

      routes = getRegisteredRoutes(ConsentRequestsModule, 'api/v1');
    });

    afterAll(async () => {
      await app.close();
    });

    it('discovers the module routes — guards against the derivation silently returning nothing, which would make every test below vacuous', () => {
      expect(routes.length).toBeGreaterThan(0);
      expect(routes.map((r) => routeKey(r.method, r.path))).toEqual(
        expect.arrayContaining([
          routeKey('POST', '/api/v1/consent/view'),
          routeKey('POST', '/api/v1/consent/respond'),
        ]),
      );
    });

    type ConsentFixtureEntry =
      | { access: 'public'; send: () => request.Test; assertLive: (res: request.Response) => void }
      | { access: 'admin'; sendAnonymous: () => request.Test; sendStaff: () => request.Test };

    const adminEntry = (
      method: 'get' | 'post',
      path: string,
      body: Record<string, unknown> = {},
    ): ConsentFixtureEntry => ({
      access: 'admin',
      sendAnonymous: () => {
        const r = request(app.getHttpServer())[method](path);
        return method === 'post' ? r.send(body) : r;
      },
      sendStaff: () => {
        const r = request(app.getHttpServer())[method](path).set('Authorization', 'Bearer staff-token');
        return method === 'post' ? r.send(body) : r;
      },
    });

    // The sender-to-key binding is NOT enforced by the map's shape: re-read each
    // key against its closure's literal URL (the registrations gate's contract).
    const FIXTURE_MAP: Record<string, ConsentFixtureEntry> = {
      [routeKey('POST', '/api/v1/consent/view')]: {
        access: 'public',
        send: () => request(app.getHttpServer()).post('/api/v1/consent/view').send({ token: CONSENT_GATE_VIEW_TOKEN }),
        assertLive: (res) => {
          // The vacuity guard: a real record body, so the sweep below has something to scan.
          expect(res.body.organization).toContain('Consent Fixture Agro Ltd'); // contains, not equals: a value leaked INTO it must reach the sweep, not trip this guard first
          expect(res.body.record.contactPerson).toBe('Neema Mushi');
          expect(res.body.record.gps).not.toBeNull();
          expect(res.body.edition.sections.length).toBeGreaterThan(0);
          // FR-3 3.1: the previewed actor holds additional types; none is shown.
          expectNoHiddenAdditionalTypes(res.body.record);
          // FR-5 5.4: the previewed actor holds a capacity (consentActorFixture); none is shown.
          expectNoRetiredCapacity(res.body);
        },
      },
      [routeKey('POST', '/api/v1/consent/respond')]: {
        access: 'public',
        send: () =>
          request(app.getHttpServer())
            .post('/api/v1/consent/respond')
            .send({
              token: CONSENT_GATE_RESPOND_TOKEN,
              decision: 'ACCEPT',
              respondent: CONSENT_GATE_RESPONDENT,
              accepted: true,
            }),
        assertLive: (res) => {
          expect(res.body).toEqual({ decision: 'ACCEPT' });
        },
      },
      [routeKey('POST', '/api/v1/admin/consent-requests/preview')]: adminEntry(
        'post',
        '/api/v1/admin/consent-requests/preview',
        { target: { kind: 'ids', ids: ['a'] }, scope: 'single' },
      ),
      [routeKey('POST', '/api/v1/admin/consent-requests')]: adminEntry(
        'post',
        '/api/v1/admin/consent-requests',
        { target: { kind: 'ids', ids: ['a'] }, scope: 'single' },
      ),
      [routeKey('POST', '/api/v1/admin/consent-requests/dispatch')]: adminEntry(
        'post',
        '/api/v1/admin/consent-requests/dispatch',
      ),
      [routeKey('POST', '/api/v1/admin/consent-requests/retry')]: adminEntry(
        'post',
        '/api/v1/admin/consent-requests/retry',
      ),
      [routeKey('GET', '/api/v1/admin/consent-requests/queue')]: adminEntry(
        'get',
        '/api/v1/admin/consent-requests/queue',
      ),
      // T-6 — the two read routes this module added (FR-14). Admin-only: the
      // evidence body legitimately carries respondent PII, so the leak
      // assertion is aimed at everyone who is not an Admin.
      [routeKey('GET', '/api/v1/admin/actors/:id/consent-evidence')]: adminEntry(
        'get',
        '/api/v1/admin/actors/any-actor/consent-evidence',
      ),
      // T-7 — the four consent-document routes (FR-15, FR-16). Admin-only; the
      // storage adapter is the unconfigured one here (no bucket env), and the
      // guards reject before it is ever reached.
      [routeKey('GET', '/api/v1/admin/consent-documents/status')]: adminEntry(
        'get',
        '/api/v1/admin/consent-documents/status',
      ),
      [routeKey('POST', '/api/v1/admin/actors/:id/consent-documents/upload-url')]: adminEntry(
        'post',
        '/api/v1/admin/actors/any-actor/consent-documents/upload-url',
        { fileName: 'c.pdf', contentType: 'application/pdf', sizeBytes: 10 },
      ),
      [routeKey('POST', '/api/v1/admin/consent-documents/:docId/confirm')]: adminEntry(
        'post',
        '/api/v1/admin/consent-documents/any-doc/confirm',
      ),
      [routeKey('GET', '/api/v1/admin/consent-documents/:docId/download-url')]: adminEntry(
        'get',
        '/api/v1/admin/consent-documents/any-doc/download-url',
      ),
      [routeKey('GET', '/api/v1/admin/consent-editions/:version')]: adminEntry(
        'get',
        '/api/v1/admin/consent-editions/v1.0',
      ),
    };

    it(
      'FIXTURE_MAP has EXACTLY one entry per route ConsentRequestsModule registers, on ANY controller — ' +
        'a route added with no entry fails HERE, by name (NFR-3, DD-7)',
      () => {
        const derivedKeys = routes.map((r) => routeKey(r.method, r.path)).sort();
        expect(Object.keys(FIXTURE_MAP).sort()).toEqual(derivedKeys);
      },
    );

    it(
      "every discovered route's response is PII-clean — public routes assert 200 and a live body " +
        'BEFORE the sweep (the vacuity guard); admin routes assert 401 anonymous / 403 Staff',
      async () => {
        for (const route of routes) {
          const key = routeKey(route.method, route.path);
          const entry = FIXTURE_MAP[key];
          if (!entry) {
            throw new Error(`no FIXTURE_MAP entry for ${key} — the totality test above should have caught this first.`);
          }
          if (entry.access === 'public') {
            const res = await entry.send();
            // 200 FIRST: a sweep over a 404 body proves nothing.
            expect(res.status).toBe(200);
            entry.assertLive(res);
            expectConsentResponseClean(res);
          } else {
            const anonymous = await entry.sendAnonymous();
            expect(anonymous.status).toBe(401);
            expectConsentResponseClean(anonymous);
            const staff = await entry.sendStaff();
            expect(staff.status).toBe(403);
            expectConsentResponseClean(staff);
          }
        }
      },
    );

    it('the value sweep is not vacuous: every NEVER_PUBLIC_FIELDS member has a NON-NULL value on the LIVE viewed actor at sweep time, each is in the sweep list, and none is in the view body', async () => {
      // Answer an Accept first, in THIS test, so it holds whatever order the tests ran in:
      // it must leave the viewed actor untouched.
      const accepted = await request(app.getHttpServer())
        .post('/api/v1/consent/respond')
        .send({ token: CONSENT_GATE_ORDER_TOKEN, decision: 'ACCEPT', respondent: CONSENT_GATE_RESPONDENT, accepted: true });
      expect(accepted.status).toBe(200);
      expect(harness.getActor(CONSENT_ACTOR_2_ID)?.consentMethod).toBe('EMAIL_LINK'); // the Accept really landed, on actor 2

      // The values the swept actor REALLY holds right now (read from the harness, not the pristine fixture).
      const live = harness.getActor()!;
      for (const field of NEVER_PUBLIC_FIELDS) {
        expect(live[field]).not.toBeNull();
        expect(live[field]).not.toBeUndefined();
      }
      const values = neverPublicValues(live);
      expect(values).toEqual(neverPublicValues(consentActorFixture())); // still its fixture provenance
      expect(values).toHaveLength(NEVER_PUBLIC_FIELDS.length);
      expect(new Set(values).size).toBe(values.length); // distinct, so a hit names one field
      for (const value of values) {
        expect(CONSENT_LEAKABLE_VALUES).toContain(value);
      }
      // The raw tokens' hashes are swept too (NFR-1).
      expect(CONSENT_LEAKABLE_VALUES).toContain(hashConsentToken(CONSENT_GATE_VIEW_TOKEN));
      expect(CONSENT_LEAKABLE_VALUES).toContain(hashConsentToken(CONSENT_GATE_RESPOND_TOKEN));

      const res = await request(app.getHttpServer())
        .post('/api/v1/consent/view')
        .send({ token: CONSENT_GATE_VIEW_TOKEN });
      expect(res.status).toBe(200);
      expect(res.body.record.contactPerson).toBe('Neema Mushi'); // a live body, not a miss
      for (const value of values) expect(res.text).not.toContain(value);
      for (const field of NEVER_PUBLIC_FIELDS) expect(Object.keys(res.body.record)).not.toContain(field);
    });

    // `pabra-display-changes` FR-2 Scenario 2.2's BUT: the token-bearer preview
    // shows what accepting would publish (TRD §8), so for a NOT-yet-`GRANTED`
    // actor with an open link `POST /consent/view` MUST return its website —
    // through `toPublicDetail`, the one projection that also withholds
    // `NEVER_PUBLIC_FIELDS`. Everything else a non-granted actor holds stays off
    // the public list/detail/metrics (swept above); this is the ONE public path
    // that carries it, and only for the bearer of the actor's own token.
    // Reads what the viewed actor REALLY holds right now off the harness and
    // asserts it is not `GRANTED`, so the "as if granted" claim is not vacuous.
    it('the consent view returns the website of a NOT-yet-GRANTED actor with an open link (2.2 BUT)', async () => {
      const live = harness.getActor()!;
      expect(live.consentStatus).not.toBe(ConsentStatus.GRANTED);
      expect(live.website).toBe(CONSENT_ACTOR_WEBSITE);

      const res = await request(app.getHttpServer())
        .post('/api/v1/consent/view')
        .send({ token: CONSENT_GATE_VIEW_TOKEN });

      expect(res.status).toBe(200);
      expect(res.body.record.contactPerson).toBe('Neema Mushi'); // a live body, not a miss
      expect(res.body.record.website).toBe(CONSENT_ACTOR_WEBSITE);
      expectConsentResponseClean(res);
    });

    // `pabra-display-changes` FR-3 Scenario 3.1 on the token-bearer read. Reads
    // what the viewed actor REALLY holds right now off the harness (not the
    // fixture literal) so the sweep cannot go vacuous, then asserts the whole
    // view body — not only `record` — carries no additional type.
    it('R4 the consent view carries no additionalTraderTypes, by key and by value, for an actor that holds some (3.1)', async () => {
      const live = harness.getActor()!;
      expect(live.additionalTypes).toEqual(hiddenAdditionalTypeRows());

      const res = await request(app.getHttpServer())
        .post('/api/v1/consent/view')
        .send({ token: CONSENT_GATE_VIEW_TOKEN });

      expect(res.status).toBe(200);
      expect(res.body.record.contactPerson).toBe('Neema Mushi'); // a live body, not a miss
      expectNoHiddenAdditionalTypes(res.body);
      // FR-5 5.4 — the consent actor holds a stored capacity; the preview never shows it.
      expectNoRetiredCapacity(res.body);
    });
  },
);
