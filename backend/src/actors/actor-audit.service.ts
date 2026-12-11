// @sdd-spec admin/actor-crud-audit (T-4)
/**
 * T-4 — Transaction-scoped audit writer + diff builder.
 *
 * Every admin write to the actor registry (single create/update/delete and the
 * existing bulk consent/delete operations) is recorded as an `ActorAuditLog`
 * row inside the SAME Prisma transaction as the mutation (FR-5, NFR-4).
 *
 * The service is intentionally dumb about business rules beyond diff/snapshot
 * shaping: callers pass the already-resolved acting admin, the transaction
 * client, and the before/after Admin projections. This keeps call sites
 * explicit and testable (design §4, §8 ADR).
 *
 * Design refs: `docs/specs/admin/actor-crud-audit/design.md` §2, §4.
 */

import { Injectable } from '@nestjs/common';
import {
  ActorAuditAction,
  ActorAuditLog,
  ConsentDocument,
  ConsentRequest,
  Prisma,
  Registration,
} from '@prisma/client';
import { AdminActor } from './admin-actor.serializer';
import { DuplicateMatchAttribute } from '../registrations/duplicate-detection.service';

/** Acting admin identity snapshotted into each audit row. */
export interface ActingAdmin {
  sub: string;
  email?: string | null;
}

/**
 * Scalar fields of `AdminActor` that participate in diffs and snapshots.
 * `id`, `createdAt`, `updatedAt` are excluded because they are row metadata,
 * not actor data; the audit row itself stores `actorId` and `createdAt`.
 */
const AUDITABLE_FIELDS = [
  'traderId',
  'traderName',
  'country',
  'region',
  'district',
  'traderType',
  // `actors/public-profile-disclosure` T-2 — `contactPerson` and
  // `otherCrops` joined `AdminActor`/the create/update DTOs as admin-editable,
  // publicly-disclosable actor data (FR-4), the same standing as every other
  // scalar above. They belong in THIS constant for exactly the reason the
  // docblock above gives for every other member: they are actor data, not
  // row metadata. Before this fix they were silently excluded, so an update
  // that changed only one of them produced an empty diff and `logUpdate`
  // wrote NO audit row at all (not a row missing a field) — meaning
  // `contactPerson`, a third party's name now publicly disclosed and
  // admin-editable, could be changed or erased with zero trace. `buildSnapshot`
  // iterates this same constant, so the gap also silently affected
  // `logCreate`/`logDelete`/`logBulkDelete`/`logImport`/
  // `logRegistrationApprove` snapshots.
  'contactPerson',
  'otherCrops',
  'sex',
  'position',
  'marketLocation',
  // pabra-display-changes T-2 (FR-1, Scenario 1.1) — the website is actor data
  // like every field above: an update that changes only it must write an audit
  // row, and every snapshot must carry it.
  'website',
  'capacityTons',
  'technicalSupport',
  'phone',
  'email',
  'gpsLatitude',
  'gpsLongitude',
  'gpsAltitude',
  'gpsAccuracy',
  'consentStatus',
  // T-3 — registration source & consent provenance (FR-1, FR-2, NFR-6):
  // flow through this existing diff/snapshot machinery unchanged
  // (design.md §4.6) rather than a parallel audit path.
  'registrationSource',
  'consentMethod',
  'consentObtainedAt',
  'consentReference',
] as const;

type AuditableField = (typeof AUDITABLE_FIELDS)[number];

/**
 * Decimal fields stored as strings in the `changes` JSON so the audit trail
 * keeps exact precision (no float drift) (design §2).
 */
const DECIMAL_FIELDS: readonly AuditableField[] = [
  'capacityTons',
  'gpsLatitude',
  'gpsLongitude',
  'gpsAltitude',
  'gpsAccuracy',
] as const;

/**
 * T-3 — Date fields serialized to ISO strings in the `changes` JSON. Without
 * this, two `Date` instances representing the same instant (e.g. an
 * unrelated update's before/after `consentObtainedAt`, refetched from Prisma
 * on both sides) would fail `valuesEqual`'s reference/array checks and
 * produce a spurious diff entry on every update to an actor that has this
 * field set — mirrors why `DECIMAL_FIELDS` is compared as strings.
 */
