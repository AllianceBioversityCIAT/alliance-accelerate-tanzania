# Execution Log — Show only an approximate location in public (PABRA comment 2b)

| Document Control | Value |
|---|---|
| Spec path | `docs/specs/enhancement/approximate-public-gps/` |
| Branch | `enhancement/approximate-public-gps` (from `staging`, `c681bcf`) |
| Approval Mode | gated (inherited from proposal) |
| Leader | Claude Code, `claude-opus-5-5` (T1) |
| Implementer wrapper | `.claude/agents/akili-implementer.md` → `sonnet` (T2) |
| Reviewer wrapper | `.claude/agents/akili-reviewer.md` → `opus` (T3) — author ≠ auditor |
| Budget (design §11) | 6 tasks · ≈ 400 LOC net · ≈ 9 review rounds |
| Started | 2026-12-10 |

## Pre-run: persona drift (2026-12-10)

`akili doctor --agents` (v2.48.0) reported all four `.agents/` personas `UNMARKED`; `implementer.md` carried no checkpoint bound. With the user's approval ("Run --fix first", then "--allow-branch here"), the fix ran on this branch — the tool refused by default because it parsed the default branch from root `CLAUDE.md` as `` `main`.** `` (markdown glitch) — and was committed apart from spec work:

- `8a076e1` fence migration (markers only) · `bfbe2f5` upgraded `OUTDATED` sections (implementer `context-alignment`, `scope-discipline`; reviewer `read-only-role`, `structured-evaluation`) · `acd9e62` inserted the implementer `verification` section (bounded loop: 3 same-failure cycles / 60 tool calls, checkpoint report).
- Remaining `CUSTOM-EDITED` / `UNLOCATED` sections are the maintainer's call (doctor: "No persona drift blocking CI").
- `nestjs-expert` is reported **retired** (root `CLAUDE.md`/`AGENTS.md` Skill Map still cite it). Leader substitution for every task that lists it: `nestjs-feature` + `nestjs-testing` (the official set). Skill Map edit is out of this spec's scope — recorded for `/akili-archive`.

## Task Execution History

### T-3 — Remove coordinate text from the profile and the consent preview — PASS (2026-12-10)

- **Final status:** PASS on attempt 1 · Implementer attempts: 1 · effort `medium`
- **Skills (Leader):** `vercel-react-best-practices`, `tailwind-design-system` (token check), `react-doctor` after the change — as tasks.md.
- **Files changed:** `frontend/components/profile/ProfileLocation.tsx`, `frontend/components/consent/ConsentRecordPreview.tsx`, `frontend/lib/geo/coordinates.ts`, `frontend/lib/geo/coordinates.test.ts`, `frontend/components/profile/ProfileView.test.tsx`, `frontend/app/(consent)/consent/page.test.tsx`, `frontend/components/consent/ConsentRecordPreview.test.tsx` (7 files, +31/−87).
- **Implementer verification:** `npm run lint` 0 errors (pre-existing `<img>` warnings elsewhere); `npm run build` green; FR-2 2.3 grep `formatHemisphericPair` → 0; react-doctor `--diff` 100/100. First full `npm test`: 135/137 suites, 7 failures in `ContactForm` (5000 ms timeouts) and `admin/actors/edit/page.test.tsx` — run concurrently with T-1's backend Jest; `ContactForm` 22/22 alone.
- **Falsifiers (run, then reverted):** Coordinates row restored in `ProfileLocation` → `● ProfileView › success state — full actor › renders no coordinate text although the actor carries a non-null gps` / `expected document not to contain element, found <dt>Coordinates</dt> instead` (1 failed, 25 passed). Region/district render deleted → 2 failed (`renders region and district in the header`; the non-null-gps test at the `Dodoma Urban` assertion). Coordinates row restored in `ConsentRecordPreview` → `● ConsentRecordPreview › shows no coordinates although the record carries a non-null gps` and `● ready state (FR-9) › shows the public record with em-dash for empty values and no coordinates, and offers no edit` red. The pre-recorded specify-time red could not be reproduced literally (source and tests edited together); the falsifiers stand in.
- **Evidence re-run (Leader, inline, non-author): VERIFIED.** `npm run build` exit 0; lint no errors; grep 2.3 → 0. Full `npm test` on a quiet tree: 2 suites / 10 tests failed (`ContactForm`, `EditActorPage — Send consent request`, `/register` OTP focus). Baseline: `staging` worktree (`c681bcf`, `D:/wt-gps-baseline`) full run → `ContactForm` + `EditActorPage` fail the same way (5 failed). `/register` passes 42/42 twice alone; `EditActorPage` 9/9 alone. **No new failure vs `staging`** (NFR-4). Suite-count difference (139 vs 137) = `DownloadViewButton.test.tsx`, `lib/dashboard/csv.test.ts`, already removed on this branch before T-3. Leader note: my first re-run overlapped my own backend re-run (launched in parallel) — discarded and repeated on a quiet tree.
- **Reviewer:** `opus`, **PASS** — Coordinates row and `formatGps` gone from both screens; formatter, `DISPLAY_DECIMALS` and tests deleted; all three absence checks run on a non-null `gps` and assert it in code; 2.1/2.2 BUT preserved and asserted; `mono` removal is dead code from the §5.1 deletion, in scope; no orphan wrapper, no token change.
- **ADVISORY (4R, recorded, not dispatched):** (1) the 2.1 test pins Region/Country labels but not their values (`/Dodoma/` also matches the trader name) — only the district value is pinned. (2) TRD §8 still says "exact GPS included" — T-6's scope.
- **Requirements covered:** FR-2 2.1 (+BUT), 2.2 (+BUT), 2.3; OQ-2 (no replacement text).
- **Decisions:** removed the dead `mono` row option (Reviewer: in scope).
- **spawns:** implementer 16 calls, 95,947 tokens, ended complete; reviewer 13 calls, 51,826 tokens, ended complete.
- **Running totals:** tasks closed 1/6 · LOC net (T-3) −56 · review rounds 1 (budget 9).

