# Requirements: PABRA display changes (website, crop order, retire capacity)

- Spec path: docs/specs/enhancement/pabra-display-changes/
- Status: Approved (2026-12-11)
- Author / Date: Cristian Gamboa (with Claude) / 2026-12-11
- Related: proposal.md (2026-12-11; OQ-1, OQ-2, OQ-4, OQ-5 resolved by the user) · docs/prd.md §problem, AC-4 · docs/trd/trd.md data model, Disclosure set, ADR-013, QA-1 · docs/ux-ui/design.md (profile, map popup, directory card, dashboard)

| Document Control | Value |
|---|---|
| Type | Change |
| Deliverable | software |
| AI Agent | no |
| Depth | **Standard**. Adds a public field (a new column on a PII-gated contract), narrows three public behaviours, and retires a required intake field. No destructive migration and no infra change. |
| Approval Mode | gated (inherited from the proposal) → **pre-approved (user, 2026-12-11)** for the rest of `/akili-specify`: *"si, continua como lo recomiendas, hasta que terminemos la tarea"*. Phase 1 gate: approved by the user (*"si, continua con el diseño"*). |
| Branch | `enhancement/pabra-display-changes`, from `staging` → merge to `staging` → PR `staging` → `main` |
| Jira | epic ATP-102. Child tickets: `UNVERIFIED — confirm in Jira` |
| Deferred | PABRA **1b** (technical support areas), proposal §6. `technicalSupport` stays in `NEVER_PUBLIC_FIELDS`. |

## 1. Summary

PABRA asked for three display changes (comments 1a, 1c, 4a). An actor's **website** replaces its **additional actor types** everywhere the public sees them. **Other crops** appear under the main crops. **Capacity** is retired from every input, rule, response and screen, except the admin audit history, which shows past changes as recorded *(amended 2026-12-12, validation F1)*. Additional types and capacity values stay stored: additional types remain visible and editable to `Admin`, and capacity becomes a dormant column no code reads.

## 2. Glossary

| Term | Meaning |
|---|---|
| Public path | `GET /api/v1/actors`, `GET /api/v1/actors/:id`, `GET /api/v1/metrics`, `POST /api/v1/consent/view`, and every public screen built from them. |
| Additional types | An actor's actor types besides its main `traderType` (relation `additionalTypes`, wire field `additionalTraderTypes`). |
| Role slot | The place on a public screen where additional types are shown today: badges, "Main +N" text, or the "Other types" row (§3). |
| Intake paths | Admin create/edit (`/admin/actors`), both Excel imports (the template import and the partner-profile import), public self-registration and its admin review. |
| Retired field | A column kept in the schema with its stored values, which no intake path writes, no rule requires, and no response returns. |

## 3. System Context & Scope (pre-change baseline, 2026-12-11, `origin/staging` at `b337b05`)

- `Actor` has no website column: `backend/prisma/schema.prisma`, model `Actor`.
- The public list and detail projections return `additionalTraderTypes` and `capacityTons`: `backend/src/common/role-aware.serializer.ts:132-133, 162-163`.
- The role slot exists in six public renders: `ProfileHeader.tsx:38`, `ActorPopup.tsx:76`, `ActorListItem.tsx:70`, `ActorCard.tsx:86` (badges via `RoleBadges`); `ShortlistTable.tsx:159-160` ("Main +N" via `RoleSummaryText`); `ConsentRecordPreview.tsx:30-33` ("Other types" row).
- Additional types also drive three public behaviours: the role filter matches the main **or** an additional type (`backend/src/actors/actors.service.ts:85-95`); the dashboard type chart and "Actor types" KPI count both (`frontend/lib/dashboard/aggregate.ts:94-106`); `/metrics` `actorTypes` counts both (`backend/src/metrics/metrics.service.ts:67-106`).
- Admin filtering by type also matches additional types (`backend/src/actors/admin-actor-where.util.ts:35`). It is out of scope and stays as is.
- On the profile, main crops are chips in "Market Activity" (`ProfileMarketActivity.tsx:42-75`). `otherCrops` is a separate card in "Profile", next to "Sex" (`ProfileContact.tsx:108-135`). The consent preview already lists "Crops" and then "Other crops" (`ConsentRecordPreview.tsx`).
- `capacityTons` is nullable in the database (`Decimal?`) but required by every intake path (`backend/src/common/intake-contract.ts:20-26`; DTOs `actor-create.dto.ts:118`, `registration-create.dto.ts:232`). It is an import column (`template-columns.ts:175-177`, `TEMPLATE_VERSION = 'v6'`), and an outdated template is rejected (`actor-import.service.ts:367-370`).
- Capacity is shown in public on the profile, popup, card, list item, shortlist and consent preview, and in two KPIs, a series, a filter and the dashboard chart (`aggregate.ts`, `KpiBand.tsx:83-84`, `CapacityByCountryChart.tsx`, `CapacityRangeControl.tsx`, `ActiveFilterChips.tsx`). It also appears on admin screens and in the admin and registration payloads (proposal §3).
- Pending self-registrations store their payload as JSON, so a registration submitted before this change can carry `capacityTons`: `UNVERIFIED — confirm at source before relying on it` (settled in design).