const DATE_FIELDS: readonly AuditableField[] = ['consentObtainedAt'] as const;

/**
 * actors/consent-intake/consent-request-email T-5 (DD-6) — the author a
 * consent-link response is credited to in the activity trail. The first
 * non-admin `actingSub`; never a Cognito `sub`.
 */
export const CONSENT_LINK_ACTING_SUB = 'consent-link';

/** The four actor fields `ConsentPublicService.respond` can write. */
const CONSENT_RESPONSE_FIELDS = [
  'consentStatus',
  'consentMethod',
  'consentObtainedAt',
  'consentReference',
] as const satisfies readonly AuditableField[];

/** Before/after values of {@link CONSENT_RESPONSE_FIELDS} for one actor. */
export interface ConsentFieldsSnapshot {
  consentStatus: string;
  consentMethod: string;
  consentObtainedAt: Date | string | null;
  consentReference: string | null;
}

/** Full-snapshot envelope. */
interface SnapshotEnvelope {
  kind: 'snapshot';
  values: Record<string, unknown>;
}

/**
 * T-4 (rework, attempt 2) — the provenance fields `bulkSetConsent` fills on
 * ONE actor during an unlock, computed by the caller from what that actor's
 * row was actually missing (`design.md` DD-4, corrected after two Reviewer
 * FAILs on attempt 1's `consentMethod === NOT_RECORDED`-only partition).
 *
 * Replaces the earlier batch-uniform `fill: { ids, consentMethod, ... }`
 * shape, which could only express "these ids get the full batch value" and
 * therefore claimed a `consentMethod` change in the audit for a row that
 * only had its `consentObtainedAt` filled. A key **absent** here means that
 * field was left untouched on this actor — present-but-unchanged is not
 * possible by construction, since the caller only sets a key when the row's
 * own value was missing.
 */
export type ConsentFillPatch = Partial<{
  consentMethod: string;
  consentObtainedAt: string | Date;
  consentReference: string | null;
}>;

/**
 * T-3 — one entry of `ActorAuditLog.duplicateConfirmation` (design.md §2,
 * FR-3). Discriminated by `kind` so an import-row confirmation (T-5, no
 * `Actor` row exists yet at preview time) and an existing-actor confirmation
 * share one column without ambiguity. `logCreate` only ever produces the
 * `'actor'` member — admin create has no "earlier row" to name.
 */
export type DuplicateConfirmationSnapshot =
  | {
      kind: 'actor';
      actorId: string;
      traderId: string;
      traderName: string;
      matchedOn: DuplicateMatchAttribute[];
    }
  | {
      kind: 'row';
      row: number;
      traderName: string;
      matchedOn: DuplicateMatchAttribute[];
    };

@Injectable()
export class ActorAuditService {
  /**
   * Record a `CREATE` audit entry with a full snapshot of the new actor.
   *
   * Decimal fields are serialized as strings; crops are serialized as a
   * `string[]` of crop names.
   *
   * `duplicateConfirmation` (T-3, FR-3): the confirmed strong candidates'
   * snapshot, or `Prisma.JsonNull` when there was nothing to confirm (the
   * generated nullable-Json type rejects a bare `null`).
   */
  async logCreate(
    tx: Prisma.TransactionClient,
    actor: AdminActor,
    acting: ActingAdmin,
    duplicateConfirmation?: DuplicateConfirmationSnapshot[] | null,
  ): Promise<ActorAuditLog> {
    return tx.actorAuditLog.create({
      data: {
        actorId: actor.id,
        traderId: actor.traderId,
        traderName: actor.traderName,
        action: ActorAuditAction.CREATE,
        actingSub: acting.sub,
        actingEmail: acting.email ?? null,
        changes: this.buildSnapshot(actor) as unknown as Prisma.InputJsonValue,
        duplicateConfirmation:
          duplicateConfirmation && duplicateConfirmation.length > 0
            ? (duplicateConfirmation as unknown as Prisma.InputJsonValue)
            : Prisma.JsonNull,
      },
    });
  }

