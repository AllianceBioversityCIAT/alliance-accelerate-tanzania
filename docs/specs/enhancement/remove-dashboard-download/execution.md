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
- **Running totals vs budget (design.md §11):** tasks 1 of 4 · code LOC +52 / −1143 (budget ≈ +40 / −650: the deletion side is larger because the two deleted suites alone are 808 lines; additions are in line) · review rounds 1 of 7. **Budget tripwire fired (LOC, deletion side: −1143 vs ≈ −650).** The cause is mis-sizing: every deleted line is in one of the four files the spec ordered deleted, and no file outside the planned scope changed. Escalated to the user at the T-1 gate. Not auto-approved.
- **Final verification:** green (VERIFIED re-run above).
