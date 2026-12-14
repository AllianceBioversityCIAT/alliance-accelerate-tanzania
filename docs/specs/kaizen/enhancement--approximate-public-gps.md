# Kaizen Entry — enhancement/approximate-public-gps

## Document Control

| Field | Value |
|---|---|
| Spec Path | `enhancement/approximate-public-gps` |
| Date | 2026-12-11 |
| Branch | enhancement/approximate-public-gps |
| Archive Run | 1 |
| Approval Mode | gated (spec branch: everything is recorded as pending, nothing is written) |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks executed | 6 | tasks.md |
| Reviewer FAIL rework attempts | 3 (T-5 ×2, T-6 ×1), plus 1 T-4 continuation for owed red tests | execution.md |
| HALTs / FATAL_FAILs | 0 | execution.md |
| Pivots | 0 | execution.md |
| PRODUCT_BUGs | n/a (no `/akili-test` run; there are tests in every task) | — |
| Judgment-day severe findings | 2 (1 confirmed, 1 suspect that turned out true) | judgment.md |
| Validation FAIL / WARN | 2 / 10 on the first run. Every in-scope item is fixed; W-5 and W-10 are deferred to archive | validation-report.md |
| Tasks closed under `REVIEW_WAIVED` (by flag) | 0 | execution.md |
| Tasks closed under `REVIEW_SKIPPED` (by task) | 0 | execution.md |
| Escaped defects (§3) | 0. SonarCloud S3358 after validation was a code smell, not a defect | PR #97 |
| Budget | LOC +576 against ≈ 400 (user accepted the tripwire); review rounds 9 of ≈ 9 | execution.md |

## Lessons

- **KZ-enhancement--approximate-public-gps-1 — The branch base was recorded from a stale local ref.** (Product, Medium)
  - Root cause: `execution.md` recorded the base as the local `staging` (`c681bcf`), which had not been fetched. The branch was really cut from `origin/staging` (`40d8843`). The baseline worktree was built from that same stale ref, so the baseline measurements describe a different tree.
  - Evidence: validation-report.md — F-1; execution.md — header (corrected 2026-12-11).
  - Related: KZ-auth--forgot-password-delivery-1 (a baseline measured somewhere other than where it was claimed).
  - Standardization: → P1
- **KZ-enhancement--approximate-public-gps-2 — Two documents number their risks the same way, and the citations got crossed.** (Product + Methodology, Medium)
  - Root cause: `proposal.md` and `design.md` both number their risks `R-1…R-n`. A bare `R-2` in tasks and the TRD pointed at the wrong document, which caused the first T-6 FAIL and validation W-4.
  - Evidence: execution.md — T-6 attempt 1 (Reviewer FAIL #1); validation-report.md — W-4.
  - Standardization: → P2 (local template), P3 (upstream)

## Noted, not a lesson

- The LOC estimate priced the module but not its tests. The overrun (+576 against ≈ 400) was test tables, and the user accepted it.
- The T-4 `[~]` continuation was used to repay owed red tests. It worked, and it is the existing protocol.
- The user asked an agent to run the HITL browser check instead of doing it themselves, and the evidence says so. Recording who observed it was enough.
- The UX §4 table says the Actor Form is for "Staff / Admin", which contradicts the Admin-only RBAC. That is outside this spec, and it is the same family of error as the staff → Admin correction.
- The parallel, dimension-scoped validators (KZ-012's countermeasure) caught both FAILs after six Reviewer PASSes. The countermeasure worked.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | standardization |
| Target | `.agents/leader.md` |
| Edit | Append: "Record a spec branch's base as `git merge-base HEAD origin/<base>` **after** `git fetch`, never a local ref name; build any baseline worktree from that same commit." |
| Severity | Medium |
| Status | pending |

### P2

| Field | Value |
|---|---|
| Kind | standardization |
| Target | `docs/specs/general-setup/design.md` |
| Edit | Add to the Risks section guidance: "A reference to a risk from another document names that document (`proposal R-2`, `design R-3`). A bare `R-n` is ambiguous whenever both documents number risks." |
| Severity | Medium |
| Status | pending |

### P3

| Field | Value |
|---|---|
| Kind | upstream |
| Target | methodology |
| Edit | In the AKILI `general-setup` templates, qualify cross-document identifiers (risks, open questions, decisions) by their source document (`proposal R-2`, `design R-3`), because proposal and design both number from 1. |
| Severity | Medium |
| Status | pending |

### P4

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-011 |
| Edit | Add source `enhancement/approximate-public-gps`. Recurrence: the spec asserted that "admin/staff read exact GPS" without checking the RBAC; the T-5 Reviewer caught it (staff cannot read actors at all). Keep the severity. |
| Severity | Medium |
| Status | pending |

### P5

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-008 |
| Edit | Add source `enhancement/approximate-public-gps`. Recurrence: the T-6 rewrite of TRD §8 introduced a new false claim (that the consent page shows the GPS point), found only at validation F-2. Merge with the pending KZ-008 item in `enhancement--remove-dashboard-download.md`. |
| Severity | Medium |
| Status | pending |

### P6

| Field | Value |
|---|---|
| Kind | guide-sync |
| Target | `frontend/CLAUDE.md` § "Map surfaces" and `frontend/AGENTS.md` (its mirror) |
| Edit | Add: "The public maps cap at `PUBLIC_MAP_MAX_ZOOM` (11) with `ACTOR_ZOOM` 11 and `FIT_MAX_ZOOM` 10 (`map-constants.ts`); `lib/geo/public-gps.ts` `spreadSharedPoints` fans out actors sharing a cell centre, deterministically by id. Its cell size must equal the backend's: `backend/src/common/public-gps-parity.spec.ts` guards that. `CoordinatePickerMap` (Admin) keeps full zoom on purpose." |
| Severity | Medium |
| Status | pending |

### P7

| Field | Value |
|---|---|
| Kind | factual-sweep |
| Target | root `CLAUDE.md` and `AGENTS.md` — Skill Map |
| Edit | Replace the `nestjs-expert` row (that skill no longer exists) with `nestjs-feature` (modules, controllers, DTOs) and `nestjs-testing` (Jest/Supertest), with the same `backend/src/**` scope. |
| Severity | Low |
| Status | pending |

### P8

| Field | Value |
|---|---|
| Kind | trd-adr |
| Target | `docs/trd/trd.md` — ADR index |
| Edit | Flip ADR-004's Status to "superseded in part by ADR-019" (public GPS is the 0.1° cell centre; only Admin reads the exact point), following the ADR-003 precedent. ADR-019 is already allocated in the TRD, so this needs no new number; only the status flip is pending. Validation W-10 asks to settle how a partial supersession is marked. |
| Severity | Low |
| Status | pending |
