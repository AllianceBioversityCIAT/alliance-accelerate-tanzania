# Proposal — Remove the public dashboard download (PABRA comment 2a)

> **Answer first:** the "Excel file" PABRA saw is the public `/dashboard` **"Download this view"** button. In one click it gives any anonymous visitor a CSV of every listed actor. Remove the button and its CSV module, and update the three baseline documents that promise it stays. This is the smallest safe change. One open question remains for PABRA: the same rows can still be fetched in bulk through the public API that the map uses (see Risks R-1).

## 1. Document Control

| Field | Value |
|---|---|
| Spec Path | `enhancement/remove-dashboard-download` |
| Slug | `remove-dashboard-download` — derived from the free-text argument (PABRA comment 2a) |
| Type | **Change**. The brief said "bugfix", but the code does what the PRD specifies: PRD §5 keeps the button on purpose ("This does not remove the `/dashboard` "Download view" button … and stays"). The client is reversing a product decision. Nothing in the code is defective. |
| Deliverable | software |
| Stack (detected) | `not evaluated — stack-detection.md absent`. Manifests present: `frontend/package.json` (Next.js), `backend/package.json` (NestJS), `infra/10-data-auth/functions/custom-email-sender/package.json` |
| Approval Mode | gated |
| Requirement source | PABRA Registry comments (pasted by the user, 2026-12-09), item **2a**. No Jira ticket supplied. |
| Depends on | none |
| Parallel-safe | **no** with the upcoming 1a/1b/1c/2b/4a specs. They touch the same `PublicActor` list set and the dashboard. This spec should land first. |
| Branch context | Proposed on `staging` (the default branch is `main`). `git diff staging main` over `frontend/components/dashboard/` and `frontend/lib/dashboard/` is empty, so the evidence holds on both branches. |
| Constraint | Work on the D: drive only (the C: drive has no free space). |

## 2. Intent

PABRA asked: *"Users can currently download the full back-end Excel file with every actor's profile. Please disable this."* PABRA has also withdrawn its uploaded data until this is fixed, so the change **blocks the data being re-uploaded**.

## 3. Problem / Current Behavior

| # | Claim | Source |
|---|---|---|
| P-1 | `/dashboard` is a public route and renders the download button whenever the filtered view has results. | `frontend/components/dashboard/DashboardView.tsx`: `{hasResults ? (… <DownloadViewButton actors={actors} kpis={agg.kpis} />` |
| P-2 | The button builds a CSV in the browser and downloads it as `pabra-seed-registry-actors-<date>.csv`. Excel opens it directly. | `frontend/components/dashboard/DownloadViewButton.tsx` (`handleDownload`) |
| P-3 | The CSV holds one row per actor in the current filter, **every page** (the dashboard pages through the API up to `MAX_PAGE_SIZE = 500` per request). Columns: `traderName, country, region, district, traderType, additionalTraderTypes, capacityTons, crops, sex, otherCrops`, plus a KPI summary block. | `frontend/lib/dashboard/csv.ts` (`PUBLIC_COLUMNS`); `backend/src/actors/dto/list-query.dto.ts` (`MAX_PAGE_SIZE`) |
| P-4 | The contact block (phone, email, contact person, position, market location) is **not** in the CSV, and neither is GPS. PABRA's phrase "full back-end Excel file" overstates the content, but with an empty filter it is still **a bulk dump of every published actor**. | `csv.ts` module header and the `PUBLIC_COLUMNS` allowlist |
| P-5 | The PRD, UX and TRD documents all describe the button as an intended, retained surface. | `docs/prd.md` §5 Out of Scope (the "This does not remove the `/dashboard` "Download view" button" sentence), US-1, US-7, AC-6; `docs/ux-ui/design.md` (the Discovery Dashboard row with "**Download view** button" and the "CSV export is NOT absent" note); `docs/trd/trd.md` (the "CSV export:" bullet) |
| P-6 | There is no other spreadsheet download for actor data. The only published `.xlsx` is the empty import template (sheets `Instructions`, `Data` with the header row only, `Lists`; the only email in it is `name@example.org`). There is no backend export route. | Inspection of `frontend/public/templates/actor-import-template.xlsx`; `docs/trd/trd.md` §4 (`ExportModule` "Does not exist") |

## 4. Proposed Outcome

No anonymous visitor (or signed-in user) can download a file of actor records from any page of the registry. The dashboard still shows its KPIs, charts, map and filtered list on screen.

## 5. Scope

- Remove `DownloadViewButton` from `DashboardView`, along with the toolbar slot and the intro copy "…and export the view."
- Delete `frontend/components/dashboard/DownloadViewButton.tsx`, `frontend/lib/dashboard/csv.ts` and their tests. Dead code that knows how to serialize every actor is a re-enable waiting to happen.
- Add a regression test: the dashboard renders **no** download control when it has results.
- Constitutional sweep (KZ-004: grep the superseded promise across **every** document, not only the cited site): `docs/prd.md` (§5, US-1, US-7, AC-6, §3 metric "Bound bulk contact exposure"), `docs/ux-ui/design.md`, `docs/trd/trd.md`, root `CLAUDE.md` / `AGENTS.md` ("the CSV export" in the PII constraint), `frontend/CLAUDE.md` / `AGENTS.md` if they mention it, and any comment in `backend/src/common/pii-consent.policy.ts` / `role-aware.serializer.ts` / `security-headers.config.ts` that names the CSV as a live surface.

