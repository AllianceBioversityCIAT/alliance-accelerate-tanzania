# Design — Remove the public dashboard download (PABRA comment 2a)

- Spec path: docs/specs/enhancement/remove-dashboard-download/
- Status: Draft
- Traces requirements: FR-1..FR-3, NFR-1..NFR-3 from this spec's requirements.md
- Depth: Lite · Stack skills (Skill Map, root `CLAUDE.md`): `frontend/**` → `vercel-react-best-practices`, `react-doctor`; `docs/prd.md` → `product-manager-toolkit`; `docs/trd/trd.md` → `software-architect`. `stack-detection.md` is absent, so skills were picked from the Skill Map. No UI direction work: this is a removal, so `impeccable-bridge` is not loaded.

## 1. Approach Overview

This is a pure subtraction in the static-export frontend, plus a documentation sweep. It adds no new component, route, token, API, data or infra.

| Surface | Change | Traces |
|---|---|---|
| `frontend/components/dashboard/DashboardView.tsx` | Drop the `DownloadViewButton` import and the toolbar's right-hand `{hasResults ? (…) : null}` slot. Remove `hasResults` (its only reader is that slot, so leaving it fails lint). Cut ", and export the view" from the intro line. The toolbar keeps its title block and its token classes. | FR-1 |
| `frontend/components/dashboard/DownloadViewButton.tsx` + `.test.tsx` | Delete | FR-2 |
| `frontend/lib/dashboard/csv.ts` + `csv.test.ts` | Delete | FR-2 |
| `frontend/components/dashboard/DashboardView.test.tsx` | Add the regression tests (FR-1 scenarios 1.1 and 1.2) | FR-1 |
| Baseline docs + code comments | Sweep (§5) | FR-3 |

## 2. Data Model Changes
None.

## 3. API Surface & Contracts
None. `GET /api/v1/actors` is unchanged (out of scope, proposal R-1).

## 4. Backend Design
No runtime change. Comment-only edits (§5) in `backend/src/common/pii-consent.policy.ts`, `role-aware.serializer.ts` and `security-headers.config.ts`, plus the `it(...)` title in `security-headers.config.spec.ts` that says "which the CSV export paths depend on". The `nosniff` header **stays** (DD-3).

## 5. Frontend Design and documentation sweep

**Toolbar after the change:** the flex row holds only the title block. The `sm:justify-between` stays harmless with a single child. No layout token changes. Layout is verified by a human (requirements §6).

**Sweep list (FR-3).** These are the live sites, found by the P-5 grep. Each is edited to state that no public download exists, or to drop "CSV" from a list of live surfaces:

| File | Site (anchor, KZ-009) | Edit |
|---|---|---|
| `docs/prd.md` | §3 metric "Bound bulk contact exposure" ("…dashboard, or export surface") | drop "or export" |
| `docs/prd.md` | §5 Out of Scope, sentence "This does not remove the `/dashboard` "Download view" button…" | replace with a dated reversal: removed 2026-12-09, PABRA comment 2a |
| `docs/prd.md` | US-1 ("the directory, map, and CSV never carry") | drop "and CSV" |
| `docs/prd.md` | US-7 ("The `/dashboard` "Download view" button is a separate, public-only surface…") | state that it no longer exists either |
| `docs/prd.md` | AC-6 | mark **Withdrawn 2026-12-09 (PABRA comment 2a)**, keeping the old text struck through |
| `docs/ux-ui/design.md` | principle 3 ("…never in the directory, map, or CSV") | drop "or CSV" |
| `docs/ux-ui/design.md` | route map `/dashboard … with a CSV` | drop the CSV clause |
| `docs/ux-ui/design.md` | the ⚠️ note "CSV export is NOT absent from the codebase…" | rewrite: it existed until 2026-12-09 and was removed; keep the note's lesson about universal negatives |
| `docs/ux-ui/design.md` | screen row "Discovery Dashboard … **Download view** button" | drop the button clause |
| `docs/trd/trd.md` | §4 bullet "**CSV export:** … The only CSV export is the public `/dashboard` "Download vie…" | state that no CSV export of any kind exists (removed 2026-12-09) |
| `docs/trd/trd.md` | the ADR-013 consequences / "No list, map, dashboard or CSV path" sentences | drop "or CSV" where it names a live path. **ADR-013's decision is not overturned**: the list/detail asymmetry stands. Accepted ADR text is not rewritten. If an ADR row mentions the CSV, a dated note is appended instead (DD-4). |
| `frontend/lib/api/actors.ts`, `components/admin/RegistrationDetailPanel.tsx`, `components/profile/ProfileContact.tsx` | doc comments listing "…dashboard, and CSV" | drop "CSV" |
| `backend/src/common/pii-consent.policy.ts`, `role-aware.serializer.ts` (+ the `pii-consent.policy.spec.ts` comment) | doc comments naming "the CSV" as a list path | drop "CSV" |
| `backend/src/common/security-headers.config.ts` + spec title | "Load-bearing here because the platform serves CSV exports" | reword around the general reason (DD-3) |

