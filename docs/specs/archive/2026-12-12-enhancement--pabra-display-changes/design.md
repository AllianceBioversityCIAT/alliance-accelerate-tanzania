# Design: PABRA display changes (website, crop order, retire capacity)

- Spec path: docs/specs/enhancement/pabra-display-changes/
- Status: Approved (2026-12-11)
- Traces requirements: FR-1 to FR-6, NFR-1 to NFR-5 from this spec's requirements.md

| Document Control | Value |
|---|---|
| Depth | Standard (re-checked in §11) |
| Verified at | `349044d` (branch `enhancement/pabra-display-changes`) |
| UI direction | No new direction. Every change reuses existing components and tokens (`docs/ux-ui/design.md` §7): a link replaces a badge group, tiles and a column are removed, and a line moves. `impeccable-bridge` was not loaded because there is no new surface or world. |
| Approval Mode | gated → **pre-approved (user, 2026-12-11)** for the rest of `/akili-specify`. The mandate: *"si, continua como lo recomiendas, hasta que terminemos la tarea"*. Routine gates are logged `auto-approved (pre-approved mode)`. Severe findings, escalations and destructive actions still stop. |
| Judgment | Round 1: FAIL (JD-1 confirmed severe, JD-2 suspect severe and source-confirmed). Fixed; scoped re-judgment PASS by both judges. **JUDGMENT: APPROVED** (`judgment.md`). Phase 2 gate: auto-approved (pre-approved mode). |
| Skills (Skill Map) | backend: `nestjs-expert`, `api-design-principles`, `tdd` (validator and filters) · frontend: `vercel-react-best-practices`, `tailwind-design-system`, `react-doctor` |

## 1. Approach Overview

The work splits into three pieces, all inside the existing layers:

