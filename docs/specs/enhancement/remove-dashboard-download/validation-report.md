# Validation Report — Remove the public dashboard download (PABRA comment 2a)

**Verdict: FAIL — not archive-ready. 2 FAIL findings and 8 WARN findings; every FAIL is small.** The shipped behaviour is correct: no download control renders on `/dashboard`, the serializer code is gone, and the gates are green. The FAILs are (1) one live code comment in `infra/` that still says the platform serves CSV exports, which the sweep missed because every grep was limited to `*.ts`/`*.tsx`, and (2) a wrong review-round total in `execution.md`.

| Document Control | Value |
|---|---|
| Spec path | `docs/specs/enhancement/remove-dashboard-download/` |
| Branch / HEAD | `enhancement/remove-dashboard-download` @ `db07b05` |
| Validated | 2026-12-09 |
| Leader / auditors | Leader: Claude Code `opus` (T1). Three independent read-only validators (wrapper `akili-reviewer`, T3), one per dimension: clause coverage, decision consistency, factual claims vs code. Each was told not to defer to the Leader (root `CLAUDE.md`, *Validation dispatch*). |
| Inputs | `proposal.md`, `requirements.md`, `design.md`, `tasks.md`, `judgment.md`, `execution.md`. No `test-report.md` (`/akili-test` was not run). |
| Deliverable / AI Agent | software / no, so there is no eval gate. |

## 1. Summary

| Area | Result |
|---|---|
| Task completion | PASS: 4/4 `[x]`, each with a PASS entry |
| File existence | PASS |
| Build integrity | PASS. One pre-existing backend failure, not caused by this spec (WARN, see §3) |
| Requirement coverage | WARN: FR-1/FR-2 PASS; FR-3 **FAIL** (R-1); NFR-3 WARN |
| Code quality / 4R | PASS, with advisories |
| Design conformance | WARN: execute-time amendment not swept backward (R-5) |
| Test evidence | WARN: no `test-report.md`; execution evidence re-run by a non-author |
| Constitution impact | PASS: no module created or reshaped |

## 2. Task Completion

| Task | Status | Attempts | Evidence in `execution.md` | Result |
|---|---|---|---|---|
| T-1 Remove the download and its code | `[x]` | 1 | reds, falsifiers (a)–(d), Leader re-run, Reviewer PASS, HITL layout check | PASS |
| T-2 PRD + UX sweep | `[x]` | 2 | FAIL (over-broad negatives) → PASS | PASS |
| T-3 TRD sweep + PRD §5 follow-up | `[x]` | 1 | prefix check, Reviewer PASS | PASS |
| T-4 Guides, persona, comments | `[x]` | 2 | FAIL ("any served files") → PASS; pre-existing backend failure proven on a baseline | PASS |

## 3. File Existence and Build Integrity

**Files:** `DownloadViewButton{,.test}.tsx` and `lib/dashboard/csv{,.test}.ts` are deleted (Glob: absent). `DashboardView.tsx` and its test are modified. The 3 new tests exist with the exact names recorded. Every Group A–C file is edited.

**Gates, run by the Leader on the committed tree `db07b05`:**

