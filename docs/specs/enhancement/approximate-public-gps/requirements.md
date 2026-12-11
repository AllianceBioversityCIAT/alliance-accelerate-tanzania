# Requirements — Show only an approximate location in public (PABRA comment 2b)

- Spec path: docs/specs/enhancement/approximate-public-gps/
- Status: Approved (2026-12-10)
- Author / Date: Cristian Gamboa (with Claude) / 2026-12-10
- Related: proposal.md (approved 2026-12-10, Option C) · docs/prd.md OQ-3, AC-3 · docs/trd/trd.md Disclosure set, §8 consent view, ADR-004, ADR-013, QA-1, QA-2 · docs/ux-ui/design.md (profile Location block, public map)

| Document Control | Value |
|---|---|
| Type | Change (proposal §1: PRD OQ-3 is being answered the other way; nothing is defective) |
| Deliverable | software |
| AI Agent | no |
| Depth | **Standard**. Changes a PII-adjacent public contract (`gps`) on three read paths and a constitutional ADR. No schema, data or infra change. |
| Approval Mode | gated (inherited from proposal) |
| Branch | `enhancement/approximate-public-gps`, from `staging` → merge to `staging` → PR `staging` → `main` |
| Jira | ATP-104 (epic ATP-102) |
| Approved approach | Proposal Option C: server-side grid snap + client-side spread of shared points + public map zoom cap (user, 2026-12-10: *"si, apruebo. Continuemos como recomiendas"*) |

## 1. Summary

PABRA asked that GPS coordinates stay in the back end and that actors appear on the map "without location identity" (comment 2b). Today all three public reads return the stored exact point, two screens print it, and the map zooms to street level (proposal §3, P-1…P-5). This spec makes the **server** replace every public point with the centre of a fixed grid cell, removes coordinate text from public screens, caps the public map's zoom, and keeps actors that share a cell individually selectable. Exact coordinates remain stored and remain visible to `Admin` (admin routes) *(corrected 2026-12-10, execution T-5: read "`admin`/`staff`")*.

## 2. Glossary

| Term | Meaning |
|---|---|
| Exact point | The stored `gpsLatitude` / `gpsLongitude` of an actor. |
| Cell | A square of the latitude/longitude grid whose side is the **cell size** (default 0.1°, PABRA OQ-1). Cells are aligned on multiples of the cell size. |
| Approximate point | The centre of the cell that contains the exact point. It is the only location a public path may return. |
| Public path | `GET /api/v1/actors`, `GET /api/v1/actors/:id`, `POST /api/v1/consent/view`, and every public screen built from them (`/map`, `/directory`, `/dashboard`, `/actors?id=`, `/consent`). |
| Shared point | Two or more actors in the same view whose approximate points are identical. |

## 3. System Context & Scope (pre-change baseline, 2026-12-10)

- The list read returns `gps: { lat, long }` with the stored values for every `GRANTED` actor: `backend/src/common/role-aware.serializer.ts`, `toPublicListItem` → `gps: publicGps(actor)`; `backend/src/common/pii-consent.policy.ts`, `publicGps` converts `gpsLatitude`/`gpsLongitude` with `toFiniteNumber` and returns them unchanged.
- The detail read reuses the list value: `toPublicDetail` → `gps: listItem.gps`.
- The consent preview shows the actor "as if `GRANTED`" through `toPublicDetail`, exact GPS included: `docs/trd/trd.md` §8 (*"exact GPS included"*); `frontend/components/consent/ConsentRecordPreview.tsx` renders a "Coordinates" row from `record.gps`.
- The public profile prints the pair: `frontend/components/profile/ProfileLocation.tsx`, "Coordinates" row (`formatGps(actor.gps.lat, actor.gps.long)`).
- The public map plots each pin at `actor.gps`, allows `maxZoom: 18`, and flies to `ACTOR_ZOOM = 11` on selection: `frontend/components/map/LeafletMap.tsx`.
- Admin reads return the exact point through a separate serializer: `backend/src/actors/admin-actor.serializer.ts`. Duplicate detection reads the stored columns directly (TRD ADR-017).
- Non-`GRANTED` actors already get `gps: null` and are excluded from public reads (TRD ADR-004, QA-2).

