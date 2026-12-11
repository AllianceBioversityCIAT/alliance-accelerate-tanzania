# Proposal — Show only an approximate location in public (PABRA comment 2b)

> **Answer first:** today every public path returns an actor's **exact** GPS point. The profile and the consent preview print it as text, and the map pins it at street level (`maxZoom: 18`). The recommended fix is to have the **server** snap each public point to the centre of a fixed grid cell (about 11 km) before it leaves the API. In the browser, stop printing coordinates and cap the public map's zoom. Exact coordinates stay in the database for admins and duplicate detection. One value needs PABRA's sign-off: the cell size.

## 1. Document Control

| Field | Value |
|---|---|
| Spec Path | `enhancement/approximate-public-gps` |
| Slug | `approximate-public-gps` — derived from the free-text argument (PABRA comment 2b) |
| Type | **Change**. The code does what the baseline specifies: PRD OQ-3 defaults v1 to *"exact coordinates are non-PII and shown publicly"*. The client is now answering that open question the other way. |
| Deliverable | software |
| Stack (detected) | `frontend/package.json` (Next.js) → `vercel-react-best-practices`, `tailwind-design-system` · `backend/package.json` (NestJS) → `nestjs-expert`, `api-design-principles`. Recorded from the repository's Skill Map. `software-architect` → `references/stack-detection.md` was not opened in this run. |
| Approval Mode | gated |
| Requirement source | PABRA Registry comments (pasted by the user, 2026-12-09), item **2b**: *"Keep GPS coordinates in the back end only. Do not show them on the dashboard but be displayed on the map without location identity."* Jira: **ATP-104** (epic ATP-102). |
| Depends on | `enhancement/remove-dashboard-download` (archived 2026-12-09, merged to `main`) |
| Parallel-safe | **no** with the upcoming 1a/1b/1c/4a specs. They touch the same public projection (`toPublicListItem` / `toPublicDetail`). |
| Branch | `enhancement/approximate-public-gps`, cut from `origin/staging` on 2026-12-10. Overlap check: `git diff --name-only origin/staging...origin/<branch>` on the three unmerged remote branches (`feat/consent-contact-block`, `dev`, `infra/data-auth-public-app-url`) touches none of the files below. |
| Constraint | Work on the D: drive only (the C: drive has no free space). |

## 2. Intent

PABRA wants actors to remain **discoverable on the map**, but no public visitor should be able to learn where an actor **actually is**. PABRA withdrew its data after the 2a finding. With 2a shipped, this is the remaining data-protection item that stands between PABRA and re-uploading its data.

"Dashboard" in PABRA's wording means the public site as a whole, not only the `/dashboard` route. Comment 1a uses the word the same way for the actor profile.

## 3. Problem / Current Behavior

| # | Claim | Source |
|---|---|---|
| P-1 | The public list read (`GET /api/v1/actors`) returns `gps: { lat, long }` with the stored exact values for every `GRANTED` actor. | `backend/src/common/role-aware.serializer.ts`, `toPublicListItem`: `gps: publicGps(actor)`. `backend/src/common/pii-consent.policy.ts`, `publicGps` returns the `toFiniteNumber` of `gpsLatitude` / `gpsLongitude` unchanged. |
| P-2 | The public detail read (`GET /api/v1/actors/:id`) returns the same exact point. | `role-aware.serializer.ts`, `toPublicDetail`: `gps: listItem.gps` |
| P-3 | The token-bearer consent preview (`POST /api/v1/consent/view`) shows that exact point to the link holder, as if the actor had granted consent. | `docs/trd/trd.md` §8 (*"exact GPS included"*); `frontend/components/consent/ConsentRecordPreview.tsx`, `{ label: 'Coordinates', value: formatGps(record.gps) }` |
| P-4 | The public profile prints the coordinates as text. | `frontend/components/profile/ProfileLocation.tsx`, the "Coordinates" row (`formatGps(actor.gps.lat, actor.gps.long)`) |
| P-5 | The public map plots each pin at the exact point and allows zoom 18, which is street level. Selecting an actor flies to its pin. | `frontend/components/map/LeafletMap.tsx`: `maxZoom: 18`, `map.flyTo(latlng, ACTOR_ZOOM)` |
| P-6 | The baseline records this as intended. PRD OQ-3 says *"Default v1: exact coordinates are non-PII and shown publicly."* TRD ADR-004 says *"exact GPS only for `GRANTED`"*. | `docs/prd.md` §OQ-3; `docs/trd/trd.md` ADR-004, the Disclosure set paragraph |
| P-7 | The code was built to change in one place. `publicGps` is documented as the isolation point: *"Legal may later choose a coarsened-GPS alternative — that change is isolated to `publicGps`"*. | `pii-consent.policy.ts`, the doc comment on `isPublic` |