  /**
   * Record a `DELETE` audit entry with a final snapshot of the actor.
   *
   * The snapshot is written BEFORE the actor row is removed so the audit trail
   * remains meaningful after deletion (FR-6).
   */
  async logDelete(
    tx: Prisma.TransactionClient,
    actor: AdminActor,
    acting: ActingAdmin,
  ): Promise<ActorAuditLog> {
    return tx.actorAuditLog.create({
      data: {
        actorId: actor.id,
        traderId: actor.traderId,
        traderName: actor.traderName,
        action: ActorAuditAction.DELETE,
        actingSub: acting.sub,
        actingEmail: acting.email ?? null,
        changes: this.buildSnapshot(actor) as unknown as Prisma.InputJsonValue,
      },
    });
  }

  /**
   * Record an `UPDATE` audit entry with a field-level diff.
   *
   * Only actually-changed fields appear in the diff. If the before/after
   * projections are identical, NO row is written and `null` is returned
   * (design §8 ADR).
   */
  async logUpdate(
    tx: Prisma.TransactionClient,
    before: AdminActor,
    after: AdminActor,
    acting: ActingAdmin,
    acknowledged?: boolean,
  ): Promise<ActorAuditLog | null> {
    const diff = this.buildDiff(before, after);
    if (Object.keys(diff).length === 0) {
      return null;
    }

    const data: Prisma.ActorAuditLogCreateInput = {
      actorId: after.id,
      traderId: after.traderId,
      traderName: after.traderName,
      action: ActorAuditAction.UPDATE,
      actingSub: acting.sub,
      actingEmail: acting.email ?? null,
      changes: { kind: 'diff', fields: diff } as unknown as Prisma.InputJsonValue,
    };

    if (acknowledged !== undefined) {
      data.acknowledged = acknowledged;
    }

    return tx.actorAuditLog.create({ data });
  }

  /**
   * Record `BULK_CONSENT` audit entries for actors whose status and/or
   * provenance really changes.
   *
   * Rows with no field change at all are skipped (empty-diff skip per row,
   * same convention as {@link logUpdate}). All remaining rows are inserted
   * with a single `createMany` (NFR-6), and the typed `acknowledged` flag is
   * persisted on every row.
   *
   * T-4 (rework, attempt 2) — `patches` is a per-actor {@link ConsentFillPatch}
   * map, computed ONCE by the caller from the same per-row missing-field
   * partition that drives the write (`design.md` DD-4). Diffing directly off
   * that map — rather than off a single batch-uniform value — means the
   * audit entry can only ever claim a field change the write actually made:
   * a row present in `patches` with only `consentObtainedAt` set produces a
   * diff naming `consentObtainedAt` alone, never a phantom `consentMethod`
   * change. A row absent from `patches` (not in the fill set at all) is
   * diffed on `consentStatus` alone, so an already-evidenced actor's audit
   * entry correctly shows no provenance change (R-8).
   */
  async logBulkConsent(
    tx: Prisma.TransactionClient,
    beforeRows: AdminActor[],
    status: string,
    acting: ActingAdmin,
    acknowledged: boolean,
    patches?: ReadonlyMap<string, ConsentFillPatch>,
  ): Promise<{ count: number }> {
    const entries = beforeRows
      .map((row) => {
        const fields: Record<string, { from: unknown; to: unknown }> = {};

        if (row.consentStatus !== status) {
          fields.consentStatus = { from: row.consentStatus, to: status };
        }

        const patch = patches?.get(row.id);
        if (patch) {
          if (
            patch.consentMethod !== undefined &&
            !this.valuesEqual(row.consentMethod, patch.consentMethod)
          ) {
            fields.consentMethod = {
              from: row.consentMethod,
              to: patch.consentMethod,
            };
          }

          if (patch.consentObtainedAt !== undefined) {
            const fromObtainedAt = this.serializeValue(
              'consentObtainedAt',
              row.consentObtainedAt,
            );
            const toObtainedAt = this.serializeValue(
              'consentObtainedAt',
              patch.consentObtainedAt,
            );
            if (!this.valuesEqual(fromObtainedAt, toObtainedAt)) {
              fields.consentObtainedAt = {
                from: fromObtainedAt,
                to: toObtainedAt,
              };
            }
          }

          if (patch.consentReference !== undefined) {
            const toReference = patch.consentReference ?? null;
            if (!this.valuesEqual(row.consentReference ?? null, toReference)) {
              fields.consentReference = {
                from: row.consentReference ?? null,
                to: toReference,
              };
            }
          }
        }

        return { row, fields };
      })
      .filter(({ fields }) => Object.keys(fields).length > 0);

    if (entries.length === 0) {
      return { count: 0 };
    }

    return tx.actorAuditLog.createMany({
      data: entries.map(({ row, fields }) => ({
        actorId: row.id,
        traderId: row.traderId,
        traderName: row.traderName,
        action: ActorAuditAction.BULK_CONSENT,
        actingSub: acting.sub,
        actingEmail: acting.email ?? null,
        changes: {
          kind: 'diff',
          fields,
        } as unknown as Prisma.InputJsonValue,
        acknowledged,
      })),
    });
  }

