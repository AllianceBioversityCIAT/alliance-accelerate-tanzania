# Judgment Day — design of `enhancement/approximate-public-gps`

| Field | Value |
|---|---|
| Target | `design.md` (draft, 2026-12-10) against `requirements.md` and `proposal.md`; code at `40d8843` |
| Mode | judgment_day, blind dual review, read-only judges |
| Judges | Judge A and Judge B, both `sonnet` (the author is `opus`: author ≠ auditor) |
| Round | 1 |
| State | **approved** (round 1 corrected, scoped re-judgment CLEAN by both judges) |

## Ledger (frozen, round 1)

Confirmed = reported by both judges. Suspect = one judge; the architect's settling check is recorded.

| ID | Status | Severity | Finding | Judges | Settling evidence |
|---|---|---|---|---|---|
| JD-1 | **confirmed** | **SEVERE** | DD-2 claims float `Math.floor(39.2 / 0.1)` = 391. It is 392 (correct). The test table's edge cases (39.2, −6.9) also pass under the naive float floor, so the gate for "wrong cell on edges" does not discriminate. Real float failures exist: 36.3 → 362 (should be 363), 39.9 → 398 (should be 399). No negative-longitude case in the table, though Scenario 1.5 requires one. | A J-1, J-2 · B J-1, J-8 | Re-run: `node -e "Math.floor(39.2/0.1), Math.floor(36.3/0.1), Math.floor(39.9/0.1)"` → `392 362 398` |
| JD-2 | confirmed | WARNING | NFR-5 ("cell size is a one-constant edit") is false as designed: the frontend spread constants (`SPREAD_STEP` 0.012, `MAX_RINGS` 3) are independent. At PABRA's 0.05° option (half cell 0.025) ring 3 (0.036) leaves the cell and silently breaks FR-4. Nothing links the two. | A J-6 · B J-7 | Arithmetic: 0.036 > 0.025 |
| JD-3 | confirmed | WARNING | Budget unverifiable and internally inconsistent: "6 tasks / 9 rounds (1 per code task, 2 per doc task)" fits 3 code + 3 doc tasks, but the design describes at least 4 code tasks; T-5 is never referenced. | A J-7 · B J-9 | Design §1, §8.1, §11 |
| JD-4 | confirmed | WARNING / SUGGESTION | Markers are 18 px. Ring step 0.012° ≈ 17–18 px at zoom 11 and ≈ 9 px at zoom 10, so spread markers touch or overlap. FR-4 "each can be clicked" rests only on the HITL check. | A J-5 · B J-10 | `LeafletMap.tsx` `iconSize: [18, 18]` |
| JD-5 | confirmed | WARNING | Missing Premise Ledger rows for premises the design relies on (all checked clean by the judges): `/metrics` carries no gps; duplicate detection reads stored columns (§6 cites P-5, which is the zoom row); public-registration serializer has no gps; list ordering has no distance/bbox; seed points are not cell centres; no API cache layer. | A J-4 · B J-4, J-5 | Judges' greps (clean) |
| JD-6 | suspect → **settled true** | SEVERE (B) | P-6's citation as written does not reproduce: the quoted `grep -rnE "gps:"` lists 4 files and misses `pii-boundary.spec.ts` (`toEqual` at the list and detail checks) and `pii-consent.policy.spec.ts` (`describe('publicGps')`). Substance holds. | B J-2 | Architect re-run: the quoted pattern returns `actors.controller.spec.ts`, `actors.service.spec.ts`, `role-aware.serializer.spec.ts`, `consent-public.e2e.spec.ts` only |
| JD-7 | suspect → **settled true** | WARNING | §8.1 says "No dedicated `ConsentRecordPreview` test exists"; `frontend/components/consent/ConsentRecordPreview.test.tsx` exists (country/region only). | B J-3 | `ls frontend/components/consent/` |
| JD-8 | suspect → settled: **no edit, add a row** | WARNING (B) | The public privacy notice lists "GPS coordinates and other location information" (information collected) and "GPS coordinates where provided" (information the Registry may include). | B J-6 | `frontend/lib/content/legal/privacy.ts`: both lists describe what is **collected/held**, which stays true (stored exact GPS). Versioned legal copy (`v1.0`); not edited. Recorded as a premise row and a note for PABRA. |
| JD-9 | suspect → settled true | WARNING | Consumer sweep misses `ActorListItem.tsx`, which destructures `gps` (null check for the "no location" badge); the grep pattern cannot match a destructure. Harmless reader. | A J-3 | `ActorListItem.tsx`: `const { …, gps, … } = actor` |
| JD-10 | suspect → settled true | WARNING | Requirements §8 promise a test of the selection zoom; design §10 tests only `maxZoom`. Note: `frontend/CLAUDE.md` says Leaflet behaviour is unevaluable in jsdom; the cap should be a named constant asserted statically, plus the HITL check. | A J-8 | `frontend/CLAUDE.md`, *Map surfaces* |
| JD-11 | suspect | SUGGESTION | DD-4 ring rule ambiguous when n < 6k (2 markers: 180° apart or first 2 of 6 slots?); an actor's offset depends on the visible group, so it can change while a filter is active (Scenario 4.2 only needs "restore"). | A J-9 · B J-11 (different aspects) | Design DD-4 |
| JD-12 | info | — | Input with more than 7 decimals can round across an edge (39.19999996 → 39.25). Unreachable with `Decimal(10,7)` storage. | A J-10 | — |

