# Product Requirements Document — PABRA Seed Actors Registry

> Living document. Constitutional baseline for all SDD work in this repository.
> Last reviewed: 2026-10-20 (product name, Africa-wide scope: ATP-86/87/88).

## 1. Overview & Purpose

The **PABRA Seed Actors Registry** — a product of PABRA (Pan-Africa Bean Research Alliance), live at `https://pabra-registry.alliance.cgiar.org` — is a digital, publicly accessible platform that maps, structures, and visualizes the seed system ecosystem across Africa. It began as the **ACCELERATE Tanzania Seed Registry** under the ACCELERATE project (*Accelerated Variety Turnover for Open-Pollinated Crops in Tanzania*, 2023–2026; Alliance of Bioversity International & CIAT and PABRA, funded by the Bill & Melinda Gates Foundation) and has been multi-country since ATP-87: every actor carries a country, one of the 54 African countries. It focuses on the **sorghum**, **common bean**, and **groundnut** value chains.

The platform transitions fragmented, static CSV/Excel datasets into a **living, centralized, scalable web system** that any stakeholder can browse, search, and analyze. It is designed to serve **1,000+ actors** across the seed system: seed companies, NGOs, traders, processors, farmer groups, and cooperatives.

## 2. Problem Statement

Seed system data across Africa lives in disconnected spreadsheets owned by individual programs and partners. This creates concrete problems:

- **No single source of truth** — actor records are duplicated, inconsistent, and quickly stale.
- **No discoverability** — stakeholders cannot search or browse who operates where and for which crop. *(Until 2026-12-11 this line also read "at what capacity"; capacity is retired from every screen, filter, KPI and form (except the admin audit history, which shows past changes as recorded), with the column kept, `enhancement/pabra-display-changes`, PABRA 4a.)*
- **No spatial insight** — GPS coordinates exist in the data but are never visualized, so territorial patterns and coverage gaps stay invisible.
- **No safe sharing** — spreadsheets mix public information with PII (phone numbers, emails), so the whole file gets locked down or over-shared.
- **No controlled updates** — there is no governed way for field staff to add or correct records.

The Registry solves these by providing a governed, role-aware, map-enabled web system on top of a single relational database.

## 3. Target Personas

