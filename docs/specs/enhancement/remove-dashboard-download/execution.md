# Execution — Remove the public dashboard download (PABRA comment 2a)

| Document Control | Value |
|---|---|
| Spec path | `docs/specs/enhancement/remove-dashboard-download/` |
| Branch | `enhancement/remove-dashboard-download` (from `staging`) |
| Approval Mode | gated |
| Leader | Claude Code, `opus` (T1) |
| Implementer / Reviewer wrappers | `.claude/agents/akili-implementer.md` / `akili-reviewer.md` |
| Started | 2026-12-09 |
| Persona drift | `akili doctor --agents` (v2.48.0) at run start: all four `.agents/*.md` personas UNMARKED (project-customized, no version markers); `implementer.md` carries no 60-tool-call checkpoint bound; `nestjs-expert` flagged RETIRED in `AGENTS.md`/`CLAUDE.md` Skill Map. User decision 2026-12-09: proceed as-is, fix the personas in a separate change. Not patched in briefs. |

## Task Execution History

### T-1 Remove the download from the dashboard and delete its code — PASS

- **Date:** 2026-12-09
- **Final status:** PASS (attempt 1 of 3)
- **Implementer attempts:** 1 · effort `medium` · skills `vercel-react-best-practices`, `react-doctor` (task defaults, no deviation)
- **Concurrency check:** `git log --oneline --all -20 -- frontend/components/dashboard frontend/lib/dashboard` → newest commit `7ea6606` is contained in `main` and `staging`; no unmerged branch touches these paths.

#### Attempt 1
- **Files changed:** M `frontend/components/dashboard/DashboardView.tsx`, M `frontend/components/dashboard/DashboardView.test.tsx`; D `frontend/components/dashboard/DownloadViewButton.tsx`, D `frontend/components/dashboard/DownloadViewButton.test.tsx`, D `frontend/lib/dashboard/csv.ts`, D `frontend/lib/dashboard/csv.test.ts` (6 files, +52 / −1143).
- **Pre-change red (new tests written first, run on old code):** `-t "no download"` → `Tests: 2 failed, 20 skipped, 1 passed, 23 total`.
  - "renders no download or export control when it has results" → `Received: <button aria-label="Download this view" …>Download this view</button>`
  - "does not promise an export in the intro copy" → `Received: <p class="hidden text-sm text-muted sm:block">Filter seed-system actors across Africa, read the breakdowns, and export the view.</p>`
  - Both on the `toBeNull` assertion, not setup. The empty-state case is green at baseline (the button was gated on results); falsifier (c) is its red.
- **Falsifiers (author-run, all reverted):**
  - (a) button re-added to toolbar, gated on results → 1 failed: "renders no download or export control when it has results", `Received: <button aria-label="Download this view" …`.
  - (b) ", read the breakdowns, and export the view." restored → 1 failed: "does not promise an export in the intro copy".
  - (c) button rendered unconditionally → 2 failed: the results case and "renders no download or export control in the empty state".
  - (d) stray `import { buildDashboardCsv } from '@/lib/dashboard/csv'` → `npm run build`: `Failed to compile. Type error: Cannot find module '@/lib/dashboard/csv' or its corresponding type declarations.`
- **Implementer verification:** dashboard jest 8 suites / 158 passed; full `npm test` first run 1 failed / 2095 passed — `app/(admin)/admin/registrations/page.test.tsx` › "clears a region that does not belong to the newly chosen country": `Expected substring: "country=KE"  Received string: "?country=TZ&region=Arusha"`; passes alone (16/16) with and without the change → load flake, unrelated. Lint clean (pre-existing `<img>` warnings only). Build: static export OK. FR-2 grep → 0. react-doctor (`npx -y react-doctor@latest . --verbose --diff`) 100/100.
- **Evidence re-run (Leader-inline, non-author): VERIFIED.**
  - `cd frontend && npx jest components/dashboard --silent` → 8 suites, 158 passed.
  - `cd frontend && npm test -- --silent` → 137 suites, 2096 passed (the registrations flake did not recur).
  - `npm run lint` → 0 errors. `npm run build` → static export OK.
  - `grep -rnE "DownloadViewButton|buildDashboardCsv|lib/dashboard/csv" frontend --include=*.ts --include=*.tsx --exclude-dir=node_modules --exclude-dir=.next --exclude-dir=out` → 0.
  - NFR-1: `git ls-tree -r --name-only HEAD frontend | grep -E "\.test\.(ts|tsx)$"` → 139 at HEAD; 137 suites ran after the change → exactly the two deleted suites left the run.