  /**
   * Record `BULK_DELETE` snapshot entries for every row in one `createMany`.
   */
  async logBulkDelete(
    tx: Prisma.TransactionClient,
    rows: AdminActor[],
    acting: ActingAdmin,
  ): Promise<{ count: number }> {
    if (rows.length === 0) {
      return { count: 0 };
    }

    return tx.actorAuditLog.createMany({
      data: rows.map((row) => ({
        actorId: row.id,
        traderId: row.traderId,
        traderName: row.traderName,
        action: ActorAuditAction.BULK_DELETE,
        actingSub: acting.sub,
        actingEmail: acting.email ?? null,
        changes: this.buildSnapshot(row) as unknown as Prisma.InputJsonValue,
      })),
    });
  }

  /**
   * Record `IMPORT` snapshot entries for a chunk of freshly-created actors in a
   * single `createMany` (FR-8), mirroring {@link logBulkDelete}'s batching.
   *
   * Each entry carries a full snapshot envelope (Decimal fields as strings,
   * crops as names). When `acknowledged` is supplied — the file-level consent
   * gate for `GRANTED` rows (FR-6) — it is persisted on every entry; when it is
   * omitted, the column is left unset so `UNKNOWN`/`DENIED`-only imports don't
   * record a spurious flag.
   *
   * `duplicateConfirmations` (T-5, FR-4) — one entry per `actors[i]`, aligned
   * by index: the row's confirmed strong candidates, already resolved by the
   * caller (an in-file `'row'` snapshot becomes `'actor'` once that earlier
   * row's own create landed — design.md §4.5), or `null`/omitted when there
   * was nothing to confirm. Mirrors `logCreate`'s `Prisma.JsonNull` sentinel.
   *
   * @sdd-spec admin/actor-import
   */
  async logImport(
    tx: Prisma.TransactionClient,
    actors: AdminActor[],
    acting: ActingAdmin,
    acknowledged?: boolean,
    duplicateConfirmations?: Array<DuplicateConfirmationSnapshot[] | null | undefined>,
  ): Promise<{ count: number }> {
    if (actors.length === 0) {
      return { count: 0 };
    }

    return tx.actorAuditLog.createMany({
      data: actors.map((actor, index) => {
        const confirmation = duplicateConfirmations?.[index];
        const row: Prisma.ActorAuditLogCreateManyInput = {
          actorId: actor.id,
          traderId: actor.traderId,
          traderName: actor.traderName,
          action: ActorAuditAction.IMPORT,
          actingSub: acting.sub,
          actingEmail: acting.email ?? null,
          changes: this.buildSnapshot(actor) as unknown as Prisma.InputJsonValue,
          duplicateConfirmation:
            confirmation && confirmation.length > 0
              ? (confirmation as unknown as Prisma.InputJsonValue)
              : Prisma.JsonNull,
        };
        if (acknowledged !== undefined) {
          row.acknowledged = acknowledged;
        }
        return row;
      }),
    });
  }

