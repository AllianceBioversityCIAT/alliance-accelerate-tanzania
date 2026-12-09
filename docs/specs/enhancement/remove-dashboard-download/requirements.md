# Requirements — Remove the public dashboard download (PABRA comment 2a)

- Spec path: docs/specs/enhancement/remove-dashboard-download/
- Status: Approved (2026-12-09)
- Author / Date: Cristian Gamboa (with Claude) / 2026-12-09
- Related: docs/prd.md §3 (metric "Bound bulk contact exposure"), §5 Out of Scope, US-1, US-7, AC-6 · docs/ux-ui/design.md (route map `/dashboard`, the "CSV export is NOT absent" note, the Discovery Dashboard screen row) · docs/trd/trd.md §4 (the "CSV export:" bullet)

| Document Control | Value |
|---|---|
| Type | Change (see proposal §1 for why the "bugfix" request was reclassified) |
| Deliverable | software |
| AI Agent | no |
| Depth | Lite: one frontend removal plus a documentation sweep. No backend, data or infra change. |
| Approval Mode | gated (inherited from proposal) |
| Branch | `enhancement/remove-dashboard-download`, from `staging` → merge to `staging` → PR `staging` → `main` (user's flow, 2026-12-09) |
| Scope decision | User, 2026-12-09: *"limitémonos a lo que diga el documento"*. Only the download is removed. The public list API is untouched (proposal R-1). |

## 1. Summary

PABRA asked to disable the download that gives any visitor a file of every actor's profile (comment 2a). That download is the public `/dashboard` **"Download this view"** button, which builds a CSV in the browser. No backend route is involved (proposal P-2, P-6). This spec removes the button and the code behind it, and withdraws every baseline-document promise that the button stays. It reverses PRD §5's "This does not remove the `/dashboard` "Download view" button" and withdraws AC-6.

## 2. Glossary

| Term | Meaning |
|---|---|
| Download control | Any rendered button or link on a public page that, when used, saves a file of actor records to the visitor's device. |
| Dashboard CSV | The file built by `buildDashboardCsv` (`frontend/lib/dashboard/csv.ts`) and saved by `DownloadViewButton`: a KPI summary plus one row per actor in the current filter. |
| List set | The fields `GET /api/v1/actors` returns. It is unchanged by this spec. |

## 3. System Context & Scope (pre-change baseline, 2026-12-09)

*(Relabelled 2026-12-09 at validation, R-7: this section describes the code before this spec. The button and the "export the view" copy are gone.)*

- `/dashboard` renders `DownloadViewButton` in its toolbar whenever the view has results (`frontend/components/dashboard/DashboardView.tsx`, the `{hasResults ? (` branch).
- The intro line reads "Filter seed-system actors across Africa, read the breakdowns, and export the view." (`DashboardView.tsx`). Production shows the same copy: the user's screenshot of `https://pabra-registry.alliance.cgiar.org/dashboard/` (2026-12-09) has the button hidden only because *Matching actors = 0*.
- Neither the directory (`/directory`) nor the map (`/map`) renders a download control. Evidence: a whole-tree grep for `DownloadViewButton|buildDashboardCsv|createObjectURL|Blob\(` over `frontend/app`, `frontend/components` and `frontend/lib` finds only the dashboard-download files. The wider `csv|…` pattern also hits `lib/api/actors.ts`, `RegistrationDetailPanel.tsx` and `ProfileContact.tsx` (comments only) and two import tests using an `actors.csv` filename (design.md P-2, P-9).
- The backend has no export route (`docs/trd/trd.md` §2, the `ExportModule` row: "Does not exist").

## 4. Functional Requirements

### FR-1: The dashboard offers no download of actor records
- **Description:** `/dashboard` MUST NOT render a download control, with any filter and in any state.
- **Rationale / Source:** PABRA comment 2a; reverses PRD §5's "This does not remove the `/dashboard` "Download view" button"; withdraws AC-6.
- **Acceptance criteria:**
  - **Scenario 1.1 (with results):** GIVEN the dashboard has loaded one or more actors WHEN it renders THEN no element has the accessible name "Download this view", and no button or link whose name contains "download" or "export" is present. BUT it must NOT remove any other toolbar content: the `h1` "Seed Discovery Dashboard" still renders.
  - **Scenario 1.2 (copy):** GIVEN the dashboard renders WHEN a visitor reads the intro line THEN it does not promise an export: the phrase "export the view" is absent.
  - **Scenario 1.3 (empty, loading, error):** GIVEN no matching actors, or a loading or error state, WHEN the dashboard renders THEN no download control is present. This already holds today and must keep holding.
- **PII/RBAC impact:** Removes a `Public` bulk-file path. No role gains or loses access to any field on screen.

### FR-2: No client code can produce a file of actor records
- **Description:** The frontend MUST NOT ship a module that serializes a list of actors into a downloadable file. `DownloadViewButton` and `buildDashboardCsv` are deleted, not hidden.
- **Rationale / Source:** Proposal §10, Option B rejected. Dead code that serializes every actor is a one-line re-enable.
- **Acceptance criteria:**
  - **Scenario 2.1:** GIVEN the built frontend WHEN the repository (archived specs and kaizen records excepted) is searched for `DownloadViewButton` and `buildDashboardCsv` THEN no source, test or live-document hit remains. AND IT MUST still build (`next build` green): no dangling import.
    *(Note 2026-12-09, validation R-4: the exception list matches FR-3 3.1 and design.md §5. Besides archived specs and kaizen records, `docs/specs/quick/quick-log.md`, this spec's own folder and dated history notes in live documents may still name the symbols.)*
- **PII/RBAC impact:** none beyond FR-1.

### FR-3: The baseline documents state the new truth
- **Description:** Every live document and code comment that names a public CSV or dashboard download as existing MUST stop doing so. That covers the baselines `docs/prd.md`, `docs/ux-ui/design.md` and `docs/trd/trd.md`; the guides `README.md`, root `CLAUDE.md` and `backend/CLAUDE.md` (and their `AGENTS.md` mirrors, if they carry the clause); the persona `.agents/leader.md`; and source comments and test titles. The PRD MUST record the reversal with its date and source (PABRA comment 2a). Accepted ADR rows are not rewritten: a dated note is appended. *(Widened after design judgment round 1, JD-2/JD-5: the proposal had scoped the guides, and the first draft of this FR dropped them.)*
- **Acceptance criteria:**
  - **Scenario 3.1:** GIVEN the change is applied WHEN the documents named in the Description (and, as a net, every `*.md` outside `docs/specs/` and `node_modules`) are searched for `Download view`, `DownloadViewButton`, `buildDashboardCsv`, `lib/dashboard/csv`, and for `CSV` used as a public surface THEN every remaining hit is either historical and marked as such (a dated correction note), or about **import** (the `.xlsx` workbook import, or the source dataset's original "CSV header" column). BUT it must NOT rewrite archived specs (`docs/specs/archive/**`) or kaizen records: those are frozen.
  - **Scenario 3.2:** AC-6 is marked withdrawn, with date and reason, not silently deleted. The §3 metric, US-1 and US-7 no longer list "CSV" or "export" among live surfaces.
- **PII/RBAC impact:** none (documentation). Every edit site is enumerated in design.md §5 Groups A–C. These files train every future agent: a Reviewer is mandatory (root `CLAUDE.md`, *Reviewer dispatch is decided by blast radius*).

## 5. Non-Functional Requirements

| ID | Requirement | Measure |
|---|---|---|
| NFR-1 | Nothing else on the dashboard changes | Every existing `DashboardView`, `KpiBand`, `DashboardFilters`, `DashboardMapPanel`, `ShortlistTable`, `ActiveFilterChips` test stays green. Only the two deleted suites (`DownloadViewButton.test.tsx`, `csv.test.ts`) leave the run. |
| NFR-2 | Frontend gates stay green | `cd frontend && npm test -- --silent`, `npm run lint`, `npm run build` all exit 0 |
| NFR-3 | No backend runtime change | `git diff staging --stat -- backend/` shows only comment edits and one reworded `it()` title in `security-headers.config.spec.ts` (FR-3). `cd backend && npm test -- --silent` stays green. *(Note 2026-12-09, validation R-6: the runtime check is scoped to `backend/src`, since `backend/CLAUDE.md` is a doc edit under FR-3. "Green" means no new failures vs the `staging` baseline, where `consent-evidence-immutability.spec.ts` already fails on Windows.)* |

## 6. Defect classes and their gates

| Defect class this spec can produce | Gate that catches it |
|---|---|
| Button (or another download control) still rendered | New regression test in `DashboardView.test.tsx` (FR-1): red on current code, green after |
| Dangling import or type reference after deletion | `cd frontend && npm run build` (stricter than Jest) |
| Stale live claim in a baseline document or comment | Grep sweep (FR-3 patterns) + mandatory Reviewer. **No automated check evaluates the truth of prose**; the Reviewer is the substitute. |
| Toolbar layout looks broken with the right slot empty | **No automated check** (jsdom measures no layout). Substitute: a human look at `/dashboard` locally at the HITL pause before merge. Low risk: the flex container simply has one child. |

## 7. Data & Schema Impact
None. No field, no migration, no change to the list set.

## 8. Out of Scope
- The public list API `GET /api/v1/actors` (page size, rate limit, auth): proposal R-1, out by user decision.
- Comments 1a–1c, 2b, 2c, 3a, 4a: separate specs.
- Any admin export: still cancelled (ATP-53).
- Archived specs and kaizen records: frozen.

## 9. Open Questions
None blocking.

## 10. Requirement ID Index

| ID | Title | Scenarios / clauses |
|---|---|---|
| FR-1 | No download on the dashboard | 1.1 (+ BUT: h1 stays), 1.2, 1.3 |
| FR-2 | No serializer shipped | 2.1 (+ AND IT MUST: builds) |
| FR-3 | Docs state the new truth | 3.1 (+ BUT: archive frozen), 3.2 |
| NFR-1..3 | No collateral change; gates green | — |
