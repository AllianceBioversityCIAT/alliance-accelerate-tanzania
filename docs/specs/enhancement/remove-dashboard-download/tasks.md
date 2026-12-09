# Tasks — Remove the public dashboard download (PABRA comment 2a)

- Spec path: docs/specs/enhancement/remove-dashboard-download/
- Status: Approved (2026-12-09)
- Traces: requirements.md FR-1..FR-3, NFR-1..NFR-3 · design.md (judgment APPROVED, `judgment.md`)
- Budget (design.md §11): 4 tasks · ≈ −650/+40 code and test lines + ≈ 30 doc sites · 7 review rounds. The Leader escalates if it is exceeded.
- Branch: `enhancement/remove-dashboard-download` (from `staging`). Commits use the user's gitmoji + semantic form with the AKILI tag at the end: `<emoji> <type>(<scope>): <Subject>. [SPEC:enhancement/remove-dashboard-download]`. Author email `gbcristian35@gmail.com` (repo-local config).
- Every task starts with the Concurrency protocol check: `git log --oneline --all -20 -- <the task's Files>`. Report any unmerged branch touching them before editing.

## Dependency graph

```
T-1 ──┐
T-2 ──┼── (independent; any order)
T-3 ──┤
T-4 ──┘
```

T-2..T-4 do not depend on T-1: they edit docs and comments only, and each one's grep gate is scoped to its own files. **Recommended order: T-1 first** (it removes the live surface), then T-2 → T-3 → T-4.

## Tasks

- [x] **T-1 Remove the download from the dashboard and delete its code**  (deps: none) · Size: S
  - **Scope:**
    - `DashboardView.tsx`: drop the `DownloadViewButton` import and the toolbar's `{hasResults ? (<div …[&>button]…><DownloadViewButton …/></div>) : null}` slot. Delete `hasResults`. Intro copy → "Filter seed-system actors across Africa and read the breakdowns." Reword the three comments (file header "sticky toolbar (title + export)", toolbar comment "Toolbar: title + export", "the export goes full-width below the title").
    - Delete `components/dashboard/DownloadViewButton.tsx`, `DownloadViewButton.test.tsx`, `lib/dashboard/csv.ts` and `csv.test.ts`.
    - Add the regression `describe` to `DashboardView.test.tsx`. With 3 actors loaded: the `h1` renders; no `button` and no `link` with name `/download|export/i`; no text `/export the view/i`. Add one more case: with `actors: []` (the empty state), there is still no `/download|export/i` button.
    - `Design route:` removal only, no direction work (design.md header). `platform: web`. No new tokens; the remaining toolbar keeps its existing token classes.
  - **Traces:** FR-1 (scenarios 1.1 incl. the BUT "h1 stays", 1.2, 1.3), FR-2 (2.1 incl. AND IT MUST "builds"), NFR-1, NFR-2 · design.md §1, §5 (toolbar), DD-1, DD-2
  - **Files:** `frontend/components/dashboard/DashboardView.tsx`, `DashboardView.test.tsx`; deleted: `frontend/components/dashboard/DownloadViewButton{,.test}.tsx`, `frontend/lib/dashboard/csv{,.test}.ts`
  - **Verify:**
    1. `cd frontend && npx jest components/dashboard --silent`, then `npm test -- --silent`
    2. `cd frontend && npm run lint && npm run build` (build is the compile gate; Jest via SWC does not type-check)
    3. `grep -rnE "DownloadViewButton|buildDashboardCsv|lib/dashboard/csv" frontend --include=*.ts --include=*.tsx --exclude-dir=node_modules --exclude-dir=.next --exclude-dir=out` → 0 hits
  - **Falsifier:**
    - (a) Re-add `<DownloadViewButton …/>` to the toolbar (or restore the button file and import) → the "no download" case goes red.
    - (b) Restore ", and export the view" → the copy case goes red.
    - (c) Render the button unconditionally → the empty-state case goes red (that case is green at baseline, because the button is gated on results today, so (c) is its only falsifier).
    - (d) Leave a stray `import … from '@/lib/dashboard/csv'` anywhere → `npm run build` red.
  - **Red run (observed at specify time, baseline `0c5cfd6`, probe test added and then reverted):** `npx jest components/dashboard/DashboardView.test.tsx -t "no download"` → `Tests: 2 failed, 20 skipped, 22 total`.
    - "renders no download or export control when it has results" → `Received: <button aria-label="Download this view" … >Download this view</button>`
    - "does not promise an export in the intro copy" → `Received: <p class="hidden text-sm text-muted sm:block">Filter seed-system actors across Africa, read the breakdowns, and export the view.</p>`
    - Both reds are on the behavioral `toBeNull` assertion, not on setup.
  - **Disqualifier:**
    - A red caused by setup (a mock error, a missing provider) or a timeout is not the red above.
    - A green new test that has not been seen to fail under falsifier (a) or (c) is not evidence.
    - If the jsdom text query cannot see the intro `<p>` (it is `hidden sm:block`; RTL text queries still see `display:none`-by-class nodes, because jsdom compiles no Tailwind), the copy assertion must use `queryByText` (as it does), never `getByRole`.
  - **Consumers:**
    - Code: `DashboardView.tsx` (only importer of the button), `DownloadViewButton.test.tsx`, `csv.test.ts` (deleted with their subjects).
    - The existing `DashboardView.test.tsx` cases (`h1` present in normal and empty states) must stay green.
    - No e2e suite exists (design.md P-3).
  - **Gap (not covered by any automated gate):** toolbar layout with one child at 375/768/1440 px. jsdom computes no layout. It is checked by a human look at `/dashboard` locally at the pre-merge HITL pause (requirements §6).
  - **Review:** `full`: removes shipped behavior on a public surface, with a security motivation.
  - **Skills:** `vercel-react-best-practices`, `react-doctor` (run after the change)
  - **Done when:**
    - All Verify steps are green, and falsifiers (a)–(d) were run and observed red, then reverted.
    - Grep (3) returns 0.
    - `execution.md` quotes the reds and the layout gap.

