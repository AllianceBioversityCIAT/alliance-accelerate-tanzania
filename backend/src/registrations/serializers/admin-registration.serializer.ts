import { RegistrationStatus } from '@prisma/client';
import { payloadCountry } from '../../common/geo/countries';
import { sortTraderTypes } from '../../common/additional-types';
import { DuplicateCandidate } from '../duplicate-detection.service';
import {
  ActivityTrailEvent,
  ActivityTrailSourceRow,
  buildActivityTrail,
} from './activity-trail.serializer';

/**
 * T-6 — Admin registration DETAIL projection (FR-10 scenarios 1, 2; `design.md`
 * §5's `GET /api/v1/admin/registrations/:id` contract row, §7.3).
 *
 * Unlike `AdminRegistrationListRow` (`admin-registrations.service.ts`), this
 * is the ONE surface that renders the full submitted payload — including
 * `contactPerson` and `otherCrops`. Both are written to
 * `Actor.contactPerson`/`Actor.otherCrops` on approval and published to the
 * `Public` role once the resulting actor's `consentStatus` is `GRANTED`
 * (`actors/public-profile-disclosure` FR-4, FR-1) — approval sets that
 * status unconditionally, so publication follows immediately. **Explaining
 * this to the reviewer is a FRONTEND concern (T-13/T-20)** — the frontend
 * carries no per-field marking; `SubmittedDetailsTable`'s caption
 * (`RegistrationDetailPanel.tsx`) explains publication table-wide instead.
 * This serializer's job stops at returning every submitted field,
 * literal-picked (no spread), so no field is silently added or dropped
 * between the DTO and the wire.
 *
 * Admin-only. Never reachable by `Public` or `Staff` (guarded at the
 * controller class level, same stack every admin route in this module uses).
 */

/**
 * The submitted payload, verbatim — every `RegistrationPayloadDto` leaf
 * field (`dto/registration-create.dto.ts`), explicit literal pick so a
 * schema field can never be silently omitted or (per DD-18's adjacency
 * trap, which this file is not exempt from just because nothing here
 * writes to `Actor`) accidentally aliased onto the wrong key.
 */
export interface AdminRegistrationPayload {
  traderName: string;
  traderType: string;
  /** `[]` for payloads queued before the field existed. */
  additionalTraderTypes: string[];
  /** Persisted to `Actor.contactPerson` on approval; published to `Public` once consent is `GRANTED` (`actors/public-profile-disclosure` FR-4). */
  contactPerson: string;
  position: string | null;
  district: string | null;
  marketLocation: string | null;
  /**
   * pabra-display-changes FR-1 — persisted to `Actor.website` on approval.
   * `null` for payloads queued before the field existed or submitted without one.
   */
  website: string | null;
  sex: string | null;
  /** ISO country code; payloads queued before the field existed read as `TZ`. */
  country: string;
  region: string;
  gpsLatitude: number | null;
  gpsLongitude: number | null;
  crops: string[];
  /** Persisted to `Actor.otherCrops` on approval; published to `Public` once consent is `GRANTED` (`actors/public-profile-disclosure` FR-4). */
  otherCrops: string | null;
  capacityTons: number;
  phone: string;
}

/**
 * FR-10 scenario 2's consent block: "states the consenting party, the
 * policy version, and the acceptance timestamp."
 */
export interface AdminConsentRecord {
  /** The organisation being asked to consent — `payload.traderName`. */
  consentingOrganisation: string;
  policyVersion: string;
  /**
   * ISO-8601, always UTC (`Z` suffix) — timezone-explicit at the wire level
   * by construction, satisfying FR-10 scenario 2's "must name its
   * timezone." `ConsentRecordCard` (T-13) still renders an explicit
   * designator in the UI; this is the data it renders from.
   */
  acceptedAt: string;
  /**
   * FR-10 scenario 2's "recorded at submission" qualifier, carried as DATA
   * rather than left to UI copy alone — `Registration`'s own `schema.prisma`
   * comment records that the contract collects no client acceptance
   * timestamp by design, making `acceptedAt` an upper bound on the
   * applicant's true acceptance moment, never an independently attested
   * one. A fixed literal, not a fabricated field: it names what `acceptedAt`
   * already is, it does not invent a new fact.
   */
  acceptedAtQualifier: 'RECORDED_AT_SUBMISSION';
}