- **Reviewer verdict:** PASS — "The T-1 diff matches its scope exactly… The toolbar matches design.md §5 'Toolbar after the change': one child, existing token classes, no new geometry. No static-export, token, PII or stack gate is touched." The Reviewer marked the boundary: falsifiers (a)–(c) and react-doctor are accepted from author evidence; gates from the Leader re-run.
- **runtime events:** none
- **Not Done / Assumptions (verbatim from Implementer):**
  - "Toolbar layout with a single child at 375/768/1440 has no automated gate. Needs a human check at HITL."
  - "Falsifier backup copy of `DashboardView.tsx` is at `D:\claude-temp\dv.bak` (temp, outside the repo)."
  - "I did not touch `actors.ts`, `ProfileContact.tsx` or `RegistrationDetailPanel.tsx`; those are T-4's."
  - Leader adjudication: no blocker and no owed item. The layout check is the task's own declared Gap (HITL), not owed implementation work. Not a continuation.

- **spawns:** Implementer ~21 calls, 87,290 tokens, ended complete; Reviewer 10 calls, 51,600 tokens, ended complete.
- **ADVISORY (Reviewer, recorded only):**
  1. The layout gap stays open: no test covers the toolbar at 375/768/1440, and `frontend/CLAUDE.md` asks for a rendered capture before deploy. The HITL look must happen and be recorded here.
  2. NFR-1 suite count: resolved above (139 → 137).
  3. The Reviewer's read-only wrapper could not load the stack skills; it audited against the task, design §5, DD-1/DD-2 and `frontend/CLAUDE.md`.
  4. T-4 Verify 2 should now expect 0 hits for the T-1 files.
- **Requirements covered:** FR-1 (1.1 + BUT, 1.2, 1.3: the empty state by test; loading and error structurally, since the error branch returns before the toolbar and the component no longer exists), FR-2 (2.1 + AND IT MUST build), NFR-1, NFR-2.
- **Decisions made:** none beyond the spec. No spec edits.
- **Issues encountered:** a single full-suite flake in an unrelated admin test (see above). It did not recur on the Leader's re-run.
- **Open gap:** toolbar layout at 375/768/1440 → human check at the pre-merge HITL pause (requirements §6).
- **Running totals vs budget (design.md §11):** tasks 1 of 4 · code LOC +52 / −1143 (budget ≈ +40 / −650: the deletion side is larger because the two deleted suites alone are 808 lines; additions are in line) · review rounds 1 of 7. **Budget tripwire fired (LOC, deletion side: −1143 vs ≈ −650).** The cause is mis-sizing: every deleted line is in one of the four files the spec ordered deleted, and no file outside the planned scope changed. Escalated to the user at the T-1 gate. Not auto-approved. **User decision 2026-12-09: "acepto el exceso, sigue con T-2"** — overrun accepted, run continues.
- **Final verification:** green (VERIFIED re-run above).

### T-2 Sweep the product and design baselines (Group A) — PASS (attempt 2 of 3)

- **Date:** 2026-12-09
- **Concurrency check:** `git log --oneline --all -20 -- docs/prd.md docs/ux-ui/design.md` → newest commits `a757cea`, `d4b6bed`, `a9c4e29` all contained in `staging` / `origin/main`; no unmerged branch.
- **Skills:** `product-manager-toolkit`, `cognitive-doc-design` (task defaults).