- [x] **T-2 Sweep the product and design baselines (Group A)**  (deps: none) · Size: S
  - **Scope:** apply design.md §5 **Group A** exactly, except the addendum row added at execute time (executed under T-3):
    - `docs/prd.md`: the §3 metric, the §5 sentence → dated reversal, US-1, US-7, and AC-6 → "Withdrawn 2026-12-09 (PABRA comment 2a)" with the old text struck through.
    - `docs/ux-ui/design.md`: principle 3; the route-map `/dashboard` entry **with** its "NOT the admin export…" continuation line; the ⚠️ "CSV export is NOT absent" note rewritten as history, keeping its universal-negative lesson; the Discovery Dashboard screen row.
    - Touch nothing in the "left as they are" list.
  - **Traces:** FR-3 (3.1 for these two files, 3.2 entirely) · design.md §5 Group A, DD-4
  - **Files:** `docs/prd.md`, `docs/ux-ui/design.md`
  - **Verify:**
    - `grep -nE "Download view|DownloadViewButton|buildDashboardCsv|lib/dashboard/csv|export the view" docs/prd.md docs/ux-ui/design.md` → only hits inside dated historical notes (each read and listed in `execution.md`).
    - `grep -nE "CSV" docs/prd.md docs/ux-ui/design.md` → every hit is either in the "left as they are" list or inside a dated note.
    - `grep -n "AC-6" docs/prd.md` → shows "Withdrawn 2026-12-09".
  - **Falsifier:** leave the PRD §5 "This does not remove the `/dashboard` "Download view" button" sentence untouched → the first grep shows a live, non-dated hit. Leave US-1's "and CSV" → the second grep shows a hit outside the left list.
  - **Red run (observed at specify time, `0c5cfd6`):** `grep -cE "Download view|DownloadViewButton|buildDashboardCsv|lib/dashboard/csv|export the view" docs/prd.md docs/ux-ui/design.md` → `docs/prd.md:2`, `docs/ux-ui/design.md:4`, all live claims.
  - **Disqualifier:** a grep that returns 0 because a phrase was **paraphrased** rather than corrected ("download of the view") is not a pass. The Reviewer reads every edited sentence against "no public download exists" (KZ-004: sweep the concept, not the string).
  - **Consumers:** no test pins these documents (`grep -rn "Download view\|AC-6" frontend backend --include=*.ts --include=*.tsx` → none in tests).
  - **Review:** `full`: constitutional baseline (root `CLAUDE.md`, *Reviewer dispatch is decided by blast radius*).
  - **Skills:** `product-manager-toolkit`, `cognitive-doc-design`
  - **Done when:** both greps match the expectation; AC-6 is withdrawn, not deleted; the Reviewer PASSes.