export interface AdminRegistrationDetail {
  id: string;
  reference: string;
  status: RegistrationStatus;
  payload: AdminRegistrationPayload;
  /** PII. Admin-only surface — never reaches `Public`/`Staff` (NFR-1). */
  submitterEmail: string;
  consent: AdminConsentRecord;
  /** Read-time only, never a persisted verdict (FR-11). */
  duplicateCandidates: DuplicateCandidate[];
  /** Derived, order-stable, no fabricated timestamp (FR-10 scenario 3). */
  activityTrail: ActivityTrailEvent[];
}

/** Raw shape of `RegistrationPayloadDto` as stored in the opaque `payload` JSON column. */
interface RawRegistrationPayload {
  traderName: string;
  traderType: string;
  additionalTraderTypes?: string[] | null;
  contactPerson: string;
  position?: string | null;
  district?: string | null;
  marketLocation?: string | null;
  website?: string | null;
  sex?: string | null;
  country?: string | null;
  region: string;
  gpsLatitude?: number | null;
  gpsLongitude?: number | null;
  crops: string[];
  otherCrops?: string | null;
  capacityTons: number;
  phone: string;
}

/** The columns {@link toAdminRegistrationDetail} reads — a superset of {@link ActivityTrailSourceRow}. */
export interface AdminRegistrationSourceRow extends ActivityTrailSourceRow {
  id: string;
  reference: string;
  payload: unknown;
  submitterEmail: string;
  /**
   * `admin/registration-review-queue` T-8 (A-33) — fetched so
   * `AdminRegistrationsService.getById` can pass it through to
   * `DuplicateDetectionService` and exclude an approved registration's own
   * published actor from its own candidate list. Not read by this
   * serializer's projection itself. Optional so
   * `admin-registration.serializer.spec.ts`'s pre-existing fixture builder
   * (built before this field existed) still compiles unchanged — absent is
   * read identically to `null` everywhere this is consumed.
   */
  publishedActorId?: string | null;
}

function toAdminRegistrationPayload(raw: RawRegistrationPayload): AdminRegistrationPayload {
  return {
    traderName: raw.traderName,
    traderType: raw.traderType,
    additionalTraderTypes: sortTraderTypes(raw.additionalTraderTypes),
    contactPerson: raw.contactPerson,
    position: raw.position ?? null,
    district: raw.district ?? null,
    marketLocation: raw.marketLocation ?? null,
    website: raw.website ?? null,
    sex: raw.sex ?? null,
    country: payloadCountry(raw),
    region: raw.region,
    gpsLatitude: raw.gpsLatitude ?? null,
    gpsLongitude: raw.gpsLongitude ?? null,
    crops: raw.crops,
    otherCrops: raw.otherCrops ?? null,
    capacityTons: raw.capacityTons,
    phone: raw.phone,
  };
}

/**
 * Project one `Registration` row plus its (already-computed) duplicate
 * candidates onto the admin detail shape. `duplicateCandidates` is passed
 * in rather than fetched here — `DuplicateDetectionService.detectForBatch`
 * is the one detection entry point (DD-20; `list` and `getById` are both
 * call sites into it), and this serializer has no Prisma access of its
 * own; keeping I/O out of a serializer is the same discipline
 * `admin-actor.serializer.ts` (T-1, `actors/`) already follows.
 */
export function toAdminRegistrationDetail(
  row: AdminRegistrationSourceRow,
  duplicateCandidates: DuplicateCandidate[],
): AdminRegistrationDetail {
  const rawPayload = row.payload as RawRegistrationPayload;
  const payload = toAdminRegistrationPayload(rawPayload);

  return {
    id: row.id,
    reference: row.reference,
    status: row.status,
    payload,
    submitterEmail: row.submitterEmail,
    consent: {
      consentingOrganisation: payload.traderName,
      policyVersion: row.consentPolicyVersion,
      acceptedAt: row.consentAcceptedAt.toISOString(),
      acceptedAtQualifier: 'RECORDED_AT_SUBMISSION',
    },
    duplicateCandidates,
    activityTrail: buildActivityTrail(row),
  };
}
