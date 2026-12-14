# Judgment Day: design of `enhancement/pabra-display-changes`

| Field | Value |
|---|---|
| Target | `design.md` (draft) against `requirements.md` and `proposal.md`, working tree on `349044d` |
| Mode | judgment_day, `/akili-specify` Step 2.5, **Review Design** (user, 2026-12-11) |
| Judges | Two blind, read-only `akili-reviewer` agents on `sonnet`. The design was authored on `opus` (author ≠ auditor). |
| Round | 1 fix + 1 scoped re-judgment (of 2 allowed) |
| State | **approved** (round 1 fixed, scoped re-judgment PASS by both judges) |

## Frozen ledger, round 1

### Confirmed severe (both judges)

| ID | Finding | Judge A | Judge B | Status |
|---|---|---|---|---|
| **JD-1** | The website normalizer prefixes `https://` to anything lacking `scheme://`. That turns `mailto:a@b.org` into `https://mailto:a@b.org`: a valid http(s) URL with userinfo `mailto:a` and host `b.org`. It violates FR-1 Scenario 1.3. `javascript:alert(1)@evil.com` becomes valid the same way. `javascript:alert(1)` and `data:` fail only by accident (port parse error, no dot). | J-1 | J-1 | fixed, re-judged closed |

### Suspect (one judge, severe; re-run by the architect)

| ID | Finding | Judge | Architect re-run | Status |
|---|---|---|---|---|
| **JD-2** | The admin write path is an explicit scalar allowlist that the design never names. `actors-admin.service.ts` `SCALAR_FIELDS` (`:109-133`) lists `capacityTons`, and `assertRequiredFieldsPresent` reads it (`:559-573`). Unless `website` is added there, the DTO accepts it and the service never persists it. A missing `live-path` premise. | B (J-2) | **Reproduces.** `sed -n 105,135p backend/src/actors/actors-admin.service.ts` → `SCALAR_FIELDS` with `'capacityTons'` and `'otherCrops'`. `sed -n 555,575p` → `capacityTons: before.capacityTons`, `capacityTons: dto.capacityTons` | fixed, re-judged closed |

### Warnings and suggestions (info)

| ID | Finding | Judges |
|---|---|---|
| JD-3 | `ActorPopup` is rendered with `renderToString` into a Leaflet popup (`LeafletMap.tsx:100`). `WebsiteLink` must be a pure, hook-free component. There is no premise row for this. | A J-4, B J-4 |
| JD-4 | P-12 (legal coverage of the website) is High and UNVERIFIED, but nothing hard-gates FR-2 on it. | A J-8, B J-5 |
| JD-5 | The registration approval type `RegistrationApprovalPayload.capacityTons` (`admin-registrations.service.ts:370`) and the store at `registrations.service.ts:274` are not named. | A (P-3 note), B J-6 |
| JD-6 | Userinfo (`https://google.com@evil.com`), control characters, uppercase schemes, IDN, IP hosts, and the definition of the stored form are not stated. | A J-2, B J-1/J-8 |
| JD-7 | Length rule: design says "after normalizing", requirements say "after trimming". | A J-3 |
| JD-8 | Consumers not named: `pii-consent.policy.spec.ts:43-51` (pins `PUBLICLY_DISCLOSED_FIELDS`), `pii-boundary.spec.ts:853-872` (GRANTED fixture needs a website), `support/consent-public.fixture.ts` (`capacityTons: 640`). Template-import sites `actor-import.service.ts:220, 675-686, 863` are not named either. | A J-5, B J-3 |
| JD-9 | `KpiBand` is `lg:grid-cols-5` with a "5 tiles" comment. `DashboardView.tsx:44-45, 186` mounts the capacity chart. Rendered check needed at 375/768/1440. | A J-6 |
| JD-10 | The NFR-3 grep will hit comments (`ProfileContact.tsx:20`, `useDashboardActors.ts`). The comment sweep is not named. | A J-7 |
| JD-11 | Missing premise row: `AdminActorUpdateDto` inherits from the create DTO via `PartialType`, so removing a field strips it on both. | A (P-1 note) |

