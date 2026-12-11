# Archive Summary — Show only an approximate location in public (PABRA comment 2b)

> **Delivered.** Public reads return the centre of the actor's 0.1° cell, never the stored point, and only `Admin` reads exact GPS. The public map stops at zoom 11 and fans out actors that share a cell, and no public screen prints coordinates. 6/6 tasks are done and validation passed after remediation. PR #97 (→ `staging`) is open, and Jira ATP-104 stays In Progress until merge.

## 1. Document Control

| Field | Value |
|---|---|
| Spec | `enhancement/approximate-public-gps` |
| Jira | ATP-104 (epic ATP-102) |
| Branch | `enhancement/approximate-public-gps`, from `origin/staging` `40d8843` |
| PR | #97 → `staging` |
| Archived by | Claude Code `claude-opus-5-5` |
| Approval Mode | gated |

## 2. Original Spec Path

`docs/specs/enhancement/approximate-public-gps/`

## 3. Archive Date

2026-12-11 → `docs/specs/archive/2026-12-11-enhancement--approximate-public-gps/`

## 4. Final Status

| Gate | Result |
|---|---|
| Tasks | 6/6 `[x]`, each with a Reviewer PASS; T-4 also has HITL PASS (2026-12-11) |
| Validation | PASS with deferred items. At first run: 2 FAIL / 10 WARN; all in-scope findings fixed the same day, and the remediation diff got a Reviewer PASS |
| Tests | Frontend 2120/2120. Backend 1940/1941 after the new FR-5 5.1 test; the one failure is the Windows-only `consent-evidence-immutability.spec.ts` that predates this spec |
| Build / lint | Backend and frontend build exit 0; frontend `tsc` exit 0; lint clean |

## 5. Requirements Delivered

| Requirement | Delivered as |
|---|---|
| FR-1 public reads approximate | `publicGps` (`backend/src/common/pii-consent.policy.ts`) returns the cell centre, using integer 10⁻⁷ arithmetic over half-open cells. The list, detail and consent-view reads inherit it |
| FR-2 no coordinate text | "Coordinates" rows removed from `ProfileLocation` and `ConsentRecordPreview`; `formatHemisphericPair` deleted |
| FR-3 map cap | `PUBLIC_MAP_MAX_ZOOM = 11` passed to the `L.map(` options; `fitBounds` still uses `gps`; the picker is untouched |
| FR-4 shared points selectable | `spreadSharedPoints` (`frontend/lib/geo/public-gps.ts`): rings of 6k at k × 0.15 cell, ≤ 3 rings, sorted by id, deterministic |
| FR-5 exact where needed | Admin serializer and duplicate detection read the stored columns; a by-value admin test was added at validation |
| FR-6 baselines | PRD OQ-3/AC-3, UX jitter item, TRD Disclosure set / §8 / QA-1/QA-2, **ADR-019** (supersedes ADR-004 in part) |
| NFR-1…NFR-5 | Irreversible projection; one backend change point; HTTP by-value boundary; gates green; cell-size parity spec |

## 6. Files Changed Summary

Code and tests: +723 / −135 lines vs `40d8843` (net +588; the budget overrun was measured as +576 by the T-1…T-6 per-task numstat).

| Area | Files |
|---|---|
| Backend | `pii-consent.policy.ts` (+ spec), `public-gps-parity.spec.ts` (new); test updates in `role-aware.serializer.spec.ts`, `actors.service.spec.ts`, `pii-boundary.spec.ts`, `consent-public.e2e.spec.ts`, `admin-actors(.crud).e2e.spec.ts` |
| Frontend | `lib/geo/public-gps.ts` (+ test, new), `components/map/map-constants.ts` (+ test), `LeafletMap.tsx`, `ProfileLocation.tsx`, `ConsentRecordPreview.tsx`, `lib/geo/coordinates.ts` (formatter removed), `lib/api/actors.ts` (comment) |
| Baselines | `docs/prd.md`, `docs/ux-ui/design.md`, `docs/trd/trd.md` |

## 7. Test Evidence Summary