- [x] **T-3 Sweep the technical baseline (Group B)**  (deps: none) · Size: S
  - **Scope:** apply design.md §5 **Group B** to `docs/trd/trd.md`:
    - the `ExportModule` row sentence; the `GET /api/v1/actors` row "map/dashboard/CSV inherit" → "map/dashboard inherit"; the §4 removed-rows note "and stays…" → dated removal; the "CSV export:" bullet; the disclosure-set bullet "map/dashboard/CSV"; the "No list, map, dashboard or CSV path" sentence.
    - **ADR-013:** row text unchanged, and the dated note from design.md §5 is appended (DD-4).
    - **PRD §5 follow-up (added 2026-12-09, user decision at the T-2 gate):** the Group A addendum row in design.md §5. In `docs/prd.md`, reword only "…by widening the public one" so that it no longer names the removed public download as current.
  - **Traces:** FR-3 (3.1 for this file, and the "ADR rows not rewritten" clause) · design.md §5 Group B, DD-4, P-6 · design.md §5 Group A addendum row (PRD §5 follow-up)
  - **Files:** `docs/trd/trd.md`; `docs/prd.md` (the PRD §5 follow-up only)
  - **Verify:**
    - `grep -nE "CSV|Download view|export the view" docs/trd/trd.md` → was 10 hits at `0c5cfd6`. Afterwards each remaining hit is one of:
      - the source-data "CSV header" column (2 lines);
      - the "Workbook import … never CSV" bullet;
      - the cancelled admin export `GET /api/v1/export` note;
      - a dated 2026-12-09 statement that the dashboard CSV was removed;
      - ADR-013's two untouched mentions plus its appended note.
    - `grep -n "widening the public one" docs/prd.md` → 0 hits (PRD §5 follow-up; added at validation, R-5).
    - `git diff staging -- docs/trd/trd.md` shows the ADR-013 row changed **only** by an appended note: the original row text is a prefix of the new row.
  - **Falsifier:** edit "CSV" out of the ADR-013 text → the prefix check fails. Skip the removed-rows note → its "and stays" hit survives the grep.
  - **Red run (observed at specify time, `0c5cfd6`):** `grep -cE "CSV|Download view|export the view" docs/trd/trd.md` → `10`, with live "stays" at the §4 removed-rows note.
  - **Disqualifier:** same as T-2 (paraphrase instead of correction). A count that matches while a hit's meaning is still "the CSV exists" is a FAIL.
  - **Consumers:** none in tests (same grep as T-2).
  - **Review:** `full`: constitutional baseline.
  - **Skills:** `software-architect`, `cognitive-doc-design`
  - **Done when:** every remaining hit is classified in `execution.md`; the ADR prefix check holds; the Reviewer PASSes.

