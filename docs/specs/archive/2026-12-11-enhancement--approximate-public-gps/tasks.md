# Tasks — Show only an approximate location in public (PABRA comment 2b)

- Spec path: docs/specs/enhancement/approximate-public-gps/
- Status: Approved (2026-12-10)
- Inputs: requirements.md (FR-1…FR-6, NFR-1…NFR-5), design.md (approved after Judgment Day, `judgment.md`: APPROVED)
- Branch: `enhancement/approximate-public-gps` (from `staging`). Commits: gitmoji + semantic + `[SPEC:enhancement/approximate-public-gps]`.
- Budget (design §11): 6 tasks · ≈ 400 LOC · ≈ 9 review rounds. Exceeding any is a tripwire: stop and escalate.

## Dependency Graph

```
T-1 → T-2
T-1 → T-4      (T-4 parity test reads the backend constant T-1 creates)
T-3            (independent)
T-1, T-2, T-3, T-4 → T-5 → T-6
```

T-1 and T-3 are independent and touch disjoint packages (parallel-safe). T-5/T-6 describe what shipped, so they run last.

## Tasks

- [x] T-1 Coarsen `publicGps` to the cell centre, with its unit table  (deps: none)
      Scope: In `backend/src/common/pii-consent.policy.ts`: export `PUBLIC_GPS_CELL_DEGREES = 0.1`; `publicGps` keeps its consent gate and null handling and returns the cell centre computed with the DD-2 integer method (10⁻⁷ units, floor division, centre = index × cellUnits + cellUnits ÷ 2, then ÷ 10⁷). Update the module's doc comments that say "exact GPS" for public output (P-7). Update the unit tests that pin exact public values: `pii-consent.policy.spec.ts` (`describe('publicGps')`), `role-aware.serializer.spec.ts` (`{ lat: -8.9094, long: 33.4607 }` → `{ lat: -8.95, long: 33.45 }`; titles "exact gps" reworded), `actors.service.spec.ts` (`{ lat: -3.3869, long: 36.683 }` → `{ lat: -3.35, long: 36.65 }`). `actors.controller.spec.ts` mocks the service: no change.
      Backend route: `nestjs-expert` (policy module + serializer specs) · test-first (`tdd`).
      Traces: FR-1 (1.1, 1.4, 1.5, 1.6), NFR-1, NFR-2, NFR-5 (backend half); design §4 DD-1/DD-2/DD-3, §10 Unit (backend), Premise Ledger P-1, P-6, P-7
      Files: backend/src/common/pii-consent.policy.ts, backend/src/common/pii-consent.policy.spec.ts, backend/src/common/role-aware.serializer.spec.ts, backend/src/actors/actors.service.spec.ts
      Tests: unit table exactly as design §10: (−6.8123, 39.2876) → (−6.85, 39.25); 36.3 → 36.35; 39.9 → 39.95; −6.9 → −6.85; −17.4467 → −17.45; (−3.3869, 36.683) → (−3.35, 36.65); missing either coordinate → null; non-`GRANTED` → null; two calls deep-equal (determinism, 1.4); every output within half a cell of its input (1.5 AND IT MUST); `PUBLIC_GPS_CELL_DEGREES × 10⁷` is a whole even integer.
      Verify: `cd backend && npx jest src/common src/actors/actors.service.spec.ts --silent && npx eslint "{src,test}/**/*.ts" --quiet && npm run build`
      Falsifier: replace the integer method with naive `Math.floor(x / PUBLIC_GPS_CELL_DEGREES)` → the 36.3 and 39.9 rows go red (cells 362/398, outputs 36.25/39.85); return the input unchanged → every value row goes red.
      Red run: observed 2026-12-10 at `40d8843` (temporary spec calling `publicGps({ consentStatus: 'GRANTED', gpsLatitude: 36.3, gpsLongitude: 39.9 })`, deleted after): `Expected "lat": 36.35, "long": 39.95` / `Received "lat": 36.3, "long": 39.9` — `Tests: 1 failed, 1 total`.
      Disqualifier: a red caused by import/compile error, or by a row whose expected value was computed with the code under test, is not a red. Expected values are the literal table above (computed independently by `node -e`, design §10).
      Consumers: P-6 list (all named in Files, plus `actors.controller.spec.ts` checked unchanged).
      Review: full — PII boundary logic (correctness-critical).
      Skills: nestjs-expert, tdd, systematic-debugging (if a red does not match).
      Done when: all Verify commands exit 0; the naive-float mutation was run and reddened the 36.3/39.9 rows (quoted in `execution.md`); no public-output comment still says "exact".