#### Attempt 1 — FAIL
- **Effort:** medium
- **Files changed:** `docs/prd.md` (§3 metric, §5 Out of Scope reversal, US-1, US-7, AC-6 withdrawn and struck), `docs/ux-ui/design.md` (principle 3, route map `/dashboard` and its continuation line, the ⚠️ note rewritten as history, the Discovery Dashboard screen row).
- **Implementer verification:** Verify grep 1 → 5 hits, all dated notes (prd 62, 72; design 94, 95, 99); `CSV` → 13 hits, each classified left-list or dated note; `AC-6` → line 85 "Withdrawn 2026-12-09"; consumers grep → 0. Falsifiers (restore §5 sentence → live hit prd:62; restore US-1 "and CSV" → hit prd:66) observed, reverted.
- **Evidence re-run (Leader-inline): VERIFIED.** Same 5 grep-1 hits; `AC-6` at 40 (pre-existing 2026-10-05 note) and 85 (Withdrawn).
- **Reviewer verdict: FAIL** (verbatim issues):
  1. **Discovered Issue:** The new PRD §5 sentence "No public or administrative data download of any kind exists." is false. An admin download is shipped: `GET /api/v1/admin/consent-documents/:docId/download-url` (`backend/src/consent-requests/admin-consent-requests.controller.ts:163-166`) returns a presigned link with `ResponseContentDisposition: attachment` (`s3-document-storage.ts:72-80`). The frontend `ConsentEvidencePanel.tsx:229-276` shows a "Download" button for it. That file is a signed consent document carrying actor data. The same baseline says so too: `docs/ux-ui/design.md:142` lists "uploaded consent documents (download…)", and PRD US-10 covers the signed-document flow. Separately, the admin import page offers a template download (`frontend/app/(admin)/admin/actors/import/page.tsx:657`, `download` attribute). **Violated Rule:** KZ-008, a new factual claim in a constitutional baseline must be true. It also goes beyond the spec: design.md §5 Group A, PRD §5 row, asks only for "replace with a dated reversal: removed 2026-12-09, PABRA comment 2a". It also contradicts `docs/ux-ui/design.md` §4 (Consent Evidence Panel row). **Remediation Suggestion:** Remove the sentence, or narrow it to something true, for example "No public download of actor data exists." Keep the dated reversal clause as it is.
  2. **Discovered Issue:** The new US-7 clause "no download of any kind exists either" is false with no qualifier at all. The admin consent-document download and the import-template download both exist (see above). **Violated Rule:** KZ-008. It also goes beyond design.md §5 Group A, US-7 row ("state that it no longer exists either"). "Either" was meant to apply to the button, not to every download. **Remediation Suggestion:** End the sentence at "…was removed 2026-12-09 (PABRA comment 2a)." If a negative is still wanted, scope it to something you can check, such as "no export of actor records exists".
- **Reviewer verified true:** design.md "no CSV export of any kind exists now"; "/dashboard … no download"; screen row "Public audience; no download".
- **ADVISORY (attempt 1, recorded only):** the §3 metric's 2026-10-05 parenthetical still ends "AC-6 no longer carries that clause". It is accurate as history and was not flagged. US-1, principle 3 and the §3 metric drop CSV/export without a dated note, as Group A specifies.
- **spawns:** Implementer 13 calls, 90,285 tokens, ended complete; Reviewer ended fail.

#### Attempt 2 — PASS
- **Effort:** high (bumped one level after the FAIL). Rework brief: fix only the two FAIL lines, and prefer deletion (KZ-008, KZ-actors--consent-intake--intake-required-fields-1).
- **Files changed:** `docs/prd.md` only (attempt 2 delta): the §5 sentence "No public or administrative data download of any kind exists." was deleted, and US-7 now ends at "…was removed 2026-12-09 (PABRA comment 2a)." Combined diff vs HEAD: `docs/prd.md` 10 lines, `docs/ux-ui/design.md` 26 lines (+14 / −22).
- **continuations: 1** (the T-2 falsifier, which the first completion report named Not Done). The same worker was messaged and ran it on scratch copies: restoring the §5 "This does not remove…" sentence gave a live non-dated hit at prd:62; reinserting CSV into US-1 gave a CSV hit at prd:66, outside the left list. The repo files were not touched. Caveat: falsifier 2 reworded the US-1 sentence, since HEAD's exact wording no longer applies.
- **Implementer verification:** `of any kind` → only `docs/ux-ui/design.md:96` ("no CSV export of any kind exists now", verified true by the attempt-1 Reviewer); grep 1 hits prd 62, 72 and design 93–95, 99, all in dated notes; `AC-6` → line 85 Withdrawn.
- **Evidence re-run (Leader-inline): VERIFIED.** `git status` → only prd, design and execution modified; `of any kind` → design.md:96 only; grep-1 count prd 2, design 3.
- **Reviewer verdict: PASS.** "Both attempt-1 issues are fixed. I checked every factual sentence the combined 101-line diff adds against the code and found none that is false. All nine Group A sites match design.md §5. Nothing on the 'left as they are' list was touched, and AC-6 is struck through and dated, not deleted." The Reviewer independently confirmed "no CSV export of any kind exists now": the only downloads left are the admin template link and the consent-document presigned URL.
- **ADVISORY (recorded only):**
  1. prd.md:62's unchanged closing sentence "…it must not be built by widening the public one" now points to a removed surface. It is recoverable from the parenthetical just before it, so it is not false, only stale. Raised to the user at the T-2 gate (it is a consequence of this spec; routing test, `.agents/leader.md`), not dispatched.
  2. The Reviewer could not re-run the falsifiers or load the skills (read-only wrapper).
- **runtime events:** none
- **spawns:** Implementer (attempt 2) 14 calls incl. continuation, 65,717 tokens, ended complete; Reviewer (attempt 2) ended complete.
- **Requirements covered:** FR-3 3.1 (for `docs/prd.md`, `docs/ux-ui/design.md`, + BUT archive frozen), FR-3 3.2 entirely.
- **Decisions made:** no spec edits. In the rework brief the Leader narrowed the Reviewer's remediation to deletion, with no replacement negatives.
- **Running totals vs budget:** tasks 2 of 4 · review rounds 3 of 7 (T-1: 1, T-2: 2; T-2 was budgeted 2) · doc lines this task +14 / −22. No new breach.
- **Final verification:** green.

