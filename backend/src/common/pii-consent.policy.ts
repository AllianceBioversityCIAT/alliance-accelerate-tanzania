/**
 * T-4/T-6 — The SINGLE source of truth for PII visibility and consent
 * (NFR-5, DD-1).
 *
 * Every public read path consults THIS module — the serializer (DD-2) and any
 * future read endpoint (T-5/T-6). Per DD-1 the disclosure/contact-block/
 * never-public partition, the consent rule, and the public-GPS rule live here
 * and nowhere else, so a legal/business change is a one-file edit rather than
 * a hunt across endpoints (which would risk drift and leakage).
 *
 * PROVISIONAL — legal-ratifiable defaults (OQ-4/OQ-5): the exact field sets
 * below ({@link PUBLICLY_DISCLOSED_FIELDS}, {@link CONTACT_BLOCK_FIELDS},
 * {@link NEVER_PUBLIC_FIELDS}) and the "consent = GRANTED gates the public GPS
 * point" rule are working defaults pending legal sign-off. When legal revises
 * which fields are disclosed, or changes the public GPS scheme (DD-3), edit
 * ONLY this file. The public GPS point is currently the CENTRE of a
 * {@link PUBLIC_GPS_CELL_DEGREES} cell, never the stored point
 * (`enhancement/approximate-public-gps`); changing the granularity is one
 * edit to that constant.
 *
 * Design refs: design.md §5 (public projection), §7.1 (the four-constant
 * table), §10 (DD-1/DD-2/DD-3/DD-5). Requirements: FR-1 (detail disclosure),
 * FR-3 (never-public set), FR-4 (consent model), FR-9 (list withholds the
 * contact block), NFR-1 (server-enforced), NFR-5 (single legal-ratifiable
 * policy).
 */

import { ConsentStatus, Prisma } from '@prisma/client';

/**
 * T-6/DD-2/OQ-1 — Retained, deliberately EMPTY.
 *
 * Before the public-profile disclosure revision, this was the single
 * legal-ratifiable PII allowlist: any field named here was hidden from
 * `Public`. That partition no longer describes reality — GRANTED consent now
 * unlocks every actor-supplied field on the detail path (FR-1) — so the
 * fields that used to live here moved to {@link PUBLICLY_DISCLOSED_FIELDS}
 * and {@link CONTACT_BLOCK_FIELDS}; `technicalSupport` moved to
 * {@link NEVER_PUBLIC_FIELDS} instead (FR-3), because it was never the
 * actor's own PII declaration.
 *
 * Kept, not deleted, as the ONE designated edit point if legal later
 * re-restricts a field this revision disclosed (DD-2): re-restricting means
 * adding the field here AND removing it from `PUBLICLY_DISCLOSED_FIELDS`
 * (and `CONTACT_BLOCK_FIELDS`, if applicable) — this file stays the one-file
 * edit for that future change.
 *
 * PROVISIONAL (OQ-1): resolved 2026-09-04 — keep it, documented, empty.
 */
export const PII_ALLOWLIST = [] as const;

export type PiiField = (typeof PII_ALLOWLIST)[number];