- [x] **T-4 Sweep guides, persona and code comments (Group C)**  (deps: none) · Size: S
  - **Scope:** apply design.md §5 **Group C**:
    - `README.md` feature bullet → "**Import** — …" and the PII bullet "/CSV".
    - Root `CLAUDE.md` PII constraint ", the CSV export". Confirm at edit time that `AGENTS.md` still lacks the clause (P-8); if a mirror has gained it, edit the mirror too (lockstep).
    - `backend/CLAUDE.md` "map/dashboard/CSV".
    - `.agents/leader.md` ", CSV export".
    - The comment sites in `frontend/lib/api/actors.ts` (2), `RegistrationDetailPanel.tsx` (1), `ProfileContact.tsx` (2), `pii-consent.policy.ts` (3), `pii-consent.policy.spec.ts` (1) and `role-aware.serializer.ts` (2).
    - `security-headers.config.ts`: the comment, reworded around the general reason, with the **header value unchanged** (DD-3). Its spec `it()` title is reworded the same way.
    - `Backend route:` none, project conventions (comments and one test title; no behavior).
  - **Traces:** FR-3 (3.1 for these files), NFR-3 · design.md §5 Group C, DD-3, P-8
  - **Files:** `README.md`, `CLAUDE.md`, `backend/CLAUDE.md`, `.agents/leader.md`, `frontend/lib/api/actors.ts`, `frontend/components/admin/RegistrationDetailPanel.tsx`, `frontend/components/profile/ProfileContact.tsx`, `backend/src/common/{pii-consent.policy.ts,pii-consent.policy.spec.ts,role-aware.serializer.ts,security-headers.config.ts,security-headers.config.spec.ts}`
  - **Verify:**
    1. `grep -nE "CSV" README.md CLAUDE.md AGENTS.md backend/CLAUDE.md backend/AGENTS.md .agents/leader.md` → only the import / source-dataset hits from the "left as they are" list.
    2. `grep -rnE "CSV" backend/src frontend/lib frontend/components frontend/app --include=*.ts --include=*.tsx` (case-sensitive) → **0 hits** once T-1 has also landed. If T-1 has not, only `DownloadViewButton.tsx` and `lib/dashboard/csv*.ts` remain, and those belong to T-1. The import-related mentions are lowercase `.csv` and do not match this pattern.
    3. `git diff staging -- backend/src | grep -E "^[+-][^+-]" | grep -vE "^\s*[+-]\s*(//|\*|/\*\*|\*/)" | grep -v "it('"` → empty (comment and `it` title lines only, NFR-3).
    4. `cd backend && npm test -- --silent` and `cd frontend && npm test -- --silent` stay green.
  - **Falsifier:**
    - Change `'nosniff'` → Verify 3 shows a non-comment line, and `security-headers.config.spec.ts` goes red.
    - Skip `.agents/leader.md` → Verify 1 shows its "CSV export" hit.
  - **Red run (observed at specify time, `0c5cfd6`):**
    - Verify 1 pattern → `README.md` 3, `CLAUDE.md` 2, `backend/CLAUDE.md` 1, `.agents/leader.md` 1, `AGENTS.md` 1 (import).
    - Verify 2 pattern → 13 lines in 8 Group C files (`pii-consent.policy.ts` 3, `role-aware.serializer.ts` 2, `actors.ts` 2, `ProfileContact.tsx` 2, and 1 each in `pii-consent.policy.spec.ts`, `security-headers.config.ts`, its spec, and `RegistrationDetailPanel.tsx`), plus T-1's `DownloadViewButton.tsx` 3 and `csv*.ts` 18.
  - **Disqualifier:** a backend suite green because `node_modules` is missing (`npm test` failing to start is not a pass). Run `npm ci` in `backend/` first if needed; the npm cache is already on D:.
  - **Consumers:** `security-headers.config.spec.ts` asserts the header set (its title changes, its assertion does not). No test pins the other comments.
  - **Review:** `full`: touches root `CLAUDE.md` and an agent persona (blast radius).
  - **Skills:** `cognitive-doc-design`
  - **Done when:** Verify 1–4 hold; the Reviewer PASSes.

## Coverage closure (KZ-001)

| Clause | Owner |
|---|---|
| FR-1 1.1 (no download control with results) | T-1 |
| FR-1 1.1 BUT (h1 stays) | T-1 |
| FR-1 1.2 (no "export the view") | T-1 |
| FR-1 1.3 (empty, loading, error: none) | T-1 (empty-state case). Loading and error are covered structurally: the error branch returns before the toolbar, and loading shows no actors. Once the button is deleted, no code path can render it, which grep (3) proves. |
| FR-2 2.1 (symbols gone) + AND IT MUST (builds) | T-1 |
| FR-3 3.1 (live docs sweep) + BUT (archive frozen) | T-2 (Group A), T-3 (Group B and the Group A addendum row), T-4 (Group C). Each grep is scoped to non-archived files. |
| FR-3 3.2 (AC-6 withdrawn; metric, US-1, US-7) | T-2 |
| FR-3 "ADR rows not rewritten" | T-3 |
| NFR-1 (no collateral change) | T-1 |
| NFR-2 (frontend gates) | T-1, re-run in T-4 |
| NFR-3 (backend comments and test title only) | T-4 |
| Layout defect class (no automated gate) | HITL human look before merge (T-1 Gap) |
