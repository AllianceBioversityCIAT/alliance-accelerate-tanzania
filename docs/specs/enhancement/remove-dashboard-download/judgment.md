# Judgment Day — design.md (enhancement/remove-dashboard-download)

- Target: `design.md` vs `requirements.md` + `proposal.md` @ commit `226f7ff` (immutable)
- Judges: 2 blind, read-only, `akili-reviewer` on `sonnet` (author ran on `opus`, author ≠ auditor)
- Rounds: 1 fix + 1 scoped re-judgment · Status: **closed: APPROVED**

## Frozen findings ledger

| ID | Finding | Judge A | Judge B | Merge |
|---|---|---|---|---|
| JD-1 | §5 omits live TRD sites: the `ExportModule` row ("public `/dashboard` 'Download view' CSV … client-side artefact"), the `GET /api/v1/actors` row ("bulk-exposure boundary the map/dashboard/CSV inherit"), the §4 removed-rows note ("**Download view** button is a *different* artefact and **stays** … `frontend/lib/dashboard/csv.ts`"), and the disclosure-set bullet ("map/dashboard/CSV structurally cannot carry it") | SEVERE | SEVERE | **confirmed severe** |
| JD-2 | §5 and FR-3 omit live guide sites the proposal had promised: `README.md` (feature list "public dashboard CSV download of the current view"; PII bullet "directory/map/CSV list path"), root `CLAUDE.md` PII constraint ("the dashboard, the CSV export"), `backend/CLAUDE.md` PII bullet ("map/dashboard/CSV") | SEVERE | SEVERE | **confirmed severe** |
| JD-3 | P-6 falsified: ADR-013's row mentions the CSV **twice** (also "the CSV's own column allowlist is redundancy behind that boundary"). §5 ("drop 'or CSV'") and DD-4 ("dated note, never rewrite the ADR") contradict each other | SEVERE | WARNING | **confirmed severe** (both found it; a source-contradicted premise is severe by rule) |
| JD-4 | P-5 contradicted (consequence of JD-1/JD-2) | contradicted | contradicted | **confirmed severe** |
| JD-5 | `.agents/leader.md` PII bullet: "(`/actors`, map, dashboard, CSV export)" | SEVERE | noted, not examined | suspect → **architect re-ran `sed -n 59p .agents/leader.md` → hit confirmed** |
| JD-6 | UX route-map block: the continuation line "NOT the admin export … no role-aware scope, no filter builder" belongs to the `/dashboard` CSV description and must be edited with it | SEVERE | note | suspect → **architect re-read `docs/ux-ui/design.md` route map → confirmed** |
| JD-7 | `DashboardView.tsx` toolbar comments ("title + export", "the export goes full-width below the title") and the file header ("sticky toolbar (title + export)") go stale | WARNING | WARNING | info (both) |
| JD-8 | requirements §3 grep-evidence sentence omits `lib/api/actors.ts` and two `.csv`-filename import tests | WARNING | WARNING | info (both) |
| JD-9 | P-3 doc-hit list omits `docs/prd.md` | WARNING | WARNING | info (both) |
| JD-10 | NFR-3 says "comment-only" but a spec `it()` title is edited | WARNING | — | info |
| JD-11 | Budget (3 tasks, ~30 doc lines) understated after JD-1/2 | SUGGESTION | SUGGESTION | info |
| JD-12 | Premise gaps: no row for "no download on /directory, /map" or for "`AGENTS.md` mirrors `CLAUDE.md`". Architect check: `grep -n CSV AGENTS.md` → only the Skill Map "CSV import" row, so the mirror does **not** carry the PII "CSV export" clause and there is nothing to sync there | SUGGESTION | SUGGESTION | info |
| JD-13 | `trd.md` E2E smoke list "export-respects-role" refers to the cancelled admin export (ATP-53), not this feature | — | note | info: out of scope, left as is |

Premise Ledger verdicts (both judges): P-1 ✅ · P-2 ✅ (xlsx row count not re-run by the judges: binary file) · P-3 partial · P-4 ✅ · P-5 ❌ · P-6 ❌ · P-7 ✅

## Round 1

- User decision (2026-12-09): **Fix and Re-judge**.
- Fix delta: commit `c5c16ce` (design.md §1, §4, §5 Groups A–C + "left as they are", DD-4, §9, §11, §12 P-2/P-3/P-5/P-6 corrected, P-8/P-9 added; requirements.md §3, FR-3 widened, NFR-3).
- Scoped re-judgment (2 blind judges, `sonnet`, ledger + delta only):

| ID | Judge A | Judge B |
|---|---|---|
| JD-1 | RESOLVED | RESOLVED |
| JD-2 | RESOLVED | RESOLVED |
| JD-3 | RESOLVED | RESOLVED |
| JD-4 | RESOLVED (one count slip, N-1) | RESOLVED (one count slip, N-1) |
| JD-5 | RESOLVED | RESOLVED |
| JD-6 | RESOLVED | RESOLVED |

New findings from the re-judgment. None is severe. They were applied as informational touch-ups after the re-judgment:

| ID | Severity | Finding | Action |
|---|---|---|---|
| N-1 | WARNING (both judges) | P-5 counted `docs/trd/trd.md` as 9 hits; `grep -cE "CSV\|Download view\|export the view" docs/trd/trd.md` → **10** (the extra line is the "Workbook import … never CSV" bullet) | count → 10; the import bullet added to "left as they are" |
| N-2 | SUGGESTION | Import-only hits not named in "left as they are": UX "Bulk seed … upload CSV", "CSV dropzone"; PRD §5 Scope "Data Import" dated note | added to the list |
| N-3 | SUGGESTION | §4 omitted `pii-consent.policy.spec.ts` (Group C had it) | added |
| N-4 | SUGGESTION | DD-4 "ADR rows are never edited" vs "append a note" | reworded: "decision text never rewritten; a dated note may be appended" (precedent: ADR-013's own "Amended 2026-09-15", verified) |

The touch-ups change no decision, scope item or premise verdict, so no second fix round was needed.

**JUDGMENT: APPROVED ✅**
