# Design — Show only an approximate location in public (PABRA comment 2b)

- Spec path: docs/specs/enhancement/approximate-public-gps/
- Status: Approved (2026-12-10, after Judgment Day — `judgment.md`: APPROVED)
- Author / Date: Cristian Gamboa (with Claude) / 2026-12-10
- Related: requirements.md (FR-1…FR-6, NFR-1…NFR-5) · proposal.md Option C

> **Answer first:** one backend function (`publicGps`) changes from "return the stored point" to "return the centre of its 0.1° cell", computed in integer units so edges and negatives are exact. All three public reads inherit it. The frontend drops two "Coordinates" rows, caps the public map at zoom 11, and fans out markers that share a point on small rings inside their cell. Docs: PRD OQ-3/AC-3, UX open question, TRD (Disclosure set, §8, QA-1/QA-2) and a new ADR (candidate **ADR-019**) superseding ADR-004 in part.

## 1. Approach Overview

| Layer | Change | Requirements |
|---|---|---|
| Backend policy | `publicGps` returns the cell centre (DD-1, DD-2). Cell size is one exported constant per package, held equal by a parity test (NFR-5, as amended). | FR-1, NFR-1, NFR-2, NFR-5 |
| Backend serializers | No code change: `toPublicListItem` calls `publicGps`; `toPublicDetail` reuses the list value; the consent view calls `toPublicDetail` (P-1…P-3). | FR-1 1.1–1.3 |
| Backend tests | Unit table for the projection; update every test that pins an exact public value (P-6); HTTP boundary by value (NFR-3). | FR-1, NFR-3 |
| Frontend screens | Remove the "Coordinates" row from `ProfileLocation` and `ConsentRecordPreview`; delete the then-unused `formatHemisphericPair` if no other caller remains (P-8). | FR-2 |
| Frontend map | Map-level `maxZoom: 11`; marker spread for shared points (DD-4). | FR-3, FR-4 |
| Docs | PRD, UX design, TRD + ADR-019. | FR-6 |

## 2. Data Model Changes

None (FR-5 5.3). `gpsLatitude`/`gpsLongitude` stay `Decimal(10,7)`.

## 3. API Surface & Contracts

- Shape unchanged: `gps: { lat: number; long: number } | null` on `GET /api/v1/actors`, `GET /api/v1/actors/:id`, and `record.gps` on `POST /api/v1/consent/view`.
- **Meaning changes**: the values are the centre of the actor's cell, never the stored point. The frontend type comment in `frontend/lib/api/actors.ts` (`PublicActor.gps`) says so.
- Admin routes unchanged (FR-5 5.1).

## 4. Backend Design

- **DD-1 — Where:** inside `publicGps` (`backend/src/common/pii-consent.policy.ts`). It is already the only producer of public `gps` (P-1) and its doc comment names it as the isolation point for "a coarsened-GPS alternative" (proposal P-7). The consent gate and null handling stay as they are; only the returned pair changes.
- **DD-2 — How (exact arithmetic):** convert each coordinate to integer units of 10⁻⁷ degrees (the stored precision) by rounding, take the floor of `units ÷ cellUnits`, and return `(cellIndex × cellUnits + cellUnits ÷ 2) ÷ 10⁷`. With the default cell size 0.1°, `cellUnits = 1,000,000`. Integer floor division is exact for negatives and for points on an edge (Scenario 1.5), where floating `Math.floor(x / 0.1)` is not: 36.3 → 362 and 39.9 → 398 instead of 363 and 399 (`node -e`, 2026-12-10; corrected at judgment round 1, JD-1). The final division produces the shortest decimal (e.g. −6.85), so no float noise reaches the wire. **Constraint on the constant:** the cell size must be a whole, even number of 10⁻⁷ units; a unit test asserts this so a future edit cannot break it silently (NFR-5).
- **DD-3 — Constant:** `PUBLIC_GPS_CELL_DEGREES = 0.1`, exported from `pii-consent.policy.ts`, documented with PABRA OQ-1. The frontend cannot import backend code, so it holds an equal `PUBLIC_GPS_CELL_DEGREES` in `frontend/lib/geo/public-gps.ts`; every spread constant derives from it, and a backend parity test reads the real frontend file and asserts equality (§5.2, JD-2).
- Backend route: `nestjs-expert` (policy + serializer), `tdd` recommended (logic-heavy, PII boundary).