## 4. Functional Requirements

### FR-1: An actor can have a website
- **Description:** Every intake path MUST accept an optional `website`, except the partner-profile import, whose columns follow the partner's own file format and gain nothing here. A value MUST be an absolute URL whose scheme is `http` or `https`, with no user name or password, and a named host (not an IP address). A value that carries any other scheme MUST be rejected **before** anything is prepended. Only a value with no scheme (`www.example.org`, `example.org`) gets `https://` prepended. The website is stored in canonical form (lower-case scheme and host, `/` for a bare host), and that stored form MUST be at most 255 characters. An empty value MUST be stored as no website. *(Amended 2026-12-11, design judgment round 1, JD-1/JD-6/JD-7: the draft let `mailto:a@b.org` become a valid `https://` URL, and said "255 after trimming". Amended 2026-12-12, validation F6: scenarios 1.2 and 1.3 read "any intake path that accepts a website", matching the partner-import exemption above.)*
- **Rationale / Source:** PABRA 1a; proposal §5.
- **Acceptance criteria:**
  - **Scenario 1.1 (admin):** GIVEN an `Admin` creating or editing an actor WHEN they enter `https://seeds.example.org` and save THEN the actor's website is `https://seeds.example.org/` (its stored form) AND the admin detail and the audit log show it.
  - **Scenario 1.2 (bare domain):** GIVEN any intake path that accepts a website WHEN the value is `www.seeds.example.org` THEN it is stored as `https://www.seeds.example.org/`. WHEN the value is `HTTPS://Seeds.Example.org` THEN it is stored as `https://seeds.example.org/`.
  - **Scenario 1.3 (unsafe scheme):** GIVEN any intake path that accepts a website WHEN the value is `javascript:alert(1)`, `javascript:alert(1)@evil.com`, `data:text/html,…`, `ftp://x.org` or `mailto:a@b.org` THEN the request is rejected with a field-level error on `website`. BUT it must NOT be stored, and it must NOT be turned into an `https://` URL by prefixing. AND IT MUST be rejected by the server, not only by the form.
  - **Scenario 1.4 (malformed, deceptive or long):** GIVEN a value that is not a URL (`not a url`, `https://`), is protocol-relative (`//evil.com`), carries credentials (`https://google.com@evil.com`), names an IP host (`http://127.0.0.1`), contains a tab or newline, or whose stored form exceeds 255 characters WHEN submitted THEN it is rejected with a field-level error on `website`.
  - **Scenario 1.5 (import):** GIVEN the new import template WHEN a row carries a valid website, a bare domain, an empty cell or an unsafe value THEN it is respectively stored, normalized, stored empty, or reported as a row error naming the Website column.
  - **Scenario 1.6 (self-registration):** GIVEN an applicant registering WHEN they enter a website THEN it is validated as above AND, on approval, it is copied to the actor.
- **PII/RBAC impact:** None. A website is organisational data, not personal contact data.