**Not exposed today** (and out of scope): admin reads (`admin-actor.serializer.ts`) correctly return exact GPS to `admin` *(corrected 2026-12-10, execution T-5: read "`admin` and `staff`"; admin routes are `Admin`-only)*. `gpsAltitude` and `gpsAccuracy` are already in `NEVER_PUBLIC_FIELDS`.

## 4. Proposed Outcome

- **Every public path**, the consent preview included, returns at most an **approximate** point, computed on the server. Exact `gpsLatitude` / `gpsLongitude` never leave the API except on admin routes.
- **No public screen prints coordinates.** The profile and the consent preview drop the "Coordinates" row and may show "Approximate area" wording instead.
- **The map still shows every located actor**, at its approximate point. The map cannot zoom to a level where a pin appears to mark a specific building.
- **Admins** keep exact coordinates for viewing, editing, import and duplicate detection. Nothing in the database changes.

## 5. Scope

| In | Out |
|---|---|
| `publicGps` (or a successor) returns a coarsened point | Changing stored data, the Prisma schema or migrations |
| List, detail and consent-view reads all carry the coarsened point | Admin serializer and admin screens |
| Profile and consent preview: remove the coordinates text | Duplicate detection (ADR-017 keeps using exact GPS) |
| Public map: cap zoom; handle actors that share a cell | Map clustering libraries or a redesign of the map |
| Tests: the API never returns an exact pair; the boundary test covers it | `/metrics` (it counts actors with GPS and exposes no point) |
| Baseline: PRD OQ-3 resolved, AC-3 reworded, TRD Disclosure set, a new ADR superseding ADR-004 in part, QA-1/QA-2 | The other PABRA comments (1a–1c, 2c, 3a, 4a) |

## 6. Non-Goals

- **Hiding that an actor exists in an area.** PABRA asked for the map to keep showing actors.
- **Rate limiting or authenticating the public API.** This is the same R-1 question as 2a and remains PABRA's decision.
- **Precise "region" or "district" geocoding.** No centroid data exists today (see Option D).

## 7. Affected Users, Systems, And Specs

| Area | Files (by symbol) |
|---|---|
| Backend policy | `backend/src/common/pii-consent.policy.ts` (`publicGps`) and its unit tests |
| Backend boundary | `backend/src/test/pii-boundary.spec.ts`, actor e2e specs, `consent` e2e specs |
| Frontend map | `frontend/components/map/LeafletMap.tsx` (`maxZoom`, `ACTOR_ZOOM`, overlapping pins) |
| Frontend profile / consent | `ProfileLocation.tsx`, `ConsentRecordPreview.tsx`, their tests and fixtures |
| Frontend types | `frontend/lib/api/actors.ts` (`gps` comment: now approximate) |
| Baseline | `docs/prd.md` (OQ-3, AC-3), `docs/trd/trd.md` (Disclosure set, ADR-004, QA-1/QA-2, §8 consent view), `docs/ux-ui/design.md` (profile Location block, map zoom) |
| Users | Public visitors see approximate pins. Actors previewing consent see an approximate location. Admins see no change. |

## 8. Visual Reference

- Source: None
- Location: —
- Notes: the visible changes are one removed text row on two screens and a lower zoom cap on the map. Existing tokens and components cover them, so no mockup is needed.

## 9. Requirement Delta Preview

### ADDED Requirements

- The public API exposes an actor's location only as a server-computed approximate point. The same actor always gets the same point, so repeated requests cannot be averaged to recover the exact location.
- The public map's maximum zoom is capped at a level where the approximation is not mistaken for a street address.
- Actors that share an approximate point remain individually selectable on the map.

### MODIFIED Requirements

- PRD **AC-3**: "plots a marker for every actor with valid GPS" becomes "plots a marker at the actor's approximate location".
- PRD **OQ-3**: resolved as approximate, PABRA comment 2b.
- TRD **Disclosure set / ADR-004**: "exact GPS only for `GRANTED`" becomes "approximate GPS only for `GRANTED`; exact GPS is never public".
- TRD **§8 consent view**: the preview shows the approximate point. It still equals what an Accept would publish.

### REMOVED Requirements

- The public profile's textual "Coordinates" row.
- The consent preview's "Coordinates" row (or it is replaced by an approximate-area note; decided in specify).

## 10. Approach Options

