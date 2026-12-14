# Kaizen Entry — enhancement/pabra-display-changes

## Document Control

| Field | Value |
|---|---|
| Spec Path | `enhancement/pabra-display-changes` |
| Date | 2026-12-12 |
| Branch | enhancement/pabra-display-changes (spec branch — writes deferred to `main`) |
| Archive Run | 1 |
| Approval Mode | pre-approved |

## Metrics

| Signal | Value | Source |
|---|---|---|
| Tasks executed | 9 | tasks.md |
| Reviewer FAIL rework attempts | 3 (T-1, T-6, T-9) + 1 in validation remediation | execution.md |
| HALTs / FATAL_FAILs | 0 | execution.md |
| Pivots | 0 | execution.md |
| Checkpoints | 0 | execution.md |
| PRODUCT_BUGs | n/a (no `/akili-test` run) | — |
| Judgment-day severe findings | recorded in `judgment.md` (design round 1: JD-1/JD-6/JD-7 amended FR-1) | judgment.md |
| Validation FAIL / WARN | 2 / 13 | validation-report.md |
| Tasks closed under `REVIEW_WAIVED` | 0 | execution.md |
| Tasks closed under `REVIEW_SKIPPED` | 0 | execution.md |
| Escaped defects | 1: a false dashboard footnote (B1), found in the browser at validation, in an area T-6 changed under Reviewer PASS | validation-report.md §2, §8 |
| Budget | LOC 4,751 against ~1,600 (tripwire 2,100, user-approved overrun); review rounds 12 of 14 | execution.md Summary |

## Lessons

- **KZ-enhancement--pabra-display-changes-1 — A change to how a value is computed must sweep the copy that explains the old computation.** (Product + Methodology, Medium)
  - Root cause: T-6 changed the type chart and KPI to count the main type only (`aggregate.ts`). The design's change inventory (design.md §5.4 Dashboard row, tasks.md T-6/T-8 Scope) listed components by data and props. It never listed the explanatory caption under "Actors by type", which still said the bars can add up to more than the actor count. Every unit test passed, because no test pinned the caption. Three validators missed it too. A browser look at the rendered dashboard was the only check that caught it.
  - Evidence: validation-report.md §2 (B1) and §8 browser row "Dashboard 'Actors by type' footnote"; execution.md "Validation Remediation (2026-12-12)" (B1 red run).
  - Standardization: → P1, P2

## Noted, not a lesson

- **Amendment scoped to the reviewer's wording, not to the clause's full reach.** The 2026-12-11 FR-5 exception covered the audit-history *response*, but the same paragraph also forbade capacity on any *screen*. The validation then found the requirements Summary and proposal header still stating the unamended claim (validation-report.md F1; remediation round 1 FAIL). This is a KZ-004 recurrence (correction closure) → P3.
- Execution-log figures drifted: review rounds were written as 11 and 13 against the log's own counting rule (F4). Low; this fits the KZ-005/KZ-008 pattern but is recorded here rather than as a digest update.
- T-8 Implementer ran 124 tool calls without a checkpoint (execution.md T-8), against the persona's 60-call bound. One occurrence; watch for persona drift.
- Full frontend suite flakes under CPU load from running dev servers (RegistrationsPage, ContactForm timing tests). One occurrence.
- 13 Reviewer PASSes did not catch 9 spec-consistency WARNs that the parallel dimension validators found. This confirms the root CLAUDE.md "Validation dispatch" rule as written; no new lesson.

## Pending Items

### P1

| Field | Value |
|---|---|
| Kind | standardization |
| Target | `docs/specs/general-setup/design.md` |
| Edit | In the Design Impact / change-inventory checklist add: "When a change alters how a displayed value is computed or counted, grep the UI copy (captions, footnotes, tooltips, help text) that explains the old computation and list each hit in the inventory." |
| Severity | Medium |
| Status | pending |

### P2

| Field | Value |
|---|---|
| Kind | upstream |
| Target | methodology |
| Edit | `/akili-specify` design template: a computation or counting change must inventory the explanatory UI copy that describes the old rule (captions, footnotes, tooltips), not only the components whose data changes. Evidence: an escaped false chart footnote that passed every unit test and three validators and was caught only in a browser pass. |
| Severity | Medium |
| Status | pending |

### P3

| Field | Value |
|---|---|
| Kind | digest-update |
| Target | KZ-004 |
| Edit | Add source `enhancement/pabra-display-changes` and this recurrence note: "an exception amended into one sentence of a clause must be checked against every sibling sentence and summary that states the unexcepted rule (FR-5 response exception left the screen sentence, the requirements Summary and the proposal header unamended)". Severity unchanged. |
| Severity | Medium |
| Status | pending |