### FR-2: The public sees the website where it saw additional types
- **Description:** For a `GRANTED` actor, every public path that returns the actor MUST return `website` (string or `null`). Every render of the role slot (§3, six places) MUST show the website as a link in that slot when the actor has one (the consent preview shows it as plain text, design §5.2; amended 2026-12-11), and show nothing in its place when it has none.
- **Rationale / Source:** PABRA 1a ("show each actor's website on the dashboard, in place of the 'Additional actor type' field"); proposal OQ-2.
- **Acceptance criteria:**
  - **Scenario 2.1 (list and detail):** GIVEN a `GRANTED` actor whose stored website is `https://seeds.example.org/` WHEN `GET /api/v1/actors` and `GET /api/v1/actors/:id` are called anonymously THEN both return `website: "https://seeds.example.org/"`.
  - **Scenario 2.2 (non-granted):** GIVEN a non-`GRANTED` actor with a website WHEN any public list, detail or metrics path is called THEN the website value appears nowhere in the response. BUT `POST /api/v1/consent/view` with that actor's open link MUST return it (the preview shows what accepting would publish, TRD §8).
  - **Scenario 2.3 (renders):** GIVEN an actor with a website WHEN the profile header, map popup, map list item, directory card, dashboard shortlist row and consent preview render THEN each shows a link to the website in the role slot, except the consent preview, which shows the stored URL as plain text so the actor sees exactly what will be published (design §5.2). *(Amended 2026-12-11, T-6 execution, user-approved: the scenario listed the consent preview among the link renders, contradicting design §5.2. Amended 2026-12-12, validation F7: the clause below binds each link, not the plain-text preview.)* AND each link MUST open in a new tab with `rel` containing `noopener`, `noreferrer` and `nofollow`.
  - **Scenario 2.4 (no website):** GIVEN an actor without a website WHEN the same six renders run THEN no website element, no empty label and no placeholder link is shown. BUT the main type MUST still show.
  - **Scenario 2.5 (unsafe stored value):** GIVEN a stored website whose scheme is not `http`/`https` (data written before validation existed, or written directly to the database) WHEN a public render receives it THEN no link is rendered.
- **PII/RBAC impact:** Widens `Public` by one non-personal field, consent-gated like every other disclosed field.

### FR-3: The public no longer sees, filters or counts additional types
- **Description:** No public path MUST return `additionalTraderTypes`. No public screen MUST show an additional type. The public role filter, the dashboard type chart and "Actor types" KPI, and `/metrics` `actorTypes` MUST use the main type only. Stored additional types, the admin reads, admin filters and the admin and registration forms MUST behave as before.
- **Rationale / Source:** PABRA 1a; proposal OQ-1 and OQ-5 (user, 2026-12-11: hide from the public only, and filters and counts use the main type only).
- **Acceptance criteria:**
  - **Scenario 3.1 (responses):** GIVEN an actor with main type `TRADER` and additional type `PROCESSOR` WHEN any public path returns it THEN the body contains no `additionalTraderTypes` key.
  - **Scenario 3.2 (filter):** GIVEN that actor WHEN `GET /api/v1/actors?role=PROCESSOR` is called THEN the actor is **not** returned. WHEN `?role=TRADER` is called THEN it is returned.
  - **Scenario 3.3 (counts):** GIVEN only that actor WHEN the dashboard aggregates and `/metrics` are computed THEN the type chart has one bar (`TRADER`, 1) and `actorTypes` is 1. BUT it must NOT count `PROCESSOR`.
  - **Scenario 3.4 (renders):** GIVEN that actor WHEN the six role-slot renders run THEN none shows "Processor", a "+1", or an "Other types" row.
  - **Scenario 3.5 (admin unchanged):** GIVEN that actor WHEN an `Admin` reads it, filters the admin table by `PROCESSOR`, or edits its types THEN behaviour is exactly as before. AND IT MUST still store the additional type.
- **PII/RBAC impact:** Narrows `Public`.

### FR-4: Other crops appear below the main crops on the profile
- **Description:** On the public profile, `otherCrops` MUST be shown inside the Market Activity section, directly after the main-crop chips, and MUST no longer appear in the "Profile" section.
- **Rationale / Source:** PABRA 1c.
- **Acceptance criteria:**
  - **Scenario 4.1:** GIVEN an actor with crops `bean, sorghum` and other crops `Maize, Cassava` WHEN its profile renders THEN Market Activity shows the two chips followed by "Other crops: Maize, Cassava". AND IT MUST appear after the chips in document order.
  - **Scenario 4.2 (none):** GIVEN an actor with no other crops WHEN the profile renders THEN no "Other crops" line is shown. BUT the chips MUST still show.
  - **Scenario 4.3 (only other crops):** GIVEN an actor with no main crop and with other crops WHEN the profile renders THEN the "No crops listed." message is not shown and the other crops line is.
  - **Scenario 4.4 (moved, not duplicated):** GIVEN any actor with other crops WHEN the profile renders THEN the text "Other crops" appears exactly once on the page. *(Amended 2026-12-11, T-1 execution, user-approved: "any actor" contradicted Scenario 4.2, which requires no "Other crops" text when the actor has none.)*
