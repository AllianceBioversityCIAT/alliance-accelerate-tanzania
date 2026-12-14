# Proposal: Change what the public profile shows (PABRA comments 1a, 1c, 4a; 1b deferred)

> **Answer first:** PABRA asked for four changes to what the public site shows about an actor. This spec takes three of them:
> 1. **1a:** show the actor's **website** where the "additional actor type" badges appear today.
> 2. **1c:** list **other crops below the main crops**.
> 3. **4a:** **retire actor capacity**. It stops being collected, required and shown everywhere. *(Superseded in part 2026-12-11/12, see requirements.md FR-5: the admin audit history still shows past capacity changes as recorded.)* The column is **kept, nullable and dormant**, so there is no destructive migration.
>
> **1b** (technical support areas) is **deferred**. Its meaning is unconfirmed: does it mean support the actor needs or support it offers? It also requires reviewing the free text before it is published (§6, OQ-3).
>
> The recommendation is **one spec with ordered tasks**: 1c, then 1a, then 4a. The three changes touch the same projection and the same screens, so running them in parallel would collide. Nothing in this spec is irreversible. Every open question that blocks this spec is resolved (§12). Only OQ-3, which gates the deferred 1b, remains open.

## 1. Document Control

| Field | Value |
|---|---|
| Spec Path | `enhancement/pabra-display-changes` |
| Slug | `pabra-display-changes`, derived from the free-text argument (PABRA comments 1a, 1b, 1c, 4a) |
| Scope decision | 2026-12-11, by the user: **1b deferred** until its meaning is confirmed. **4a reduced** to stop showing and collecting capacity, keeping the column. **Additional actor type is hidden from the public only**, never deleted (OQ-1), and public filters and counts use the main type only (OQ-5). **The website appears exactly where PABRA's document places it**, in place of the additional-type badges (OQ-2). |
| Type | **Change**. The code does what the baseline specifies today. The client is asking for different behaviour. |
| Deliverable | software |
| Stack (detected) | `frontend/package.json` (Next.js) → `vercel-react-best-practices`, `tailwind-design-system`, `react-doctor` · `backend/package.json` (NestJS) → `nestjs-expert`, `api-design-principles`. Taken from the repository's Skill Map. `software-architect` → `references/stack-detection.md` is not present in this checkout and was not evaluated. |
| Approval Mode | gated |
| Requirement source | PABRA Registry comments (pasted by the user, 2026-12-09), items **1a, 1c, 4a** (1b deferred). Jira epic **ATP-102**. The child tickets for these items are `UNVERIFIED — confirm in Jira before /akili-specify`. |
| Depends on | `enhancement/approximate-public-gps` (archived 2026-12-11, on `origin/staging`). It last changed `toPublicListItem` / `toPublicDetail`. |
| Parallel-safe | **no**. All three items touch `backend/src/common/role-aware.serializer.ts` and the public profile, map and directory components. The remaining PABRA item 2c (separate company and contact emails) touches `pii-consent.policy.ts` and the contact block, so it must also run after this spec, not beside it. |
| Branch | `enhancement/pabra-display-changes`, cut from `origin/staging` on 2026-12-11. Overlap check: `git log --oneline --all -5 -- backend/src/common/role-aware.serializer.ts frontend/components/profile`. The newest commit is `95aff39` (approximate-public-gps), already in `staging`. No other branch touches these files. |
| Constraint | Work on the D: drive only. |

## 2. Intent

PABRA wants the public profile to describe **how to reach an actor as a business** (its website) and to present crops in a natural order. It also wants capacity gone, a field it no longer wants collected or shown. This is part of what PABRA needs before it re-uploads the data it withdrew after the 2a finding.

## 3. Problem / Current Behavior

