# Archive Summary — PABRA display changes

## 1. Document Control

| Field | Value |
|---|---|
| Spec | `enhancement/pabra-display-changes` |
| Archive date | 2026-12-12 |
| Branch | `enhancement/pabra-display-changes` (spec branch; shared-file syncs recorded as pending kaizen items) |
| Commits | `fed199c` … `ecca003` (T-1 to T-9), `9c9a4ef` (validation remediation); base `95bdfec` |

## 2. Original Spec Path

`docs/specs/enhancement/pabra-display-changes/`

## 3. Archive Date

2026-12-12

## 4. Final Status

**Delivered and validated.** All 9 tasks are `[x]` with Reviewer PASS. The validation found 2 FAIL and 13 WARN; both FAILs and every spec-text WARN were fixed in `9c9a4ef` (Reviewer PASS on the second round). The residuals the user accepted are listed in §9.

## 5. Requirements Delivered

| Requirement | Delivered |
|---|---|
| FR-1 Website on every intake path (admin, registration, template import; not the partner import) | Yes, one validator: `toStoredWebsite` in `backend/src/common/website.ts` |
| FR-2 Website published for `GRANTED` actors (list, detail, consent view; five link renders plus a plain-text consent preview) | Yes |
| FR-3 Additional types `Admin`-only; public filter, chart, KPI and `/metrics` use main type only | Yes |
| FR-4 Other crops under the main crops on the profile | Yes |
| FR-5 Capacity retired (no intake, response or screen; column kept; audit history shows past changes as recorded) | Yes |
| FR-6 Baselines truthful | Yes (PRD, TRD, UX design, root and backend guides) |
| NFR-1 to NFR-5 | Yes (PII boundary spec, validator rules, production-only grep, template v7, gates green) |

## 6. Files Changed Summary

| Area | Change |
|---|---|
| Database | Migration `20261211161458_add_actor_website` (one nullable column); `capacityTons` kept and marked retired in `schema.prisma` |
| Backend | `website.ts` validator + `@Website()` decorator; DTOs, admin and registration services, audit list, serializers, `pii-consent.policy.ts`; template `v7`; capacity removed from intake, responses and the template; additional types removed from public queries and `/metrics` |
| Frontend | `WebsiteLink` component; six renders; forms; dashboard (3 KPI tiles, no capacity chart, filter or column; website column in the shortlist); profile other crops; capacity components deleted |
| Seeds | Two `GRANTED` seed actors carry a website |
| Docs | `docs/prd.md`, `docs/trd/trd.md`, `docs/ux-ui/design.md`, root and backend `CLAUDE.md`/`AGENTS.md` |
| Size | 142 files, about +3,300 / −1,800 lines; 4,751 task-attributed LOC against a ~1,600 plan (overrun approved by the user at the tripwire) |

## 7. Test Evidence Summary

No `test-report.md`: there was no `/akili-test` run; the user accepted archiving without one. The evidence is the per-task Reviewer record plus the independent validation run:

- Frontend: 142 suites, 2141 tests pass. Two untouched tests (`RegistrationsPage`, `ContactForm`) are timing-sensitive under load and pass 3/3 in isolation.
- Backend: 2075 of 2076 tests pass. The failure is the pre-existing Windows path test.
- Lint, type-check and build are clean in both packages.
- Browser run on the local stack, with a temporary additional type to make the checks falsifiable: website shown on every render, additional type and capacity hidden from every public read and screen.

## 8. Validation Summary

`validation-report.md` used three parallel dimension validators (clause coverage, decision consistency, claims vs code) plus a browser pass.

- **Coverage:** 38 clause rows, 0 orphans.
- **FAILs (2):** the false dashboard footnote (B1) and the FR-5 screen exception (F1). Both closed.
- **WARNs:** 9 dated corrections applied; the rest accepted (§9).

## 9. Accepted Warnings Or Follow-Ups

| Item | Disposition |
|---|---|
| T-8 visual captures live in a session scratchpad (not durable); 375 px not re-run in the browser | Accepted |
| Three T-8 visual advisories: empty filter cell at sm/lg, map-list link, "Crops" read twice | Follow-up proposal, if wanted |
| `frontend/lib/content/legal/privacy.ts` still mentions capacity collection (OQ-7) | PABRA / legal decision |
| P-12: legal confirmation that consent v1.0 covers the website | Open as OQ-7 |
| PABRA 1b (technical support areas) | Deferred by the proposal |
| `npx prisma generate` with the backend stopped (an EPERM during T-2) | Local housekeeping |
| CodeGraph re-index | Recommended |

## 10. Historical Notes

- The user approved four spec amendments during execution: scenario 4.4, scenario 2.3 (plain-text consent preview), NFR-3 (production-only grep), and the FR-5 audit-history exception. The validation added the screen half of that exception (option a) and dated wording corrections.
- Rework attempts: T-1, T-6 and T-9 each failed once and passed on the second attempt. The validation remediation also took two Reviewer rounds. There were no HALTs and no pivots.

## 11. Diagrams

The spec has no `diagrams/` folder and no baseline diagram slot it made stale.