| Persona | Role in system | Primary needs |
|---|---|---|
| **Public visitor** (donor, researcher, partner, general public) | `Public` (unauthenticated) | Browse and search the actor directory; see the map and aggregate metrics — none of which ever carries an actor's contact data; view a consenting actor's full profile, including contact details, one actor at a time. |
| **Field/Data-entry staff** (program officers, enumerators) | `Staff` | *(Corrected 2026-10-05 — product owner RBAC ruling, `actors/consent-intake` validation remediation: verified against `backend/src/actors/admin-actors.controller.ts`'s class-level `@Roles('Admin')` and `backend/src/auth/roles.guard.ts`.)* No actor-write capability today: creating, editing, and importing actors is `Admin`-only. `Staff` authenticates and passes any route explicitly `@Roles('Staff')`-gated (Admin ≥ Staff) — the only one in the API is the auth probe `GET /api/v1/auth/protected` — and otherwise reads the same public, consent-gated actor data as `Public`; cannot manage users or delete in bulk. |
| **Team-managed actor** (respondent) | No account; holds a consent link (answerable once) emailed to the address on its record (`Public` on the wire) | See exactly what will be published about its organisation, then accept or decline in one visit, without signing in. |
| **Administrator** (program lead, data manager) | `Admin` | Full CRUD on all records and fields — the only role that can create, edit, or import an actor (2026-10-05 ruling); user/role management; bulk import including PII; data governance. *(Bulk **export** was part of this row until 2026-09-21 — see §5 Out of Scope.)* |

## 4. Goals & Success Metrics

| Goal | Success metric |
|---|---|
| Centralize the seed system dataset | 100% of the existing CSV/Excel actor records imported into RDS MySQL with zero field loss. |
| Make actors discoverable | Public directory search returns results in < 1s (p95) over 1,000+ records; pagination on every list view. |
| Visualize territorial patterns | Map renders all geolocated actors and supports filtering by Crop, Trader/processor type, Country, and Region. |
| Bound bulk contact exposure | 0 occurrences of an actor's contact block (`contactPerson`, `position`, `phone`, `email`, `marketLocation`) on any `Public` list, map, or dashboard surface — reachable only one profile at a time: on the profile of an actor who granted consent, or to the holder of that actor's own consent link, answerable once (AC-9). *(Corrected 2026-10-05: the prior parenthetical credited a present-tense "`Admin` export... role-gated surface, out of this metric's scope — AC-6." Server-side Admin export was cancelled 2026-09-21, ATP-53 — see §5 Out of Scope; no Admin export exists, so AC-6 no longer carries that clause.)* |
| Enable governed data entry | `Admin` can create/edit a record end-to-end with form validation; invalid submissions are rejected with field-level errors. *(Corrected 2026-10-05: actor create/edit is `Admin`-only; `Staff` has no actor-write route today — see Target Personas.)* |
| Operate cost-effectively | Static frontend on S3/CloudFront; serverless backend on Lambda — no always-on servers. |

## 5. Scope

### In Scope
1. **Public Registry Portal** — landing page with high-level metrics (total actors mapped, crops tracked, regions covered) and a searchable, paginated actor directory.
2. **Actor Profiles Module** — standardized profile pages backed by the canonical Actor schema (see Detailed Design §3).
3. **Geospatial Visualization (Seed Maps)** — interactive Leaflet map of actor locations with Crop / Trader-type / Country / Region filters.
4. **Data Management & Admin Backend** — protected Next.js Admin UI + secured NestJS routes for CRUD on Actor Profiles, with form validation.
5. **Access Control & Data Protection** — RBAC (`Public` / `Staff` / `Admin`) with PII field-level protection.
6. **Data Import** — `.xlsx` workbook bulk import (create-only) for initial seeding and ongoing partner-profile onboarding. *(Read "Data Import/Export", and promised "filtered CSV export that enforces data-protection rules", until 2026-09-21. The export half is now Out of Scope below; ATP-53 is closed as cancelled.)*
7. **Public Self-Registration** — an anonymous applicant submits an organisation's own details through a public form, verifies their email address, and accepts a versioned consent policy; the submission is stored with no public read path for any field until an Admin approves or rejects it. Runs alongside the team-managed intake in item 4, not in place of it.
8. **Consent Requests by Email** — an `Admin` requests consent from team-managed actors by email (one actor, a selection, or every actor matching the current filters, including right after create or import). The actor answers on a link valid for 30 days that can be answered once; the request, the exact text shown and the answer are retained as evidence, and an `Admin` can upload a signed consent document against an actor.

> **Note 2026-12-11 (`enhancement/pabra-display-changes`, PABRA 1a / 1c / 4a; 1b deferred).** An actor may carry an optional **website**, published for a consenting (`GRANTED`) actor on the directory, map and profile in the slot where additional actor types used to show (on the dashboard, in its own column). Additional actor types are now an `Admin`-only attribute: the public sees none, and the public type filter, type chart and "Actor types" count use the main type only. **Other crops** appear under the main crops on the profile. **Capacity** is retired: no screen shows it (except the admin audit history, which shows past changes as recorded) and no form collects it, while the stored column is kept untouched. PABRA 1b (technical support areas) is deferred; `technicalSupport` stays non-public.

### Out of Scope (v1)
- ~~Multi-country support (Tanzania only).~~ **In scope since ATP-87:** the registry is Africa-wide (all 54 African countries). Country is a required actor field; regions are the ISO 3166-2 subdivisions of the chosen country (Tanzania keeps its 31 regions).
- Crops beyond sorghum, common bean, and groundnut.
- Mobile native apps (responsive web only).
- Advanced analytics dashboards / BI beyond the landing-page metrics and map filters.
- Real-time collaboration or record-level audit history UI (basic timestamps only in v1).
- **Server-side, role-aware administrative data export** (a filtered CSV/spreadsheet download of actor records, scoped by the requester's role and able to carry PII under explicit authorisation). Cut from the MVP on 2026-09-21; ATP-53 closed as cancelled. *(Reversed 2026-12-09, PABRA comment 2a: the `/dashboard` "Download view" button, a public, browser-generated CSV of the current view, was removed.)* If an administrative export is ever revived it is new scope, and it carries its own PII decision — it must not be built by reviving the removed public download.

## 6. User Stories

- **US-1 (Public):** As a public visitor, I can browse a paginated directory of seed system actors and search by name/region/crop, so that I can find relevant stakeholders — the directory and map never carry any actor's phone or email; I can view a consenting actor's phone and email on their individual profile page.
- **US-2 (Public):** As a public visitor, I can view an interactive map of actors and filter by crop, trader type, country, and region, so that I can understand territorial coverage and gaps.
- **US-3 (Public):** As a visitor landing on the homepage, I can see headline metrics (actors mapped, crops tracked, regions covered), so that I understand the dataset's scale at a glance.
- **US-4 (Admin):** As an administrator, I can sign in and create or edit an actor record through a validated form, so that field corrections reach the central registry reliably. *(Corrected 2026-10-05 — actor create/edit is `Admin`-only; `Staff` has no actor-write route today. See Target Personas.)*
- **US-5 (Admin):** As an administrator, I can view full actor profiles including PII, so that I can contact and verify actors. *(Corrected 2026-10-05 — product owner ruling: only `Admin` views full actor profiles with PII; `Staff` has no elevated-read capability. See Target Personas.)*
- **US-6 (Admin):** As an administrator, I can bulk-import an `.xlsx` workbook of actors matching the v7 import template (`common/template-columns.ts`), so that I can seed and extend the registry efficiently.
- **US-7 — Cancelled 2026-09-21 (ATP-53):** ~~As an authorized user, I can export a filtered dataset as CSV, and the export respects my role's PII permissions, so that data sharing stays compliant.~~ Server-side, role-aware administrative export is Out of Scope (§5); no route implements it, for `Admin` or `Staff`. The `/dashboard` "Download view" button, a separate public-only surface, was removed 2026-12-09 (PABRA comment 2a).
- **US-8 (Admin):** As an administrator, I can manage users and their roles, so that access stays governed.
- **US-9 (Applicant):** As a prospective actor with no AT team contact, I can submit my organisation's details through a public form, verify my email address, and accept the consent policy, so that I can join the registry on my own — and I can check my submission's status by reference code afterward, whether or not the confirmation email arrives.
- **US-10 (Admin):** As an administrator, I can request consent from team-managed actors by email and later show an auditor who was asked, when, at which address, with which exact text, and who answered and how — including a signed document I have uploaded for the actor — so that publication rests on evidenced consent.
- **US-11 (Team-managed actor):** As a team-managed actor who received a consent link, I can see exactly what will be published about my organisation and accept or decline in one visit, without an account, so that I control whether my record becomes public.

## 7. Acceptance Criteria

- **AC-1:** The public actor **list** response (`GET /actors`) omits `phone` and `email` (and the rest of the contact block) for every actor, regardless of consent or role. The public actor **detail** response (`GET /actors/:id`) includes `phone` and `email` only for an actor whose consent is `GRANTED`; a non-`GRANTED` actor's detail request returns `404` and none of that actor's fields. These two are the only `Public` reads by actor id; the one other single-actor read of a non-`GRANTED` actor's fields is the consent-link holder's own read, which takes a token and not an id (AC-9). (Testable: API contract test per endpoint and consent state.)
- **AC-2:** The directory paginates at a fixed page size and supports search across `traderName`, `region`, `district`, `crop` and country names (word prefix, 3+ characters); p95 latency < 1s over the seed dataset.
- **AC-3:** The map plots a marker for every actor with valid `gpsLatitude`/`gpsLongitude`, at the actor's approximate location on the public map: the 0.1° cell centre, with actors sharing a cell fanned out inside it *(2026-12-10, PABRA comment 2b)*; the four filters (crop, trader type, country, region) compose (AND) and update markers without a full page reload.
- **AC-4:** Creating/editing an actor rejects invalid input (missing required fields, malformed email, out-of-range GPS) with field-level error messages; valid input persists to MySQL. The required set is the same across every team-managed intake path (admin create, admin edit, bulk import): Trader Name, Trader Type, Country, Region, Contact Person, at least one crop, Phone (international form with the country's prefix; the bulk import also accepts a Tanzanian national `07…` number and converts it to `+255`), Email — the same fields and bounds public self-registration already enforces. Trader ID is never a client input for a team-managed actor: the system assigns it (`TM-<year>-<NNNN>`); self-registered actors keep their own `SR-` id, and every existing Trader ID is unchanged.
- **AC-5:** `.xlsx` workbook import maps every column of the v7 import template (`common/template-columns.ts`), reports per-row success/failure counts, and does not partially corrupt the table on a bad row.
- **AC-6 — Withdrawn 2026-12-09 (PABRA comment 2a):** ~~The public dashboard CSV export never carries the contact block (`contactPerson`, `position`, `phone`, `email`, `marketLocation`) for any actor — structural, since the export is built from the same list projection as `GET /actors` — and does carry `sex`/`otherCrops` as non-contact, gender-disaggregated/demographic fields (`public-profile-disclosure` A-1).~~ The dashboard download was removed, so there is no export to test. *(Corrected 2026-10-05: the clause "an `Admin` export includes the full record" is removed — server-side Admin export was cancelled 2026-09-21, ATP-53; see §5 Out of Scope. No Admin export exists to test.)*
- **AC-7:** All AWS CLI / IaC / deployment commands use the `IBD-DEV` profile.
- **AC-8:** A public self-registration submission is stored with no public read path for any submitted field until an Admin approves it; no response on the public registration paths echoes a payload field, the submitter's email, or the submission's internal id. (Testable: PII-boundary test over HTTP — release gate.)
- **AC-9:** Consent requests.
  - **Read.** The consent-link read returns the actor's organisation name, the consent text and the actor's public-detail set (the same projection as the profile, shown as if granted) and nothing else: no `NEVER_PUBLIC_FIELDS` member by key or value. It also returns `expiresAt` and the edition version. The token arrives in the link's URL fragment and is then sent only in request bodies.
  - **Accept.** The actor supplies name, position, email and phone and confirms the statement; the actor becomes `GRANTED` with consent method `EMAIL_LINK`, and the answer is stored with the exact text edition shown.
  - **Decline.** The actor becomes `DENIED`; no respondent name, position, email or phone is stored (IP and user agent are recorded as for an Accept).
  - **Dead ends.** A link that is unknown, malformed, expired (30 days), already answered, superseded or whose actor was deleted gets the same status and a byte-identical body on both the read and the answer; the answer response echoes no actor or respondent field.
  - **Admin.** No admin write path can set `EMAIL_LINK`; only the actor's own answer writes it.
  - (Testable: `consent-public.e2e.spec.ts` and the derived consent gate in `pii-boundary.spec.ts` — release gate.)

## 8. Assumptions, Dependencies, & Constraints

- **Stack (mandated):** Next.js (App Router, TS, Tailwind) on S3 + CloudFront; NestJS (TS) serverless REST API on Lambda + API Gateway; MySQL on AWS RDS.
- **ORM:** **Prisma** (chosen 2026-06-22).
- **Map library:** **Leaflet** (chosen 2026-06-22; free, no per-load billing).
- **Auth:** **AWS Cognito** user pools issuing JWTs; NestJS guards enforce RBAC (chosen 2026-06-22).
- **AWS profile constraint (mandated):** every AWS CLI command, deployment script, Terraform/CDK/SAM/Serverless definition **MUST** use `--profile IBD-DEV`.
- **Data source:** the canonical Actor schema derives from the existing field dataset (see Detailed Design §3 for the field mapping).
- **Deployment isolation:** target environment is the `IBD-DEV` AWS account/profile.

## 9. Open Questions

- **OQ-1:** Is the `Crop` association one-to-one or many-to-many per actor (can one trader handle multiple of the three crops)? Default assumption: **many-to-many**.
- **OQ-2:** *(Resolved by ATP-87.)* Region is validated against the actor's country (ISO 3166-2 first-level subdivisions; Tanzania keeps its 31 canonical regions); District stays free text, normalized on import.
- **OQ-3:** *(Resolved 2026-12-10, PABRA comment 2b.)* `Public` sees an approximate location (the centre of a 0.1° cell), never the stored point; only `Admin` reads exact values (admin routes). ~~Default v1: exact coordinates are non-PII and shown publicly.~~
- **OQ-4:** Retention/governance policy for PII (who can delete, audit requirements)?
- **OQ-5:** Expected page size for directory pagination (default assumption: 20/page).
