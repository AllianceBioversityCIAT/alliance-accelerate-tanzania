# Validation Report — PABRA display changes

## 1. Document Control

| Field | Value |
|---|---|
| Spec | `enhancement/pabra-display-changes` |
| Date | 2026-12-12 |
| Validator | Leader (opus, T3 role) + 3 parallel read-only dimension validators (opus): clause coverage · decision consistency · claims vs code |
| Implementation range | `95bdfec..ecca003` (9 commits, 142 files, +3,296 / −1,807) |
| Implementer model | sonnet (author ≠ auditor holds) |

> **Remediation status (2026-12-12): closed.** B1 and F1 fixed; F2–F9 corrected with dated amendments; Reviewer PASS on round 2. See execution.md, "Validation Remediation (2026-12-12)". The original findings below are kept as recorded. Accepted residuals: T-8 captures not durable, 375 px not re-run in the browser, three T-8 visual advisories for a separate proposal, legal copy OQ-7.

## 2. Summary

**Verdict: NOT archive-ready — 2 FAIL, 13 WARN.** The behaviour the spec asked for is in place and holds in the running app: websites are published for consented actors, additional types are absent from every public read, and capacity is absent from every screen and response the spec covers. All gates are green except the one pre-existing Windows-path failure.

The two FAILs are small and textual, but each one makes an approved statement false:

| # | Finding | Fix size |
|---|---|---|
| F1 | FR-5 says no admin **screen** shows capacity, but the admin audit-history panel renders pre-retirement `capacityTons` rows verbatim. The 2026-12-11 exception covered responses only. The PRD and TRD repeat the unamended claim. | Spec + baseline wording (or a code task to hide retired keys) |
| B1 | The dashboard "Actors by type" chart still says *"An actor can have several types, so the bars can add up to more than the total number of actors."* After T-4/T-6 the chart counts the main type only, so the sentence is now false on a public screen. Found in the browser; no validator or test caught it. | One line in `ActorTypeChart.tsx` + its test |

## 3. Task Completion

| Task | Status | Evidence in `execution.md` | Result |
|---|---|---|---|
| T-1 Other crops on profile | `[x]` | 2 attempts, Reviewer PASS, `fed199c` | PASS |
| T-2 Backend accepts website | `[x]` | PASS, `a048c48` | PASS |
| T-3 Website in forms | `[x]` | PASS, `9c3e83a` | PASS |
| T-4 Hide additional types (backend) | `[x]` | 2 lens Reviewers PASS, `a6e8075` | PASS |
| T-5 Publish website on public reads | `[x]` | PASS, `be94ba1` | PASS |
| T-6 Public renders: website for types | `[x]` | 2 attempts, PASS, `d416a0c` | PASS |
| T-7 Retire capacity (backend) | `[x]` | PASS, `ec39dcd` | PASS |
| T-8 Retire capacity (frontend) | `[x]` | 2 lens Reviewers PASS, `595a8b4` | PASS |
| T-9 Baselines, guides, seeds | `[x]` | 2 attempts, PASS, `ecca003` | PASS |

## 4. File Existence

Confirmed against disk by the claims validator (about 45 claims, 0 mismatches):

- Deleted as designed: `CapacityRangeControl.tsx`, `CapacityByCountryChart.tsx`, `ProfileCapacity.tsx`.
- Created: `frontend/components/common/WebsiteLink.tsx` (+ test), `backend/src/common/website.ts`, migration `20261211161458_add_actor_website` (single `ADD COLUMN website VARCHAR(255) NULL`), `backend/src/prisma/seed-data.spec.ts`.
- `capacityTons` column retained in `schema.prisma:69` with the retirement comment.
- **WARN (F3):** `design.md:103` / `tasks.md:131` describe removing a capacity column from `ActorsTable`; that column never existed (`execution.md:253`). Spec text is wrong, code is right.

## 5. Build Integrity

Run 2026-12-12 on a quiet tree (no delegated agent active):