- [x] T-2 Prove the boundary over HTTP: list, detail and consent view return only cell centres  (deps: T-1)
      Scope: `backend/src/test/pii-boundary.spec.ts`: the detail check (`wire.gps`) expects `{ lat: -3.35, long: 36.65 }` and asserts the response text contains neither `-3.3869` nor `36.683`; the list sweep (`item.gps`) adds, for the seeded GRANTED actors, equality to their cell centres and absence of each seeded exact coordinate string from the body (NFR-3); reword titles "exposes exact … GPS" / "with exact GPS" (P-7). `backend/src/test/consent-public.e2e.spec.ts`: preview `record.gps` → `{ lat: -6.85, long: 37.65 }` and body free of `-6.8211`/`37.6616`; the existing "preview equals GET /actors/:id after accept" test stays unchanged and green (FR-1 1.3 AND IT MUST). `admin-actors-crud.e2e.spec.ts`, `admin-actors.e2e.spec.ts`: reword the "exposes exact" titles only (shape-only assertions stay).
      Backend route: `nestjs-expert` (e2e harness) · no `tdd` (assertion update over an existing harness).
      Traces: FR-1 (1.1 BUT, 1.2, 1.3 incl. AND IT MUST, 1.6), NFR-3, FR-5 5.1 (admin read exact — existing admin e2e stays green); design §10 HTTP boundary, P-2, P-6, P-7, P-17
      Files: backend/src/test/pii-boundary.spec.ts, backend/src/test/consent-public.e2e.spec.ts, backend/src/test/admin-actors-crud.e2e.spec.ts, backend/src/test/admin-actors.e2e.spec.ts
      Verify: `cd backend && npm test -- --silent` (full suite: e2e specs run under it) `&& npx eslint "{src,test}/**/*.ts" --quiet`. Green = no new failures vs `staging` (`consent-evidence-immutability.spec.ts` already fails on Windows).
      Falsifier: revert T-1's `publicGps` body (return the input) → the detail by-value check and the consent preview check go red.
      Red run: observed 2026-12-10 at `40d8843` (temporary copy of `pii-boundary.spec.ts` with the detail expectation set to the cell centre, deleted after): `● … GET /api/v1/actors/:id › returns a GRANTED actor PII-clean with exact GPS` — `Expected "lat": -3.35, "long": 36.65` / `Received "lat": -3.3869, "long": 36.683` — `Tests: 1 failed, 44 skipped`.
      Disqualifier: a by-value absence check whose seed point is a cell centre proves nothing (P-17: the seeds are not centres — re-check if a seed changes). A red from the in-memory Prisma setup, not from the `gps` assertion, is not a red.
      Consumers: P-6 shape-only list; P-2 (consent view uses `toPublicDetail`).
      Review: full — the HTTP boundary is the security proof (QA-1/QA-2).
      Skills: nestjs-expert, systematic-debugging.
      Done when: Verify green; the T-1-revert falsifier was run and reddened the detail and consent checks (quoted); the equality test is unchanged in the diff.