| # | What happens today | Evidence |
|---|---|---|
| 1a | No actor has a website field. The `Actor` model has no such column. | `backend/prisma/schema.prisma` (model `Actor`) |
| 1a | Additional actor types appear publicly in **six** places. Four render them as badges: the profile header, the map popup, the map list item and the directory card. The dashboard shortlist shows them as "Main +N" text, and the consent preview has an "Other types" row. *(Corrected 2026-12-11 at `/akili-specify`: the first draft listed three places from a case-sensitive grep.)* | `frontend/components/profile/ProfileHeader.tsx:38`, `frontend/components/map/ActorPopup.tsx:76`, `frontend/components/map/ActorListItem.tsx:70`, `frontend/components/directory/ActorCard.tsx:86` → `RoleBadges`; `frontend/components/dashboard/ShortlistTable.tsx:159-160` → `RoleSummaryText`; `frontend/components/consent/ConsentRecordPreview.tsx:30-33` |
| 1a | Additional types also feed three public behaviours that are not labels: the public role filter (`?role=` matches the main **or** an additional type), the dashboard "by type" chart and "Actor types" KPI, and `/metrics` `actorTypes`. | `backend/src/actors/actors.service.ts:85-95`, `frontend/lib/dashboard/aggregate.ts:94-106`, `backend/src/metrics/metrics.service.ts:67-106` |
| 1c | Other crops are not shown with the main crops. Main crops are chips under "Market Activity". `otherCrops` is a separate card under "Profile", beside "Sex", in the contact component. | `frontend/components/profile/ProfileMarketActivity.tsx:42-75`, `frontend/components/profile/ProfileContact.tsx:108-135` |
| 4a | The database column is already **nullable** (`capacityTons Decimal? @db.Decimal(10, 2)`). What makes it required is application code only. | `backend/prisma/schema.prisma` (model `Actor`) |
| 4a | `capacityTons` is a **required** intake field on every intake path, and both create DTOs declare it non-optional. | `backend/src/common/intake-contract.ts:20-26` (`INTAKE_REQUIRED_FIELDS`), `backend/src/actors/dto/actor-create.dto.ts:118`, `backend/src/registrations/dto/registration-create.dto.ts:232` |
| 4a | Old import templates carrying the capacity column are rejected once `TEMPLATE_VERSION` changes (currently `v6`). | `backend/src/common/template-columns.ts:47`, `backend/src/actors/actor-import.service.ts:367-370` |
| 4a | It is public on the list path and feeds the dashboard: the total and median tonnage KPIs, the capacity-by-country series, a capacity range filter (client-side: `capacityMin` does not appear in `backend/src`), and a shortlist column. | `frontend/lib/dashboard/aggregate.ts:21-38, 84-120`, `frontend/components/dashboard/KpiBand.tsx:52`, `CapacityRangeControl.tsx`, `ActiveFilterChips.tsx:36-60`, `ShortlistTable.tsx:132-168` |
| 4a | It is also shown on the profile, popup, card and list item. It is an import template column, part of the admin and registration forms, and part of the audit and seed data. | `frontend/components/profile/ProfileCapacity.tsx`, `ActorPopup.tsx:106`, `ActorCard.tsx:113`, `ActorListItem.tsx:76-78`, `backend/src/common/template-columns.ts:175-177`, `grep -rl capacityTons` (about 90 files outside `archive/` and `dist/`) |
| 4a | The PRD names capacity in its problem statement ("…for which crop, at what capacity"). | `docs/prd.md:17` |
| 1b (deferred) | `technicalSupport` is in `NEVER_PUBLIC_FIELDS` as "unreviewed staff-authored free text". The TRD names its source column "Technical support **required**". PABRA says "technical support **areas**". | `backend/src/common/pii-consent.policy.ts:185-194`, `docs/trd/trd.md:85`, ADR-013 |

## 4. Proposed Outcome

- **1a:** a GRANTED actor with a website shows it as a link where the additional-type badges are now. An actor without a website shows nothing there, not an empty label.
- **1c:** on the profile, other crops appear directly under the main-crop chips in the same section.
- *(Superseded in part 2026-12-11/12, see requirements.md FR-5: the admin audit history still shows past capacity changes as recorded.)* **4a:** capacity is collected nowhere, required nowhere and shown nowhere: not on public or admin screens, the dashboard, the API responses or the import template. Existing values stay in the column, untouched and unread. The dashboard keeps working without its tonnage figures.

## 5. Scope

| Item | In scope |
|---|---|
| 1c | Move `otherCrops` into `ProfileMarketActivity`, below the chips. Frontend only. Decide whether the popup and card should list them too. |
| 1a | New nullable `website` column (additive migration). Admin form, registration form, import template (`TEMPLATE_VERSION` bump), Admin projection, and the public list and detail projections. Server-side URL validation (`http`/`https` only). Rendered link with `rel="noopener noreferrer nofollow"`, placed where additional types show today: the six places in §3 (OQ-2). *(Superseded in part 2026-12-11, requirements.md scenario 2.3: the consent preview shows the URL as plain text, so five of the six are links.)* Additional types are hidden from the public: `additionalTraderTypes` leaves `toPublicListItem` / `toPublicDetail` and the six renders. The public role filter, the dashboard type chart and KPI, and `/metrics` `actorTypes` count the **main type only** (OQ-5). The relation, its data, the Admin projection, admin filters and the admin and registration forms are unchanged (OQ-1). |
| 4a | Remove from `INTAKE_REQUIRED_FIELDS`, the create/update DTOs, the admin and registration forms, the import template (`TEMPLATE_VERSION` bump), the public **and** Admin serializers, the audit diff, the seeds, the dashboard (KPIs, series, filter, column), and the popup, card, list item and profile. **No migration.** The Prisma field stays, with a comment marking it retired (with the spec reference) so no one wires it back by accident. PRD, TRD (the data model marks the column *retired, retained*) and UX baselines updated. |

