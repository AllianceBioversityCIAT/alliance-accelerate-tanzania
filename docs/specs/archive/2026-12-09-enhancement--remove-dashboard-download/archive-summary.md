# Archive Summary — Remove the public dashboard download (PABRA comment 2a)

**Outcome: delivered.** `/dashboard` no longer offers a "Download this view" CSV. The button, its CSV builder and their tests are deleted, regression tests guard the absence, and every live document and code comment that described the download is withdrawn or dated. One infra gate (`validate.sh`) could not run on the archiving machine; the only infra change is a comment.

## Document Control

| Field | Value |
|---|---|
| Original spec path | `docs/specs/enhancement/remove-dashboard-download/` |
| Archive path | `docs/specs/archive/2026-12-09-enhancement--remove-dashboard-download/` |
| Archive date | 2026-12-09 |
| Branch | `enhancement/remove-dashboard-download` (spec branch; `Default Branch: main`, no `Integration Branch:` pin) |
| Final status | Complete: 4/4 tasks `[x]`, validation findings closed (see §Validation) |
| Tracking | Jira [ATP-103](https://cgiarmel.atlassian.net/browse/ATP-103), epic [ATP-102](https://cgiarmel.atlassian.net/browse/ATP-102) |
| Kaizen entry | `docs/specs/kaizen/enhancement--remove-dashboard-download.md` |

## Requirements Delivered

| Requirement | Delivered by | Evidence |
|---|---|---|
| FR-1 no download control (results, empty, loading) | T-1 | 3 regression tests in `DashboardView.test.tsx`; loading case accepted without a test (R-9) |
| FR-2 serializer gone, build green | T-1 | symbol grep → 0; `next build` static export OK |
| FR-3 live docs and code comments swept, archive frozen | T-2, T-3, T-4, remediation R-1 | grep sweeps per task; repo-wide "CSV" re-sweep by the remediation Reviewer |
| NFR-1 rest of dashboard unchanged | T-1 | 139 → 137 suites, only the 2 deleted suites left the run |
| NFR-2 gates green | T-1, validation | tests, lint, build |
| NFR-3 no backend runtime change | T-4 | backend diff = comments + one `it()` title; `nosniff` unchanged |

## Files Changed Summary

`git diff staging..HEAD`, code and baseline files only (spec documents excluded): 22 files, +99 / −1197.

| Area | Files |
|---|---|
| Deleted | `DownloadViewButton.tsx` + test, `frontend/lib/dashboard/csv.ts` + test |
| Frontend | `DashboardView.tsx` (toolbar slot and intro copy), `DashboardView.test.tsx`; comments in `actors.ts`, `RegistrationDetailPanel.tsx`, `ProfileContact.tsx` |
| Backend (comments only) | 5 files under `backend/src/common/` |
| Baselines | `docs/prd.md`, `docs/ux-ui/design.md`, `docs/trd/trd.md` (ADR-013: appended note only) |
| Guides | `CLAUDE.md`, `backend/CLAUDE.md`, `README.md`, `.agents/leader.md` |
| Infra (comment only) | `infra/30-frontend/template.yaml` |

Commits: `7f2d39e` (T-1), `c6ed14a` (T-2), `60dc74e` (T-3), `db07b05` (T-4), `b49ec68` (validation report), `9566fe5` (validation remediation).

## Test Evidence Summary

- No `test-report.md`: `/akili-test` was not run; the absence is accepted (removal spec, regression tests written under T-1).
- FR-1 regression tests were observed red on pre-change code and under falsifiers.
- Frontend suite: 2096/2096 on sequential re-runs; known load flakes (R-10).
- Backend: one failure that exists on `staging` already (`consent-evidence-immutability.spec.ts`, Windows path separator).
- Human visual check of the toolbar at desktop, mobile and tablet widths (`execution.md`, HITL section).

## Validation Summary

| Item | Result |
|---|---|
| Initial validation | FAIL: 2 FAIL (R-1 infra comment, R-2 ledger total), 8 WARN |
| Remediation | R-1, R-2 fixed; R-3 to R-8 applied; R-9 accepted; Reviewer PASS on attempt 2 |
| Open check | `./infra/scripts/validate.sh` BLOCKED: no `IBD-DEV` profile on the archiving machine. The template diff is comment-only (comment-stripped file identical to HEAD). Re-run before deploy. |
| Budget | tasks 4/4; review rounds 8 vs 7 (6 execution + 2 remediation); code deletion −1143 vs ≈ −650 (accepted by the user at T-1) |

## Accepted Warnings Or Follow-Ups

| Item | Owner / next step |
|---|---|
| Run `AWS_PROFILE=IBD-DEV ./infra/scripts/validate.sh` | before the frontend deploy |
| Merge to `staging`, PR `staging` → `main`, frontend deploy, move ATP-103 to Done | user |
| R-9 loading-state test | accepted, no action |
| R-10 frontend Jest flakes under load | separate follow-up |
| A-4 "CSV import" labels (import is `.xlsx` only: UX design, Skill Map row in `CLAUDE.md`/`AGENTS.md`, `backend/.env.example`) | separate follow-up |
| A-5 persona drift (`akili doctor --agents`); Windows path-separator test failure on `staging` | separate follow-ups |

## Historical Notes

- Execute-time amendment: the PRD §5 "widening the public one" sentence was added to T-3's scope (design.md §5 Group A addendum), approved by the user at the T-2 gate.
- Every Reviewer FAIL in this spec (T-2, T-4, remediation) was a false or over-broad claim written while correcting another one. See the Kaizen entry.

## Diagrams

None. The spec has no `diagrams/` folder and made no baseline diagram slot stale.