Left as they are, on purpose: the `CSV/Excel` source-dataset wording (PRD intro, §3 "Centralize" metric), the TRD "CSV header" data-model column, `import-export/` in the taxonomy examples, the Skill Map's "CSV import"/"import/export logic", the UX "CSV bulk import" route label, and everything under `docs/specs/archive/`, `docs/specs/kaizen/` and `docs/specs/quick/`.

## 6. Security & RBAC
This removes a `Public` bulk-file path. Disclosure is unchanged: the contact block stays detail-only, enforced in `toPublicListItem` / `toPublicDetail`, whose exact key sets are pinned by `backend/src/common/role-aware.serializer.spec.ts` (`'toPublicListItem emits ONLY the list-set keys'`). Deleting `csv.test.ts` deletes its contact-block assertions. Those guarded only the CSV's own allowlist, which `csv.ts` itself calls "redundancy behind the control (FR-9's list projection), not the control itself". The control and its test both survive (DD-2).

## 7. Infrastructure / Deployment
None in this spec. Shipping it requires a frontend deploy (`AWS_PROFILE=IBD-DEV ./infra/scripts/deploy-frontend.sh`) with CloudFront invalidation, governed by `docs/infrastructure.md` and done after merge per the user's branch flow. It is never done from this spec's execution.

## 8. Decision Records

### DD-1: Delete the button and the serializer, don't hide them
- Context: PABRA asked to disable the download. Options: delete; feature-flag; keep the code with no caller.
- Decision: delete both modules and their tests.
- Consequences: re-adding the download would need a new spec, which is right for a data-protection reversal. The static export makes a flag a build-time constant anyway, so a flag buys nothing.
- **Reversion challenge (Step 2.3), "what does removing this break?"**: (1) the contact-block assertions in `csv.test.ts`. Answer: they test a redundant guard, and the real control's test survives (§6, P-4). (2) `hasResults` becomes unused, and lint fails if it is kept. Answer: delete it (§1). (3) A test elsewhere pins the button. Answer: the grep (P-3) finds only the button's own suite; `DashboardView.test.tsx` has no download assertion. (4) Copy claiming an export. Answer: the intro line is edited (FR-1 scenario 1.2). No unaddressed breakage remains.

### DD-2: No replacement guard for the deleted CSV tests
- With no serializer left, there is nothing to guard. FR-2's grep and FR-1's regression test are the new guard: they fail if a download control comes back.

### DD-3: Keep `X-Content-Type-Options: nosniff`; reword only its justification
- The header is a general hardening control. Its comment cites "the platform serves CSV exports", which was already inaccurate: the CSV was built client-side as a `Blob`, never served by the API. Removing the header would be a security reversion outside scope. Only the comment and the spec title change.

### DD-4: Constitutional edits are dated corrections, not silent rewrites
- PRD/UX/TRD edits follow the documents' own convention of dated correction notes, and AC-6 is struck, not deleted, so the reversal stays auditable. No new ADR: no architecture decision changes, and the removed surface never had an ADR of its own (P-6).

## 9. Risks & Mitigations
| Risk | Mitigation |
|---|---|
| A stale "CSV" claim survives the sweep (KZ-004) | FR-3 grep patterns + mandatory Reviewer on the docs task |
| The sweep over-reaches into import or source-dataset wording | §5 "left as they are" list |
| Concurrent branches edit the same docs (KZ-010) | T-1/T-2 start with `git log --oneline --all -20 -- <paths>` per the Concurrency protocol |

## 10. Test Plan Outline
- FR-1: new `DashboardView.test.tsx` cases (with results: no "Download this view", no button or link named /download|export/i, `h1` present; intro copy without "export the view"). Red on the current code, green after.
- FR-2: build + grep.
- FR-3: grep + Reviewer.
- NFR-1/2: full frontend suite, lint, build. NFR-3: backend suite if the spec title changes.