| Package | Command | Result |
|---|---|---|
| backend | `npm test -- --silent` | 111/112 suites, 2075/2076 tests. The single failure is pre-existing (`consent-evidence-immutability.spec.ts` › "the owners live in exactly the expected files", Windows `\` separators; identical on `staging`) |
| backend | `npx eslint "{src,test}/**/*.ts" --quiet` | exit 0 |
| backend | `npm run build` | exit 0 |
| frontend | `npm test -- --silent` | 142/142 suites, 2140/2140 tests |
| frontend | `npm run lint` | exit 0 (2 pre-existing `no-img-element` warnings in test files) |
| frontend | `npx tsc --noEmit` | exit 0 |
| frontend | `npm run build` | exit 0, static export |

**Environment boot smoke:** native MySQL80 running; API `GET /api/v1/health` → 200 on :3001; frontend `next dev` → 200 on :3000. PASS.

## 6. Requirement Coverage

The coverage validator found **38 clause rows: 33 PASS, 5 WARN, 0 orphans.** Every scenario and every `BUT` / `AND IT MUST` / `MUST NOT` clause, including the dated amendments, has an owning task, code, and a test it judged discriminating.

| Requirement | Result | Note |
|---|---|---|
| FR-1 Website intake (1.1–1.6, NFR-2) | PASS / WARN | WARN (F6): FR-1 exempts the partner import but scenarios 1.2/1.3 say "any intake path". The partner-import exemption is only enforced by absence of code |
| FR-2 Website published (2.1–2.5) | PASS / WARN | WARN (F7): amended 2.3's `AND IT MUST open in a new tab` now literally applies to the plain-text consent preview |
| FR-3 Additional types hidden (3.1–3.5) | PASS / **FAIL (B1)** | Behaviour PASS (browser-verified). The chart footnote contradicts 3.3. WARN: 3.2's e2e test depends on the mock evaluating a relation `some` filter; the unit test is the sure discriminator |
| FR-4 Other crops on profile (4.1–4.4) | PASS | |
| FR-5 Capacity retired (5.1–5.7) | PASS / **FAIL (F1)** | Responses PASS. Admin audit-history **screen** still shows old `capacityTons` rows; FR-5 text says no admin screen does |
| FR-6 Baselines truthful (6.1–6.2) | WARN | PRD:17/56 and TRD:85 carry the unamended "no screen" claim (F1); TRD QA-1 says website is "**the**" published organisational field (F9) |
| NFR-1 PII boundary | PASS | `pii-boundary.spec.ts` covers types, website, capacity |
| NFR-3 No capacity in production code | PASS | 0 production hits (validator grep, backend and frontend) |
| NFR-4 Template v7 | PASS | |
| NFR-5 Gates green | PASS | §5 above, independent re-run |

`AI Agent` row absent → no eval gate.

## 7. Linting & Code Quality

Lint clean (§5). **4R advisory findings (do not drive the verdict):**

- **Readability:** `template-columns.ts:39,139` keep historical "Capacity" mentions in changelog comments (pre-v7, harmless).
- **Reliability:** `import.service.ts:62` keeps `'Capacity (volume in t)'?` on the partner row type so old files still load; it is never parsed. Intentional.
- **Risk:** the scenario-3.2 e2e test's discrimination rests on in-memory Prisma mock semantics.
- **Carried from `execution.md`:** TRD QA-1 "the published organisational field" advisory (now F9); the three visual advisories from T-8 (empty filter cell at sm/lg, map-list link, "Crops" read twice) remain open and await the user.

## 8. Design Conformance

**Browser verification (2026-12-12, Chrome at 1568 px, local stack).** To make the type checks falsifiable, a temporary additional type `bulk_buyer` was added to Raphael Group Limited in the local DB and removed afterwards. Capacity (22,500 t) was already stored for that actor.

| Check | Observed | Result |
|---|---|---|
| `GET /actors` keys | `id, traderName, country, region, district, traderType, crops, gps, sex, otherCrops, website` — no capacity, contact block or additional types | PASS |
| `GET /actors/:id` (Raphael) | website + contact block; no `bulk_buyer`, no capacity | PASS |
| `GET /actors?role=bulk_buyer` | `total: 0` (the actor has it only as an additional type) | PASS |
| `GET /metrics` `actorTypes` | 4 (main types only; the additional type is not counted) | PASS |
| Directory cards | website link under the type badge on Kinemo and Raphael; long URL truncates cleanly | PASS |
| Profile | link `target=_blank`, `rel="noopener noreferrer nofollow"`; "Other crops: Maize, Sunflower, Rice" after the chips; no capacity; no horizontal overflow | PASS |
| Map popup | Main type + website link with the same `rel`/`target`; no additional type | PASS |
| Dashboard | 3 KPI tiles; no capacity filter or chart; shortlist columns Name · Region / District · Type · Crops · Website | PASS |
| Dashboard "Actors by type" footnote | still claims bars can exceed the actor count | **FAIL (B1)** |
| Registration form | optional `type=url` Website input in Identity; no capacity input. "capacity information" appears only in the frozen v1.0 consent text (OQ-7, out of scope) | PASS |
| 375 px viewport | Not re-run: the browser window could not be resized while maximised. Covered by T-8's 21 captures | WARN |

**Decision-consistency findings (WARN unless noted):**

| # | Finding |
|---|---|
| F1 | **FAIL**, see §2 |
| F2 | `proposal.md:53,60,94,140` still states three versions superseded by the 2026-12-11 amendments (grep, API exception, "six links") |
| F3 | `ActorsTable` capacity column that never existed (§4) |
| F4 | Review-round total: the log's own rule (parallel lenses = one round) gives 12, `execution.md:267,332,339` say 11 → 13 |
| F5 | `design.md:144` still lists P-12 as `UNVERIFIED`; it was settled YES at execution start (`execution.md:17`) |
| F6 | FR-1 description vs scenarios 1.2/1.3 on the partner import |
| F7 | Scenario 2.3 `AND IT MUST` clause scope |
| F8 | `execution.md:252` says grid counts avoid empty slots; `:244` and `:344` say the filter grid still leaves one at sm/lg |
| F9 | `trd.md:464` QA-1 "`website` is **the** published organisational field" |

**Proposal alignment:** non-goals respected (1b deferred, no column dropped, no legal copy edited). Visual reference: none recorded.

**Design review (Impeccable gate):** not run as a detector gate this pass. The T-8 Reviewer #2 covered visual/token conformance with 21 captures. Design gate = **WARN (unverified first visit, no detector)**.

## 9. Test Evidence Summary

No `test-report.md` (no `/akili-test` run). Evidence is the per-task Implementer/Reviewer record plus this run's independent gates (§5). The layout defect class (long URL in narrow containers) rests on T-8 captures saved in a session scratchpad (`execution.md:229`), which is not durable, with gaps listed at `execution.md:246`. WARN.

## 10. Agent Guide / Constitution Impact

No `## Constitution Impact` block (no module created or moved). Root `CLAUDE.md` / `AGENTS.md` and `backend/CLAUDE.md` / `backend/AGENTS.md` were updated in T-9 and agree with the shipped behaviour (consistency validator). No pending guide sync. A CodeGraph re-index is recommended at archive.

## 11. Remediation

| ID | Severity | Action | Owner |
|---|---|---|---|
| B1 | FAIL | Replace the `ActorTypeChart.tsx:133` footnote (counts are main types only, so the bars sum to the actor count; drop or reword) and pin it in `ActorTypeChart.test.tsx` | Code |
| F1 | FAIL | **User decision:** (a) extend the dated FR-5 exception to the admin audit-history *screen* and mirror it in FR-5, scenario 5.4, the 5.4 coverage row, `prd.md:17,56` and `trd.md:85`; or (b) a new task hiding retired keys in `ActorHistoryPanel` | Spec / code |
| F2, F3, F5–F9 | WARN | Dated wording corrections in `proposal.md`, `design.md`, `requirements.md`, `execution.md`, `trd.md` | Spec |
| F4 | WARN | Recount review rounds or record why T-8 counted as two | Spec |
| Captures | WARN | Copy the T-8 captures to a durable location or record them as an accepted gap | User decision |
| Visual advisories ×3 | Advisory | User decides: follow-up proposal or reopen | User decision |

## 12. Archive Readiness Recommendation

**Ready (after remediation, 2026-12-12).** *Original verdict, kept as recorded:* **Not ready.** Close B1 and F1 first. Both are small, but F1 needs the user's choice between rewording and a code task. Once the two FAILs are closed and the WARN corrections are applied or accepted, run:

```text
/akili-archive enhancement/pabra-display-changes
```