## 5. Frontend Design

### 5.1 Screens (FR-2)

- `ProfileLocation.tsx`: delete the "Coordinates" `<div>` and its `formatGps` helper. The block keeps country, region and district. OQ-2 resolved: **no "Approximate area" replacement text** (region/district already express the area; an extra line adds copy without information).
- `ConsentRecordPreview.tsx`: delete the `{ label: 'Coordinates', … }` row and `formatGps`. Other rows unchanged.
- `formatHemisphericPair` (`frontend/lib/geo/coordinates.ts`): delete it and its display-decimals constant **only if** the consumer grep shows no other caller after the two removals (P-8 says the two screens are the only callers); delete its unit tests with it.

### 5.2 Map (FR-3, FR-4)

- **Zoom cap (JD-10):** export `PUBLIC_MAP_MAX_ZOOM = 11` from `components/map/map-constants.ts` (pure, no `leaflet` import) and pass it as `maxZoom` to the `L.map(...)` options in `LeafletMap.tsx`; move `ACTOR_ZOOM` (11) and `FIT_MAX_ZOOM` (10) beside it. The tile layer keeps `maxZoom: 18` (the tile server's limit, not the view's). `CoordinatePickerMap.tsx` keeps its own `maxZoom: 18` / `PICKER_ZOOM` and is not touched (FR-3 3.3). **Verification:** Leaflet behaviour is unevaluable in jsdom (`frontend/CLAUDE.md`, *Map surfaces*), so the gate is (a) a unit test on the constants: `ACTOR_ZOOM ≤ PUBLIC_MAP_MAX_ZOOM` and `FIT_MAX_ZOOM ≤ PUBLIC_MAP_MAX_ZOOM`; (b) a static read of the real `LeafletMap.tsx` source asserting the `L.map(` options carry `maxZoom: PUBLIC_MAP_MAX_ZOOM` (real-artifact lock); (c) the HITL zoom check. Selection zoom is covered by (a): selection flies to `ACTOR_ZOOM`, and Leaflet clamps any zoom to the map's `maxZoom`.
- **Cell-size mirror (JD-2):** the frontend holds `PUBLIC_GPS_CELL_DEGREES` in a new pure module `frontend/lib/geo/public-gps.ts`, equal to the backend constant. Every spread constant is **derived** from it (below), never typed as a separate number. A backend unit test reads the real frontend file and asserts the two values are equal, so changing one without the other turns a test red. NFR-5 is amended accordingly ("one value per package, held equal by a parity test").
- **DD-4 — Spread of shared points:** a pure function in `frontend/lib/geo/public-gps.ts` takes the plotted actors and returns a display position per actor id:
  - group actors by identical `gps` pair;
  - a group of one keeps its point (Scenario 4.3);
  - a group of n > 1 is sorted by `id` and placed on concentric rings around the point. Ring k (k ≥ 1) has capacity 6k and radius k × `SPREAD_STEP`, where `SPREAD_STEP = 0.15 × PUBLIC_GPS_CELL_DEGREES` (0.015° at the default). Rings fill inner to outer; **the last occupied ring spaces its markers evenly over 360°** (so n = 2 puts two markers 180° apart on ring 1) (JD-11). At most `MAX_RINGS` = 3 rings (36 markers): the outer radius is 0.45 cells (0.045°), below half a cell on both axes at any cell size (Scenario 4.1). Markers beyond capacity reuse ring 3 positions (overlap accepted; risk R-3);
  - **Legibility (JD-4):** markers are 18 px (`iconSize`). At zoom 11 near the equator 0.015° ≈ 1.67 km ≈ 22 px, so neighbours (minimum chord 0.015° on a full ring 1, ≈ 0.0155–0.0157° on rings 2–3; radial gap 0.015°) do not touch at the zoom where selection lands. At zoom 10 and below, and at high latitudes (longitude degrees shrink with cos φ), they may overlap: accepted, checked at the HITL pause;
  - no randomness; the output depends only on the visible actors' ids and `gps`. An actor's offset therefore depends on which actors are visible and can change while a filter is active; restoring the filter restores it (Scenario 4.2) (JD-11);
  - `LeafletMap` uses the display position for the marker; `fitBounds` keeps using `gps` (unchanged framing); selection already flies to `marker.getLatLng()`, so it lands on the displayed marker.