1. **One shared website rule.** A single backend module normalizes and validates a website. The admin DTOs, the registration DTO and the Excel import all call it. The public projections pick the field by name, as they do for every other field (ADR-013's explicit-pick tactic).
2. **Narrow the public contract.** `additionalTraderTypes` and `capacityTons` leave `toPublicListItem` / `toPublicDetail`. The public role filter, `/metrics` and the dashboard aggregate count the main type only. The frontend public type loses both fields, so every render that still reads them fails the build. The compiler is the sweep (§10 DD-5).
3. **Retire capacity.** Remove it from every intake path, serializer, audit diff, template, seed and screen. The Prisma field stays, documented as retired. No migration touches it.

Data flow is unchanged: Prisma → serializer → JSON → typed client → components.

## 2. Data Model Changes

| Change | Detail |
|---|---|
| Add `Actor.website` | `String?`, `VARCHAR(255)`. One additive migration (`add_actor_website`). Existing rows get `NULL`. Reversible by dropping the column. |
| Retire `Actor.capacityTons` | No schema change. A comment on the field names this spec and says "retired 2026-12-11, column retained, never read or written". |
| Classify `website` | `pii-consent.policy.ts`: add to `PUBLICLY_DISCLOSED_FIELDS`. **Not** in `CONTACT_BLOCK_FIELDS` (it must appear on the list path). **Not** in `NEVER_PUBLIC_FIELDS`. |
| Seeds | `seed-data.ts`, `seed.ts`, `seed-synthetic.ts` stop writing `capacityTons`. Two seeded `GRANTED` actors get a website and one gets none, so the local stack shows both states. |

Pending `Registration.payload` rows (JSON) may still hold `capacityTons` (P-4). They are not migrated. The readers ignore the key (§4).

## 3. API Surface & Contracts

| Endpoint | Role | Change |
|---|---|---|
| `GET /api/v1/actors` | Public | Item gains `website: string \| null`. Loses `additionalTraderTypes`, `capacityTons`. `?role=` matches `traderType` only. |
| `GET /api/v1/actors/:id` | Public | Same field changes (composes the list item by name). |
| `POST /api/v1/consent/view` | Token bearer | Inherits through `toPublicDetail`: shows `website`, no additional types, no capacity. |
| `GET /api/v1/metrics` | Public | `actorTypes` = distinct main types of `GRANTED` actors. Shape unchanged. |
| `POST/PATCH /api/v1/admin/actors…`, bulk, import | Admin | Accept `website`. `capacityTons` is no longer a DTO property: the global pipe's `whitelist: true` strips it silently (P-1), so an old client is not rejected and the stored value is not touched. Responses gain `website` and lose `capacityTons`. `additionalTraderTypes` is unchanged on admin. |
| `POST /api/v1/registrations` | Public | Accepts optional `website`. `capacityTons` is stripped. |
| Admin registration review / approve | Admin | The serializer stops returning `capacityTons`. Approval copies `website` and stops copying `capacityTons` (`admin-registrations.service.ts:987`, P-3). |

Error envelope for an invalid website: the existing 400 `{ statusCode, error, message, details: [{ field: 'website', message }] }`. Import reports it as a row error naming the "Website" column.

## 4. Backend Design

| Area | Design | Traces |
|---|---|---|
| `common/website.ts` (new) | One pure function, `toStoredWebsite(raw)` → `null` (empty) · stored string · rejection reason. **Order matters (JD-1):** (1) trim; empty → `null`. (2) Reject any whitespace or control character left inside. (3) Reject a value starting with `//`. (4) **Scheme check before any prefix:** a value matching `^[A-Za-z][A-Za-z0-9+.-]*:` has a scheme. Its lower-cased scheme must be `http` or `https`, followed by `//`, or the value is rejected. So `mailto:a@b.org`, `javascript:…` (with or without `@host`), `data:…` and `ftp://…` are rejected **here**, never prefixed. `example.org:8080` also reads as a scheme and is rejected: such a site must be typed with `https://`. (5) Only a value with no scheme gets `https://` prepended. (6) Parse with the platform URL parser. Require protocol `http:`/`https:`, **empty username and password** (rejects `https://google.com@evil.com`), a hostname of at least two dot-separated labels, none empty (rejects `https://./`, `https://a..b`, `https://x.`), and a hostname that is not an IPv4 or IPv6 literal. (7) The **stored form is the parser's `href`**: scheme and host lower-cased, IDN host in punycode, `/` path for a bare host. What is validated is exactly what is stored, and the backslash and tab handling of the parser cannot diverge from the stored string (JD-6). (8) The stored form must be ≤ 255 characters (JD-7). A class-validator decorator plus `@Transform` wrap it for DTOs: on rejection the transform leaves the raw value in place, so the validator emits the field error with the rejection reason. The template import calls the same function. `tdd` applies. | FR-1, NFR-2 |
| `actors-admin.service.ts` | **The admin write path persists only fields in `SCALAR_FIELDS` (`:109-133`), copied by `buildScalarData` (`:1132-1146`) for create and partial update (P-16, JD-2).** Add `website`. Remove `capacityTons` from `SCALAR_FIELDS` and from `assertRequiredFieldsPresent` (`:559-573`). | FR-1 1.1, FR-5 5.2 |
| DTOs | `actor-create.dto.ts`, `registration-create.dto.ts`: add `website?`; delete `capacityTons`. `AdminActorCreateDto` extends `ActorCreateDto` and `AdminActorUpdateDto` is `PartialType(AdminActorCreateDto)`, so both admin DTOs inherit the change with no edit of their own (P-18). | FR-1, FR-5 |
| `intake-contract.ts` | Remove `capacityTons` from `INTAKE_REQUIRED_FIELDS` and from its shape types. `intake-contract.spec.ts` is updated to the new exact set. | FR-5 |
| `template-columns.ts` + generator | Add `{ header: 'Website', field: 'website', required: false, format: 'Optional. e.g. https://example.org' }` after "Position". Remove the Capacity column. `TEMPLATE_VERSION` → `v7`, **assigned once** in the first task that changes the template and kept by the second (`v7` is never released in between, DD-7). Regenerate the asset. | FR-1, FR-5, NFR-4 |
| `actor-import.service.ts` (template import), `import/import.service.ts` (partner-profile import, `'Capacity (volume in t)'`), `common/normalize.ts` `parseCapacityTons` | The template import parses "Website" through `common/website.ts`. **Both** services drop their capacity parse and its errors. Template-import sites: the `ParsedRow` field (`actor-import.service.ts:220`), the required check and parse (`:675-686`, `missingContractFieldErrors('capacityTons')`), and the create payload (`:863`) (JD-8). `parseCapacityTons` is deleted once it has no caller (P-15). | FR-1 1.5, FR-5 |
| Serializers | `role-aware.serializer.ts`: add `website`; drop `additionalTraderTypes`, `capacityTons`. `admin-actor.serializer.ts`: add `website`, drop `capacityTons`. `admin-registration.serializer.ts`: add `website`, drop `capacityTons`. | FR-2, FR-3, FR-5 |
| `actor-audit.service.ts` | `website` joins the snapshot and diff. `capacityTons` leaves both. Past audit rows keep the field as history. | FR-1 1.1, FR-5 |
| `actors.service.ts` (public) | `roleFilter` = `{ traderType: query.role }`. The `additionalTypes` include on the public select is removed (nothing public reads it any more). | FR-3 3.2 |
| `metrics.service.ts` | Drop the `actorAdditionalType.groupBy` query. `actorTypes` = size of the distinct main types. | FR-3 3.3 |
| Registrations | `registrations.service.ts:274` stores `website`, not `capacityTons`. The approval type `RegistrationApprovalPayload` (`admin-registrations.service.ts:370`) gains `website?` and loses `capacityTons`. Approval (`:987`) maps `website` and stops copying capacity. A legacy payload still holding `capacityTons` is read through that type, so the key is ignored (P-19, JD-5). | FR-1 1.6, FR-5 5.6 |
| Admin filters | `admin-actor-where.util.ts:35` and the registration queue filter are **unchanged** (main or additional). | FR-3 3.5 |

## 5. Frontend Design

### 5.1 Types and shared pieces

| Item | Design |
|---|---|
| `lib/api/actors.ts` | `PublicActorListItem` gains `website: string \| null`, loses `additionalTraderTypes` and `capacityTons`. `ActorsQuery` loses `capacityMin`/`capacityMax`. |
| `lib/api/actors-admin.ts`, `registrations*.ts` | Gain `website`, lose `capacityTons`. `additionalTraderTypes` stays on admin types. |
| `WebsiteLink` (new, `components/common/`) | **A pure function component: no hooks, no effects, no event handlers.** The map popup is serialized with `renderToString` into a Leaflet popup (`LeafletMap.tsx:14, 27, 96-100`), so the link must work as static HTML (P-17, JD-3). Renders nothing for `null` or for a value whose scheme is not `http(s)` (second line of defence, FR-2 2.5). Otherwise an `<a target="_blank" rel="noopener noreferrer nofollow">`. Visible text is the host without `www.`, single line, truncated with an ellipsis. The full URL goes in `title` and an sr-only suffix "(opens in a new tab)". Tokens: link colour and focus ring from §7. |

### 5.2 The six role-slot renders (FR-2, FR-3)

| Render | Today | After |
|---|---|---|
| `ProfileHeader.tsx` | `RoleBadges` main + additional | `RoleBadges` main only, then `WebsiteLink` on the same row (wraps under it on narrow screens) |
| `ActorPopup.tsx` | badges main + additional | main badge; `WebsiteLink` below it |
| `ActorListItem.tsx` | badges main + additional | main badge; `WebsiteLink` below it |
| `ActorCard.tsx` (directory) | badges main + additional | main badge; `WebsiteLink` below it |
| `ShortlistTable.tsx` (dashboard) | "Type" cell "Main +N"; last column "Capacity (t)" | "Type" cell shows the main type only. The freed last column becomes **"Website"** with `WebsiteLink`. The website stays in the dashboard table, where PABRA's comment puts it, without overloading the Type cell (DD-6). |
| `ConsentRecordPreview.tsx` | "Other types" row; "Annual capacity" row | "Website" row (plain text of the URL, so the actor sees exactly what will be published); both old rows removed |

`RoleBadges` and `RoleSummaryText` keep their optional `additionalTraderTypes` prop. The admin tables still pass it. Public call sites stop passing it, and the type change makes that a compile-time fact.

### 5.3 Other crops (FR-4)

`ProfileMarketActivity` renders, after the chip group, a line "Other crops: …" when `otherCrops` is non-empty. "No crops listed." shows only when both the chips and the other crops are empty. `ProfileContact` drops the "Other Crops" card. The "Profile" section keeps "Sex" alone.

### 5.4 Capacity removal (FR-5)

| Area | Change |
|---|---|
| Profile | Delete `ProfileCapacity.tsx` and its mount in `ProfileView`. |
| Popup, card, list item | Remove the capacity line. |
| Dashboard | `KpiBand`: remove the two capacity tiles and the `basis` sublabel machinery if nothing else uses it. Three tiles remain: Matching actors, Regions covered, Actor types. The grid `grid-cols-2 sm:grid-cols-3 lg:grid-cols-5` (`KpiBand.tsx:107`) and its "5 tiles" comments (`:14, :104`) become `grid-cols-1 sm:grid-cols-3` (no `lg` override), so no orphan tile on mobile, and the comments are updated (JD-9). `DashboardView.tsx:44-45, 186` stops importing and mounting `CapacityByCountryChart`. Icons left with no user (`IconScale`, and `IconChartBar` if unused elsewhere) are deleted. `aggregate.ts`: drop `totalCapacityTons`, `medianCapacityTons`, `capacityReportingCount`, `capacityByCountry`. Delete `CapacityByCountryChart.tsx` and `CapacityRangeControl.tsx`. Remove the capacity chip from `ActiveFilterChips`, the control from `DashboardFilters`, and the capacity filter from `useDashboardActors`. `filters-url.ts` drops the number fields, so an old bookmarked `?capacityMin=` is ignored, not an error (P-8). `lib/api/actors.ts` stops declaring and sending `capacityMin`/`capacityMax` (lines 108-109, 144-145). |
| Forms | `ActorForm.tsx`, `RegistrationForm.tsx`: remove the capacity input. The registration "Crops & capacity" fieldset is renamed "Crops". Add a "Website" input (optional, `type="url"`, `inputMode="url"`) to the Identity fieldset. Server errors on `website` map to the field through the existing `details` mapping. |
| Admin | `RegistrationDetailPanel` capacity row: removed. *(Corrected 2026-12-12, validation F3: this row also named an `ActorsTable` capacity column, which did not exist at HEAD; execution.md T-8.)* Website row added to the detail panel. |
| Content | `lib/content/intake-required-fields.ts` drops `capacityTons`. |
| Comments | Comments naming capacity in kept files are rewritten or removed (e.g. `ProfileContact.tsx:20`, `useDashboardActors.ts`), so the NFR-3 grep finds, in production code, only the schema comment and frozen migrations (JD-10; test files are excluded from that grep since the 2026-12-11 NFR-3 amendment). |

### 5.5 Page modes

All the screens above are existing ones in their current mode: public discovery (`/map`, `/directory`, `/dashboard`, profile), the token page (`/consent`), and admin. No mode changes.

## 6. Security & RBAC

- **XSS:** a user-supplied URL becomes an `href`. Two layers: the server rejects non-`http(s)` schemes on every intake path (NFR-2), and `WebsiteLink` refuses to render any other scheme. React escapes the text, and `rel="noopener noreferrer"` blocks `window.opener` access. `nofollow` keeps the registry from lending search ranking to submitted links.
- **Disclosure:** `website` is consent-gated by the same Prisma `WHERE` as every public read. Non-`GRANTED` actors never reach the serializer on list and detail (ADR-013). `pii-boundary.spec.ts` is extended per NFR-1.
- **Narrowing:** removing fields from public output cannot leak. The risk is the reverse, a field surviving, and the key-set pins catch it (P-6).
- **Consent text:** the accepted v1.0 editions list the published fields. They name capacity and do not name website (P-5). See DD-4.

## 7. Infrastructure / Deployment

No infra change. One Prisma migration (additive) runs through the existing governed path (`docs/infrastructure.md`, `backend/CLAUDE.md` § Data & migrations). The frontend and backend deploy together. An old frontend against the new backend would show no capacity and no types (fields missing → `—`/nothing), and a new frontend against the old backend would show no website. Neither breaks a page.

## 8. Shared Contracts

`PUBLICLY_DISCLOSED_FIELDS` gains `website`. `NEVER_PUBLIC_FIELDS` and `CONTACT_BLOCK_FIELDS` are unchanged. The frontend public type mirrors the backend projection (`frontend/CLAUDE.md` type fidelity).

## 9. Premise Ledger

**Count:** 18 verified, 2 `UNVERIFIED` (1 High, 1 Low).
**Blast-radius triggers:** `consumer` (response shapes and exported types change: P-6, P-7, P-20) · `shared-state` (the role filter, aggregate and metrics all read additional types: P-9) · `live-path` (stale `capacityTons` from an old client: P-1; the admin write path: P-16; the popup render path: P-17).

| # | Claim | Class | Citation (as run) | Verified at | If false | Settled by |
|---|---|---|---|---|---|---|
| P-1 | The global validation pipe strips unknown body properties instead of rejecting them, so a stale `capacityTons` is dropped silently. The pipe is shared by `main.ts` and `lambda.ts`. | live-path | `backend/src/common/validation-pipe.ts:94-95` (`transform: true`, `whitelist: true`; `grep -n forbidNonWhitelisted` → 0 hits) | `349044d` | FR-5 5.2 changes: old clients would get 400s and need a compatibility shim. **High** | — |
| P-2 | An upload whose template version differs from `TEMPLATE_VERSION` is rejected before any row is parsed. | existence | `backend/src/actors/actor-import.service.ts:367-370` | `349044d` | FR-5 5.3 needs its own header check. **Low** | — |
| P-3 | Registration approval copies `payload.capacityTons` onto the new actor. | location | `backend/src/registrations/admin-registrations.service.ts:987` | `349044d` | Nothing to remove there. **Low** | — |
| P-4 | Pending registrations in deployed environments hold `capacityTons` in their JSON payload. | data-env | `UNVERIFIED — confirm at source before relying on it` | — | The legacy-payload test (5.6) still stands; only its urgency changes. **Low** | T-7 tests a legacy payload regardless (task numbers per tasks.md). The data check is optional for the user at the HITL pause. |
| P-5 | The accepted consent editions list the published fields, name "Annual average capacity in tonnes", do not name a website, and end with "Any other information voluntarily provided…". | other | `node -e` over `backend/src/consent-requests/admin-consent-editions.json` and `backend/src/registrations/consent-policy.editions.json`: `/website/i` → no match in both; the field list quoted in this session | `349044d` | See P-12. **Low** | — |
| P-6 | `role-aware.serializer.spec.ts` pins the exact key set of both public projections, so a field added or left behind reddens there. | existence | `backend/src/common/role-aware.serializer.spec.ts:90, 110` (`Object.keys(result).sort()).toEqual(…)`) | `349044d` | T-4, T-5 and T-7 need their own key-set assertions. **Low** | — |
| P-7 | Consumers: 41 test files reference `additionalTraderTypes` and 56 reference capacity symbols. Production consumers are listed per file in §4/§5. | consumer | `grep -rln "additionalTraderTypes" backend/src frontend --include=*.ts --include=*.tsx \| grep -v node_modules \| grep -E "\.(test\|spec)\.tsx?$" \| wc -l` → 41; the same with `"capacityTons\|capacityMin\|capacityMax\|CapacityRange\|ProfileCapacity\|CapacityByCountry"` → 56; production files from the per-file `uniq -c` run in this session (40 files) | `349044d` | The budget and the task split change. **High** for the budget only | — |
| P-8 | Dashboard URL parsing reads `capacityMin`/`capacityMax` from a fixed field list and never throws on garbage, so removing them from the list makes old URLs harmless. | location | `frontend/lib/dashboard/filters-url.ts:16, 37, 51` | `349044d` | A compatibility branch is needed. **Low** | — |
| P-9 | Additional types are read by three public behaviours: the role filter, the dashboard aggregate and `/metrics`. Admin filtering is a separate utility. | shared-state | `backend/src/actors/actors.service.ts:85-95`; `frontend/lib/dashboard/aggregate.ts:94, 105`; `backend/src/metrics/metrics.service.ts:67-106`, shown on the landing page by `frontend/components/home/MetricsBand.tsx:76`; admin: `backend/src/actors/admin-actor-where.util.ts:35`, `backend/src/registrations/admin-registrations.service.ts:504` | `349044d` | A missed reader keeps leaking or counting hidden types. **High** | — |
| P-10 | Additional types render publicly in exactly six components. | consumer | `grep -rn -E "additionalTraderTypes\|additionalTypes" frontend/lib frontend/components frontend/app --include=*.ts --include=*.tsx`, non-test hits outside `components/admin` and `register`: `ProfileHeader.tsx:38`, `ActorPopup.tsx:76`, `ActorListItem.tsx:70`, `ActorCard.tsx:86`, `ShortlistTable.tsx:131,159-160`, `ConsentRecordPreview.tsx:32` (+ `aggregate.ts:94`, `RoleBadge.tsx` definitions) | `349044d` | A render keeps showing types. **High** | — |
| P-11 | The dashboard shortlist's last column is "Capacity (t)", so removing capacity frees a column. | location | `frontend/components/dashboard/ShortlistTable.tsx:103-116` | `349044d` | DD-6 places the website differently. **Low** | — |
| P-12 | Publishing a website is covered by the v1.0 consent text's "any other information voluntarily provided" clause, so no new consent edition is needed. | other | `UNVERIFIED — confirm at source before relying on it`. The text is verified (P-5). Whether it legally covers the website is an interpretation no repository check can settle. | — | A new consent edition (ADR-014 registry) becomes a prerequisite, and FR-2 waits for legal. **High** | The user at the design gate, then PABRA/legal. *(Settled 2026-12-12 record, validation F5: the user answered YES at the start of execution, execution.md Document Control; the legal confirmation stays open as OQ-7.)* |
| P-14 | The public privacy policy lists "Annual average capacity in tonnes" and "Business capacity information" as data collected and published. It is approved legal copy, outside this spec. | other | `frontend/lib/content/legal/privacy.ts:147, 260` | `349044d` | If PABRA/legal require the policy to match exactly, a legal-copy change is added (outside this spec). **Low** | — |
| P-15 | A second import path, the partner-profile import, parses capacity through a helper shared with the template import. | location | `backend/src/import/import.service.ts:59, 204`; `backend/src/common/normalize.ts:318` (`parseCapacityTons`); found by the reversion challenge | `349044d` | One intake path keeps collecting capacity (FR-5). **High** | — |
| P-16 | The admin create and update path persists only the fields named in `SCALAR_FIELDS`, which today includes `capacityTons`. `assertRequiredFieldsPresent` reads capacity too. | live-path | `backend/src/actors/actors-admin.service.ts:109-133` (`SCALAR_FIELDS`), `:1132-1146` (`buildScalarData` loops it), `:559-573` (`capacityTons: before.capacityTons` / `dto.capacityTons`); found by judge B, re-run by the architect | `349044d` | `website` is accepted and silently dropped on admin writes. **High** | — |
| P-17 | The map popup is static HTML produced by `renderToString(<ActorPopup>)` and bound with `bindPopup`. | live-path | `frontend/components/map/LeafletMap.tsx:14, 27, 96-100` | `349044d` | `WebsiteLink` could use hooks freely. **Low** | — |
| P-18 | `AdminActorUpdateDto` is `PartialType(AdminActorCreateDto)`, and `AdminActorCreateDto` extends `ActorCreateDto`. | location | `backend/src/actors/dto/admin-actor-update.dto.ts:2, 16`; `admin-actor-create.dto.ts:28` | `349044d` | Each admin DTO needs its own edit. **Low** | — |
| P-19 | Registration approval reads the stored payload through the typed `RegistrationApprovalPayload` (`capacityTons: number`) and picks fields explicitly. | location | `backend/src/registrations/admin-registrations.service.ts:370, 987` | `349044d` | A legacy key could reach the actor. **Low** | — |
| P-20 | Further consumers pin the changed contracts: `pii-consent.policy.spec.ts:43-51` pins `PUBLICLY_DISCLOSED_FIELDS` exactly; `pii-boundary.spec.ts` asserts every disclosed field by value for its GRANTED fixture and uses `capacityTons` sentinels (`:1348, 1535, 1560`); the fixtures `test/support/actor-import-workbook.fixture.ts:49`, `actor-input.fixture.ts:53`, `consent-public.fixture.ts:53` hold capacity. | consumer | the cited lines; `grep -n capacityTons backend/src/test/support/*.ts` → 3 hits | `349044d` | A gate reddens unexpectedly mid-task. **Low** | — |
| P-13 | The website validity rule can be implemented with the platform URL parser in Node 24 (Lambda `nodejs24.x`) without a new dependency. | data-env | Root `CLAUDE.md` (runtime `nodejs24.x`); WHATWG `URL` is a Node global | `349044d` | A dependency is added. **Low** | — |

## 10. Design Decisions

### DD-1: One website rule, normalized on write
- **Context:** four intake paths, an outside author, a link rendered to the public (FR-1, NFR-2).
- **Options:** (a) validate as-is and reject bare domains; (b) reject any non-http(s) scheme first, then prefix `https://` to scheme-less values, then validate and store the parsed canonical form; (c) store raw and normalize on read.
- **Decision:** (b). Applicants and Excel users type `www.x.org`, and rejecting that adds friction for no safety gain. Normalizing on write keeps one stored form that every reader trusts.
- **Consequences:** a site that only serves `http://` must be typed with its scheme. Accepted.

### DD-2: `website` is disclosed on list and detail, outside the contact block
- **Context:** PABRA places it on list-fed screens (OQ-2). `CONTACT_BLOCK_FIELDS` is absent from the list by design (ADR-013).
- **Decision:** add to `PUBLICLY_DISCLOSED_FIELDS` only. It is organisational, not personal. Bulk harvesting of business websites is not the harm ADR-013 guards against (it guards phone/email).
- **Consequences:** the ADR-013 row gets a dated note, not a rewrite.

### DD-3: Hide additional types publicly at the serializer and the queries, not only in the UI
- **Context:** OQ-1, OQ-5. Hiding only the badges would leave the data in the JSON and the filter able to infer it.
- **Decision:** drop the field from both projections; role filter, `/metrics` and the aggregate use the main type only; admin is untouched.
- **Reversion challenge (Step 2.3):** see §10.1.

### DD-4: No new consent edition for the website
- **Context:** P-5, P-12. The editions are append-only (ADR-014). Adding one forces re-consent flows.
- **Decision:** rely on the "any other information voluntarily provided" clause. The website is optional and self-supplied on every path except admin entry, where staff enter what the actor provided.
- **Consequences:** this is a legal interpretation (P-12, **High**). If the user or PABRA says no, FR-2's public display waits for a new edition. FR-1 (collecting it) can still ship.
- **Hard gate (JD-4):** the task that adds `website` to the public projection, and the task that renders it publicly, **do not start** until the user has recorded the P-12 decision in `execution.md`. A "no" splits FR-2 out of this spec: FR-1 ships, the public projection keeps `website` out, and the renders keep the slot empty.

### DD-5: Let the compiler sweep the public renders
- **Context:** 41 test files and 6 renders read `additionalTraderTypes`. 56 test files read capacity symbols (P-7).
- **Decision:** remove the fields from the frontend public types first in each frontend task. Every remaining public read becomes a build error, and the task closes when `npm run build` is green. Tests are then updated by the consumer sweep.
- **Consequences:** a render that reads the field through `any` or an untyped fixture escapes the compiler. The FR-3/FR-5 grep in the task gate covers that.

### DD-6: In the dashboard table, the website takes the freed capacity column
- **Context:** PABRA says "on the dashboard, in place of 'Additional actor type'". In the table the additional types are a "+N" suffix in the Type cell, and capacity frees the last column (P-11).
- **Decision:** the Type cell shows the main type; a "Website" column replaces "Capacity (t)". On every other screen the website sits in the badge slot.
- **Consequences:** column count unchanged, so the table's breakpoints are unaffected (`frontend/CLAUDE.md` per-table breakpoints).

### DD-7: One template version bump
- **Context:** two tasks change the template (website added, capacity removed). Two bumps would release a `v7` that nobody can use.
- **Decision:** the first task bumps to `v7` and regenerates. The second regenerates and keeps `v7`, because no `v7` asset leaves the branch in between.
- **Consequences:** the second task's gate is the byte-stability test, not a version change.

### DD-8: Retire capacity by unreachability, keep the column
- **Context:** OQ-4 (user). `backend/CLAUDE.md`: migrations are additive-only unless a spec says otherwise.
- **Decision:** remove every reader and writer. The Prisma field remains with a retirement comment. The TRD data model marks it retired.
- **Reversion challenge (Step 2.3):** see §10.1.

### 10.1 Reversion challenges (Step 2.3)

DD-3, DD-8 and the dashboard capacity removal revert delivered behaviour (additional types: `d972130`; capacity required: archived `actors/consent-intake/intake-required-fields`). One independent read-only reviewer was asked "what does removing this break?" for each (2026-12-11). It found breakage beyond the first draft. Each finding was re-checked here and folded in:

| Finding | Re-checked at | Design response |
|---|---|---|
| A **second import service**, `import/import.service.ts`, parses a `'Capacity (volume in t)'` column through the shared `parseCapacityTons` (`common/normalize.ts:318`) | `backend/src/import/import.service.ts:59, 204` | §4 import row now names both services and the shared helper. T-5 owns them (P-15). |
| The **privacy policy** says capacity is collected and published, and lists "Business capacity information" | `frontend/lib/content/legal/privacy.ts:147, 260` | Legal copy is not edited in this spec (it is the `legal/` spec's approved text). The text says the data **may** include capacity, which stays true of stored rows. Recorded as P-14 and OQ-7 for PABRA/legal. |
| The **consent editions** list capacity; they are hashed and append-only | `admin-consent-policy.ts:14, 33` (hash), P-5 | Not edited (ADR-014). Same answer as the privacy policy: "may include". Covered by OQ-7. |
| The **landing page** shows `/metrics` `actorTypes` (`MetricsBand`), so the public number can drop after DD-3 | `frontend/components/home/MetricsBand.tsx:76` | Intended by OQ-5. Added to P-9's readers; its tests join T-3's consumers. |
| `aggregate.ts` reads `additionalTraderTypes` from the list response, so once T-4 (backend) ships the dashboard silently counts the main type only, before T-6 | `frontend/lib/dashboard/aggregate.ts:94` | Harmless and consistent with OQ-5. T-4 and T-6 ship in the same PR. T-6 removes the dead read. |
| Admin and public results for the same role now differ | `admin-actor-where.util.ts:35` | Intended (OQ-5: admin unchanged). Stated in FR-3 3.5. |
| The API client still declares and sends `capacityMin`/`capacityMax` | `frontend/lib/api/actors.ts:108-109, 144-145` | Added to §5.4. |
| `pii-boundary.spec.ts` uses `capacityTons` in sentinel lists and fixtures | `backend/src/test/pii-boundary.spec.ts:1348, 1535, 1560` | T-7 rewrites them as absence assertions (NFR-1). |
| Partners holding a `v6` workbook can no longer import | `actor-import.service.ts:360-376` | Intended (FR-5 5.3). Release note: tell PABRA to re-download the template. |
| No capacity sorting, no actor export, no email mentions | reviewer's greps | Nothing to do. |

## 11. Budget (Step 2.4)

| Measure | Estimate |
|---|---|
| Tasks | 9 (§12). Round-1 judgment split website collection from website publication, so the P-12 legal gate blocks publication only. |
| LOC | about 1,600 changed: about 600 production (much of it deletions) and about 1,000 tests and fixtures. The 56 + 41 consumer test files dominate. |
| Review rounds | 12: one per task, two for the baseline-docs task (rules text), plus two margin |

Depth check: Standard holds. The size comes from consumer breadth, not from design risk. **Tripwire:** more than 11 tasks, more than 2,100 LOC, or more than 14 review rounds stops execution for the user.

## 12. Task sketch (for Phase 3)

1. FR-4: other crops under the main crops (frontend only).
2. Website collection, backend (FR-1): migration, `common/website.ts`, DTOs, `SCALAR_FIELDS`, template import + template `v7`, admin and admin-registration serializers, audit, registration store and approval. Admin output only; the public projections are untouched.
3. Website collection, frontend (FR-1): admin and registration forms, admin types, review panel.
4. Hide additional types, backend (FR-3): public projections, public role filter, `/metrics`, `pii-boundary.spec.ts` absence.
5. Publish the website, backend (FR-2): disclosure set, public projections, `pii-boundary.spec.ts` presence and absence. **Gated by P-12 (DD-4).**
6. Public renders, frontend (FR-2, FR-3): public types, `WebsiteLink`, the six renders, aggregate main-type only. The website half is **gated by P-12**; on a no, the renders only drop the types.
7. Retire capacity, backend (FR-5): intake contract, DTOs, `SCALAR_FIELDS`, serializers, audit, both imports + template (keeps `v7`), registration and approval, seeds, fixtures, schema comment.
8. Retire capacity, frontend (FR-5): types, client query, forms, dashboard (tiles, grid, chart, filter, chips, URL), renders, admin table and panel, comments.
9. Baselines and guides (FR-6), Reviewer mandatory.

## 13. Test Plan Outline

| FR | Tests |
|---|---|
| FR-1 | `website.spec.ts` table: valid; bare domain; `HTTPS://X.ORG` → `https://x.org/`; `javascript:alert(1)`; **`javascript:alert(1)@evil.com`**; `data:…`; `ftp://x.org`; **`mailto:a@b.org`**; **`//evil.com`**; **`https://google.com@evil.com`**; `https://`; `https://./` and `https://a..b` (empty label); `https:////x.org` → **accepted**, stored `https://x.org/` (the parser collapses the slashes, Node 22.23.4); `https://x.org\@evil.com` → accepted, stored `https://x.org/@evil.com` (backslash read as `/`, no userinfo); `example.org:8080` and `localhost:3000` → rejected (read as a scheme); `http://127.0.0.1`; `https://[::1]`; no dot; an IDN host (stored as punycode); an embedded tab or newline; a stored form of exactly 255 and 256 characters. Each rejection case must be rejected **before** any prefix (JD-1); DTO e2e 400s on admin create and registration; import row errors; approval copies the website |
| FR-2 | `pii-boundary.spec.ts` presence (GRANTED, list and detail, consent view) and absence (non-GRANTED); `WebsiteLink` unit (null, unsafe scheme, `rel`, `target`); one component test per render |
| FR-3 | `pii-boundary.spec.ts` key absence; `actors.service` and e2e `?role=` main-only; `metrics.service` and `aggregate` unit; admin filter regression |
| FR-4 | `ProfileView`/`ProfileMarketActivity` tests (order, none, only-other, exactly once) |
| FR-5 | `intake-contract.spec.ts` exact set; e2e stale `capacityTons` stripped and existing value untouched; `v6` rejected; legacy registration payload approved; dashboard/KPI tests; NFR-3 grep |
| FR-6 | grep sweep + Reviewer |
| Visual | Rendered captures at 375, 768 and 1440 px (`frontend/CLAUDE.md`) of `/map` (popup), `/directory`, `/dashboard` and a profile, reviewed by the user at the HITL pause (requirements §8) |