## 11. Budget (Step 2.4 tripwire)
| Expected tasks | Expected LOC | Expected review rounds |
|---|---|---|
| 3 | ≈ −650 deleted / +40 added code and tests; ≈ 30 doc lines edited | 4 (1 per code task; 2 for the constitutional-docs task) |

## 12. Premise Ledger

Count: 7 premises: 7 verified, 0 `UNVERIFIED` (0 High, 0 Low).
Blast-radius triggers fired: `live-path` (the design names a user action: downloading from the dashboard) and `consumer` (exported symbols `DownloadViewButton` and `buildDashboardCsv` are removed, and so is the phrase "export the view"). `shared-state`: `hasResults` is read by one block only (P-4), so it is recorded as a single-reader row.

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|---|---|---|---|---|---|---|
| P-1 | The download a visitor can trigger lives on `/dashboard` and is the client-side `DownloadViewButton`; no backend route produces it | `live-path` | `frontend/app/(public)/dashboard/page.tsx` imports `DashboardView` and renders it inside `<Suspense>` → `DashboardView.tsx` renders `<DownloadViewButton actors={actors} kpis={agg.kpis} />` → `DownloadViewButton.tsx` `handleDownload` builds a `Blob` + `createObjectURL`. Backend: `grep -rnE "csv|xlsx|export" backend/src/**/*.controller.ts -i` → the only xlsx hit is the admin **import** route | 9ca62da | High: the spec targets the wrong surface | — |
| P-2 | No other actor-file download exists (directory, map, a published xlsx) | `existence` | `grep -rnilE "csv|Blob\(|createObjectURL|exportActors|download=" frontend --include=*.ts --include=*.tsx` (excl. node_modules/.next/out) → 9 files, all dashboard-download, test, or comment-only hits; `git ls-files \| grep -iE "\.(xlsx\|xls\|csv)$"` → only `frontend/public/templates/actor-import-template.xlsx`, whose `Data` sheet holds 1 row (the header) | 9ca62da | High: scope widens | — |
| P-3 | The only code consumers of the two symbols are `DashboardView.tsx` and their own test suites | `consumer` | `grep -rnE "DownloadViewButton\|buildDashboardCsv\|lib/dashboard/csv\|Download this view\|export the view"` over the repo (excl. node_modules/.next/out/archive) → code hits in `DashboardView.tsx`, `DownloadViewButton.tsx/.test.tsx`, `csv.ts/.test.ts`; doc hits in `docs/ux-ui/design.md`, `docs/trd/trd.md`; frozen hits in `docs/specs/kaizen/admin--registration-review-queue.md`, `docs/specs/quick/quick-log.md`. No e2e suite exists (`ls frontend/e2e frontend/tests` → none) | 9ca62da | Low: T-1 adds the extra consumer | — |
| P-4 | `hasResults` has exactly one reader, the download slot | `shared-state` | `grep -n hasResults frontend/components/dashboard/DashboardView.tsx` → 2 hits: its declaration and `{hasResults ? (` | 9ca62da | Low: T-1 keeps it for the other reader | — |
| P-5 | The live doc and comment sites naming a public CSV are those in §5 | `consumer` | `grep -nE "CSV\|csv\|Download view\|export" docs/prd.md`; `grep -nE "CSV\|csv\|Download view\|DownloadView\|export the view" docs/ux-ui/design.md docs/trd/trd.md`; `grep -rnE "CSV\|csv" backend/src frontend/lib frontend/components frontend/app --include=*.ts --include=*.tsx` → sites listed in §5 | 9ca62da | Low: T-2 extends its list | — |
| P-6 | The surface has no ADR of its own, and ADR-013's decision does not depend on the CSV existing | `other` | `grep -nE "^\| \*\*ADR-" docs/trd/trd.md \| grep -icE "csv\|download"` → 1 row (ADR-013), whose only mention is "the response the map, dashboard, and CSV are all built from": the CSV is named as one consumer of the list projection, not as a decided element | 9ca62da | Low: T-2 appends a dated note rather than editing | — |
| P-7 | The list projection's key set (the real PII control) is pinned by a backend test independent of `csv.test.ts` | `existence` | `backend/src/common/role-aware.serializer.spec.ts`: `it('toPublicListItem emits ONLY the list-set keys …')` asserts `Object.keys(result).sort()` against an explicit list | 9ca62da | High: deleting `csv.test.ts` would lose the only PII guard (DD-2 overturned) | — |
