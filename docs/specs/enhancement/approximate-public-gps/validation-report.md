# Validation Report — Show only an approximate location in public (PABRA comment 2b)

> **Verdict (after remediation, 2026-12-11): PASS with deferred items — archive-ready.** Every FAIL and every in-scope WARN is fixed (§11.1), and an independent Reviewer passed the remediation diff. W-5 and W-10 move to `/akili-archive`.
>
> **Verdict at first run: WARN — not archive-ready until 2 documentation FAILs are fixed.**
> The code meets every requirement. Builds and both test suites are green, and the browser check passed. The two FAILs are false statements in the documents: the branch base commit in `execution.md`, and TRD §8, which says the consent page shows the GPS point. A future agent would act on both. Each needs a one-line edit, and no code changes.

## 1. Document Control

| Field | Value |
|---|---|
| Spec path | `docs/specs/enhancement/approximate-public-gps/` |
| Branch / tip | `enhancement/approximate-public-gps` @ `faeb3d6` (PR #97 → `staging`) |
| Base | `40d8843` (`origin/staging`, from the branch reflog). `execution.md` says `c681bcf`: see F-1 |
| Date | 2026-12-11 |
| Validator | Claude Code `claude-opus-5-5`, plus 3 independent read-only validators (`akili-reviewer` → `opus`), one per dimension, each told not to defer to the spec's framing (root `CLAUDE.md` § Validation dispatch, KZ-012) |
| Author ≠ auditor | Implementer was `sonnet`. The validators ran in fresh contexts with no access to the Leader's conclusions |
| Deliverable / AI Agent | software / no (no eval gate) |

## 2. Summary

| Area | Result | Detail |
|---|---|---|
| Task completion | PASS | 6/6 `[x]`, each with evidence and a Reviewer PASS; T-4 also has HITL |
| File existence | PASS | All design files present; `CoordinatePickerMap.tsx` and `backend/prisma/` untouched |
| Build integrity | PASS | Backend build, frontend build and frontend `tsc` exit 0; lint clean in both packages |
| Requirement coverage | PASS with 2 WARN | Every scenario and clause has an owner and evidence; FR-5 5.1 and the FR-3 3.1 framing clause lack a test that would go red |
| Factual claims vs code | PASS | 28 claims checked: all true or superseded as expected |
| Consistency across documents | **FAIL** (2) + 6 WARN | F-1 base commit; F-2 TRD §8 consent page |
| Constitution impact | WARN | `frontend/CLAUDE.md` § Map surfaces omits the zoom cap, `public-gps.ts` and the parity rule. Pending `/akili-archive` |

**Remediation items:** 2 FAIL · 10 WARN · 6 advisory.

## 3. Task Completion

| Task | Status | Evidence | Result |
|---|---|---|---|
| T-1 projection + unit table | `[x]` | Reviewer PASS attempt 1; falsifiers reddened | PASS |
| T-2 HTTP boundary | `[x]` | Reviewer PASS attempt 1; by-value absence checks | PASS |
| T-3 screens | `[x]` | Reviewer PASS attempt 1; red cases inverted on a non-null-`gps` actor | PASS |
| T-4 map cap + spread | `[x]` | Reviewer PASS attempt 1; HITL PASS 2026-12-11 (`execution.md` T-4) | PASS |
| T-5 PRD + UX | `[x]` | Reviewer PASS attempt 3 | PASS |
| T-6 TRD + ADR-019 | `[x]` | Reviewer PASS attempt 2 | PASS |

## 4. File Existence

All 12 code files named by design §4–§5 and tasks.md exist.

- `formatHemisphericPair` has 0 references in `frontend/`: it was deleted as design §5.1 planned.
- `CoordinatePickerMap.tsx` has no diff against the base (FR-3 3.3).
- No new migration: the newest is `20261008200000_add_actor_country` (FR-5 5.3).

## 5. Build Integrity

All gates ran on 2026-12-11 at `faeb3d6`. The dev servers were stopped during the builds.

| Gate | Result |
|---|---|
| `cd backend && npm run build` | exit 0 |
| `cd frontend && npm run build` | exit 0 (static export) |
| `cd frontend && npx tsc --noEmit` | exit 0 |
| `cd backend && npx eslint "{src,test}/**/*.ts" --quiet` | clean |
| `cd frontend && npm run lint` | 0 errors |
| `cd frontend && npm test -- --silent` | 139 suites, **2120/2120** passed |
| `cd backend && npm test -- --silent` | **1939/1940**. The one failure is pre-existing and Windows-only (see below) |
| `./infra/scripts/validate.sh`, `infra/scripts/tests` | Not run: the spec changes no `infra/` file |
| Environment boot (`docs/infrastructure.md` §6) | PASS: `/api/v1/health` returns `ok`; the web answers on `:3000` |

The backend failure is `consent-evidence-immutability.spec.ts` › *the owners live in exactly the expected files*. The test expects `consent-requests/…` and Windows returns `consent-requests\…`. NFR-4 already names this test as failing on Windows on `staging`. This spec does not touch it.

## 6. Requirement Coverage

The coverage validator checked closure clause by clause and quoted each clause. AI Agent is `no`, so there is no eval gate.

| Clause | Owner | Test that goes red if violated | Result |
|---|---|---|---|
| 1.1 list = cell centre · BUT no exact value in body | T-1/T-2 | `pii-consent.policy.spec.ts` table; `pii-boundary.spec.ts` `res.text` not.toContain | PASS |
| 1.2 detail = list | T-2 | `pii-boundary.spec.ts` detail by value | PASS |
| 1.3 consent view · AND IT MUST equal detail after accept | T-2 | `consent-public.e2e.spec.ts` preview-equals-detail | PASS |
| 1.4 determinism · BUT no randomness | T-1 | 25 repeated calls compared with deep-equal (pure function, no request input) | PASS |
| 1.5 sign/edge, half-open · AND IT MUST within half a cell | T-1 | Table incl. 36.3, 39.9, −6.9, 36.2999999, −6.9000001; integer sweep across zero. Recomputed by hand | PASS |
| 1.6 null cases | T-1 | Null and non-`GRANTED` cases | PASS |
| 2.1 / 2.2 no coordinates · BUT other rows kept | T-3 | `ProfileView.test.tsx`, `ConsentRecordPreview.test.tsx`, `consent/page.test.tsx` (non-null `gps`) | PASS |
| 2.3 formatter sweep | T-3 | grep: 0 | PASS |
| 3.1 cap ≤ 11 | T-4 | `map-constants.test.ts` static read + HITL | PASS |
| 3.1 AND IT MUST frame every located actor on first load | T-4 | **No test.** Code keeps `fitBounds` on `gps`. The max fan offset 0.045° ≈ 33 px at `FIT_MAX_ZOOM` 10 is less than the 40 px padding. On 2026-12-11 the first `/map` load (real data) framed all 3 located actors, but the HITL entry does not record it | **WARN (W-1)** |
| 3.2 one marker each · BUT none dropped | T-4 | `public-gps.test.ts` (40 → 40 positions); HITL 7 → 7 | PASS |
| 3.3 picker unchanged | T-4 | Diff check only | PASS |
| 4.1 distinct · AND IT MUST within half a cell | T-4 | `public-gps.test.ts` n = 3/6/7/36; 0.45-cell bound; HITL 3 real clicks | PASS |
| 4.2 stable · BUT no randomness | T-4 | Shuffle and id-order cases | PASS |
| 4.3 lone actor on its point | T-4 | n = 1 cases | PASS |
| 5.1 admin read is exact | T-2 | **No by-value test.** Admin e2e checks are shape-only, so returning cell centres from `admin-actor.serializer.ts` would stay green. The code is correct (`toNullableNumber` of the stored columns) | **WARN (W-2)** |
| 5.2 duplicate detection unchanged | T-1/T-2 | Existing duplicate-detection specs (near points in one cell) stay green | PASS |
| 5.3 no migration | all | Inspection | PASS |
| 6.1 grep sweep · 6.2 baselines agree · BUT archive/kaizen untouched | T-5/T-6 | Own grep: 6 hits, all historical/dated, admin-only, or rejected alternatives | PASS |
| NFR-1…NFR-5 | T-1/T-2/T-4 | Table; one backend definition; non-centre seeds; gates green; parity spec fails closed | PASS |

There is no `test-report.md`: `/akili-test` was not run. Coverage was verified directly.

## 7. Linting & Code Quality

Lint is clean in both packages. The 4R findings below are **advisory**: they do not drive the verdict.

| # | Lens | Finding |
|---|---|---|
| A-1 | readability | `public-gps.ts` derives the spread step in two places (exported `SPREAD_STEP` at `:25`, in-function at `:55`). A caller passing a non-default `cell` gets a step different from `SPREAD_STEP` (Reviewer advisory, T-4) |
| A-2 | risk | The literal "0.1°" appears in prose: PRD AC-3/OQ-3, UX, TRD ×7 and the `lib/api/actors.ts` comment. If PABRA OQ-1 changes the cell size, none of these sites is in ADR-019's change list |
| A-3 | reliability | 1.4 has no HTTP-level repeat test. It holds by construction |
| A-4 | readability | In `execution.md` T-4, "task held `[~]`" is not marked superseded, and the "6/6" tally comes before the T-5/T-6 sections (date order, not list order) |
| A-5 | readability | `judgment.md` "verified clean" still quotes the pre-JD-4 ring geometry (0.036°) |
| A-6 | UX (pre-existing) | `/dashboard` map: the legend covers the Leaflet zoom buttons (HITL follow-up F1). Coastal cell centres can fall in water (F2) |

## 8. Design Conformance

| # | Result | Finding | Where | Remediation |
|---|---|---|---|---|
| **F-1** | **FAIL** | The base commit is wrong. `execution.md` says the branch is "from `staging`, `c681bcf`". The reflog shows it was created from `origin/staging` at **`40d8843`** (design §12 also says `40d8843`). `c681bcf` is the stale local `staging`, before the CI/CD and `remove-dashboard-download` merges. The "no new failure vs `staging`" baselines in T-2…T-4 were taken in a `c681bcf` worktree. The conclusion still holds, because today's runs at `HEAD` are green apart from the documented Windows test. The cited baseline commit is still wrong | `execution.md` header + T-2/T-3/T-4 baseline lines | Correct the header to `40d8843 (origin/staging)` with a dated note. Note that the baselines were measured at `c681bcf` and superseded by the 2026-12-11 run at `faeb3d6` |
| **F-2** | **FAIL** | TRD §8 says the consent page "shows exactly what an Accept would publish, the approximate GPS point included". FR-2 2.2 removed the Coordinates row, so the page renders no GPS; only the API payload carries it. An agent could put the row back to satisfy the TRD | `docs/trd/trd.md` §8 (L292) | Reword: the response carries the approximate point (ADR-019); the page does not render coordinates (FR-2) |
| W-3 | WARN | ADR-019 part (1) says a non-`GRANTED` actor "is still `gps: null`". On `POST consent/view`, the actor is non-`GRANTED` and gets the cell centre, because it is projected as if granted | `trd.md` L454 | Add "on the list and detail reads; the token-bearer view projects it as if granted (ADR-018)" |
| W-4 | WARN | ADR-019 writes "(proposal R-2; …)" but bare "(R-3; …)" and "(R-4)", which are *design* R-3/R-4 (Reviewer advisory A1, unfixed). T-6 Scope also says bare "R-2" | `trd.md` L454; `tasks.md` L95 | Qualify each as "design R-n" or "proposal R-n" |
| W-5 | WARN | ADR-004's Status column still reads "Accepted", while ADR-003's precedent writes "Superseded in part by …" | `trd.md` L438–439 | Settle the convention (kaizen) and apply it |
| W-6 | WARN | The final LOC is **+576**, not +575: T-6 is +8/−7 = +1 | `execution.md` T-6 running totals | Correct the totals |
| W-7 | WARN | `judgment.md` says "suspect 7 (1 severe, 5 warning, 1 suggestion)". JD-6…JD-11 are 6: 1 severe, 4 warning, 1 suggestion | `judgment.md` L30 | Correct the count |
| W-8 | WARN | OQ-2 was resolved in design §5.1, but requirements §10 still lists it as open | `requirements.md` §10 | Mark resolved (2026-12-10, design §5.1) |
| W-9 | WARN | T-6 Verify still says "byte-identical to `staging` … only additions". It was run as an exact-prefix check against `HEAD` | `tasks.md` T-6 | Add a dated note |

The consistency validator confirmed these: all figures (cell, zoom, rings, radii, budget, review rounds = 9, 18 premises, ADR-019 ×8); the Staff → Admin correction closed in every spec and baseline site; and ADR-004/ADR-013 only appended to. The final behaviour matches proposal Option C and its non-goals.

### Design Review (UI)

This is not a UI-heavy spec. No new visual element was added: the markers, popup and legend are unchanged (design §5.2). The `impeccable-bridge` detector gate was not run. The UI evidence is the HITL browser check (T-4) on `/map` and `/dashboard`:
- zoom capped at 11;
- selection centres the marker;
- 7 markers on rings at 0.0151° / 0.0302°, each clickable;
- no console errors.

## 9. Test Evidence Summary

| Kind | Evidence |
|---|---|
| Unit (backend) | Projection table, determinism, half-cell bound, even-units constraint, parity spec |
| HTTP (backend) | `pii-boundary.spec.ts` by-value absence on list/detail; `consent-public.e2e.spec.ts` preview = detail |
| Unit (frontend) | Spread (n = 1…40, bound, shuffle, cell 0.05 derivation), constants, static read of `LeafletMap.tsx`, screen absence tests |
| Falsifiers | Every T-1…T-4 falsifier reddened, as quoted in `execution.md` |
| HITL | 2026-12-11. The user checked the zoom by eye; the Leader ran the rest in Chrome at the user's request. Real data (4 recovered actors) plus the synthetic seed |
| Gaps | W-1 (first-load framing not recorded), W-2 (no by-value admin test) |

## 10. Agent Guide / Constitution Impact

| Item | Result |
|---|---|
| `frontend/CLAUDE.md` § Map surfaces omits `PUBLIC_MAP_MAX_ZOOM`/`ACTOR_ZOOM`/`FIT_MAX_ZOOM`, `lib/geo/public-gps.ts` and the frontend↔backend cell-size parity rule (`public-gps-parity.spec.ts`). Nothing it says is false. Its `AGENTS.md` mirror needs the same change | WARN (W-10). Pending `/akili-archive` |
| Root `CLAUDE.md`/`AGENTS.md` Skill Map cites the retired `nestjs-expert` | Carried to archive (`execution.md`) |
| UX §4 "Actor Form \| Staff / Admin", which predates this spec | Carried to archive |
| `## Module Guides` index | No change needed |

## 11. Remediation

| Priority | Item | Type | Effort |
|---|---|---|---|
| 1 | F-1 base commit in `execution.md` | doc edit | small |
| 2 | F-2 TRD §8 consent-page wording (fix W-3 in the same edit) | baseline edit, needs a Reviewer | small |
| 3 | W-2 by-value admin GPS assertion in `admin-actors.e2e.spec.ts` (seed −3.3869/36.683) | test | small |
| 4 | W-1 record the first-load framing observation in the T-4 HITL entry | doc edit | trivial |
| 5 | W-4, W-6, W-7, W-8, W-9 | doc edits | trivial |
| 6 | W-5 ADR Status convention, W-10 `frontend/CLAUDE.md` | `/akili-archive` (Constitution Sync, kaizen) | small |
| — | A-1…A-6 | advisory; follow-ups | — |

### 11.1 Remediation status (2026-12-11, same day)

The user chose "fix everything that does not belong to archive".

| Item | Status | What changed |
|---|---|---|
| F-1 | Fixed | `execution.md` header: base `40d8843 (origin/staging)`, with a dated note. The `c681bcf` baselines are superseded by the 2026-12-11 runs at `faeb3d6` |
| F-2 + W-3 | Fixed | TRD §8: the response carries the approximate point and the page renders no coordinates (dated). ADR-019 part (1): the token-bearer view projects as if granted (ADR-018) |
| A-12 (UX) | Fixed | UX components list: `ConsentRecordPreview` leaves out `gps` (dated) |
| W-1 | Fixed | Fresh `/map` load (real data): tile zoom 8, all 3 located markers inside the map. Added to the T-4 HITL entry |
| W-2 | Fixed | New test `admin-actors-crud.e2e.spec.ts` › *returns the exact stored GPS point to Admin, not the public cell centre (FR-5 5.1)*. Falsifier: admin serializer `gpsLatitude: -3.35` → `Expected: -3.3869 / Received: -3.35`, `1 failed`; reverted clean. Suite 88/88 |
| W-4 | Fixed | ADR-019 "design R-3", "design R-4"; T-6 Scope "proposal R-2" |
| W-6 | Fixed | LOC +576 in the T-4 and T-6 running totals (dated) |
| W-7 | Fixed | `judgment.md`: suspect 6 (1 severe, 4 warning, 1 suggestion) (dated) |
| W-8 | Fixed | `requirements.md` OQ-2: resolved 2026-12-10 (design §5.1) |
| W-9 | Fixed | `tasks.md` T-6 Verify: dated note on how the check was really run |
| A-4 | Fixed | T-4 "task held `[~]`" marked as superseded by the HITL PASS |
| W-5, W-10 | Deferred | `/akili-archive` (ADR Status convention via kaizen; `frontend/CLAUDE.md` + `AGENTS.md` § Map surfaces) |
| A-1, A-2, A-3, A-5, A-6 | Open (advisory) | Follow-ups; A-6 is in Jira ATP-104 |

**Correction closure:**
- **Forward sweep.** I searched for "suspect 7", "approximate GPS point included", "exact GPS included" and OQ-2 across the spec folder and the baselines. The remaining hits are pre-change baseline descriptions (requirements §3, proposal P-3, design §8.1), the T-6 falsifier text, or this report quoting the finding: all records of their time.
- **Backward sweep.** UX §4 "Consent Response" describes the record that will be published and does not claim a coordinates row, so it is unchanged.

## 12. Archive Readiness Recommendation

**Archive-ready (updated 2026-12-11).** The remediation in §11.1 closed F-1, F-2 and the in-scope WARNs. Reviewer (`opus`) PASS on the remediation diff, with two advisories applied: TRD §8 says "except `id` and the point", and the W-1 bullet names who observed it. W-5 and W-10 are carried to archive.

*At first run:* Fix F-1 and F-2 (with W-3) first: they are false statements in a constitutional baseline and in the audit trail. W-1, W-2, W-4 and W-6…W-9 are small enough to close in the same pass. W-5 and W-10 belong to `/akili-archive`. After that the spec is archive-ready:

```text
/akili-archive enhancement/approximate-public-gps
```