- [x] T-3 Remove coordinate text from the profile and the consent preview  (deps: none)
      Scope: `ProfileLocation.tsx`: delete the "Coordinates" block and `formatGps`; update the header comment and JSDoc that promise "textual coordinates" (OQ-3). `ConsentRecordPreview.tsx`: delete the `{ label: 'Coordinates', … }` row and `formatGps`. Delete `formatHemisphericPair` and its display-decimals constant from `frontend/lib/geo/coordinates.ts` and their cases in `coordinates.test.ts` — first re-run `grep -rn "formatHemisphericPair" frontend --include=*.ts --include=*.tsx` (excluding `node_modules`, `.next`) and proceed only if the two screens are the only callers (P-8). Tests: `ProfileView.test.tsx` — turn "renders GPS coordinates as text when present" into an absence check (no "Coordinates", no `°` text) **on the fixture actor with non-null `gps`**, and assert country/region/district still render (2.1 BUT); `app/(consent)/consent/page.test.tsx` — the `'3.3869° S, 36.6830° E'` assertion becomes absence, other rows still asserted (2.2 BUT); `ConsentRecordPreview.test.tsx` — add an absence case with non-null `gps`.
      Design route: existing tokens/components only, no new visual element (design §5.1); `react-doctor` after the change.
      Traces: FR-2 (2.1 incl. BUT, 2.2 incl. BUT, 2.3), requirements OQ-2 (resolved: no replacement text); design §5.1, §8.1 DD-5, P-8, P-9
      Files: frontend/components/profile/ProfileLocation.tsx, frontend/components/consent/ConsentRecordPreview.tsx, frontend/lib/geo/coordinates.ts, frontend/lib/geo/coordinates.test.ts, frontend/components/profile/ProfileView.test.tsx, frontend/app/(consent)/consent/page.test.tsx, frontend/components/consent/ConsentRecordPreview.test.tsx
      Verify: `cd frontend && npm test -- --silent && npm run lint && npm run build`; plus FR-2 2.3: `grep -rn "formatHemisphericPair" frontend/app frontend/components frontend/lib` → 0.
      Falsifier: restore the "Coordinates" row in either component → its absence test goes red; delete the region/district render → the 2.1 BUT assertion goes red.
      Red run: observed 2026-12-10 at `40d8843` (temporary test copies, deleted after): profile — `● ProfileView › success state — full actor › renders GPS coordinates as text when present` / `expect(element).not.toBeInTheDocument()` — `Tests: 1 failed`; consent page — `● ready state (FR-9) › shows the public record with em-dash for empty values and GPS, and offers no edit` — `Tests: 1 failed, 22 passed`.
      Disqualifier: an absence check on an actor whose `gps` is null proves nothing (that was the existing test's blind spot, design §8.1).
      Consumers: P-9 (`ProfileView.test.tsx`, `consent/page.test.tsx`), `ConsentRecordPreview.test.tsx`, `coordinates.test.ts`, profile fixture `__fixtures__/actor.ts` (kept: still carries non-null `gps`).
      Review: checklist — deletion plus test inversion on two screens.
      Skills: vercel-react-best-practices, react-doctor, tailwind-design-system (token check only).
      Done when: Verify green; both falsifiers run and reddened (quoted); grep 2.3 returns 0.

- [x] T-4 Cap the public map's zoom and spread shared points inside their cell  (deps: T-1)
      Scope: (a) `components/map/map-constants.ts`: export `PUBLIC_MAP_MAX_ZOOM = 11`, and move `ACTOR_ZOOM` (11) and `FIT_MAX_ZOOM` (10) there from `LeafletMap.tsx`; `LeafletMap.tsx` passes `maxZoom: PUBLIC_MAP_MAX_ZOOM` in its `L.map(` options; the tile layer keeps `maxZoom: 18`; `CoordinatePickerMap.tsx` untouched. (b) New pure module `frontend/lib/geo/public-gps.ts` (no `leaflet`/`react` import): `PUBLIC_GPS_CELL_DEGREES = 0.1`; `SPREAD_STEP = 0.15 × PUBLIC_GPS_CELL_DEGREES`; `MAX_RINGS = 3`; a function returning a display position per actor id per design §5.2 DD-4 (group by identical `gps`; singletons unchanged; ids sorted; rings of capacity 6k at radius k × `SPREAD_STEP`, inner to outer; last occupied ring evenly spaced; overflow reuses ring 3; no randomness). `LeafletMap.tsx` places markers at the display position; `fitBounds` keeps using `gps`. (c) Backend parity test (new `backend/src/common/public-gps-parity.spec.ts`, precedent `generate-template.spec.ts` reading across packages): reads the real `frontend/lib/geo/public-gps.ts`, extracts `PUBLIC_GPS_CELL_DEGREES`, asserts it equals the backend constant. (d) Update `frontend/lib/api/actors.ts` `gps` comment: "approximate (cell centre), never the stored point".
      Design route: existing marker/popup/legend unchanged (design §5.2); `react-doctor` after the change.
      Traces: FR-3 (3.1 incl. AND IT MUST, 3.2 incl. BUT, 3.3), FR-4 (4.1 incl. AND IT MUST, 4.2 incl. BUT, 4.3), NFR-5 (frontend half + parity); design §5.2 DD-4/DD-6, §8.1, P-4, P-5, P-10
      Files: frontend/components/map/map-constants.ts, frontend/components/map/LeafletMap.tsx, frontend/lib/geo/public-gps.ts, frontend/lib/geo/public-gps.test.ts, frontend/components/map/map-constants.test.ts (new or existing), frontend/lib/api/actors.ts, backend/src/common/public-gps-parity.spec.ts
      Tests: spread — n = 1 unchanged; n = 2 → 180° apart on ring 1; n = 6, 7, 36 → all distinct; n = 40 → first 36 distinct, rest reuse ring 3; every position within 0.45 cells of the shared point on each axis; output identical when the input order is shuffled; with the cell set to 0.05 the outer radius is 0.0225 (derivation). Constants — `ACTOR_ZOOM ≤ PUBLIC_MAP_MAX_ZOOM`, `FIT_MAX_ZOOM ≤ PUBLIC_MAP_MAX_ZOOM`, `PUBLIC_MAP_MAX_ZOOM === 11`. Static read of the real `LeafletMap.tsx`: the `L.map(` options object contains `maxZoom: PUBLIC_MAP_MAX_ZOOM`, and markers are placed from the spread output (by symbol). Parity — as (c).
      Verify: `cd frontend && npm test -- --silent && npm run lint && npm run build && cd ../backend && npx jest src/common/public-gps-parity.spec.ts --silent`
      Falsifier: set the frontend cell to 0.2 → parity red; hard-code `SPREAD_STEP = 0.012` while setting the cell to 0.05 → the derivation case goes red; drop `maxZoom` from the `L.map(` options → the static read goes red; sort by array index instead of id → the shuffle case goes red.
      Red run: predicted — greenfield artifact (`public-gps.ts`, the parity spec and `PUBLIC_MAP_MAX_ZOOM` do not exist at `40d8843`; observed in T-4). The static-read target exists: `grep -c "maxZoom: PUBLIC_MAP_MAX_ZOOM" frontend/components/map/LeafletMap.tsx` → 0 at `40d8843` (observed).
      Disqualifier: Leaflet behaviour (tiles, real zoom clamp, marker legibility) is unevaluable in jsdom (`frontend/CLAUDE.md`, *Map surfaces*); a test that mocks `leaflet` to "prove" the cap is not evidence. Those properties go to the HITL check below, not to a green test.
      Consumers: `map/page.tsx` (filter on `gps != null`, unchanged), `ActorListItem.tsx` (null badge, unchanged), `DashboardMapPanel` → `ActorMap` → `LeafletMap` (P-10, inherits the cap), map tests in P-8's test list (`ActorMap.test.tsx`, `map-a11y.test.tsx`, `DashboardMapPanel.test.tsx`) must stay green.
      HITL (no automated check): run the local stack, open `/map` and `/dashboard`: zoom stops at 11 with no building-level view; three or more actors sharing a cell show separated, clickable markers; selecting an actor lands on its marker.
      Review: full — new geometry module and a cross-package parity contract.
      Skills: vercel-react-best-practices, react-doctor, tdd (spread function), nestjs-expert (parity spec).
      Done when: Verify green; the observed red of each new test quoted in `execution.md`; each falsifier run and reddened; HITL result recorded.

- [x] T-5 Update the PRD and the UX design  (deps: T-1, T-2, T-3, T-4)
      Scope: `docs/prd.md`: OQ-3 marked **resolved 2026-12-10 (PABRA 2b)**: approximate (cell-centre) location in public, exact for admins; the old default kept struck through. AC-3: markers at the actor's approximate location (dated note). `docs/ux-ui/design.md`: the open item "Whether public map should jitter GPS (ties to PRD OQ-3)" marked resolved with the rule (server cell centre, public map zoom ≤ 11, shared points fanned out); the Actor Profile/Location description no longer implies coordinates. No other section edited.
      Traces: FR-6 (6.1 for these files, 6.2 AC-3/OQ-3, BUT no archived/kaizen edits); design §1 Docs row, P-11
      Files: docs/prd.md, docs/ux-ui/design.md
      Verify: `grep -niE "exact gps|exact coordinates|jitter" docs/prd.md docs/ux-ui/design.md` → every hit is dated/historical (struck or "resolved"); `git diff --stat` touches only the two files.
      Falsifier: leave OQ-3's "Default v1: exact coordinates are non-PII and shown publicly" undated and unstruck → the Verify grep returns a live claim.
      Red run: observed 2026-12-10 at `40d8843`: `grep -rnic "exact gps\|exact coordinates" docs/prd.md` → 1 (OQ-3); `grep -n "jitter" docs/ux-ui/design.md` → line "Whether public map should jitter GPS (ties to PRD OQ-3)".
      Disqualifier: a grep with zero hits because the wording was paraphrased ("precise location is public") is not closure — read every sentence about public location in both files (KZ-004).
      Consumers: none in code; `docs/specs/epic/hybrid-actor-registration/proposal.md` is out of scope (FR-6 6.1).
      Review: full — constitutional baseline (root `CLAUDE.md`, blast-radius rule).
      Skills: product-manager-toolkit, cognitive-doc-design.
      Done when: Verify passes and the Reviewer has read every public-location sentence in both files.

- [x] T-6 Update the TRD and add ADR-019  (deps: T-5)
      Scope: `docs/trd/trd.md`: the Disclosure set paragraphs (both) say public `gps` is the cell centre (`PUBLIC_GPS_CELL_DEGREES`, 0.1°), exact only for admins; §8 consent view: "exact GPS included" → the approximate point, still equal to what Accept publishes; QA-1/QA-2: response expectations include "no stored exact coordinate on any public path"; new **ADR-019** (supersedes ADR-004 in part — its "exact GPS only for `GRANTED`" clause), with alternatives (jitter with secret, region centroid, float floor) and the accepted residual (single-actor cell ≈ 11 km, proposal R-2); ADR-004 and ADR-013 get a dated appended note, never rewritten. **First step:** re-check the ADR number against unmerged branches (`git log --oneline --all -20 -- docs/trd/trd.md`, then the newest ADR in each); use the next free number if 019 is taken. Also a deploy note in the ADR: deploy the backend before the frontend (design R-4).
      Traces: FR-6 (6.1 for the TRD, 6.2, BUT no archived/kaizen edits), design DD-7, P-11
      Files: docs/trd/trd.md
      Verify: `grep -niE "exact gps|exact coordinates" docs/trd/trd.md` → every hit is dated history, admin reads, or duplicate detection; `grep -c "ADR-019" docs/trd/trd.md` ≥ 2 (index + ADR-004 note); ADR-004 and ADR-013 row text before their appended notes is byte-identical to `staging` (`git diff staging -- docs/trd/trd.md` shows only additions on those rows). *(Note 2026-12-11, validation W-9: as worded this check cannot pass — `staging` is not this branch's base, and a table row with an appended note always diffs as −/+. It was run as an exact-prefix check of each original row against `HEAD` (execution.md T-6).)*
      Falsifier: leave the §8 sentence "exact GPS included" → the Verify grep returns a live claim; edit ADR-004's original text → the byte-identity check fails.
      Red run: observed 2026-12-10 at `40d8843`: `grep -rnic "exact gps\|exact coordinates" docs/trd/trd.md` → 5 (Disclosure set ×2, §8, ADR-004, ADR-013).
      Disqualifier: as T-5 (paraphrases); an ADR number not re-checked against unmerged branches at execution time is not allocated.
      Consumers: root `CLAUDE.md` PII constraint (no GPS claim, verified at specify — re-check, no edit expected); `backend/CLAUDE.md` PII rules (re-check).
      Review: full — constitutional baseline and an ADR.
      Skills: software-architect, cognitive-doc-design.
      Done when: Verify passes; ADR number re-check quoted in `execution.md`.

## Coverage (clause level)

| Clause | Task |
|---|---|
| FR-1 1.1 (list = centre) / BUT (no exact value in body) | T-1 (unit), T-2 (HTTP by value) |
| FR-1 1.2 (detail = list) | T-2 |
| FR-1 1.3 (consent view) / AND IT MUST (equality after accept) | T-2 |
| FR-1 1.4 (determinism) / BUT (no randomness) | T-1 |
| FR-1 1.5 (sign, edge, half-open) / AND IT MUST (within half cell) | T-1 |
| FR-1 1.6 (null cases) | T-1 |
| FR-2 2.1 / BUT (rest of Location kept) | T-3 |
| FR-2 2.2 / BUT (other rows kept) | T-3 |
| FR-2 2.3 (formatter sweep) | T-3 |
| FR-3 3.1 (cap) / AND IT MUST (first-load framing) | T-4 (constants + static read + HITL) |
| FR-3 3.2 / BUT (no actor dropped) | T-4 (spread: one position per id) |
| FR-3 3.3 (picker unchanged) | T-4 (scope: `CoordinatePickerMap.tsx` untouched; diff check) |
| FR-4 4.1 / AND IT MUST (within half cell) | T-4 |
| FR-4 4.2 / BUT (no randomness) | T-4 |
| FR-4 4.3 (single unchanged) | T-4 |
| FR-5 5.1 (admin exact) | T-2 (existing admin e2e stays green) |
| FR-5 5.2 (duplicate detection) | T-1/T-2 Verify (existing duplicate-detection specs in the full backend suite stay green; P-13) |
| FR-5 5.3 (no migration) | every task (no `prisma/` file in any Files list; checked at validation) |
| FR-6 6.1 / 6.2 / BUT | T-5 (PRD, UX), T-6 (TRD) |
| NFR-1 | T-1 |
| NFR-2 | T-1 |
| NFR-3 | T-2 |
| NFR-4 | every task's Verify |
| NFR-5 | T-1 (backend), T-4 (frontend + parity) |

## After merge (not tasks)

- Deploy the backend first, then `AWS_PROFILE=IBD-DEV ./infra/scripts/deploy-frontend.sh`.
- Tell PABRA: cell size default 0.1° (OQ-1); the privacy notice wording (design P-18); exact points published before this change cannot be recalled (proposal R-3).
- Jira ATP-104 → Done.