- **Unit:**
  - the projection table, with negative values, on-edge values and the float-breaking edges 36.3 / 39.9;
  - determinism;
  - the half-cell bound;
  - the even-units constraint;
  - the spread for n = 1…40;
  - the zoom constants;
  - a static read of `LeafletMap.tsx`.
- **HTTP:** by-value absence of the stored coordinates on the list and detail reads; consent preview = detail after accept; Admin read exact (FR-5 5.1).
- **Falsifiers:** every falsifier in T-1…T-4 and the validation W-2 falsifier went red.
- **HITL (2026-12-11, local stack, real and synthetic data):**
  - zoom capped at 11 on `/map` and `/dashboard`;
  - the first load frames every located actor;
  - selection centres the marker;
  - 7 actors in one cell sit on rings at 0.0151° / 0.0302°, each clickable.

## 8. Validation Summary

There was no `test-report.md`: `/akili-test` was not run, which validation accepted. Three independent validators ran: clause coverage, cross-document consistency, and claims against the code.

The two FAILs were both documentation:
- the wrong base commit in `execution.md`;
- TRD §8 claiming the consent page shows the GPS point.

Both were fixed, along with W-1…W-4 and W-6…W-9. See `validation-report.md` §11.1.

## 9. Accepted Warnings Or Follow-Ups

| Item | Where it goes |
|---|---|
| W-5 ADR-004 Status column vs the ADR-003 "superseded in part" convention | Kaizen pending item (`trd-adr`) → apply on `main` |
| W-10 `frontend/CLAUDE.md` + `AGENTS.md` § Map surfaces omit the zoom cap, `public-gps.ts` and the parity rule | Kaizen pending item (`guide-sync`) → apply on `main` |
| Root `CLAUDE.md`/`AGENTS.md` Skill Map cites the retired `nestjs-expert` | Kaizen pending item (`factual-sweep`) |
| `/dashboard` map: the legend covers the zoom buttons (pre-existing) | Follow-up; recorded in Jira ATP-104 |
| Coastal or lakeshore cell centres can fall in water (≤ ≈ 7 km) | Question for PABRA; recorded in Jira ATP-104 |
| PABRA OQ-1 (cell size) is still open; "0.1°" appears as a literal in prose (validation A-2) | PABRA decision; when it lands, update the prose sites with the constants |
| UX §4 "Actor Form \| Staff / Admin" contradiction (pre-existing) | Follow-up outside this spec |
| `D:/wt-gps-baseline` worktree (checked out on the stale local `staging`) | Remove when no longer needed |
| After merge: deploy the backend before the frontend; tell PABRA the cell size and that earlier points cannot be recalled; ATP-104 → Done | Release steps (tasks.md § After merge) |

## 10. Historical Notes

- **Approach:** proposal Option C (server grid snap + client spread + zoom cap), chosen over HMAC jitter and region centroids (ADR-019, alternatives).
- **Budget:** LOC came in at +576 against ≈ 400. The user accepted the tripwire on 2026-12-10, and review rounds landed at 9 of ≈ 9.
- **Staff → Admin correction:** the spec first said `staff` reads exact GPS, which was false. The T-5 Reviewer caught it, and it was corrected in every spec and baseline site.
- **Production data:** at validation the production database held 0 actors. The last 4, loaded by the user team, were deleted on 2026-11-25, according to the audit log in the 2026-11-24…12-04 backups. Local HITL used those 4 actors, rebuilt from the backup and the audit snapshots, plus the 436-actor synthetic seed.
- **Baseline worktree:** the baseline worktree was built from the stale local `staging` (`c681bcf`). Validation F-1 caught it.
- **Post-validation SonarCloud fix:** PR #97 raised `typescript:S3358` (nested ternary in the `spreadSharedPoints` sort). Commit `b04d421` moved it to an ordinal `compareIds`, with the same order. Its 20 tests, `tsc` and lint all pass.

## 11. Diagrams

None. The spec has no `diagrams/` folder, and the PRD, UX and TRD baselines carry no diagram slot that this change made stale.