  /**
   * Record a `REGISTRATION_APPROVE` audit entry (FR-16, FR-12 audit clause,
   * design.md §6.7, DD-6).
   *
   * `logCreate` cannot be reused: it hardcodes `action: CREATE` and takes no
   * action parameter. This is additive, not a refactor of `logCreate`.
   *
   * The `changes` envelope is pinned **identical in shape to `logCreate`'s**
   * — a full snapshot of the created actor — because approval *is* a create,
   * just with a distinct provenance and authority (a self-registration
   * adjudicated by an Admin, rather than a direct admin create). Reusing the
   * exact shape means `SnapshotDetails` on the frontend renders it with no
   * new narrowing branch, and it satisfies `ActorHistoryPanel`'s `isSnapshot`
   * check the same way `logCreate`'s does.
   *
   * `reference` (the originating registration's human-readable reference,
   * e.g. `REG-2026-0184`) is accepted for parity with the pinned call-site
   * signature (design.md §6.2 step 7) and with {@link logRegistrationReject},
   * but is deliberately NOT duplicated into the envelope: FR-12 requires
   * `actor.consentReference` to already equal it by the time this is called,
   * and `consentReference` is already an `AUDITABLE_FIELDS` member captured
   * by {@link buildSnapshot} — adding it again would invent a field outside
   * §6.7's pinned table rather than reuse `logCreate`'s shape.
   *
   * **DEC-1 (Leader decision, user-approved at the Phase A gate,
   * `admin/registration-review-queue` T-8).** This row sets
   * `acknowledged: true` — the typed consent-acknowledgement flag
   * `logBulkConsent`/`logImport` already persist. FR-12's approve gate *is*
   * a typed consent acknowledgement, re-validated server-side
   * (`AdminRegistrationsService.assertAcknowledgement`), so the spec's most
   * consequential consent write records its own gate. This is ADDITIVE to
   * the pinned envelope: `acknowledged` is a separate top-level column
   * §6.7 never addresses, and the `changes` value above is UNCHANGED —
   * still `logCreate`'s exact snapshot shape.
   */
  async logRegistrationApprove(
    tx: Prisma.TransactionClient,
    actor: AdminActor,
    acting: ActingAdmin,
    _reference: string,
  ): Promise<ActorAuditLog> {
    return tx.actorAuditLog.create({
      data: {
        actorId: actor.id,
        traderId: actor.traderId,
        traderName: actor.traderName,
        action: ActorAuditAction.REGISTRATION_APPROVE,
        actingSub: acting.sub,
        actingEmail: acting.email ?? null,
        changes: this.buildSnapshot(actor) as unknown as Prisma.InputJsonValue,
        // DEC-1 — additive; the `changes` envelope above is untouched.
        acknowledged: true,
      },
    });
  }

  /**
   * Record a `REGISTRATION_REJECT` audit entry (FR-16, FR-13 audit clause,
   * design.md §6.7, DD-6).
   *
   * There is no actor to snapshot — rejection creates nothing (FR-13). The
   * envelope is instead **snapshot-shaped** over the registration's
   * reviewable facts: the reference, the submitted organisation name, and
   * the structured rejection reason. Snapshot-shaped rather than a third
   * envelope kind, so it stays legible to `ActorHistoryPanel`'s existing
   * `isSnapshot` narrowing without widening it.
   *
   * The row's top-level identity columns deliberately do NOT name a real
   * actor: `actorId` = the **registration** id, `traderId` = the reference,
   * `traderName` = the submitted organisation name. `ActorAuditLog.actorId`
   * is deliberately FK-less (design.md §6.7), so this bends no constraint —
   * and because the actor-history read path filters on `actorId` against a
   * real `Actor` row, a rejection row's registration-id `actorId` can never
   * match any actor's history query. That is the carried-forward FR-16
   * clause (`BUT a REGISTRATION_REJECT row must NOT appear in any actor's
   * history`), asserted here at the persistence layer since no UI can ever
   * render this row to assert it against.
   */
  async logRegistrationReject(
    tx: Prisma.TransactionClient,
    registration: Pick<Registration, 'id' | 'reference' | 'payload' | 'rejectionReason'>,
    acting: ActingAdmin,
  ): Promise<ActorAuditLog> {
    const traderName = this.extractSubmittedTraderName(registration.payload);

    return tx.actorAuditLog.create({
      data: {
        actorId: registration.id,
        traderId: registration.reference,
        traderName,
        action: ActorAuditAction.REGISTRATION_REJECT,
        actingSub: acting.sub,
        actingEmail: acting.email ?? null,
        changes: {
          kind: 'snapshot',
          values: {
            reference: registration.reference,
            traderName,
            reason: registration.rejectionReason ?? null,
          },
        } as unknown as Prisma.InputJsonValue,
      },
    });
  }