- **PII/RBAC impact:** None. `otherCrops` is already disclosed, and this is a layout change.

### FR-5: Capacity is retired
- **Description:** No intake path MUST collect or require capacity. No response (public or admin) MUST return `capacityTons`. *(Amended 2026-12-11, T-7 execution, user-approved: the one exception is the admin audit-history read, which shows past changes as they were recorded, so an audit row written before the retirement may still name `capacityTons` (design §4). No current-state read returns it.)* No screen (public or admin) MUST show capacity, except the admin audit-history panel, which renders those recorded rows as they are. *(Amended 2026-12-12, validation F1, user-approved option a: the 2026-12-11 exception covered the audit-history read but not the screen that renders it.)* The dashboard MUST drop the total and median capacity KPIs, the capacity-by-country chart and the capacity range filter. The column and its stored values MUST be kept and left unchanged.
- **Rationale / Source:** PABRA 4a; proposal OQ-4 (user, 2026-12-11: stop showing and collecting, keep the column).
- **Acceptance criteria:**
  - **Scenario 5.1 (intake):** GIVEN the admin form, the registration form and the new import template WHEN shown THEN none has a capacity field or column. AND submitting an actor without capacity succeeds.
  - **Scenario 5.2 (stale input):** GIVEN an API client that still sends `capacityTons` on admin create/update or on registration WHEN the request is processed THEN the value is not stored. BUT it must NOT change an existing stored value.
  - **Scenario 5.3 (old template):** GIVEN an import file made from the `v6` template WHEN uploaded THEN it is rejected with the existing "template is out of date" message, and no row is written.
  - **Scenario 5.4 (responses):** GIVEN an actor with a stored capacity of 120 t WHEN any public path or admin read of the actor returns it THEN the body has no `capacityTons` key. *(Amended 2026-12-11: the audit-history read is excluded; it returns past changes as recorded, see FR-5. Amended 2026-12-12, validation F1: so is the admin audit-history screen that renders them.)*
  - **Scenario 5.5 (dashboard):** GIVEN the public dashboard WHEN it renders THEN it shows no capacity tile, no capacity chart, no capacity filter and no capacity chip, AND the remaining KPIs, charts and filters work as before.
  - **Scenario 5.6 (pending registration):** GIVEN a registration submitted before this change whose payload holds `capacityTons` WHEN an `Admin` reviews and approves it THEN the review screen shows no capacity and the created actor gets no capacity value.
  - **Scenario 5.7 (data kept):** GIVEN existing actors with stored capacity WHEN this change is deployed THEN no migration alters or drops the column and every stored value is unchanged.
- **PII/RBAC impact:** Narrows `Public` and `Admin` output by one field.

### FR-6: The baselines state the new rules
- **Description:** `docs/prd.md`, `docs/trd/trd.md`, `docs/ux-ui/design.md`, and every root or child guide that repeats the claim (`CLAUDE.md`, `AGENTS.md`, `backend/`, `frontend/`) MUST describe the change: `website` in the disclosure set, additional types admin-only, capacity retired with its column kept, other crops under the main crops.
- **Acceptance criteria:**
  - **Scenario 6.1:** GIVEN the change is applied WHEN those files are searched case-insensitively for `capacity`, `additionalTraderTypes`, `additional type` and `website` THEN every hit matches the new behaviour or is historical and dated.
  - **Scenario 6.2:** The TRD Disclosure set lists `website` in `PUBLICLY_DISCLOSED_FIELDS` and not in `CONTACT_BLOCK_FIELDS`. The TRD data model marks `capacityTons` "retired 2026-12-11, column retained, not read". The PRD problem statement no longer promises capacity.
  - BUT it must NOT rewrite archived specs or kaizen records, and AND IT MUST record the change as dated notes rather than rewriting accepted ADRs.
- **PII/RBAC impact:** None (documentation). Constitutional files: a Reviewer is mandatory (root `CLAUDE.md`).

## 5. Non-Functional Requirements