## 6. Non-Goals

- **PABRA 1b (technical support areas). Deferred**, not dropped. It resumes as its own change once PABRA answers OQ-3 and the existing `technicalSupport` text has been reviewed (R-1). That change needs an ADR amending ADR-013, because `technicalSupport` is in `NEVER_PUBLIC_FIELDS`. Until then it stays never-public, unchanged.
- **Dropping the `capacityTons` column.** It is kept dormant. Dropping it later is a separate, one-task decision (a destructive migration plus a backup export).
- PABRA 2c (separate company and contact emails) and 3a (market class). They get their own specs.
- Rate limiting the public API (the 2a R-1 question, which remains PABRA's decision).
- Checking that websites are reachable, or fetching link previews.

## 7. Affected Users, Systems, And Specs

| Affected | How |
|---|---|
| Public visitor | Sees a website, does not see capacity, and sees other crops in their natural place. |
| Admin / Staff | New website field. Capacity disappears from forms, import and the table. |
| Self-registering applicant | One field more (website, optional) and one less (capacity, required today). |
| `role-aware.serializer.ts`, `admin-actor.serializer.ts`, `pii-consent.policy.ts` (classify `website`), `intake-contract.ts`, `template-columns.ts`, `schema.prisma` | Contract changes |
| `src/test/pii-boundary.spec.ts` | Release gate. Must assert `website`'s placement and that `capacityTons` is absent from every public path. `NEVER_PUBLIC_FIELDS` is unchanged. |
| Baselines | PRD (§problem, AC on capacity), TRD (data model; Disclosure set: `website` added), UX (profile layout, dashboard KPIs) |
| Specs | `actors/consent-intake/intake-required-fields` (archived) made capacity required. This change reverses that part. |

## 8. Visual Reference

- Source: None.
- Location: n/a.
- Notes: the three items change existing screens (profile, popup, list item, card, dashboard) using existing components and tokens. A mockup is optional. Offer one at `/akili-specify` if PABRA wants to see the new profile layout first.

## 9. Requirement Delta Preview

### ADDED Requirements

- Optional `website` on every intake path (admin form, registration, import), validated as an absolute `http(s)` URL.
- Public list and detail show `website` for a GRANTED actor, rendered in the six places where additional types show today (OQ-2). *(Superseded in part 2026-12-11, scenario 2.3: the consent preview shows plain text.)*

### MODIFIED Requirements

- The profile shows other crops inside Market Activity, below the main crops.
- Additional actor types are no longer returned by the public reads or shown publicly. They stay stored and editable by admins (OQ-1).
- The intake required set loses `capacityTons`.

### REMOVED Requirements

- `capacityTons` as a product field: intake field, template column, public and admin display, API output, dashboard tonnage KPIs, capacity-by-country series, capacity range filter, shortlist column. **The column itself remains, nullable and dormant.**

## 10. Approach Options

For 4a (the other items have one obvious path):

| Option | What | For | Against |
|---|---|---|---|
| **A. Retire the field, keep the column** | Remove it from every input, rule, response and screen. The column stays nullable and dormant. | No destructive migration, fully reversible, existing data preserved. Matches `backend/CLAUDE.md`'s additive-only rule. | A dormant column in the schema. Mitigated by a comment and a TRD note. |
| B. Hide from public screens only | Stop rendering it publicly. Keep it required in the forms and import. | Smallest diff | Contradicts PABRA's "remove completely". Applicants would still have to enter a value no one sees. |
| C. Drop the column | A non-additive migration after a backup export | Cleanest schema | Irreversible, needs a governed apply, and PABRA did not ask for the stored data to be destroyed. |

## 11. Recommended Approach

**One spec, three ordered tasks, cheapest first:** 1c (frontend only) → 1a (additive column) → 4a (**option A**). Every task leaves `main` shippable, and nothing in this spec is irreversible.

## 12. Risks, Dependencies, And Open Questions

| ID | Item | Proposed handling |
|---|---|---|
| OQ-1 | 1a: "in place of Additional actor type". Stop showing it publicly, or delete the field? | **Resolved 2026-12-11 by the user:** **hide it from the public only**. The field, its data, the Admin projection and the admin form stay unchanged. |
| OQ-2 | 1a: where does the website appear? | **Resolved 2026-12-11 by the user:** **exactly where PABRA's document says**, in place of the additional-type badges. Additional types show in six places (§3, corrected): the profile header, map popup, map list item, directory card, dashboard shortlist and consent preview. The website takes that slot in each. The list-fed screens need it, so `website` goes on **both** the list and detail projections. A business URL is not contact PII, so it goes into `PUBLICLY_DISCLOSED_FIELDS` and stays **out** of `CONTACT_BLOCK_FIELDS`. |
| OQ-5 | Hiding additional types: should the public role filter, the dashboard type chart and KPI, and `/metrics` still count them? | **Resolved 2026-12-11 by the user (at `/akili-specify`):** **main type only** on every public path. What is filtered matches what is shown, and the hidden data cannot be inferred by filtering. Admin filters are unchanged. |
| OQ-3 (PABRA), blocks 1b only, not this spec | Is `technicalSupport` the support the actor **needs** (TRD: "Technical support required") or the support it **offers** ("technical support areas")? | **Deferred** (§6). Ask PABRA. 1b resumes only with this answer. |
| OQ-4 | 4a: "remove completely". Drop the stored values too? | **Resolved 2026-12-11 by the user:** no. Retire the field and keep the column (option A). Confirm with PABRA that keeping the dormant values is acceptable. |
| R-1 | **1b, when it resumes, exposes free text no one reviewed.** It was kept out of public view because staff wrote it freely and it may contain names or phone numbers. | A precondition of the deferred 1b change: query the existing non-null `technicalSupport` values and have PABRA or staff review them. |
| R-2 | **A website link is supplied by an outside person.** A `javascript:` or `data:` URL rendered as a link is XSS. | Server-side scheme allowlist (`http`, `https`). The client renders only validated values. A test covers a `javascript:` URL. |
| R-3 | **Retiring a required field changes the intake contract.** `intake-contract.spec.ts` asserts the required set exactly, and the registration, import and admin paths share it. | Intended. The contract test fails loudly and is updated in the same task. |
| R-4 | **The dashboard loses its tonnage figures.** Two KPIs, one series and one filter go away, and the KPI band layout changes. | UX baseline updated in the same task. Confirm with PABRA that no replacement KPI is wanted. |
| R-5 | **Applies KZ-006:** the new `website` column must be swept through every object list in the design (both projections, the Admin projection, DTOs, template, audit diff, seed, fixtures) **in the same change**, not migration-only. | `/akili-specify` lists those objects explicitly in design.md. |
| R-6 | **Applies KZ-007:** constraint sets are conjunctive. `website` must satisfy the consent gate **and** list-path presence **and** the scheme allowlist together. | `pii-boundary.spec.ts` asserts the interactions, not each rule alone. |
| R-7 | **A dormant column gets rewired.** A future author sees `capacityTons` in the schema and exposes it again. | A schema comment, a TRD "retired, retained" note, and a `pii-boundary.spec.ts` assertion that `capacityTons` is absent from every public path. KZ-006 applies in reverse: the removal must sweep every object list the field appears in. |

## 13. Success Criteria

- `pii-boundary.spec.ts` is green and proves that `website` is present on the list and detail reads for GRANTED actors and absent for non-GRANTED actors, and that `capacityTons` and `additionalTraderTypes` are absent from every public path. `technicalSupport` stays absent everywhere.
- `capacityTons` survives only in `schema.prisma` (marked retired) and existing migrations: `grep -r capacityTons backend/src frontend/` finds nothing. *(Superseded 2026-12-11 by requirements.md NFR-3: the measure is production code only; test files may name the retired key.)* The import template carries no capacity column, and an old `v6` template is rejected.
- No migration in this spec drops or alters a column.
- Profile: other crops render below the main-crop chips. Additional types are gone from all six public renders, and the public role filter, type chart, KPI and `/metrics` count the main type only.
- A `javascript:` website is rejected by the API with a field-level 400.
- All gates in root `CLAUDE.md` § Verification commands are green.

## 14. Next Step

After approval. OQ-1, OQ-2 and OQ-4 are resolved. OQ-3 gates only the deferred 1b:

```text
/akili-specify enhancement/pabra-display-changes
```