## 6. Non-Goals

- **Hiding GPS** (comment 2b) and **separate company/contact emails** (2c): separate specs.
- **Throttling or authenticating the public list API** (`GET /api/v1/actors`). See R-1: that is a decision for PABRA, not part of this change.
- Building an admin-only export. It stays cancelled (ATP-53). Reviving it is new scope with its own PII decision (PRD §5).
- Changes to the import template or the import flow.

## 7. Affected Users, Systems, And Specs

| Affected | How |
|---|---|
| Public visitors | Lose the download button. Everything else on the dashboard is unchanged. |
| PABRA data owners | Can re-upload their data after deploy. |
| `frontend/components/dashboard/*`, `frontend/lib/dashboard/csv*` | Removed or edited |
| Baseline docs (PRD, UX, TRD, CLAUDE/AGENTS) | Updated. A Reviewer is mandatory (constitutional blast radius). |
| Archived spec `dashboard/discovery-dashboard` (T-12) and `actors/public-profile-disclosure` (T-16) | Frozen. They are superseded by this spec and are not edited. |

## 8. Visual Reference

- Source: None
- Notes: removal only. The toolbar keeps its title; the right-hand slot becomes empty. No new UI.

## 9. Requirement Delta Preview

### REMOVED Requirements
- PRD **AC-6** (the public dashboard CSV carries the list set but not the contact block) is withdrawn: there is no public CSV.
- The PRD §5 sentence "This does not remove the `/dashboard` "Download view" button … stays" is reversed.
- UX: the Discovery Dashboard's "**Download view** button".

### ADDED Requirements
- **No bulk file of actor records is downloadable from any public page.** Measure: no rendered download control on `/dashboard`, `/directory` or `/map`, and no client code that serializes a list of actors to a file.

### MODIFIED Requirements
- US-1 and the §3 metric "Bound bulk contact exposure": remove "CSV" and "export" from the list of surfaces.

## 10. Approach Options

| Option | What | Pros | Cons |
|---|---|---|---|
| **A. Remove button + CSV module + doc sweep** | As in Scope | Smallest change; exactly what PABRA asked; no backend or infra change | Does not stop programmatic bulk reads of the public API (R-1) |
| B. Hide the button behind a feature flag | Keep the code, switch it off | Easy to bring back | Dead PII-adjacent code stays; a flag in a static export is a build-time constant anyway, so it buys nothing |
| C. A + restrict the public list API (lower `MAX_PAGE_SIZE`, rate-limit) | Also slows scraping | Addresses R-1 | Breaks the map's measured load budget (ATP-68: the 500-row pages were chosen for map speed); scraping is slowed, not prevented; the scope widens without a client decision |

## 11. Recommended Approach

**Option A.** It closes exactly the surface PABRA saw, touches only the frontend and the docs, and unblocks the data re-upload. R-1 goes back to PABRA as a question, because the honest answer depends on what they are protecting against.

## 12. Risks, Dependencies, And Open Questions

| ID | Item |
|---|---|
| **R-1 (out of scope — user decision 2026-12-09: "limitémonos a lo que diga el documento"; recorded, not acted on)** | The same columns remain readable in bulk through `GET /api/v1/actors?pageSize=500`, which the directory, map and dashboard need. Removing the button removes the *one-click file*, not the *data's public availability*. **Ask PABRA:** is the concern the convenient download, or that the field set itself is public? If the latter, the answer is to remove fields from the list set (as 2b does for GPS), not to remove a button. |
| R-2 | Clients already deployed: the change only takes effect after the frontend deploy (`AWS_PROFILE=IBD-DEV ./infra/scripts/deploy-frontend.sh`), which is governed by `docs/infrastructure.md`. CloudFront caching can briefly serve the old bundle. Invalidation is part of the deploy. |
| R-3 | Ordering: 1a/1b/4a also edit the dashboard (and 4a edits `capacityTons`, a CSV column). Landing this first means those specs never have to keep the CSV in step. |
| R-4 | KZ-004 / KZ-008: the PRD carries several dated correction notes about the export. The sweep must leave no sentence claiming a public CSV exists. A grep for `Download view`, `DownloadViewButton`, `CSV` and `export` is part of done. |

## 13. Success Criteria

1. With any filter, including none, `/dashboard` renders no download button. A regression test asserts this, and it fails if the button is re-added.
2. `DownloadViewButton` and `buildDashboardCsv` no longer exist: a grep returns only archived specs.
3. No baseline document describes a public CSV/Excel download as existing.
4. Frontend `npm test -- --silent`, `npm run lint` and `npm run build` are green.

## 14. Next Step

```text
/akili-specify enhancement/remove-dashboard-download
```