/**
 * T-6/DD-1 — Fields that MUST appear in a `Public`-role response on the
 * detail path (`GET /api/v1/actors/:id`) for a `GRANTED` actor, and MUST NOT
 * appear at all for a non-`GRANTED` actor (FR-1, FR-2).
 *
 * **Membership rule, stated BY POLICY (design.md §7.1, revised 2026-09-04
 * after T-6's first attempt was rejected for stating it by history
 * instead):**
 *
 * > Every field whose public disclosure this revision introduces.
 *
 * This is deliberately narrower than FR-1's whole published field set, which
 * is not verbatim implementable as a field-name array: FR-1 also names
 * the actor's location, which is not a response field name (`gps: {lat, long}`,
 * the approximate point computed by {@link publicGps}, not this constant) and
 * `crops`, a relation array rather than a scalar column.
 *
 * A rule phrased instead as an edit to the retired {@link PII_ALLOWLIST}
 * ("the old allowlist, minus `technicalSupport`, plus `contactPerson`") has
 * no slot for a column that did not exist before this revision — which is
 * exactly how `otherCrops` was omitted the first time this constant was
 * written. Stating the rule by policy gives a future author adding a column
 * a test to apply: does this revision make the field publicly visible? If
 * yes, it belongs here.
 *
 * {@link CONTACT_BLOCK_FIELDS} is a strict subset of this set — every
 * contact-block field is also disclosed on detail, but not every disclosed
 * field is in the contact block. `sex`, `otherCrops` and `website` are the
 * three members here that are NOT in the contact block: all three also ship on
 * the list path (FR-7/A-1; `website` is `pabra-display-changes` FR-2, DD-2 —
 * the actor's organisational site, not a person's contact detail, so it is
 * deliberately NOT in the bulk-exposure boundary and NOT in
 * {@link NEVER_PUBLIC_FIELDS}; publishing it rests on the v1.0 consent text's
 * "any other information voluntarily provided" clause, DD-4, gate P-12). Do not
 * infer membership from UI adjacency or
 * schema column order — see {@link CONTACT_BLOCK_FIELDS}'s doc for why that
 * inference is specifically wrong for `sex` and `marketLocation`.
 *
 * PROVISIONAL, same status as the allowlist it replaces (OQ-4/OQ-5).
 */
export const PUBLICLY_DISCLOSED_FIELDS = [
  'phone',
  'email',
  'sex',
  'position',
  'marketLocation',
  'contactPerson',
  'otherCrops',
  'website',
] as const;

export type PubliclyDisclosedField =
  (typeof PUBLICLY_DISCLOSED_FIELDS)[number];

/**
 * T-6/DD-3 — The bulk-exposure boundary (FR-9, NFR-6). A strict subset of
 * {@link PUBLICLY_DISCLOSED_FIELDS}: these fields MUST appear on the detail
 * path for a `GRANTED` actor but MUST NEVER appear on the list path
 * (`GET /api/v1/actors`) under any filter, page, or page size — by key OR by
 * value (FR-9's `AND IT MUST be asserted by value`). This is the field set
 * the map and the dashboard therefore structurally cannot carry,
 * because both are built from the list response (DD-3/DD-6).
 *
 * Membership is fixed by `requirements.md`'s glossary and FR-1/FR-9, not by
 * inference:
 * - `marketLocation` **IS** a member (joined 2026-09-04, R2-1/A-1 in
 *   `judgment.md`) — it is where to physically find the named person, which
 *   makes it a contact field regardless of how it reads on the page.
 * - `sex` is **NOT** a member, despite sitting next to these fields in the
 *   profile UI's "Contact" section and next to them in `schema.prisma`.
 *   Neither adjacency is membership (design.md §8) — `sex` ships on the list
 *   path.
 * - `website` is **NOT** a member either (`pabra-display-changes` DD-2): the
 *   map, the directory and the dashboard show it, and all three are built from
 *   the list response. Adding it here would pull it off the list path, and the
 *   contact-block key sweeps in `pii-boundary.spec.ts` would then fail on it.
 */
export const CONTACT_BLOCK_FIELDS = [
  'contactPerson',
  'position',
  'phone',
  'email',
  'marketLocation',
] as const;

export type ContactBlockField = (typeof CONTACT_BLOCK_FIELDS)[number];