- Design route: `impeccable-bridge` not needed beyond tokens — no new visual element; markers, popup and legend unchanged. Skills: `vercel-react-best-practices`, `react-doctor` after the change.

## 6. Security & RBAC

- `Public` loses the exact point on every path (FR-1). The projection takes only the exact point and the constant, no secret (NFR-1): even the authors cannot invert it beyond "somewhere in this 0.1° cell".
- The spread (DD-4) runs on already-approximate public data and public ids; it adds no information.
- `Admin` unchanged (*corrected 2026-12-10, execution T-5: read "`admin`/`staff`"; `Staff` reads only the public projection*); duplicate detection reads stored columns (P-13).
- Residual exposure: a cell holding a single actor narrows that actor to ≈ 11 km × 11 km (proposal R-2) — accepted in ADR-019.

## 7. Infrastructure / Deployment

None. Backend and frontend deploy together through the normal flow (branch → `staging` → `main`); between the two deploys the map would show approximate points at street zoom for minutes, which leaks nothing. No cache invalidation beyond the frontend deploy's own.

## 8. Decision Records

| ID | Decision | Alternatives rejected | Reversion challenge (Step 2.3) |
|---|---|---|---|
| DD-1 | Coarsen inside `publicGps` | A new serializer field / per-route coarsening: three change points instead of one (NFR-2) | n/a (no removal) |
| DD-2 | Integer-unit floor arithmetic | Float `Math.floor(x / size)`: wrong on some edges (36.3 → cell 362, 39.9 → 398; `node -e` run 2026-12-10). *Corrected at judgment round 1 (JD-1): the draft cited 39.2, which float handles correctly.* | n/a |
| DD-3 | One constant per package, 0.1°, held equal by a parity test (JD-2) | Env/SSM config: adds infra for a value PABRA changes rarely | n/a |
| DD-4 | Deterministic ring spread in the browser | Leaflet.markercluster: new dependency and UX change (UX design open item, out of scope); server-side spread: puts display logic in the API | n/a |
| DD-5 | Remove the "Coordinates" rows (profile, consent preview) | Keep them showing approximate values: implies precision that is false | Run — 2 test breakages + 2 doc promises, all addressed (§8.1) |
| DD-6 | Map view `maxZoom` 11 | Keep 18: approximate pins would appear to mark third-party buildings (proposal R-1) | Run — nothing breaks (§8.1) |
| DD-7 | New **ADR-019** supersedes ADR-004 in part (its "exact GPS only for `GRANTED`" clause); appended dated notes on ADR-004 and ADR-013; the number is re-checked against unmerged branches at execution (CLAUDE.md, Concurrency corollary) | Editing ADR-004 in place: forbidden for accepted ADRs | n/a |

### 8.1 Reversion challenge outcome

Independent read-only challenge, 2026-12-10, one question per removal: *"what does removing this break?"*

| Removal | Breakage found | Addressed by |
|---|---|---|
| DD-5, profile row | `ProfileView.test.tsx`, case "renders GPS coordinates as text when present" (`getByText('6.1700° S, 35.7400° E')`) goes red. The existing absence case ("does not render GPS coordinates when gps is null") would keep passing but **prove nothing**: it uses a null-`gps` actor. `ProfileLocation.tsx` header and JSDoc promise "textual coordinates" (OQ-3). | T-3: convert the red case into an absence assertion **on an actor with non-null `gps`** (the case that can fail); update the component comments. |
| DD-5, consent preview row | `app/(consent)/consent/page.test.tsx` asserts `'3.3869° S, 36.6830° E'` inside the record `<dl>`. TRD §8 says the preview shows "exact GPS included". `frontend/components/consent/ConsentRecordPreview.test.tsx` exists (country/region only, no gps assertion). *Corrected at judgment round 1 (JD-7): the challenge reported no such test.* | T-3: invert that assertion to absence (fixture keeps non-null `gps`); TRD §8 reworded in T-6. |
| DD-6, zoom cap | Nothing found: no test, legend or shared constant reads the map's top zoom; `map-constants.ts` holds no zoom; `CoordinatePickerMap.tsx` keeps its own `maxZoom: 18` / `PICKER_ZOOM = 12`. No `LeafletMap` test exists. | T-4 adds a static read of `LeafletMap.tsx` for the `maxZoom` option plus a constants test (Leaflet is unevaluable in jsdom, JD-10). |
| Side effect | `formatHemisphericPair` becomes dead code (only callers are the two removed rows); its display-decimals constant in `coordinates.ts` ("profile and consent preview") loses its purpose; its tests live in `frontend/lib/geo/coordinates.test.ts`. | T-3 deletes the function, the constant and their tests (§5.1). |