### Premise Ledger verdicts (merged)

Confirmed by at least one judge at source: P-1, P-2, P-3, P-5, P-7 (41 and 56), P-14, P-15. Partly confirmed: P-9, P-10. Not re-run by either: P-6, P-8, P-11, P-13. P-4 and P-12 stay UNVERIFIED; neither judge could refute them. Refuted: none. Missing rows: admin scalar allowlist (JD-2), popup string render (JD-3), approval payload type (JD-5), DTO inheritance (JD-11).

### Contradictions between judges

None.

## Round-one correction

The user approved the correction on 2026-12-11 (*"si, continua como lo recomiendas, hasta que terminemos la tarea"*). Fixed in `design.md` §4 (website rule, `actors-admin.service.ts`, DTO, import, registrations rows), §5.1, §5.4, §9 (P-16 to P-20), §10 DD-1 and DD-4, §13. `requirements.md` FR-1 was amended (dated note in place).

| ID | Fix |
|---|---|
| JD-1 | Scheme check before any prefix. Stored form = parser `href`. Rejection cases moved before step 5. |
| JD-2 | `SCALAR_FIELDS` / `assertRequiredFieldsPresent` row and P-16. |
| JD-3 to JD-11 | As listed in the round-1 table: P-17 pure `WebsiteLink`; DD-4 hard gate; P-19; userinfo, IP, IDN, control characters, stored form; 255 on the stored form; P-20 consumers and import sites; `KpiBand` grid and `DashboardView`; comment sweep; P-18. |

## Scoped re-judgment (frozen ledger + fix delta)

| JD | Judge A | Judge B |
|---|---|---|
| JD-1, JD-2, JD-3, JD-5, JD-6, JD-7, JD-8, JD-10, JD-11 | closed | closed |
| JD-4 | partial: the task sketch bundled collection with publication | partial: same |
| JD-9 | partial: mobile orphan tile | partial: same |

Both judges walked 16 inputs through the new rule step by step with identical results, and found no severe issue. **Both: `VERDICT: PASS`.**

### New info findings and their disposition

These are warnings and suggestions, so they were not re-judged. The architect applied the ones both judges raised, after re-running the parser claims on Node 22.23.4 (`node -e` over `https:////x.org`, `https://./`, `https://x.org\@evil.com`, `https://münchen.de`, `HTTPS://X.ORG`, `https://a..b/`).

| ID | Finding | Judges | Disposition |
|---|---|---|---|
| RJ-1 | `https:////x.org` was listed as a rejection, but the parser collapses it to `https://x.org/` | B R-1, A R-4 | §13 now expects accept, stored `https://x.org/` (Node confirms) |
| RJ-2 | Three KPI tiles at `grid-cols-2` leave an orphan on mobile; captures at 375/768/1440 required | A R-1, B R-2 | `grid-cols-1 sm:grid-cols-3`; §13 names the three widths |
| RJ-3 | The count line said 17 verified; the ledger holds 18 + 2 | A R-3, B R-3 | Corrected to 18 |
| RJ-4 | The DD-4 gate had no separate task to gate | A R-2, B R-3 | §12 split website collection (T-2, T-3) from publication (T-5, T-6); §11 budget re-sized to 9 tasks |
| RJ-5 | "Hostname contains a dot" accepts `https://./` and `a..b` | A R-4, B R-4 | Rule now requires at least two non-empty labels (Node confirms both parse) |
| RJ-6 | How the `@Transform` reports a rejection | B R-5 | The transform leaves the raw value, so the validator emits the field error |
| RJ-7 | Scheme-less host with port (`example.org:8080`) is rejected | A R-5 | Added to the §13 table as an explicit rejection |

JUDGMENT: APPROVED ✅