### T-3 Sweep the technical baseline (Group B) — PASS (attempt 1 of 3)

- **Date:** 2026-12-09
- **Execute-time spec edit (made before T-3 was dispatched):** `design.md` §5 Group A gained an addendum row for PRD §5 ("…by widening the public one"), and `tasks.md` T-3 Scope/Files gained the "PRD §5 follow-up" bullet and `docs/prd.md` (that sentence only). Reason: T-2 Reviewer advisory 1. The user approved it at the T-2 gate on 2026-12-09 ("sigamos como recomiendas"). The meaning of FR-3 is unchanged: it already requires stale claims to be gone. The T-3 Reviewer audited the edit as a named conformance check.
- **Concurrency check:** `git log --oneline --all -20 -- docs/trd/trd.md` → newest commits `e197cc2` and `b1d0270`, both contained in `staging` / `origin/main`.
- **Effort / skills:** medium · `software-architect`, `cognitive-doc-design` (task defaults).
- **Files changed:** `docs/trd/trd.md` (§2 `ExportModule` row; §4 `GET /api/v1/actors` row; §4 removed-rows note; §4 "CSV export:" bullet; §8 disclosure-set bullet; §8 "No list, map or dashboard path"; ADR-013 row with only a dated note appended); `docs/prd.md` (§5: "by widening the public one" → "by reviving the removed public download").
- **Implementer verification:** `grep -nE "CSV|Download view|export the view" docs/trd/trd.md` → 7 hits (was 10). Classification: L59 dated removal; L71 and L73 source-data "CSV header"; L247 cancelled admin export plus dated removal; L260 "Workbook import … never CSV"; L261 dated "No CSV export of any kind exists"; L448 ADR-013 with its two untouched mentions plus the appended note. ADR-013 prefix check (node: the HEAD row without its trailing ` |` is a prefix of the new row) → `prefix: true`. Falsifiers on scratch copies: replacing CSV in ADR-013 gave `prefix: false`; the HEAD copy keeps the "and stays" hit at L247, while the new file has 0.
- **Evidence re-run (Leader-inline): VERIFIED.** Grep count 7; independent node prefix check → `prefix: true`; `git status` shows only trd, prd and the two Leader spec files. `git diff staging --stat -- docs/trd/trd.md` is identical to the HEAD diff: `git log staging..HEAD -- docs/trd/trd.md` → 0 commits. This settles Reviewer advisory 1.
- **Reviewer verdict: PASS.** "The T-3 diff applies all six Group B edits to `docs/trd/trd.md` as specified and appends the ADR-013 note word for word without changing the row's existing text. It also makes the one-sentence PRD §5 change the 2026-12-09 Group A addendum asked for. Each factual sentence it adds checks out against the code." The Reviewer independently confirmed that "No CSV export of any kind exists" is true and scoped to CSV.
- **ADVISORY (recorded only):**
  1. Staging vs HEAD diff: resolved above.
  2. Until T-4 lands, the TRD contradicts code comments that still describe the CSV as present (`security-headers.config.ts` and its spec title, `pii-consent.policy.ts`, `role-aware.serializer.ts`, `frontend/lib/api/actors.ts`). T-4 owns them. Do not merge or archive before T-4 closes.
- **Not Done / Assumptions (Implementer, verbatim):** "python was not installed, so I applied the edits with a node script (`D:\claude-temp\t3.js`) that asserts exactly one match per site. Line endings were preserved." · "I worded the L59 and L261 replacements myself, following the PRD and ux-design dated-removal style. Please check them in review." · "trd.md retains the "US-1/AC-6" cite inside dated removal statements. I judged it acceptable as history; the Reviewer may differ." Leader adjudication: assumptions only, no owed item. The Reviewer accepted both points.
- **runtime events:** none
- **spawns:** Implementer 9 calls, 79,276 tokens, ended complete; Reviewer 7 calls, 50,338 tokens, ended complete.
- **Requirements covered:** FR-3 3.1 (for `docs/trd/trd.md`), FR-3 "Accepted ADR rows are not rewritten: a dated note is appended"; the PRD §5 follow-up (Group A addendum).
- **Running totals vs budget:** tasks 3 of 4 · review rounds 4 of 7 · doc lines this task: trd +7/−7, prd +1/−1. No breach.
- **Final verification:** green.