No breakage the design leaves unaddressed. DD-5 and DD-6 stand.

## 9. Risks & Mitigations

| ID | Risk | Mitigation |
|---|---|---|
| R-1 | A test or consumer pins exact public values and goes red | Consumer list P-6/P-7 is part of T-1/T-2 scope |
| R-2 | The consent-preview equality (TRD §8, DD-11 of its spec) breaks | Both sides go through `publicGps`; the e2e equality test stays and must stay green |
| R-3 | More than 36 actors in one visible cell overlap | Accepted: current data is far below; UX open item "marker clustering" (design.md) is the future answer |
| R-4 | Frontend deployed before backend shows exact points at zoom ≤ 11 briefly | Acceptable; deploy backend first (T-6 note) |
| R-5 | Prose claims "exact GPS is public" survive in baselines | FR-6 grep sweep + mandatory Reviewer (KZ-004) |

## 10. Test Plan Outline

- **Unit (backend):** `publicGps` table — (−6.8123, 39.2876) → (−6.85, 39.25); **float-breaking edges** 36.3 → 36.35 and 39.9 → 39.95 (naive `Math.floor(x / 0.1)` gives cells 362 and 398, so these rows go red under the naive implementation — the falsifier, JD-1); negative edge −6.9 → −6.85; negative longitude −17.4467 → −17.45 (Scenario 1.5); (−3.3869, 36.683) → (−3.35, 36.65); null/missing → null; non-`GRANTED` → null; repeated call identical; constant is a whole even number of 10⁻⁷ units; **parity:** the backend constant equals `PUBLIC_GPS_CELL_DEGREES` read from the real `frontend/lib/geo/public-gps.ts` (JD-2). Values computed with the DD-2 integer method by `node -e`, 2026-12-10. Inputs beyond 7 decimals (unreachable with `Decimal(10,7)`) may round across an edge (JD-12): Scenario 1.5's half-cell bound holds at stored precision.
- **Serializer/service unit:** update the pinned values (P-6).
- **HTTP boundary (`pii-boundary.spec.ts`):** list, detail: `gps` equals the cell centre and the body does not contain the seeded exact strings (seed points are not cell centres). Consent e2e: preview `gps` is the cell centre; equality with post-accept detail stays.
- **Frontend:** `ProfileView` (on an actor **with** non-null `gps`), `ConsentRecordPreview.test.tsx` and the consent page test assert no "Coordinates" label and no `°` text; spread unit tests (n = 1 unchanged; n = 2, 6, 7, 36, 40: distinct positions up to capacity, every position within 0.45 cells, stable under input reordering, derived from `PUBLIC_GPS_CELL_DEGREES` — e.g. with the cell set to 0.05 the outer radius is 0.0225); map constants test (`ACTOR_ZOOM`, `FIT_MAX_ZOOM` ≤ `PUBLIC_MAP_MAX_ZOOM` = 11) and a static read of `LeafletMap.tsx` asserting `maxZoom: PUBLIC_MAP_MAX_ZOOM` in the `L.map(` options (JD-10).
- **HITL (no automated check):** look at `/map` locally — no building-level zoom; shared-point markers readable.

## 11. Budget (Step 2.4 tripwire)

| Measure | Estimate |
|---|---|
| Tasks | 6: T-1 backend projection + unit tests · T-2 backend consumer tests + HTTP boundary · T-3 frontend screens · T-4 map cap + spread · T-5 PRD + UX design · T-6 TRD + ADR-019 |
| LOC (net, incl. tests) | ≈ 400: T-1 ≈ 80, T-2 ≈ 60, T-3 ≈ 60 (mostly deletions), T-4 ≈ 120, T-5 ≈ 20, T-6 ≈ 60 |
| Review rounds | ≈ 9: 4 code tasks × 1 + 2 baseline-doc tasks × 2 = 8, plus 1 margin (JD-3) |

Matches Standard depth.