| ID | Requirement | Measure |
|---|---|---|
| NFR-1 | Boundary proven over HTTP | `backend/src/test/pii-boundary.spec.ts` asserts, by key and by value, `website` present for `GRANTED` actors on list and detail, and absent for non-`GRANTED` actors, and `additionalTraderTypes` and `capacityTons` absent on every public path. |
| NFR-2 | One validation rule | A single backend definition of "valid website" is used by every intake path. The frontend link guard is the second line of defence, not the rule. |
| NFR-3 | Retired means unreachable | After the change, `capacityTons` appears in production code under `backend/src`, `backend/prisma` and `frontend/` only in the Prisma schema field and its retirement comment and the frozen migration history. Test files (`*.spec.ts`, `*.test.ts(x)`, `backend/src/test/support/`) may name the retired key literally, to send it as stale input or to assert its absence. Checked by a grep in the task gate that excludes test files. *(Amended 2026-12-11, T-7 execution, user-approved: the measure covered spec files, which must name the key to prove it is stripped and absent; T-7 had hidden the name from the grep by assembling it at runtime.)* |
| NFR-4 | Template is byte-stable and versioned | `TEMPLATE_VERSION` moves from `v6` to `v7`, and the committed `frontend/public/templates/actor-import-template.xlsx` is regenerated and matches the generator test. |
| NFR-5 | Gates stay green | Every command in root `CLAUDE.md` § Verification commands for `backend/` and `frontend/`. "Green" means no new failures against the `staging` baseline. |

## 6. Data & Schema Impact

- **Added:** `Actor.website`, nullable, at most 255 characters. Additive migration. Existing actors get `NULL`.
- **Retired, retained:** `Actor.capacityTons` stays, unchanged and unwritten, with a schema comment naming this spec.
- **Unchanged:** the `ActorAdditionalType` relation and its rows.
- No backfill, no destructive migration.

## 7. Out of Scope

- PABRA 1b (deferred), 2c and 3a.
- Dropping `capacityTons` (a later, separate decision).
- Admin filters, admin table columns for types, and duplicate detection.
- Checking that a website is reachable, or showing link previews.

## 8. Defect classes and their gates

| Defect class this spec can produce | Gate that catches it |
|---|---|
| A public path still returns `additionalTraderTypes` or `capacityTons`, or leaks a non-`GRANTED` website | `pii-boundary.spec.ts` by key and by value (NFR-1) |
| A `javascript:`/`data:` URL stored, or rendered as a link | Backend validation unit tests and e2e 400s (Scenarios 1.3, 1.5), plus a component test of the link guard (Scenario 2.5) |
| An intake path forgotten (website missing, or capacity still required on one path) | Per-path e2e/unit tests and `intake-contract.spec.ts`, which asserts the required set exactly |
| A render forgotten (one of the six slots still shows types or capacity) | Component tests for each of the six renders, plus the FR-3/FR-5 grep in the task gate |
| Public filter or counts still include additional types | Service unit tests and an e2e on `?role=` (3.2); aggregate and metrics unit tests (3.3) |
| Pending registration with `capacityTons` breaks approval | Approval test with a legacy payload (5.6) |
| Template drift (header changed, version not bumped, asset stale) | The existing template generator test and the byte-stability check (NFR-4) |
| Type drift between backend and frontend shapes | `npm run build` in both packages |
| A layout regression where the website replaces badges (wrapping, overflow of a long URL in a narrow card or table cell) | **No automated check**: jsdom cannot measure layout. Substitute: a human look at `/map`, `/directory`, `/dashboard` and a profile at a narrow and a wide viewport at the HITL pause before merge |
| A stale claim in a baseline | FR-6 grep sweep plus the mandatory Reviewer. No automated check evaluates the truth of prose |

## 9. Dependencies & Assumptions

- Depends on `enhancement/approximate-public-gps` (in `staging`), which last changed the public projections.
- The website is shown for `GRANTED` actors only, like every other disclosed field.

## 10. Open Questions

| ID | Question | Owner | Default |
|---|---|---|---|
| OQ-3 | Technical support: support needed or support offered? | PABRA | Gates only the deferred 1b |
| OQ-6 | Should PABRA confirm that stored capacity values may stay in the database, unread? | User → PABRA | Keep them (proposal OQ-4) |
| OQ-7 | The privacy policy and the v1.0 consent texts still say capacity "may" be collected and published, and they do not name the website (they cover it as "any other information voluntarily provided"). Is that acceptable, or does PABRA/legal want a new edition? | User → PABRA/legal | Acceptable; no legal copy is changed in this spec (design P-12, P-14) |