  /**
   * actors/consent-intake/consent-request-email T-4 — record a
   * `CONSENT_REQUESTED` audit entry (FR-13, design.md §5.2 step 2.6, §7.1).
   *
   * The acting identity is the admin who originally ENQUEUED the request —
   * snapshotted onto the `ConsentRequest` row at enqueue time
   * (`requestedBySub`/`requestedByEmail`) — never whichever admin (or none)
   * happens to be driving the dispatch step that actually sends it: a queue
   * is commonly resumed by a different admin, or by the resume banner with
   * no admin "doing" anything new, and crediting that resumer as the sender
   * would misattribute who actually asked. `changes` is a minimal snapshot
   * naming only the request id and the address it was sent to — the data an
   * auditor needs to correlate this trail entry with the Consent evidence
   * panel (T-6), nothing more.
   */
  async logConsentRequested(
    tx: Prisma.TransactionClient,
    request: Pick<
      ConsentRequest,
      'id' | 'actorId' | 'traderId' | 'traderName' | 'recipientEmail' | 'requestedBySub' | 'requestedByEmail'
    >,
  ): Promise<ActorAuditLog> {
    return tx.actorAuditLog.create({
      data: {
        actorId: request.actorId,
        traderId: request.traderId,
        traderName: request.traderName,
        action: ActorAuditAction.CONSENT_REQUESTED,
        actingSub: request.requestedBySub,
        actingEmail: request.requestedByEmail ?? null,
        changes: {
          kind: 'snapshot',
          values: { requestId: request.id, recipientEmail: request.recipientEmail },
        } as unknown as Prisma.InputJsonValue,
      },
    });
  }

  /**
   * actors/consent-intake/consent-request-email T-5 — record a
   * `CONSENT_RESPONDED` audit entry (FR-10, FR-13, design.md §5.4 step 4, DD-6).
   *
   * The author is the SENTINEL `consent-link` (`CONSENT_LINK_ACTING_SUB`), not
   * an admin: the first non-admin identity the trail carries. `actingEmail`
   * is always `null`. The respondent's name, email, phone, IP and user agent
   * live ONLY on the `ConsentRequest` evidence row (NFR-9) — none of them is
   * copied here, and no token is ever in scope of this method.
   *
   * `changes` is a field-level diff over the four consent fields `respond`
   * writes on either answer (`consentStatus`, `consentMethod`,
   * `consentObtainedAt`, `consentReference`; ATP-92), plus the request id so
   * an auditor can correlate the row with the Consent evidence panel. Only
   * the fields that actually moved are named. Identity columns come from the request's own
   * enqueue-time snapshot (like `logConsentRequested`).
   */
  async logConsentResponded(
    tx: Prisma.TransactionClient,
    input: {
      request: Pick<ConsentRequest, 'id' | 'actorId' | 'traderId' | 'traderName'>;
      before: ConsentFieldsSnapshot;
      after: ConsentFieldsSnapshot;
    },
  ): Promise<ActorAuditLog> {
    const fields: Record<string, { from: unknown; to: unknown }> = {};
    for (const field of CONSENT_RESPONSE_FIELDS) {
      const from = this.serializeValue(field, input.before[field]);
      const to = this.serializeValue(field, input.after[field]);
      if (!this.valuesEqual(from, to)) {
        fields[field] = { from, to };
      }
    }

    return tx.actorAuditLog.create({
      data: {
        actorId: input.request.actorId,
        traderId: input.request.traderId,
        traderName: input.request.traderName,
        action: ActorAuditAction.CONSENT_RESPONDED,
        actingSub: CONSENT_LINK_ACTING_SUB,
        actingEmail: null,
        changes: {
          kind: 'diff',
          fields,
          requestId: input.request.id,
        } as unknown as Prisma.InputJsonValue,
      },
    });
  }