## 12. Premise Ledger

Count: 18 verified, 0 `UNVERIFIED` (rows P-12…P-18 and the P-6/P-8 corrections added at judgment round 1). Verified at `40d8843` (`origin/staging`).
Blast-radius triggers: `shared-state` (P-1…P-3: `publicGps` feeds three reads), `consumer` (P-6…P-9, P-12…P-16: the `gps` values change), `live-path` (P-4: map selection).

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|---|---|---|---|---|---|---|
| P-1 | `publicGps` is the only producer of public `gps` | shared-state | `grep -rn "publicGps" backend/src --include=*.ts \| grep -v .spec.ts` → definition in `pii-consent.policy.ts`, one call in `role-aware.serializer.ts` (`toPublicListItem`), one comment in `consent-public.service.ts` | 40d8843 | DD-1 fails; more change points (High) | — |
| P-2 | Detail and consent view reuse it | shared-state | `role-aware.serializer.ts` `toPublicDetail`: `gps: listItem.gps`; `grep -rn "toPublicDetail(" backend/src` → `actors.service.ts` (`findOnePublic`) and `consent-public.service.ts` (`record: toPublicDetail({ ...actor, consentStatus: GRANTED })`) | 40d8843 | FR-1 1.2/1.3 need own code (High) | — |
| P-3 | Admin reads use a separate serializer with exact values | shared-state | `backend/src/actors/admin-actor.serializer.ts` (header comment: "Unlike `toPublicListItem()`/`toPublicDetail()`") | 40d8843 | FR-5 at risk (High) | — |
| P-4 | Map selection flies to the marker's own position | live-path | `LeafletMap.tsx`: selection handler → `const latlng = marker.getLatLng()` → `map.flyTo(latlng, ACTOR_ZOOM)` / `setView` | 40d8843 | DD-4 needs a second position source (Low) | — |
| P-5 | The public map's zoom limit comes only from the tile layer | location | `LeafletMap.tsx`: `L.tileLayer(OSM_TILE_URL, { …, maxZoom: 18 })`; `ACTOR_ZOOM = 11`, `FIT_MAX_ZOOM = 10` | 40d8843 | DD-6 placement changes (Low) | — |
| P-6 | Backend tests pinning exact public values | consumer | `grep -rnE "\{ ?lat: -?[0-9]\|describe\('publicGps'" backend/src --include=*.spec.ts` → `actors.controller.spec.ts` 2 (mocked service; value passes through — no change needed), `actors.service.spec.ts` 2 (`{ lat: -3.3869, long: 36.683 }`), `pii-consent.policy.spec.ts` 3 (`describe('publicGps')` and its cases), `role-aware.serializer.spec.ts` 1 (`{ lat: -8.9094, long: 33.4607 }`), `consent-public.e2e.spec.ts` 1 (`{ lat: -6.8211, long: 37.6616 }`), `pii-boundary.spec.ts` 1 (`wire.gps` `{ lat: -3.3869, long: 36.683 }`). Shape-only (`expect.any(Number)`), found by `grep -rn "item.gps).toEqual" backend/src`: `admin-actors-crud.e2e.spec.ts`, `admin-actors.e2e.spec.ts`, `pii-boundary.spec.ts`. *Citation corrected at judgment round 1 (JD-6): the draft quoted `grep -rnE "gps:"`, which does not return this list.* | 40d8843 | T-1/T-2 scope grows (Low) | — |
| P-7 | Test titles/comments that say "exact GPS" for public reads | consumer | `grep -rnE "[Ee]xact[^a-z].{0,40}(gps\|GPS\|coordinat)" backend/src frontend/{app,components,lib}` → `pii-consent.policy.ts` (3 comments), `pii-consent.policy.spec.ts` (1), `role-aware.serializer.spec.ts` (2 titles), `admin-actors-crud.e2e.spec.ts`, `admin-actors.e2e.spec.ts` (1 title each), `pii-boundary.spec.ts` (2 titles) | 40d8843 | Stale wording ships (Low) | — |
| P-8 | Frontend public consumers of `gps` | consumer | `grep -rnE "\.gps\b\|gps[?!]?\.\|gps:" frontend/{app,components,lib}` (non-test, non-admin/register/picker) → `map/page.tsx` (filter), `LeafletMap.tsx` (plot + fitBounds), `ProfileLocation.tsx`, `ConsentRecordPreview.tsx`, profile fixture; plus, by destructure (the pattern cannot match it; found by `grep -rn "gps" frontend/components/map`), `ActorListItem.tsx` (`gps == null` → "no location" badge only — harmless, JD-9); `grep -rn formatHemisphericPair frontend` (non-test) → only `ProfileLocation.tsx`, `ConsentRecordPreview.tsx`, its definition | 40d8843 | DD-4/§5.1 miss a screen (High) | — |
| P-9 | Frontend tests pinning coordinate text | consumer | `grep -rnE "Coordinates\|°" frontend --include=*.test.tsx` (non-admin/register/picker) → `app/(consent)/consent/page.test.tsx` (`'3.3869° S, 36.6830° E'`), `components/profile/ProfileView.test.tsx` (`'6.1700° S, 35.7400° E'`; an existing absence check for /Coordinates/ on a null-gps actor) | 40d8843 | T-3 misses a red test (Low) | — |
| P-10 | The dashboard map is the same `LeafletMap` | location | `DashboardMapPanel.tsx` imports `ActorMap`; `ActorMap.tsx` dynamic-imports `./LeafletMap` | 40d8843 | Cap must be applied twice (Low) | — |
| P-11 | Live baseline sites that state exact public GPS | other | `grep -rnic "exact gps\|exact coordinates"` over `*.md` outside archive/kaizen → `docs/prd.md` 1 (OQ-3), `docs/trd/trd.md` 5 (Disclosure set ×2, §8, ADR-004, ADR-013), `docs/specs/epic/hybrid-actor-registration/proposal.md` 1 (out of scope, FR-6 6.1); `docs/ux-ui/design.md` open item "jitter GPS (ties to PRD OQ-3)"; highest ADR on `origin/{staging,main,dev}` = ADR-018, other remotes lower | 40d8843 | FR-6 sweep incomplete; ADR collision (Low) | — |
| P-12 | `/metrics` exposes no point | consumer | `grep -rniE "gps\|latitude\|longitude" backend/src/metrics \| wc -l` → 0 | 40d8843 | A fourth public path to coarsen (High) | — |
| P-13 | Duplicate detection reads the stored columns, not the public projection | shared-state | `grep -lnE "gpsLatitude" backend/src/registrations/duplicate-detection.service.ts backend/src/actors/intake-duplicate.service.ts` → both files | 40d8843 | FR-5 5.2 at risk (High) | — |
| P-14 | The public-registration serializer carries no gps | consumer | `grep -ciE "gps" backend/src/registrations/serializers/public-registration.serializer.ts` → 0 | 40d8843 | Another public path (High) | — |
| P-15 | Public list ordering leaks no distance | other | `actors.service.ts` `findPublic`: `orderBy: { traderName: 'asc' }`; no bbox/distance filter in its `where` | 40d8843 | Ordering could reveal proximity (High) | — |
| P-16 | No HTTP cache sits in front of the API (stale exact values would not linger) | data-env | `grep -rniE "CachePolicy\|CacheBehavior\|cachingEnabled\|CacheTtl" infra --include=*.yaml` excluding `30-frontend` → 0 hits | 40d8843 | Need a cache flush step on deploy (Low) | — |
| P-17 | Test seed points are not cell centres (NFR-3 by-value check is meaningful) | data-env | Seeds −3.3869/36.683, −8.9094/33.4607 (serializer spec; the HTTP fixture in `pii-boundary.spec.ts` stores −8.9094/33.4608, same centre — corrected at execution T-2, 2026-12-10), −6.173/35.7416 (HTTP fixture, centre −6.15/35.75), −6.8211/37.6616 (P-6) → centres −3.35/36.65, −8.95/33.45, −6.85/37.65: all differ (`node -e`, DD-2 method) | 40d8843 | Boundary test passes for the wrong reason (Low) | — |
| P-18 | The public privacy notice lists GPS among information **collected/held**, not as published exact points | other | `frontend/lib/content/legal/privacy.ts`: `'GPS coordinates and other location information;'` (collected) and, under "Business Information and Location Data", `'GPS coordinates where provided.'` ("may include") — both remain true (stored exact GPS); versioned legal copy `v1.0`, not edited (JD-8) | 40d8843 | A legal edition would be needed (Low) — note for PABRA | — |
