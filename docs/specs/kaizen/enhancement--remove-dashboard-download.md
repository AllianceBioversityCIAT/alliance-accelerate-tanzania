# Kaizen Entry — enhancement/remove-dashboard-download

## Document Control

| Field | Value |
|---|---|
| Spec Path | `enhancement/remove-dashboard-download` |
| Archive | `docs/specs/archive/2026-12-09-enhancement--remove-dashboard-download/` |
| Date | 2026-12-09 |
| Branch | `enhancement/remove-dashboard-download`. **Spec branch**, resolved by fact against the `Default Branch: main` pin; there is no `Integration Branch:` pin. Every shared-file and digest edit below is a pending item for the apply phase on **`main`**. |
| Archive Run | 1 |
| Approval Mode | gated |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks executed | 4 | tasks.md |
| Reviewer FAIL rework attempts | 3 (T-2 ×1, T-4 ×1, validation remediation ×1) | execution.md — T-2, T-4 attempt 1; *Validation Remediation* |
| HALTs / FATAL_FAILs | 0 | execution.md |
| Pivots | 0 (one execute-time scope addition, approved by the user at the T-2 gate) | execution.md — T-2/T-3 decisions |
| PRODUCT_BUGs | n/a (no `test-report.md`) | — |
| Judgment-day severe findings | none recorded as severe | judgment.md |
| Validation FAIL / WARN | 2 / 8 | validation-report.md §9 |
| Tasks closed under `REVIEW_WAIVED` (by flag) | 0 | execution.md |
| Tasks closed under `REVIEW_SKIPPED` (by task) | 0 | execution.md |
| Escaped defects (§3) | 0 (no skipped-review task exists) | — |
| Budget | review rounds 8 vs 7; code deletion −1143 vs ≈ −650 (accepted) | execution.md Summary and remediation |

## Lessons

No new lesson. Every signal maps onto an existing digest root cause, so each becomes a `digest-update` pending item below (P1–P4). The recurrence numbers were checked against the pending entry files (`grep -l 'KZ-00[2458]' docs/specs/kaizen/*.md`): the only other items targeting these IDs are already `applied`, so the counts below build on the digest as it stands.

## Noted, not a lesson

- **Environment friction on infra gates (Windows + Git Bash).** `validate.sh` found no `sam` (only `sam.cmd` exists, so bash cannot resolve it), and this machine has no `IBD-DEV` AWS profile. The gate was reported BLOCKED rather than substituted, which is correct, but the Implementer first reported it as a missing tool. One occurrence; a second would justify a line in the root verification table on how to run `validate.sh` from Git Bash on Windows.
- **"CSV import" labels** (Skill Map row in `CLAUDE.md`/`AGENTS.md`, UX design, `backend/.env.example`) predate this spec and were not falsified by it (validation A-4). Recorded as a follow-up, not a factual-sweep item.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-008 |
| Edit | Add source `enhancement/remove-dashboard-download`, recurrence ×11. **Every one of the spec's three Reviewer FAILs was a false or over-broad claim written while removing another one:** T-2 replaced a withdrawn download claim with "no public or administrative data download of any kind exists" (false: admin consent-document and import-template downloads exist); T-4 justified `nosniff` with "any served files" on a JSON-only API; the Leader's validation remediation "corrected" a ledger count to 12 files without running `git show --stat` (it was 14). Deletion fixed the first two; the third took a measurement. |
| Severity | High |
| Status | pending |

### P2

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-005 |
| Edit | Add source `enhancement/remove-dashboard-download`, recurrence ×6. The Leader's ledger again: "review rounds 7 of 7" printed beside its own breakdown 1+2+1+2 = 6 (validation R-2, a FAIL), then the remediation of a sibling count replaced a recorded figure with an unmeasured one. A ledger figure is measured at the moment it is written, never carried from recall. |
| Severity | High |
| Status | pending |

### P3

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-002 |
| Edit | Add source `enhancement/remove-dashboard-download`, recurrence ×10. The ×5 shape again (a Verify that cannot reach its own requirement): FR-3 covered "live docs **and code comments**", but every sweep grep was limited to `*.ts`/`*.tsx`, so a false CSV claim in `infra/30-frontend/template.yaml` survived four PASSed tasks and surfaced only at validation (R-1, FAIL). A sweep's file filter is part of its scope and must match the requirement's. |
| Severity | Medium |
| Status | pending |

### P4

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-004 |
| Edit | Add source `enhancement/remove-dashboard-download`, recurrence ×7. An execute-time amendment (PRD §5 follow-up moved into T-3) was applied to the design row and the T-3 scope but not swept backward: the coverage table, T-3 Traces and Verify, T-2's "Group A exactly" and the design header all still described the pre-amendment plan (validation R-5). |
| Severity | Medium |
| Status | pending |