/**
 * T-7/T-6 — Fields that must NEVER appear in a `Public`-role response, for
 * reasons OTHER than being an actor-declared field disclosed under consent
 * (DD-6). Distinct from {@link PUBLICLY_DISCLOSED_FIELDS} / the retired
 * {@link PII_ALLOWLIST} on purpose: those constants' documented meaning is
 * *what the actor supplied about themselves and may consent to disclose*,
 * and overloading this constant with them would make it lie about what it
 * contains (a future reader could reasonably "fix" `registrationSource` out
 * of it as miscategorised).
 *
 * Two different reasons live here now, and only one of them is "not PII":
 * - `traderId`, `gpsAltitude`, `gpsAccuracy`, `registrationSource`,
 *   `consentMethod`, `consentObtainedAt`, `consentReference` are admin-only
 *   OPERATIONAL METADATA about the record — genuinely not PII about the
 *   actor at all.
 * - `technicalSupport` (T-6, FR-3) is different, and NOT simply "not PII":
 *   it is a STAFF-AUTHORED needs assessment (the TRD names it *"Technical
 *   support required"*), not an actor declaration — so it does not belong
 *   among the actor-consent constants above — but it is unreviewed free text
 *   that CAN incidentally carry personal data. It excludes for a narrower
 *   reason than its neighbours: nobody has reviewed it for what it might
 *   contain, and it was never the actor's own disclosure to consent to. It
 *   remains present in the `Admin` projection (FR-3's `BUT`).
 *
 * **Three different polarities apply across the public paths (design.md
 * §7.1, DD-3) — recorded here, in the file the next task reads first, so an
 * edit to any one of them does not get folded into another (KZ-008):**
 * - `NEVER_PUBLIC_FIELDS` (this constant) — an ABSENCE set on EVERY public
 *   path: list, detail, AND `/metrics`. This is what
 *   `pii-boundary.spec.ts`'s `FORBIDDEN_KEYS` sweeps for.
 * - {@link CONTACT_BLOCK_FIELDS} — an ADDITIONAL absence set, but ONLY BY
 *   KEY on the list path (FR-9/DD-3); those same fields are REQUIRED PRESENT
 *   on the detail path. By VALUE, the contact-block fixture values are also
 *   absent on `/metrics` (design.md DD-4's "Detail-only" row), enforced
 *   today by `DETAIL_ONLY_LEAKABLE_VALUES` — folded into
 *   `LIST_AND_METRICS_LEAKABLE_VALUES` at the list/`/metrics` call sites —
 *   rather than this constant. (`LEAKABLE_PII_VALUES` no longer exists **in
 *   `pii-boundary.spec.ts`**: T-10 split it into `DETAIL_ONLY_LEAKABLE_VALUES`
 *   and `NEVER_PUBLIC_LEAKABLE_VALUES` there. Two other, file-local constants
 *   of the same name are still live — in `admin-actors.e2e.spec.ts` and
 *   `admin-actors-crud.e2e.spec.ts` — unrelated to that split and unaffected
 *   by it; T-17 narrowed this claim after a repo-wide grep found them.)
 * - {@link PUBLICLY_DISCLOSED_FIELDS} — a PRESENCE set, checked on the
 *   detail path only. It must NEVER be folded into an absence check: doing
 *   so would forbid `phone`/`email`/`position`/`marketLocation`/
 *   `contactPerson`/`otherCrops`/`website` on the very path FR-1 requires them
 *   present on.
 *
 * `pii-boundary.spec.ts` now (T-9) defines
 * `FORBIDDEN_KEYS = [...NEVER_PUBLIC_FIELDS]` — `PII_ALLOWLIST` was retired
 * from that union, since it was always empty — and applies it as an absence
 * set on all three public paths; that is the correct polarity for
 * `NEVER_PUBLIC_FIELDS` above and needs no further change on that account.
 */
export const NEVER_PUBLIC_FIELDS = [
  'traderId',
  'gpsAltitude',
  'gpsAccuracy',
  'registrationSource',
  'consentMethod',
  'consentObtainedAt',
  'consentReference',
  'technicalSupport',
] as const;

export type NeverPublicField = (typeof NEVER_PUBLIC_FIELDS)[number];

/**
 * Side of the public GPS grid cell, in degrees (PABRA OQ-1).
 *
 * The ONE backend definition of the cell size (NFR-2/NFR-5). Public reads
 * never carry the stored point: {@link publicGps} returns the centre of the
 * cell of this size that contains it, so changing the granularity is a
 * one-value edit here (plus its frontend mirror,
 * `frontend/lib/geo/public-gps.ts`, which cannot import backend code; a
 * parity test holds the two equal).
 *
 * **Constraint (DD-2):** the value must be a whole, EVEN number of 10⁻⁷
 * degrees (the stored precision of `Decimal(10,7)`), so that both the cell
 * edges and the cell centres fall on integer units and the arithmetic in
 * {@link publicGps} stays exact. `pii-consent.policy.spec.ts` asserts this,
 * so a future edit cannot break it silently.
 */
export const PUBLIC_GPS_CELL_DEGREES = 0.1;

/**
 * Minimal shape this policy reads off an Actor. Accepts the Prisma entity (and
 * any superset) without coupling to the full generated type, so it is callable
 * from pure unit tests with a plain object.
 */