| Command | Result |
|---|---|
| `cd frontend && npm test -- --silent` | 137 suites / 2096 passed (sequential re-run). The first run during validation showed 3 failures while other processes were running; it did not reproduce. The same flakes appeared once in T-1 and T-4 (`registrations/page.test.tsx`, `ContactForm.test.tsx`). **WARN: flaky under load, unrelated to this spec.** |
| `cd frontend && npm run lint` | 0 errors |
| `cd frontend && npm run build` | Compiled; static export OK |
| `cd frontend && npx tsc --noEmit` | exit 0 |
| `cd backend && npm run build` | OK |
| `cd backend && npx eslint "{src,test}/**/*.ts" --quiet` | clean |
| `cd backend && npm test -- --silent` | 109/110 suites, 1927/1928 tests. The single failure, `test/consent-evidence-immutability.spec.ts` › "the owners live in exactly the expected files" (Windows `\` vs `/`), reproduces identically with the T-4 backend diff stashed, and the branch has 0 backend commits vs `staging`. **Pre-existing on `staging` (Windows only).** |
| `./infra/scripts/validate.sh`, `run-tests.sh` | Not run: no `infra/` change yet. Required once R-1 edits `infra/30-frontend/template.yaml`. |

Environment boot smoke: done during execution with a disposable mock API (`execution.md`, HITL section). The full stack was not booted (no DB/Docker). This is adequate for a frontend removal.

## 4. Requirement Coverage

Clauses were enumerated independently of `tasks.md`'s closure table (KZ-001).

| Clause | Owner | Evidence | Regression guard | Result |
|---|---|---|---|---|
| FR-1 1.1 no control with results | T-1 | toolbar holds only the title block | `DashboardView.test.tsx` "renders no download or export control when it has results" | PASS |
| 1.1 BUT h1 stays | T-1 | `h1` "Seed Discovery Dashboard" | same test + the existing h1 tests | PASS |
| 1.2 no "export the view" | T-1 | intro "…and read the breakdowns." | "does not promise an export in the intro copy" | PASS |
| 1.3 empty | T-1 | toolbar unconditional | "…in the empty state" | PASS |
| 1.3 error | T-1 | early return before the toolbar | existing "h1 absent on error" test | PASS |
| 1.3 loading | T-1 | no control exists anywhere in the component | no loading-state test; a loading-only control would go uncaught | WARN (R-9) |
| FR-2 2.1 symbols gone | T-1 | 0 hits in `*.ts`/`*.tsx`; no `Blob(`/`createObjectURL` in frontend | grep | PASS (but see R-4 on the exception list) |
| 2.1 AND IT MUST build | T-1 | `npm run build` green (§3) | build | PASS |
| FR-3 Description (live docs **and code comments**) | T-2/3/4 | all listed sites clean | grep + Reviewer | **FAIL (R-1)** |
| 3.1 `*.md` net | T-2/3/4 | no live claim; every hit is import, source-dataset or dated note | grep | PASS |
| 3.1 BUT archive/kaizen frozen | — | untouched | none automated | PASS |
| 3.2 AC-6 withdrawn; metric, US-1, US-7 | T-2 | `prd.md` AC-6 "Withdrawn 2026-12-09 (PABRA comment 2a)", struck | grep | PASS |
| ADR rows not rewritten | T-3 | ADR-013 text is a strict prefix of the new row | prefix check | PASS |
| NFR-1 | T-1 | 139 → 137 suites: only the 2 deleted suites left | full suite | PASS |
| NFR-2 | T-1 (+ §3 re-run) | tests, lint and build green on `db07b05` | gates | PASS |
| NFR-3 | T-4 | backend diff is comments + one `it()` title; `nosniff` unchanged | Verify 3 + `security-headers.config.spec.ts` | WARN (R-6) |

## 5. Linting, Code Quality and 4R (advisory)

Lint is clean in both packages. Advisory only:
- **Readability:** short reflowed comment lines in `pii-consent.policy.ts` and `ProfileContact.tsx`.
- **Reliability:** the frontend suite flakes under load (`registrations/page.test.tsx`, `ContactForm.test.tsx`).
- **Risk:** existing import labels outside this spec's scope say "CSV" although the import accepts `.xlsx` only: `docs/ux-ui/design.md` ("CSV bulk import", "upload CSV", "CSV dropzone"), the Skill Map "CSV import" rows in `CLAUDE.md`/`AGENTS.md`, and `backend/.env.example` ("admin bulk CSV import"). These were deliberately left as they are; they deserve a follow-up.

**Design review:** not applicable. The change is removal-only (design.md header: no direction work), and no `impeccable-bridge` scan was run. The only visual risk, toolbar layout, was checked by the user at desktop, mobile (400 px) and tablet (~880 px) (`execution.md`, HITL).

## 6. Design Conformance

DD-1 to DD-4 hold. Both modules and their tests are deleted. There is no replacement guard; the regression tests and grep take that role. `nosniff` is kept with only its justification reworded. Baseline edits are dated, and ADR-013 has a note appended without its text being rewritten. The public list API is untouched (proposal R-1).

Drift, inconsistencies and false claims are listed under §9 (R-2 to R-8).

Cross-document figures recomputed: 15 files = 7 docs + 8 source; Group C red = 13 lines; T-3 grep 10 → 7; 139 − 2 = 137 suites; 22 → 23 red-run total. All agree, **except the review-round total (R-2)**.

## 7. Test Evidence Summary

There is no `test-report.md`. Evidence comes from `execution.md`:
- author-run reds and falsifiers for every task;
- a non-author Leader re-run (`VERIFIED`) for every task;
- independent Reviewer PASS per task;
- the §3 gate re-run on the final tree.

The 3 FR-1 regression tests were seen red on pre-change code and under falsifiers (a) and (c).

## 8. Agent Guide / Constitution Impact

No module was created, moved or reshaped, so no `## Constitution Impact` block is owed. Root `CLAUDE.md`, `backend/CLAUDE.md` and `.agents/leader.md` were edited in lockstep scope: the `AGENTS.md` mirrors carry no matching clause (P-8, confirmed by reading). A CodeGraph re-index is not applicable (no graph in this checkout).

## 9. Remediation

| # | Sev | Finding | Fix |
|---|---|---|---|
| **R-1** | **FAIL** | `infra/30-frontend/template.yaml` (the `ContentTypeOptions` comment) still reads "nosniff. The platform serves CSV exports, so a sniffed download is the concrete case here, not a theoretical one." That is false now, and per DD-3 it was already wrong. FR-3 covers code comments; the sweep's greps were limited to `*.ts`/`*.tsx`, so YAML was never searched. | Reword the comment only, as DD-3 did for the backend (general hardening for the static responses CloudFront serves; no claim about CSV or concrete cases); `Override: true` unchanged. Run `./infra/scripts/validate.sh` and `./infra/scripts/tests/run-tests.sh`. Re-sweep with `git grep -n "CSV"` over all tracked files (excluding archive/kaizen/quick/this spec). Reviewer mandatory (blast radius). |
| **R-2** | **FAIL** | `execution.md` T-4 totals and Summary say "review rounds 7 of 7", but its own breakdown (1+2+1+2) is **6** (KZ-005: a ledger figure contradicting itself). | Correct both to 6 of 7 (+1 after the R-1 review). |
| R-3 | WARN | `frontend/lib/api/actors.ts` comments say "the 45 existing consumers". T-4 rewrote that sentence; 31–32 files reference `PublicActor` today, and the CSV builder that was one of them is deleted. | Drop the number ("the existing directory, map and dashboard consumers"). |
| R-4 | WARN | FR-2 2.1 excepts only archive and kaizen, but `docs/specs/quick/quick-log.md`, this spec's folder and the dated UX history note still name the symbols. Design §5 exempts `quick/`, so requirements and design disagree. | Dated note on FR-2 2.1 aligning its exception list with FR-3 3.1 and design §5. |
| R-5 | WARN | The execute-time addendum (PRD §5 follow-up moved to T-3) was not swept backward: the coverage table still says "T-2 (Group A), T-3 (Group B)", T-3 Traces and Verify do not mention it, T-2 still says "Group A **exactly**", and the `design.md` header does not record the amendment. | Update those four sites; add a T-3 Verify line (`widening the public one` → 0 hits). |
| R-6 | WARN | NFR-3's measure says `git diff -- backend/` (which includes the `backend/CLAUDE.md` doc edit) and "`npm test` stays green" (1 pre-existing failure). | Dated note: scope `backend/src`; "no new failures vs the staging baseline". |
| R-7 | WARN | `requirements.md` §3 "(current behavior)" now states things that are false (the button renders; the copy says "export the view"). | Relabel "(pre-change baseline, 2026-12-09)". |
| R-8 | WARN | `execution.md` T-2 figures: hit lines "93–95, 99" vs a count of 3 (the symbol hits are 94, 95, 99), and "+14/−22" vs a "101-line diff" (the line count includes context). | Reconcile in place. |
| R-9 | WARN | FR-1 1.3 loading has no test; a control rendered only while loading would go uncaught. | Accept (low risk: no control exists in the component), or add a loading-state case. |
| R-10 | WARN | Frontend suite flakes under load. | Out of scope; follow-up. |
| A-1 | ADV | The proposal §9 ADDED measure ("no control on `/directory` or `/map`") never became a gated requirement (only P-9, run once). | Accept at archive. |
| A-2 | ADV | The doc-line budget (≈ 45) has no defined metric; actual ≈ +51 / −52. | State it in the Summary. |
| A-3 | ADV | The `execution.md` Summary says "(this commit)" instead of `db07b05`; "14 Group C paths" vs 12 files named. | Fill in. |
| A-4 | ADV | Import labels say CSV though import is `.xlsx` only (UX design, Skill Map, `backend/.env.example`). | Separate follow-up. |
| A-5 | ADV | Persona drift (`akili doctor --agents`) and the Windows path-separator failure on `staging`. | Separate follow-ups. |

## 10. Archive Readiness Recommendation

~~**Not ready.** Fix R-1 (one infra comment, with a review and the infra script tests) and R-2 (ledger figure). Then apply or accept R-3 to R-9. After that, re-validate or record the fixes in `execution.md`, and run:~~

**Update 2026-12-09: ready, with one open check.** R-1 and R-2 are fixed, R-3 to R-8 applied, R-9 accepted, and the Reviewer PASSed on attempt 2 (`execution.md` → *Validation Remediation*). Open: `./infra/scripts/validate.sh` is BLOCKED on this machine (no `IBD-DEV` profile). The template change is comment-only, so re-run it when the profile is available. R-10, A-4 and A-5 are follow-ups outside this spec. Next:

```text
/akili-archive enhancement/remove-dashboard-download
```