## 4. Functional Requirements

### FR-1: Public reads return only an approximate point
- **Description:** Every public path MUST return, for a `GRANTED` actor with both coordinates stored, `gps` equal to the centre of the cell containing the exact point. Actors without both coordinates, and non-`GRANTED` actors, keep `gps: null`. The response shape (`gps: { lat, long } | null`) does not change.
- **Rationale / Source:** PABRA 2b; proposal §4 and §11 step 1.
- **Acceptance criteria:**
  - **Scenario 1.1 (list):** GIVEN a `GRANTED` actor stored at (−6.8123, 39.2876) WHEN `GET /api/v1/actors` is called anonymously THEN its `gps` is (−6.85, 39.25). BUT it must NOT contain −6.8123 or 39.2876 anywhere in the response body.
  - **Scenario 1.2 (detail):** GIVEN the same actor WHEN `GET /api/v1/actors/:id` is called anonymously THEN `gps` is (−6.85, 39.25), equal to the list value.
  - **Scenario 1.3 (consent view):** GIVEN an emailed, open consent link for an actor stored at that point WHEN `POST /api/v1/consent/view` is called THEN the record's `gps` is (−6.85, 39.25). AND IT MUST still equal what `GET /api/v1/actors/:id` returns after that actor accepts (TRD §8 equality).
  - **Scenario 1.4 (determinism):** GIVEN any actor WHEN its public read is repeated any number of times THEN `gps` is identical every time. BUT it must NOT vary per request, per caller, or per time (no randomness), so repeated reads cannot be averaged to recover the exact point.
  - **Scenario 1.5 (sign and boundary):** GIVEN exact points with negative latitude, negative longitude, and a coordinate lying exactly on a cell edge WHEN projected THEN each yields the centre of the cell whose lower edge it is on or above (the cell is half-open: lower edge included, upper edge excluded). AND IT MUST be within half a cell of the exact point on each axis.
  - **Scenario 1.6 (no location):** GIVEN a `GRANTED` actor missing either coordinate, or a non-`GRANTED` actor WHEN read publicly THEN `gps` is `null`, as today.
- **PII/RBAC impact:** Tightens `Public`: the exact point leaves no public path. `Admin` unaffected (FR-5). *(Corrected 2026-12-10, execution T-5: read "`admin`/`staff`"; `Staff` has no admin read — PRD §3 Target Personas, `AdminActorsController` class-level `@Roles('Admin')`.)*

### FR-2: No public screen prints coordinates
- **Description:** No public screen MUST render numeric latitude/longitude text.
- **Acceptance criteria:**
  - **Scenario 2.1 (profile):** GIVEN a public profile of an actor with `gps` WHEN it renders THEN no "Coordinates" label and no coordinate pair is shown. BUT it must NOT remove the rest of the Location block (country, region, district when present).
  - **Scenario 2.2 (consent preview):** GIVEN the consent preview of an actor with `gps` WHEN it renders THEN no "Coordinates" row is shown. BUT it must NOT remove the other preview rows.
  - **Scenario 2.3 (sweep):** GIVEN the public route trees (`frontend/app/(public)`, `frontend/app/(consent)`) and the components they render WHEN searched for uses of a coordinate formatter (`formatHemisphericPair`) THEN none remains outside admin and registration-form code.
- **PII/RBAC impact:** none beyond FR-1 (the values shown would already be approximate; this removes the false impression of precision).

### FR-3: The public map shows actors at their approximate point and cannot zoom to street level
- **Description:** The public map MUST plot each located actor at its approximate point (as returned by the API) and MUST cap its zoom so no view resolves individual buildings.
- **Acceptance criteria:**
  - **Scenario 3.1 (cap):** GIVEN the public map WHEN a visitor zooms in as far as possible, or selects an actor THEN the zoom never exceeds the cap (11). AND IT MUST still frame every located actor on first load as today.
  - **Scenario 3.2 (plotting):** GIVEN located actors WHEN the map renders THEN every actor with non-null `gps` has exactly one marker. BUT it must NOT drop an actor because its point is shared.
  - **Scenario 3.3 (other maps):** GIVEN the admin coordinate picker and registration form WHEN used THEN their zoom and precision are unchanged (they are not public reads).