### T-1 — Coarsen `publicGps` to the cell centre, with its unit table — PASS (2026-12-10)

- **Final status:** PASS on attempt 1 · Implementer attempts: 1 · effort `xhigh` (PII boundary; `max` barred on T2)
- **Skills (Leader):** `tdd`, `nestjs-testing` (substituted for retired `nestjs-expert`), `systematic-debugging` on demand.
- **Files changed:** `backend/src/common/pii-consent.policy.ts`, `backend/src/common/pii-consent.policy.spec.ts`, `backend/src/common/role-aware.serializer.spec.ts`, `backend/src/actors/actors.service.spec.ts` (4 files, +185/−37). `actors.controller.spec.ts` unchanged, 3/3 green.
- **Implementation:** `PUBLIC_GPS_CELL_DEGREES = 0.1` exported; private `toCellCentre`: `units = Math.round(deg × 1e7)`, `idx = Math.floor(units / cellUnits)`, `(idx × cellUnits + cellUnits / 2) / 1e7`, `cellUnits = Math.round(PUBLIC_GPS_CELL_DEGREES × 1e7)`. Consent gate, `toFiniteNumber` and null handling unchanged. "Exact" wording rewritten in the file header, `isPublic`, `publicGps` and `PUBLICLY_DISCLOSED_FIELDS` docs.
- **Red run (pre-implementation, constant only):** 13 failed / 46 passed across the 3 specs, all value assertions — e.g. `● publicGps › projects (36.3, 39.9) to the cell centre (36.35, 39.95)` / `- "lat": 36.35, "long": 39.95` / `+ "lat": 36.3, "long": 39.9`.
- **Implementer verification:** `npx jest src/common src/actors/actors.service.spec.ts --silent` → 15 suites, 302 tests passed; `npx eslint "{src,test}/**/*.ts" --quiet` exit 0; `npm run build` exit 0.
- **Falsifier 1 (naive float floor):** `Tests: 1 failed, 21 passed, 22 total` — `● publicGps › projects (36.3, 39.9) to the cell centre (36.35, 39.95) — float-breaking edges: naive float floor gives cells 362 / 398` / `- "lat": 36.35, "long": 39.95` / `+ "lat": 36.25, "long": 39.85`. Restored (sha256 OK).
- **Falsifier 2 (return input unchanged):** `Tests: 13 failed, 46 passed, 59 total` — every value row red (e.g. `+ "lat": -6.8123, "long": 39.2876`). Restored (sha256 OK).
- **Evidence re-run (Leader, inline, non-author, quiet tree): VERIFIED** — same three commands: 15 suites / 302 tests passed; eslint exit 0; build exit 0.
- **Reviewer:** `opus`, **PASS** — DD-2 arithmetic exact (every row recomputed by hand, incl. signs and half-open edges); consent gate/null handling unchanged; one backend definition (NFR-2); no public-output "exact" wording left in the task's files; extra rows add to, not contradict, §10.
- **ADVISORY (recorded, not dispatched):** (1) the constant's doc cites `frontend/lib/geo/public-gps.ts` and a parity test that exist only once T-4 lands. (2) Stored lat exactly 90 / long exactly 180 maps to 90.05 / 180.05 (half-open rule; unreachable for African actors). (3) Falsifier counts rest on the Implementer's report; green state backed by the Leader re-run. (4) Reviewer wrapper cannot load skills.
- **Not Done / Assumptions (Implementer, verbatim summary):** downstream `pii-boundary.spec.ts` (`GET /api/v1/actors/:id › returns a GRANTED actor PII-clean with exact GPS`) and `consent-public.e2e.spec.ts` (`POST /consent/view › shows the public-detail set for an UNKNOWN actor …`) now red on pinned stored values — **T-2's scope** (deps T-1), no owed item in T-1. Two extra table rows `(36.2999999, 39.8999999) → (36.25, 39.85)`, `(-6.9000001, 39.2876) → (-6.95, 39.25)` (upper-edge-excluded half of 1.5). Whole-even-units test tolerance-based (`|units − round(units)| < 1e-6`) so a future legal value like 0.07 is not rejected by float noise. Leftover P-7 titles in `backend/src/test/` → T-2.
- **Forward pointer → T-2:** the full backend suite is red on two pinned exact values until T-2 lands; T-2 must also reword the P-7 titles listed above.
- **Requirements covered:** FR-1 1.1 (unit), 1.4, 1.5, 1.6; NFR-1, NFR-2, NFR-5 (backend half).
- **Decisions:** kept the two extra rows and the tolerance-based constant test (Reviewer: conforms).
- **spawns:** implementer 54 calls, 134,589 tokens, ended complete; reviewer not reported by host at write time.
- **Running totals:** tasks closed 2/6 · LOC net (T-1 +148, T-3 −56) = +92 · review rounds 2 (budget 9).