| Option | How it works | Pros | Cons |
|---|---|---|---|
| **A. Grid snap (server)** | Replace each coordinate with the **centre** of a fixed cell, e.g. 0.1° (about 11 km). | Deterministic, with no secret and no state. Simple to test. It irreversibly discards precision, so even the code author cannot recover the point. | Actors in the same cell stack on one point. The grid can look artificial on dense maps. |
| **B. Deterministic jitter (server)** | Offset each point by a random distance (e.g. 2–5 km) seeded by `HMAC(secret, actorId)`. | The map looks natural and pins do not stack. | Needs a managed secret (new SSM parameter and IaC). If the secret leaks, or the seed is the public id alone, the offset is reversible. Harder to prove in tests. |
| **C. A + client spread** | Option A on the server. The map then fans out pins that share a cell by a small offset derived from the actor id. | A's privacy with B's usability. The spread happens after the information is gone, so it leaks nothing. | Slightly more frontend work than A alone. |
| **D. Region centroid** | Place each actor at its region's centre. | Strongest anonymity. | No centroid data exists: `common/geo` lists region names without coordinates. Requires a gazetteer for every African country in scope. Large regions collapse to one point. |

## 11. Recommended Approach

**Option C**, with a cap on the public map's zoom (for example `maxZoom` around 11; `ACTOR_ZOOM` is already 11 in `LeafletMap.tsx`):

1. **Server:** `publicGps` returns the centre of a 0.1° cell. It stays the single change point that P-7 already designates, and list, detail and consent view inherit it automatically.
2. **Frontend:** remove the coordinates text from the profile and the consent preview. Lower the map's zoom cap. Fan out pins that share a cell.
3. **Tests:** a unit test proves the output is a cell centre and is deterministic. The HTTP boundary test asserts that no public response contains a stored exact pair, by value.
4. **Baseline:** resolve OQ-3 and add a new ADR that supersedes ADR-004 in part. The ADR number is allocated at execution time, after checking unmerged branches (CLAUDE.md, Concurrency corollary).

This is the smallest safe path. It reuses the isolation point the code already provides, adds no secret or infrastructure, and the guarantee comes from irreversible arithmetic rather than from keeping something confidential.

## 12. Risks, Dependencies, And Open Questions

| ID | Item | Handling |
|---|---|---|
| **OQ-1 (PABRA)** | **Cell size.** 0.1° (about 11 km) is proposed. 0.05° (about 5.5 km) is more useful for finding actors; 0.25° (about 28 km) gives stronger anonymity in sparse rural areas. | Default 0.1° unless PABRA says otherwise. One constant, easy to change later. |
| R-1 | **A pin on a cell centre can land on a third party's building.** At high zoom it would appear to mark someone else's property. | The zoom cap is part of the fix, not polish. |
| R-2 | **Sparse cells.** If a cell holds only one actor, the cell plus the region still narrows the area to about 11 km. That is what PABRA asked for ("without location identity"), but it is not k-anonymity. | Record as an accepted property in the ADR. Revisit if PABRA asks for stronger protection. |
| R-3 | **Already published data.** Exact points were public until now, and anyone who already fetched them keeps them. | No technical remedy; worth saying to PABRA. Their data is currently withdrawn, so the exposure of their data is limited. |
| R-4 | **The bulk API remains open** (2a R-1). After this change it serves approximate points only. | Out of scope; PABRA's decision. |
| R-5 | **Constitution blast radius.** PRD, TRD (a new ADR) and the UX design change. | A Reviewer on every baseline task (CLAUDE.md). KZ-004: grep every "exact GPS" claim in the same change. KZ-015: the measure must not forbid the coarsened `gps` the requirement permits. |
| R-6 | **The consent preview's "equals what Accept publishes" test** (TRD §8) must keep holding. | It does, because both sides go through the same `publicGps`. Keep the test and do not special-case it. |
| R-7 | **KZ-011:** every claim about the current code in the spec cites where it was read. | Applied in §3 above. |

## 13. Success Criteria

- No public response (list, detail or consent view) contains a stored `gpsLatitude` / `gpsLongitude` pair, asserted by value over HTTP.
- The same actor yields the same approximate point on every request.
- No public screen renders numeric coordinates.
- The public map shows every located actor, every pin can be selected, and the map cannot zoom beyond the cap.
- Admin screens and duplicate detection behave exactly as before.
- PRD, TRD and the UX design describe "approximate in public, exact for admins", and none of them still claims that exact GPS is public.

## 14. Next Step

```text
/akili-specify enhancement/approximate-public-gps
```