- **PII/RBAC impact:** none beyond FR-1.

### FR-4: Actors that share a point stay individually selectable
- **Description:** When two or more markers would sit on the same approximate point, the map MUST display them separated so each can be clicked, and every displayed position MUST stay inside the actor's cell.
- **Acceptance criteria:**
  - **Scenario 4.1:** GIVEN three actors whose `gps` values are identical WHEN the map renders THEN three markers are drawn at three distinct positions, each opening its own actor. AND IT MUST place each within half a cell of the shared point on each axis.
  - **Scenario 4.2 (stable):** GIVEN the same set of actors WHEN the map re-renders, or the filters change and restore THEN each actor's displayed position is the same as before. BUT it must NOT depend on randomness.
  - **Scenario 4.3 (single):** GIVEN an actor whose point no other visible actor shares WHEN the map renders THEN its marker sits exactly on the approximate point.
- **PII/RBAC impact:** none. The displayed offset is computed from public data only (FR-1 output and the public actor id) and reveals nothing about the exact point.

### FR-5: Exact coordinates stay available where they are needed
- **Description:** Stored data, admin reads, admin forms, import, and duplicate detection MUST behave exactly as before.
- **Acceptance criteria:**
  - **Scenario 5.1:** GIVEN an actor stored at (−6.8123, 39.2876) WHEN an `Admin` reads it through an admin route (*corrected 2026-12-10, execution T-5: read "an `admin` or `staff`"; admin routes are `Admin`-only*) THEN `gpsLatitude`/`gpsLongitude` are the exact stored values.
  - **Scenario 5.2:** GIVEN two actors whose exact points are near each other WHEN duplicate detection runs (admin create, import, registration review) THEN it classifies them exactly as before.
  - **Scenario 5.3:** No migration, no schema change, and no write to stored GPS values.
- **PII/RBAC impact:** none.

### FR-6: The baseline documents state the new rule
- **Description:** `docs/prd.md`, `docs/trd/trd.md` and `docs/ux-ui/design.md` (and any root/child guide that repeats the claim) MUST describe "approximate location in public, exact for admins". OQ-3 is marked resolved with date and source. A new ADR supersedes ADR-004 **in part** (its exact-GPS clause); ADR-004 and ADR-013 rows are not rewritten, a dated note is appended.
- **Acceptance criteria:**
  - **Scenario 6.1:** GIVEN the change is applied WHEN the baselines and guides (`docs/prd.md`, `docs/trd/trd.md`, `docs/ux-ui/design.md`, `README.md`, every `CLAUDE.md`/`AGENTS.md`) are searched case-insensitively for `exact GPS`, `exact coordinates`, `jitter` THEN every remaining hit is either historical and dated, about admin reads, or about duplicate detection. Other specs' own documents (`docs/specs/**`) are records of their time and are not edited (e.g. `docs/specs/epic/hybrid-actor-registration/proposal.md`).
  - **Scenario 6.2:** AC-3 says markers are plotted at the actor's approximate location; OQ-3 reads resolved (2026-12-10, PABRA 2b); the TRD Disclosure set, §8 consent view, QA-1/QA-2 and the new ADR agree.
  - BUT it must NOT rewrite archived specs or kaizen records.
- **PII/RBAC impact:** none (documentation). Constitutional files: a Reviewer is mandatory (root `CLAUDE.md`).

## 5. Non-Functional Requirements