export interface ConsentBearer {
  consentStatus: ConsentStatus | string;
  gpsLatitude?: Prisma.Decimal | number | string | null;
  gpsLongitude?: Prisma.Decimal | number | string | null;
}

/**
 * Whether an actor may appear in public results at all (FR-4).
 *
 * v1 rule (DD-3, PROVISIONAL): only `GRANTED` is public; `DENIED` and `UNKNOWN`
 * are excluded. How precisely a public actor's location is shown is a separate
 * decision, isolated to {@link publicGps} (cell centre, not the stored point);
 * this gate stays the consent test.
 */
export function isPublic(actor: ConsentBearer): boolean {
  return actor.consentStatus === ConsentStatus.GRANTED;
}

/**
 * Approximate public GPS for an actor, or `null` (FR-5/DD-3,
 * `enhancement/approximate-public-gps` FR-1).
 *
 * Returns `{ lat, long }` ONLY when {@link isPublic} (consent GRANTED) AND both
 * coordinates are present; otherwise `null`. The pair returned is NEVER the
 * stored point: it is the CENTRE of the {@link PUBLIC_GPS_CELL_DEGREES} grid
 * cell that contains it (cells are half-open: lower edge included, upper edge
 * excluded). The function takes the stored point and the cell size as its only
 * inputs — no secret, no randomness, no per-request state — so repeated reads
 * are identical and cannot be averaged back to the stored point (NFR-1). It is
 * the single producer of public `gps` (NFR-2): list, detail and the consent
 * preview all reach it through the role-aware serializer.
 *
 * Prisma `Decimal` (or numeric string) is converted to a finite `number`
 * safely — a non-finite conversion yields `null` rather than leaking `NaN`.
 *
 * Altitude and accuracy are intentionally NOT surfaced (design.md §5).
 */
export function publicGps(
  actor: ConsentBearer,
): { lat: number; long: number } | null {
  if (!isPublic(actor)) return null;

  const lat = toFiniteNumber(actor.gpsLatitude);
  const long = toFiniteNumber(actor.gpsLongitude);
  if (lat === null || long === null) return null;

  return { lat: toCellCentre(lat), long: toCellCentre(long) };
}

/** Stored coordinate precision: `Decimal(10,7)`, i.e. 10⁻⁷ degrees per unit. */
const GPS_UNITS_PER_DEGREE = 1e7;

// @akili-spec enhancement/approximate-public-gps
/**
 * Centre of the grid cell containing a coordinate, in exact integer arithmetic
 * (DD-2). The coordinate is rounded to whole 10⁻⁷-degree units (its stored
 * precision), the cell index is the FLOOR of `units ÷ cellUnits`, and the
 * centre is `(index × cellUnits + cellUnits ÷ 2) ÷ 10⁷`.
 *
 * Why not `Math.floor(x / PUBLIC_GPS_CELL_DEGREES)`: dividing floats by 0.1
 * lands some edge values one cell too low (36.3 → cell 362, 39.9 → cell 398,
 * not 363 and 399). Integer floor division is exact for negatives and for
 * points on an edge; the final division of two exactly-representable integers
 * yields the shortest decimal (e.g. -6.85), so no float noise reaches the wire.
 * The constant's whole-and-even-units constraint is asserted in the spec.
 */
function toCellCentre(degrees: number): number {
  const cellUnits = Math.round(PUBLIC_GPS_CELL_DEGREES * GPS_UNITS_PER_DEGREE);
  const units = Math.round(degrees * GPS_UNITS_PER_DEGREE);
  const cellIndex = Math.floor(units / cellUnits);
  return (cellIndex * cellUnits + cellUnits / 2) / GPS_UNITS_PER_DEGREE;
}

/**
 * Convert a Prisma `Decimal`, number, or numeric string to a finite number, or
 * `null` for null/undefined/non-finite input. Defensive: never emits `NaN`.
 */
function toFiniteNumber(
  value: Prisma.Decimal | number | string | null | undefined,
): number | null {
  if (value === null || value === undefined) return null;

  // Prisma.Decimal and numeric strings both coerce via Number(); guard finiteness.
  const n = typeof value === 'number' ? value : Number(value.toString());
  return Number.isFinite(n) ? n : null;
}