**Counts:** confirmed 5 (1 severe, 4 warning) · suspect 6 (1 severe settled true, 4 warning, 1 suggestion) *(corrected 2026-12-11 at validation, W-7: read "suspect 7 … 5 warning"; the suspects are JD-6…JD-11)* · contradictions 0 · info 1.

**Premise Ledger tally (both judges):** 10 confirmed, 1 citation not reproducing (P-6), 0 contradicted on substance, 0 not re-run.

**Verified clean by both judges:** every arithmetic example; integer-unit floor exact for negatives and edges; ring geometry (36 markers, 0.036° < 0.05°); `publicGps` sole producer; no leak through ordering, filters, popup, badge or `fitBounds`; determinism argument sound; ADR-019 free; dated-note precedent on ADR-013 exists; consent-view equality preserved; every FR scenario and clause has a design element.

## Correction (round 1)

User decision 2026-12-10: **Fix and Re-judge** (option 1). The fix covered the confirmed severe JD-1 and, as architect adjustments the user approved with it, JD-2…JD-11. JD-12 was recorded only.

| ID | Fix delta |
|---|---|
| JD-1 | design §4 DD-2 and §8 DD-2 row: example corrected to 36.3 → 362, 39.9 → 398. §10 unit table adds float-breaking edges 36.3 → 36.35 and 39.9 → 39.95 (the falsifier for a naive float floor) and negative longitude −17.4467 → −17.45. requirements §8 defect row reworded. |
| JD-2 | design §4 DD-3, §5.2 "Cell-size mirror", §8 DD-3 row: frontend mirror `PUBLIC_GPS_CELL_DEGREES` in `frontend/lib/geo/public-gps.ts`; spread distances derived from it; backend parity test reads the real frontend file. requirements NFR-5 amended (dated note). |
| JD-3 | design §11: tasks named T-1…T-6, LOC per task (≈ 400 total), rounds 4 × 1 + 2 × 2 + 1 margin = 9. |
| JD-4 | design §5.2: `SPREAD_STEP = 0.15 × cell` (0.015°, ≈ 22 px at zoom 11 vs 18 px markers); outer ring 0.45 cells; overlap at zoom ≤ 10 and high latitudes accepted for HITL. |
| JD-5 | design §12: rows P-12 (metrics), P-13 (duplicate detection; §6 now cites it), P-14 (public-registration serializer), P-15 (ordering), P-16 (no API cache), P-17 (seed points are not centres). |
| JD-6 | design §12 P-6: citation replaced with the pattern actually run, with counts per file and a dated correction note. |
| JD-7 | design §8.1: `ConsentRecordPreview.test.tsx` recorded as existing (dated correction note). |
| JD-8 | design §12 P-18: privacy notice row; no edit to versioned legal copy. |
| JD-9 | design §12 P-8: `ActorListItem.tsx` destructure added. |
| JD-10 | design §5.2: `PUBLIC_MAP_MAX_ZOOM` constant in `map-constants.ts`, constants test + static read of `LeafletMap.tsx` + HITL; §8.1 and requirements §8 row updated. |
| JD-11 | design §5.2: last occupied ring spaces markers evenly (n = 2 → 180°); offset depends on visible group, stated. |

Correction closure: forward grep of the superseded values (`39.2 `, `391`, `0.012`, `one constant`, `one-constant`) over the spec folder returns only the dated correction notes. `proposal.md` OQ-1 ("One constant, easy to change later") is kept intentionally: the proposal is the approved intent record; the binding statement is NFR-5 as amended.

## Scoped re-judgment (round 1)

Both judges, blind, over the frozen ledger plus the fix delta only.

| Judge | JD-1…JD-11 | New defects | Verdict |
|---|---|---|---|
| A | all RESOLVED | NEW-1 (SUGGESTION): design §1 `Backend policy` row still said "one exported constant". NEW-2 (SUGGESTION): P-8's extra grep also matches `.next` build-cache files without `--include` | CLEAN |
| B | all RESOLVED | NEW-1 (SUGGESTION): same §1 wording. NEW-2 (SUGGESTION): escaped `\|` in quoted greps is not copy-pastable; P-16's 30-frontend exclusion is a manual filter | CLEAN |

Both reproduced every new number and every new or changed citation (P-6, P-8, P-12…P-18). No SEVERE item.

**Post-verdict editorial (not re-judged, both judges' NEW-1):** design §1 row now reads "one exported constant per package, held equal by a parity test (NFR-5, as amended)". NEW-2 left as recorded: cosmetic, the citations reproduce.

JUDGMENT: APPROVED ✅