| ID | Requirement | Measure |
|---|---|---|
| NFR-1 | Irreversibility | The public projection takes the exact point and the cell size as its only inputs: no secret, no per-request state. Proven by a unit test over a fixed table of inputs → outputs (FR-1 1.1, 1.5). |
| NFR-2 | One change point | The approximation is computed in exactly one backend function, the one all three public reads already call (`publicGps`, proposal P-7). A grep for the cell-size constant finds one backend definition. |
| NFR-3 | Boundary proven over HTTP | `backend/src/test/pii-boundary.spec.ts` (or its successor) asserts by value that no public response body contains a seeded exact coordinate, using seed points that are **not** cell centres. |
| NFR-4 | Gates stay green | `cd backend && npm test -- --silent`, `npx eslint … --quiet`, `npm run build`; `cd frontend && npm test -- --silent`, `npm run lint`, `npm run build`. "Green" means no new failures against the `staging` baseline (`consent-evidence-immutability.spec.ts` already fails on Windows). |
| NFR-5 | Configurable cell size | Changing the cell size is one value per package (backend policy, frontend mirror) with no other code change; a parity test fails if the two differ, and every map-spread distance derives from the frontend value (PABRA OQ-1 may change it). *Amended 2026-12-10 at design judgment round 1 (JD-2): the draft said "one constant", which the frontend spread could not honour.* |

## 6. Data & Schema Impact

None. No migration, no new column, no backfill. Stored precision (`Decimal(10,7)`) is unchanged.

## 7. Out of Scope

- Rate limiting or authenticating the public API (proposal R-4; PABRA's decision, as in 2a).
- Region/district centroid placement (proposal Option D).
- Any change to admin screens, import, export, or duplicate detection.
- The other PABRA comments (1a–1c, 2c, 3a, 4a).

## 8. Defect classes and their gates

| Defect class this spec can produce | Gate that catches it |
|---|---|
| A public path still returns the exact point | Unit test on the projection (FR-1) + HTTP boundary test by value (NFR-3), seeded with non-centre points |
| Wrong cell for negative or edge values (floor vs truncate, float division) | Unit table with negative lat/long and on-edge values that a naive float floor gets wrong (e.g. 36.3, 39.9) (Scenario 1.5; design §10) |
| Floating-point noise in output (e.g. −6.8500000001) | Unit table asserts exact equality on outputs |
| Consent preview no longer equals the post-accept detail read | Existing equality test in the consent e2e suite stays green |
| Existing tests pin exact public `gps` values | Consumer sweep (design Premise Ledger) + backend test run |
| Coordinates text still rendered on a public screen | Component tests on `ProfileLocation` and `ConsentRecordPreview` (absence of "Coordinates") + FR-2 2.3 grep |
| Zoom cap missing, or selection flies past it | Constants test (`ACTOR_ZOOM`, `FIT_MAX_ZOOM` ≤ `PUBLIC_MAP_MAX_ZOOM`) plus a static read of the real `LeafletMap.tsx` asserting the `maxZoom` option (Leaflet is unevaluable in jsdom, `frontend/CLAUDE.md`). **jsdom cannot render tiles**: the visual check of "no building-level view" is a human check at the HITL pause before merge |
| Shared-point markers overlap or leave their cell | Unit test on the spread function (distinct positions, within half a cell, stable). Visual legibility of the spread: **no automated check**; human look at `/map` at the HITL pause |
| Stale "exact GPS is public" claim in a baseline | FR-6 grep sweep + mandatory Reviewer. No automated check evaluates the truth of prose |
| Type drift between backend and frontend `gps` | `npm run build` in both packages |

## 9. Dependencies & Assumptions

- Depends on `enhancement/remove-dashboard-download` (merged to `main`, 2026-12-09).
- Cell size 0.1° is the default until PABRA answers OQ-1.
- The public map is the only public consumer that positions anything by `gps` (to be confirmed by the design's consumer sweep).

## 10. Open Questions

| ID | Question | Owner | Default |
|---|---|---|---|
| OQ-1 | Cell size: 0.1° (≈ 11 km), 0.05° (≈ 5.5 km) or 0.25° (≈ 28 km)? | PABRA | 0.1° |
| OQ-2 | Should the profile say "Approximate area" instead of simply dropping the coordinates row? | User (design phase) | **Resolved 2026-12-10 (design §5.1):** drop the row, no replacement text; the region/district already conveys the area |