  /**
   * actors/consent-intake/consent-request-email T-7 — record a
   * `CONSENT_DOCUMENT_UPLOADED` audit entry (FR-13, design.md §5.6).
   *
   * Written at CONFIRM, never at `upload-url`, so a half-uploaded file leaves
   * no trail entry. `actorId` / `traderId` / `traderName` come from the
   * document row's own upload-time snapshot (P-28), so the entry is still
   * written when the actor was deleted between `upload-url` and `confirm`.
   * The author is the admin who CONFIRMED. `changes` names the document and
   * its declared file facts only; it never touches the actor's consent fields,
   * because an upload does not change them (FR-15 "no gate bypass").
   */
  async logConsentDocumentUploaded(
    tx: Prisma.TransactionClient,
    input: {
      document: Pick<
        ConsentDocument,
        'id' | 'actorId' | 'traderId' | 'traderName' | 'fileName' | 'contentType' | 'sizeBytes'
      >;
      acting: ActingAdmin;
    },
  ): Promise<ActorAuditLog> {
    const { document, acting } = input;
    return tx.actorAuditLog.create({
      data: {
        actorId: document.actorId,
        traderId: document.traderId,
        traderName: document.traderName,
        action: ActorAuditAction.CONSENT_DOCUMENT_UPLOADED,
        actingSub: acting.sub,
        actingEmail: acting.email ?? null,
        changes: {
          kind: 'snapshot',
          values: {
            documentId: document.id,
            fileName: document.fileName,
            contentType: document.contentType,
            sizeBytes: document.sizeBytes,
          },
        } as unknown as Prisma.InputJsonValue,
      },
    });
  }

  /**
   * Read `traderName` out of a registration's untyped JSON `payload`
   * (`RegistrationPayloadDto`'s field, §6.3's projection table). Defensive
   * only: a real registration always carries this field by the time it
   * reaches adjudication (FR-2), but `payload` is stored as `Prisma.JsonValue`
   * with no compile-time shape.
   */
  private extractSubmittedTraderName(payload: Prisma.JsonValue): string {
    if (
      payload !== null &&
      typeof payload === 'object' &&
      !Array.isArray(payload) &&
      typeof (payload as Record<string, unknown>).traderName === 'string'
    ) {
      return (payload as Record<string, unknown>).traderName as string;
    }
    return '';
  }

  private buildSnapshot(actor: AdminActor): SnapshotEnvelope {
    const values: Record<string, unknown> = {};
    for (const field of AUDITABLE_FIELDS) {
      values[field] = this.serializeValue(field, actor[field]);
    }
    values.crops = actor.crops;
    values.additionalTraderTypes = actor.additionalTraderTypes;
    return { kind: 'snapshot', values };
  }

  private buildDiff(
    before: AdminActor,
    after: AdminActor,
  ): Record<string, { from: unknown; to: unknown }> {
    const diff: Record<string, { from: unknown; to: unknown }> = {};

    for (const field of AUDITABLE_FIELDS) {
      const from = this.serializeValue(field, before[field]);
      const to = this.serializeValue(field, after[field]);
      if (!this.valuesEqual(from, to)) {
        diff[field] = { from, to };
      }
    }

    const cropsFromSorted = [...before.crops].sort();
    const cropsToSorted = [...after.crops].sort();
    if (!this.valuesEqual(cropsFromSorted, cropsToSorted)) {
      diff.crops = { from: before.crops, to: after.crops };
    }

    if (!this.valuesEqual(before.additionalTraderTypes, after.additionalTraderTypes)) {
      diff.additionalTraderTypes = {
        from: before.additionalTraderTypes,
        to: after.additionalTraderTypes,
      };
    }

    return diff;
  }

  private serializeValue(field: AuditableField, value: unknown): unknown {
    if (DECIMAL_FIELDS.includes(field)) {
      return value === null || value === undefined ? null : String(value);
    }
    if (DATE_FIELDS.includes(field)) {
      if (value === null || value === undefined) return null;
      return value instanceof Date ? value.toISOString() : value;
    }
    return value;
  }

  private valuesEqual(a: unknown, b: unknown): boolean {
    if (a === b) return true;
    if (a === null || a === undefined) return a === b;
    if (Array.isArray(a) && Array.isArray(b)) {
      if (a.length !== b.length) return false;
      for (let i = 0; i < a.length; i += 1) {
        if (!this.valuesEqual(a[i], b[i])) return false;
      }
      return true;
    }
    return false;
  }
}
