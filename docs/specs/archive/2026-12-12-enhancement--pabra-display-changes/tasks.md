# Tasks: PABRA display changes (website, crop order, retire capacity)

- Spec path: docs/specs/enhancement/pabra-display-changes/
- Status: Approved (2026-12-11). Phase 3 gate: auto-approved (pre-approved mode, user mandate quoted in design.md Document Control).
- Inputs: requirements.md (FR-1 to FR-6, NFR-1 to NFR-5), design.md (`judgment.md`: APPROVED)
- Branch: `enhancement/pabra-display-changes` (from `staging`). Commits: gitmoji + semantic + `[SPEC:enhancement/pabra-display-changes]`.
- Budget (design §11): 9 tasks · about 1,600 LOC · about 12 review rounds. Tripwire: more than 11 tasks, 2,100 LOC or 14 rounds stops execution for the user.
- Red runs: observed 2026-12-11 at `349044d` with temporary probe files, deleted after (`backend/src/zz-tmp-red.spec.ts`, `frontend/lib/zztmp/red.test.tsx`). Probes on greenfield targets say so.
- **Gate P-12 (design DD-4):** T-5 and the website half of T-6 do not start until the user records the P-12 decision (does the v1.0 consent text's "any other information voluntarily provided" clause cover publishing the website?) in `execution.md`.

## Dependency Graph

```
T-1                                   (independent, frontend)
T-2 → T-3                             (website collection)
T-2 → T-4                             (T-4 edits the projections T-2 left untouched; serial to avoid shared-file churn)
T-4 → T-5  [gate P-12]                (publication)
T-4, T-5 → T-6                        (public renders; website half gated)
T-2, T-4 → T-7 → T-8                  (capacity retirement; T-7 shares SCALAR_FIELDS, serializers, template with T-2/T-4)
T-1 … T-8 → T-9                       (baselines describe what shipped)
```

T-1 is parallel-safe with everything. All other backend tasks share `role-aware.serializer.ts`, `actors-admin.service.ts` or `template-columns.ts`, so they are serial.

## Tasks

- [x] T-1 Show other crops under the main crops on the profile  (deps: none)
      Scope: `ProfileMarketActivity.tsx`: after the chip group, render "Other crops: <otherCrops>" when non-empty. Show "No crops listed." only when both chips and other crops are empty. `ProfileContact.tsx`: remove the "Other Crops" card. The "Profile" section keeps "Sex". Tests in `ProfileView.test.tsx` (and/or a new `ProfileMarketActivity.test.tsx`): 4.1 order (other crops line after the last chip in document order, inside the Market Activity region), 4.2 none, 4.3 only other crops (no "No crops listed."), 4.4 "Other crops" appears exactly once on the full profile.
      Design route: existing components and tokens, no new direction · platform: web.
      Traces: FR-4 (4.1 incl. AND IT MUST, 4.2 incl. BUT, 4.3, 4.4); design §5.3
      Files: frontend/components/profile/ProfileMarketActivity.tsx, frontend/components/profile/ProfileContact.tsx, frontend/components/profile/ProfileView.test.tsx, frontend/components/profile/profile-a11y.test.tsx (if it pins the card)
      Verify: `cd frontend && npm test -- --silent && npm run lint && npm run build`
      Falsifier: leave the card in `ProfileContact` too → 4.4 "exactly once" goes red. Render the line before the chips → 4.1 order goes red. Keep "No crops listed." unconditional → 4.3 goes red. Each fixture must carry a non-empty `otherCrops` (ACTOR_FULL: `'Sesame, Sunflower'`), or the order check is inert.
      Red run: observed at `349044d`: `● … › R1 other crops render inside Market Activity after the chips` → `TestingLibraryElementError: Unable to find an element with the text: /Sesame, Sunflower/` (the Market Activity region was found, so the red is on the content), `Tests: 3 failed, 3 total` (probe run).
      Disqualifier: a red from an unmatched region query (the section not found) is not a red on the behaviour. Assert the region exists first.
      Consumers: `grep -rln "Other Crops\|otherCrops" frontend --include=*.test.tsx` (run at task start; list the hits in `execution.md`), including `ProfileView.test.tsx`, `profile-a11y.test.tsx`, `consent/page.test.tsx` (the consent preview keeps its own "Other crops" row, unchanged).
      Review: checklist — layout-only, no data or PII change.
      Skills: vercel-react-best-practices, tailwind-design-system, react-doctor.
      Done when: Verify green; the three falsifiers run and red (quoted in `execution.md`); evidence sentence: "Built with existing profile components and §7 tokens; no new visual element."

- [x] T-2 Collect the website on every intake path (backend, admin output only)  (deps: none)
      Scope: Prisma: `website String? @db.VarChar(255)` and the additive migration `add_actor_website` (inspect the emitted SQL: one `ADD COLUMN`, nothing else; `backend/CLAUDE.md` runbook). New `backend/src/common/website.ts` (`toStoredWebsite`, the 8-step rule of design §4) with its class-validator decorator and `@Transform`. `actor-create.dto.ts` and `registration-create.dto.ts`: add `website?` (the admin DTOs inherit, P-18). `actors-admin.service.ts`: add `website` to `SCALAR_FIELDS` (P-16). Template: add the "Website" column after "Position", `TEMPLATE_VERSION` → `v7`, `npm run generate:template`, commit the asset (DD-7). `actor-import.service.ts`: parse "Website" through `toStoredWebsite`, with a row error naming the column. `admin-actor.serializer.ts` and `admin-registration.serializer.ts`: add `website`. `actor-audit.service.ts`: `website` in snapshot and diff. `registrations.service.ts:274`: store `website`. `RegistrationApprovalPayload` (`:370`) gains `website?`, and approval (`:987`) copies it. **Do not touch** `role-aware.serializer.ts` or `pii-consent.policy.ts` (publication is T-5).
      Backend route: `nestjs-expert`, `api-design-principles` · test-first (`tdd`) for `website.ts`.
      Traces: FR-1 (1.1, 1.2, 1.3 incl. BUT and AND IT MUST, 1.4, 1.5, 1.6), NFR-2, NFR-4 (v7 part); design §2, §3, §4 rows website/DTOs/actors-admin/template/import/serializers/audit/registrations, DD-1, DD-7, P-13, P-16, P-18, P-19
      Files: backend/prisma/schema.prisma, backend/prisma/migrations/*_add_actor_website/, backend/src/common/website.ts (+ .spec.ts), backend/src/actors/dto/actor-create.dto.ts, backend/src/registrations/dto/registration-create.dto.ts, backend/src/actors/actors-admin.service.ts, backend/src/common/template-columns.ts, frontend/public/templates/actor-import-template.xlsx, backend/src/actors/actor-import.service.ts, backend/src/actors/admin-actor.serializer.ts, backend/src/registrations/serializers/admin-registration.serializer.ts, backend/src/actors/actor-audit.service.ts, backend/src/registrations/registrations.service.ts, backend/src/registrations/admin-registrations.service.ts, and their specs/e2e
      Tests: `website.spec.ts` with the full design §13 FR-1 table, exact expected stored strings, each rejection asserted **before** any prefix (for example, `mailto:a@b.org` returns the scheme rejection, not a parsed URL). e2e: admin create with `website` persists it (1.1, through `SCALAR_FIELDS`); admin create with `javascript:alert(1)@evil.com` → 400 `details[0].field === 'website'` and nothing stored (1.3); registration submit with a bare domain stores the `https://…/` form; import rows: valid, bare, empty, unsafe (1.5); approval copies the website (1.6); audit diff records `website`.
      Verify: `cd backend && npm test -- --silent && npx eslint "{src,test}/**/*.ts" --quiet && npm run build`
      Falsifier: (a) move the prefix step before the scheme check → the `mailto:a@b.org` and `javascript:alert(1)@evil.com` rows go red. *(Corrected 2026-12-11, T-2 execution: they are not stored — the later userinfo, port and host checks still reject them, with the wrong reason; the rows go red because `website.spec.ts` pins the rejection code `scheme`.)* (b) remove `website` from `SCALAR_FIELDS` → the admin create e2e goes red (the DTO accepts it, nothing persists). (c) skip the userinfo check → `https://google.com@evil.com` goes red.
      Red run: predicted — greenfield artifact (observed in T-2). `website.ts` and the column do not exist at specify time. T-2 quotes in `execution.md` the red of falsifiers (a) and (b), observed against its own code.
      Disqualifier: expected values computed by calling `toStoredWebsite` itself are not evidence; they are the literal strings of design §13, confirmed once with `node -e "new URL(…).href"`. A green migration run against a database other than the one `.env` names is not evidence.
      Consumers: `grep -rln "SCALAR_FIELDS\|TEMPLATE_VERSION\|RegistrationApprovalPayload" backend/src` and the template generator test (`generate-template.spec.ts`, `template-columns.spec.ts`).
      Review: full — input validation on a public-facing link (security) plus a migration.
      Skills: nestjs-expert, api-design-principles, tdd, systematic-debugging (if a red does not match).
      Done when: Verify green; falsifiers (a) and (b) run and red (quoted); the migration SQL is one `ADD COLUMN` (quoted); the asset is regenerated and the byte-stability test passes; `git diff --stat` shows no change to `role-aware.serializer.ts` or `pii-consent.policy.ts`.

- [x] T-3 Collect the website in the admin and registration UIs  (deps: T-2)
      Scope: `lib/api/actors-admin.ts`, `registrations.ts`, `registrations-admin.ts`: add `website`. `ActorForm.tsx`: optional "Website" input in the identity group (`type="url"`, `inputMode="url"`); a server `details` error on `website` shows inline. `RegistrationForm.tsx`: the same, in the Identity fieldset. `RegistrationDetailPanel.tsx`: a "Website" row. Admin actor detail shows it where the admin shows identity fields.
      Design route: existing form components (Input with label and error slot, `docs/ux-ui/design.md` §8) · platform: web.
      Traces: FR-1 (1.1 admin detail shows it, 1.3 error surfaced inline, 1.6 entry); design §5.4 Forms/Admin rows
      Files: frontend/lib/api/actors-admin.ts, frontend/lib/api/registrations.ts, frontend/lib/api/registrations-admin.ts, frontend/components/admin/ActorForm.tsx, frontend/components/register/RegistrationForm.tsx, frontend/components/admin/RegistrationDetailPanel.tsx, and their tests
      Tests: ActorForm submits `website` in the payload; a 400 with `details: [{ field: 'website' }]` renders under the Website input; RegistrationForm sends it; the detail panel shows it.
      Verify: `cd frontend && npm test -- --silent && npm run lint && npm run build`
      Falsifier: drop `website` from the ActorForm payload mapping → the payload test goes red. Map the server error to a different field id → the inline error test goes red.
      Red run: predicted — greenfield artifact (observed in T-3). No website input exists at specify time.
      Disqualifier: a test that types into the input and asserts the input's own value proves nothing about the payload. Assert the submitted body.
      Consumers: `grep -rln "ActorForm\|RegistrationForm\|RegistrationDetailPanel" frontend --include=*.test.tsx`.
      Review: checklist — form field addition over a validated backend.
      Skills: vercel-react-best-practices, tailwind-design-system, react-doctor.
      Done when: Verify green; both falsifiers run and red (quoted); evidence sentence: "Built with the existing Input component and §7 tokens."

- [x] T-4 Hide additional types from every public path (backend)  (deps: T-2)
      Scope: `role-aware.serializer.ts`: drop `additionalTraderTypes` from `toPublicListItem` and `toPublicDetail` (and their types). `actors.service.ts`: public `roleFilter` becomes `{ traderType: query.role }`, and the public select drops `additionalTypes`. `metrics.service.ts`: remove the `actorAdditionalType.groupBy` query; `actorTypes` = distinct main types. `pii-boundary.spec.ts`: assert `additionalTraderTypes` absent by key on list, detail, consent view and `/metrics`. Update the pinned specs: `role-aware.serializer.spec.ts` key sets (`:90, :110`, `:143`), `actors.service.spec.ts` `FILTERED_WHERE`, `metrics.service.spec.ts` (`:31, :64, :156`). Admin code (`admin-actor-where.util.ts`, admin serializers, registration queue filter) untouched.
      Backend route: `nestjs-expert`, `api-design-principles` · test-first (`tdd`) for filter and metrics.
      Traces: FR-3 (3.1, 3.2, 3.3 incl. BUT, 3.5 incl. AND IT MUST), NFR-1 (types half); design §3, §4 rows Serializers/actors.service/metrics/Admin filters, DD-3, P-6, P-9
      Files: backend/src/common/role-aware.serializer.ts (+ spec), backend/src/actors/actors.service.ts (+ spec), backend/src/metrics/metrics.service.ts (+ spec), backend/src/test/pii-boundary.spec.ts, backend/src/consent-requests/consent-public.service.ts (only if its select must change), affected e2e
      Tests: unit: actor `trader` + additional `processor` → `?role=processor` WHERE is `[{ traderType: 'processor' }]` (3.2); metrics with one such actor → `actorTypes === 1` and `actorAdditionalType.groupBy` never called (3.3); key-set pins without the field (3.1). e2e: `?role=processor` does not return that actor and `?role=trader` does (3.2). Admin regression: the admin list filtered by `processor` still returns it, and admin read still has `additionalTraderTypes` (3.5).
      Verify: `cd backend && npm test -- --silent && npx eslint "{src,test}/**/*.ts" --quiet && npm run build`
      Falsifier: restore the OR clause in the public `roleFilter` → the 3.2 unit and e2e go red. Restore the `additionalTypes` groupBy merge → the 3.3 metrics test goes red. Re-add the field to `toPublicListItem` → the key-set pin and `pii-boundary` absence go red.
      Red run: observed at `349044d`: `● … › R4 public role filter is main type only` → `- Expected - 0 / + Received + 11` (the OR clause); `● … › R4 metrics never reads additional types` → `Expected number of calls: 0 / Received number of calls: 1`; `● … › R4 public list item drops additionalTraderTypes and capacityTons` → `Expected value: not "additionalTraderTypes"` with `Received array: ["id", …, "additionalTraderTypes", "capacityTons", …]`. `Tests: 4 failed, 4 total` (probe run).
      Disqualifier: a filter test whose fixture actor has no additional type cannot tell main-only from main-or-additional. The fixture must carry an additional type equal to the queried role.
      Consumers: 41 test files reference `additionalTraderTypes` (design P-7); the public-path subset is listed at task start by `grep -rln "additionalTraderTypes" backend/src --include=*.spec.ts`. Also `frontend/components/home/MetricsBand*.test.tsx` and `Hero.hero.test.tsx` (they mock `/metrics`; shape unchanged, values may change).
      Review: full — narrows a PII-boundary contract and changes a public query.
      Skills: nestjs-expert, api-design-principles, tdd, systematic-debugging.
      Done when: Verify green; the three falsifiers run and red (quoted); the admin regression test passes unchanged.

- [x] T-5 Publish the website on the public reads (backend)  (deps: T-4) **[gate P-12]**
      Scope: First step: confirm the user's P-12 decision is recorded in `execution.md`; a "no" stops this task (FR-2 splits out, design DD-4). `pii-consent.policy.ts`: add `website` to `PUBLICLY_DISCLOSED_FIELDS` (not `CONTACT_BLOCK_FIELDS`, not `NEVER_PUBLIC_FIELDS`). `role-aware.serializer.ts`: add `website` to `toPublicListItem`; `toPublicDetail` composes it by name. Update `pii-consent.policy.spec.ts:43-51` and the key-set pins. `pii-boundary.spec.ts`: GRANTED fixture gets a website; assert it present by value on list, detail and consent view (2.1, 2.2 BUT), and the non-GRANTED actor's website value absent from list, detail and `/metrics` bodies (2.2).
      Backend route: `nestjs-expert`, `api-design-principles`.
      Traces: FR-2 (2.1, 2.2 incl. BUT), NFR-1 (website half); design §2 classification, §3, DD-2, DD-4, P-12, P-20
      Files: backend/src/common/pii-consent.policy.ts (+ spec), backend/src/common/role-aware.serializer.ts (+ spec), backend/src/test/pii-boundary.spec.ts, backend/src/test/support/consent-public.fixture.ts
      Verify: `cd backend && npm test -- --silent && npx eslint "{src,test}/**/*.ts" --quiet && npm run build`
      Falsifier: add `website` to `CONTACT_BLOCK_FIELDS` → the classification and key-sweep assertions go red (the policy-spec pin, the derived "list carries every disclosed field outside the contact block" test, the contact-block key sweep). *(Corrected 2026-12-11, T-5 execution: the serializer picks by name and never reads `CONTACT_BLOCK_FIELDS`, so this mutation changes no list output and the by-value presence assertion stays green; it is a classification falsifier. The by-value presence assertion is reddened by omitting `website` from `toPublicListItem`.)* Drop `consentStatus: GRANTED` from the public WHERE in a scratch run → the non-GRANTED by-value absence goes red (existing falsifier pattern, `actors.service.spec.ts:113-117`). Omit it from `toPublicListItem` → 2.1 list goes red.
      Red run: predicted — greenfield artifact (observed in T-5). The `website` column is created by T-2, so the presence assertion has no target at specify time.
      Disqualifier: a by-value absence check whose non-GRANTED fixture has no website proves nothing. Give it a distinctive value (for example `https://hidden-non-granted.example/`).
      Consumers: `pii-consent.policy.spec.ts`, `role-aware.serializer.spec.ts`, `pii-boundary.spec.ts`, `consent-public.e2e.spec.ts`, `test/support/consent-public.fixture.ts` (design P-20).
      Review: full — PII boundary (release gate).
      Skills: nestjs-expert, api-design-principles, systematic-debugging.
      Done when: P-12 decision quoted from `execution.md`; Verify green; the three falsifiers run and red (quoted).

- [x] T-6 Public renders: website in the role slot, additional types gone, counts main-only  (deps: T-4, T-5) **[website half gated by P-12]**
      Scope: `lib/api/actors.ts`: public types lose `additionalTraderTypes` (and gain `website: string | null` only if T-5 shipped). Run `npm run build` first: every remaining public read of the removed field is a compile error, so fix them all (DD-5). New `components/common/WebsiteLink.tsx`: a pure component (no hooks, no effects, no handlers, design §5.1, P-17). It renders nothing for null or a non-`http(s)` value. Otherwise an anchor with `target="_blank"`, `rel="noopener noreferrer nofollow"`, host text without `www.`, truncated, `title` holding the full URL, and an sr-only "(opens in a new tab)". The six renders per design §5.2: `ProfileHeader`, `ActorPopup`, `ActorListItem`, `ActorCard` (main badge + `WebsiteLink`); `ShortlistTable` (Type = main type; the website lives in the column T-8 frees, see note); `ConsentRecordPreview` ("Other types" row → "Website" row, plain text). `aggregate.ts`: `types = [actor.traderType]`. **Note:** the shortlist "Website" column replaces "Capacity (t)". If T-6 runs before T-8, add the Website column now and leave Capacity for T-8 to remove.
      Design route: existing badge, link and table patterns and §7 tokens (link colour, focus ring) · platform: web.
      Traces: FR-2 (2.3 incl. AND IT MUST, 2.4 incl. BUT, 2.5), FR-3 (3.3 dashboard half, 3.4); design §5.1, §5.2, DD-5, DD-6, P-10, P-11, P-17
      Files: frontend/lib/api/actors.ts, frontend/components/common/WebsiteLink.tsx (+ test), frontend/components/profile/ProfileHeader.tsx, frontend/components/map/ActorPopup.tsx, frontend/components/map/ActorListItem.tsx, frontend/components/directory/ActorCard.tsx, frontend/components/dashboard/ShortlistTable.tsx, frontend/components/consent/ConsentRecordPreview.tsx, frontend/lib/dashboard/aggregate.ts, and their tests and fixtures
      Tests: `WebsiteLink`: null → nothing; `javascript:alert(1)` and `ftp://x.org` → nothing (2.5); valid → anchor with exact `rel` tokens and `target` (2.3); `renderToString(<WebsiteLink …/>)` contains the anchor (popup path). One test per render: with a website, the link is present and no additional-type label, "+N" or "Other types" appears, using a fixture that **has** an additional type (2.3, 3.4); without a website, no link and no placeholder, and the main type still shows (2.4). `aggregate`: trader + additional processor → `byType` = `[trader]` (3.3).
      Verify: `cd frontend && npm test -- --silent && npm run lint && npm run build`; plus `grep -rn "additionalTraderTypes" frontend/components frontend/lib frontend/app --include=*.ts --include=*.tsx | grep -v -E "components/admin|components/register|lib/api/(actors-admin|registrations)|RoleBadge.tsx|\.test\.tsx?:"` → 0 hits.
      Falsifier: remove the scheme guard in `WebsiteLink` → the `javascript:` test goes red. Drop `nofollow` from `rel` → the exact-`rel` test goes red. Keep passing `additionalTraderTypes` to `RoleBadges` in one render → that render's "no Processor label" test goes red (the fixture carries `processor`). Revert `aggregate` → the byType test goes red.
      Red run: observed at `349044d` for the aggregate: `● … › R6 aggregate counts main type only` → `- Expected - 0 / + Received + 1` (`Tests: 3 failed, 3 total`, probe run). `WebsiteLink` and the website half: predicted — greenfield artifact (observed in T-6).
      Disqualifier: a "no additional type shown" test on a fixture with `additionalTraderTypes: []` is inert (the current fixtures `ACTOR_FULL` and `ACTOR_SPARSE` both carry `[]`). jsdom cannot judge truncation or wrapping; that is the visual check of T-8's Done.
      Consumers: 41 `additionalTraderTypes` test files (P-7); the public subset is listed at task start. `profile/__fixtures__/actor.ts`.
      Review: full — renders a user-supplied URL (XSS second line) and narrows public display.
      Skills: vercel-react-best-practices, tailwind-design-system, react-doctor.
      Done when: Verify and the grep are green; the four falsifiers run and red (quoted); evidence sentence: "Built with existing badge, link and table patterns and §7 tokens."

- [x] T-7 Retire capacity in the backend (column kept)  (deps: T-2, T-4)
      Scope: `intake-contract.ts`: remove `capacityTons` from `INTAKE_REQUIRED_FIELDS`, its shape types and `INTAKE_CAPACITY_MIN` if unused. DTOs: delete the `capacityTons` property (P-1: the pipe strips stale input). `actors-admin.service.ts`: remove it from `SCALAR_FIELDS` and `assertRequiredFieldsPresent` (`:559-573`). Serializers (public, admin, admin-registration): remove it. Audit: remove it from snapshot and diff. Template import (`actor-import.service.ts:220, 675-686, 863`) and partner-profile import (`import/import.service.ts:59, 88, 203-204`): remove the parse; delete `parseCapacityTons` (`normalize.ts:318`) when it has no caller. Template: remove the Capacity column, **keep `v7`** (DD-7), regenerate the asset. Registrations: store, approval type and approval copy drop it (P-19). Seeds (`seed-data.ts`, `seed.ts`, `seed-synthetic.ts`) and test fixtures (`test/support/*.fixture.ts`, P-20) drop it. `schema.prisma`: comment on `capacityTons` "retired 2026-12-11 (enhancement/pabra-display-changes), column retained, never read or written". `pii-boundary.spec.ts`: replace the `capacityTons` sentinels with absence assertions on every public path (5.4, NFR-1).
      Backend route: `nestjs-expert`, `api-design-principles` · no `tdd` (removal; the contract tests already pin the sets).
      Traces: FR-5 (5.1 backend, 5.2 incl. BUT, 5.3, 5.4, 5.6, 5.7), NFR-1 (capacity half), NFR-3 (backend), NFR-4; design §2, §3, §4, DD-7, DD-8, P-1, P-2, P-3, P-15, P-16, P-19, P-20
      Files: backend/src/common/intake-contract.ts (+ spec), backend/src/actors/dto/actor-create.dto.ts, backend/src/registrations/dto/registration-create.dto.ts, backend/src/actors/actors-admin.service.ts, backend/src/common/role-aware.serializer.ts, backend/src/actors/admin-actor.serializer.ts, backend/src/registrations/serializers/admin-registration.serializer.ts, backend/src/actors/actor-audit.service.ts, backend/src/actors/actor-import.service.ts, backend/src/import/import.service.ts, backend/src/common/normalize.ts, backend/src/common/template-columns.ts, frontend/public/templates/actor-import-template.xlsx, backend/src/registrations/*.ts, backend/prisma/seed*.ts, backend/prisma/schema.prisma (comment only), backend/src/test/**, and the specs that pin these
      Tests: `intake-contract.spec.ts` exact set without capacity (5.1); e2e admin update sending `capacityTons: 999` to an actor stored at 120 → 200, the response has no `capacityTons` key, and the stored value is still 120 (5.2 incl. BUT, read through Prisma in the harness); admin create without capacity succeeds (5.1); a `v6` workbook → "out of date" and zero rows written (5.3); every public path and the admin read → no `capacityTons` key (5.4); approving a registration whose stored payload has `capacityTons: 75` → no capacity on the created actor, and the review response has no `capacityTons` (5.6); `git diff --name-only -- backend/prisma/migrations` lists only T-2's migration (5.7).
      Verify: `cd backend && npm test -- --silent && npx eslint "{src,test}/**/*.ts" --quiet && npm run build`; plus `grep -rn "capacityTons\|parseCapacityTons" backend/src backend/prisma --include=*.ts | grep -v -E "\.spec\.ts:|/test/support/"` → 0 hits (test files excluded and may name the key literally, NFR-3 as amended 2026-12-11); `grep -n "capacityTons" backend/prisma/schema.prisma` → the field line only, with its comment.
      Falsifier: leave `capacityTons` in `SCALAR_FIELDS` (and the DTO) → the 5.2 "stored value still 120" test goes red. Leave it in `INTAKE_REQUIRED_FIELDS` → admin create without capacity returns 400. Leave the approval copy → 5.6 goes red. Bump to `v8` instead of keeping `v7` → the byte-stability test still passes, so it is not a falsifier for DD-7; DD-7 is checked by reading `TEMPLATE_VERSION` in the diff.
      Red run: observed at `349044d`: `● … › R7 intake set has no capacityTons` → `Expected value: not "capacityTons" / Received array: ["contactPerson", "crops", "capacityTons", "phone", "email"]` (`Tests: 4 failed, 4 total`, probe run).
      Disqualifier: the 5.2 test is inert unless the fixture actor has a stored capacity different from the value sent. A green NFR-3 grep that excluded `backend/prisma` is not evidence.
      Consumers: 56 capacity test files (P-7); the backend subset is listed at task start by `grep -rln "capacityTons" backend/src --include=*.ts`.
      Review: full — intake contract and PII-boundary sentinels.
      Skills: nestjs-expert, api-design-principles, systematic-debugging.
      Done when: Verify and both greps green; the three real falsifiers run and red (quoted); the asset regenerated with `v7` and no Capacity header.

- [x] T-8 Retire capacity in the frontend  (deps: T-7)
      Scope: Types (`lib/api/actors.ts`, `actors-admin.ts`, `registrations*.ts`): drop `capacityTons`; drop `capacityMin`/`capacityMax` from `ActorsQuery` and the client (`actors.ts:108-109, 144-145`). Build first and fix every compile error (DD-5). Delete `ProfileCapacity.tsx` (and its mount in `ProfileView.tsx`), `CapacityByCountryChart.tsx`, `CapacityRangeControl.tsx`. `KpiBand`: three tiles, grid `grid-cols-1 sm:grid-cols-3`, comments updated, `basis` machinery removed if unused. `DashboardView`: unmount the chart. `aggregate.ts`: drop the capacity fields. `ActiveFilterChips`, `DashboardFilters`, `useDashboardActors`, `filters-url.ts`: drop capacity. Popup, card, list item, shortlist (Capacity column → the T-6 Website column only), consent preview ("Annual capacity" row) drop it. `ActorForm`, `RegistrationForm` (fieldset renamed "Crops"), `ActorsTable`, `RegistrationDetailPanel`: drop it (`ActorsTable` held none at HEAD, corrected 2026-12-12, validation F3). `intake-required-fields.ts`: drop it. Delete orphaned icons. Comment sweep (JD-10).
      Design route: existing dashboard and form patterns · platform: web.
      Traces: FR-5 (5.1 UI, 5.5 incl. AND, 5.4 admin UI), NFR-3 (frontend); design §5.4, DD-6, P-8, P-11
      Files: the frontend files named above and their tests (`KpiBand.test.tsx`, `charts.test.tsx`, `DashboardFilters.test.tsx`, `filters-url.test.ts`, `useDashboardActors.test.ts`, `ActorForm.test.tsx`, `RegistrationForm.test.tsx`, `ActorsTable.test.tsx`, profile, map and directory tests, `consent/page.test.tsx`)
      Tests: KpiBand renders exactly three tiles and no "capacity" text (`queryAllByText(/capacity/i)` has length 0); `DashboardView` has no capacity chart; `filters-url` ignores `?capacityMin=5` without error (P-8); the forms have no capacity input and submit without it; the remaining filters still apply (5.5 AND).
      Verify: `cd frontend && npm test -- --silent && npm run lint && npm run build`; plus `grep -rni "capacityTons\|capacityMin\|capacityMax\|CapacityRange\|CapacityByCountry\|ProfileCapacity" frontend/app frontend/components frontend/lib | grep -v -E "\.test\.tsx?:"` → 0 hits (test files excluded, NFR-3 as amended 2026-12-11). **Visual (no automated check, requirements §8):** with the local stack, captures at 375, 768 and 1440 px of `/dashboard`, `/directory`, `/map` with an open popup, and a profile, showing a long website (≥ 40 characters) truncated without overflow. Attach them for the user at the HITL pause.
      Falsifier: keep one capacity tile → the three-tile test goes red. Keep the capacity chip → the chips test goes red. Restore the `capacityMin` parse → the `filters-url` test (asserting the parsed object has no `capacityMin` key) goes red.
      Red run: observed at `349044d`: `● … › R8 KpiBand has no capacity tile` → `TestingLibraryElementError: Found multiple elements with the text: /capacity/i` (the band rendered capacity tiles; the shipped test uses `queryAllByText(...).length === 0` so the red lands on the assertion), `Tests: 3 failed, 3 total` (probe run).
      Disqualifier: a jsdom test cannot show truncation or the absence of an orphan tile. Those are covered only by the captures. A capture without a long-website fixture does not test truncation.
      Consumers: 56 capacity test files (P-7); the frontend subset is listed at task start.
      Review: full — the largest diff; removes public UI.
      Skills: vercel-react-best-practices, tailwind-design-system, react-doctor.
      Done when: Verify and grep green; the three falsifiers run and red (quoted); captures attached; evidence sentence: "Built with existing dashboard and form patterns and §7 tokens."

- [x] T-9 Update the baselines and guides  (deps: T-1, T-2, T-3, T-4, T-5, T-6, T-7, T-8)
      Scope: `docs/prd.md`: the problem statement drops "at what capacity", plus a dated note on PABRA 1a/1c/4a (1b deferred). `docs/trd/trd.md`: data model (`website` added; `capacityTons` "retired 2026-12-11, column retained, not read"), Disclosure set (`website` in `PUBLICLY_DISCLOSED_FIELDS`, not in the contact block; additional types admin-only), QA-1 wording, and a dated note on the ADR-013 row (not a rewrite). If T-5 did not ship, the Disclosure set says so instead. `docs/ux-ui/design.md`: §116 (the filter matches the main type only), §127 (profile: no capacity, no additional types, website), §129 (dashboard KPIs), §29/§130 ("Crops & capacity" → "Crops"). Root `CLAUDE.md` and `AGENTS.md` in lockstep, `backend/CLAUDE.md` (PII section lists `website`) and `frontend/CLAUDE.md` + their `AGENTS.md` mirrors where they repeat a changed claim. Do not edit archived specs, kaizen records, or legal copy (`privacy.ts`, consent editions; requirements OQ-7). *(Added 2026-12-11, user-approved during T-8:)* seed websites per design §2 Seeds row: two seeded `GRANTED` actors in `backend/prisma/seed-data.ts` get a valid `website` and at least one `GRANTED` actor gets none, so the local stack shows both states; no capacity is written.
      Traces: FR-6 (6.1, 6.2, BUT, AND IT MUST); design §2 Seeds row (added 2026-12-11)
      Files: docs/prd.md, docs/trd/trd.md, docs/ux-ui/design.md, CLAUDE.md, AGENTS.md, backend/CLAUDE.md, backend/AGENTS.md, frontend/CLAUDE.md, frontend/AGENTS.md, backend/prisma/seed-data.ts (seed websites; `seed.ts` only if the field must be threaded through)
      Verify: `grep -rni -E "capacity|additionalTraderTypes|additional type|website" docs/prd.md docs/trd/trd.md docs/ux-ui/design.md CLAUDE.md AGENTS.md backend/CLAUDE.md backend/AGENTS.md frontend/CLAUDE.md frontend/AGENTS.md README.md`, with every hit classified in `execution.md` as new-behaviour, historical-dated, or admin-only. `git diff --name-only` shows no file under `docs/specs/archive/`, `docs/specs/kaizen/`, `frontend/lib/content/legal/` or `backend/src/**/*.json`. Seed websites (added 2026-12-11): `cd backend && npm test -- --silent`, the `npx eslint … --quiet` lint and `npm run build` green, and every seeded website passes `toStoredWebsite`.
      Falsifier: leave the PRD "at what capacity" line → the grep classification has an unclassifiable hit. Edit only `CLAUDE.md` and not `AGENTS.md` → the lockstep check (`diff` of the changed paragraphs) differs (KZ-015).
      Red run: observed at `349044d` by reading: `docs/prd.md:17` "…for which crop, at what capacity." and `docs/ux-ui/design.md:116` "an actor matches on its main type or any additional type" are live claims the change falsifies.
      Disqualifier: a grep that excludes the guides, or a classification written before the code tasks closed, is not evidence (the baselines describe what shipped).
      Consumers: none (documentation); the guides are read by every future agent.
      Review: full — constitutional baseline (root `CLAUDE.md` § AKILI: a Reviewer is mandatory, and rules text earns two rounds).
      Skills: product-manager-toolkit (PRD), software-architect (TRD), cognitive-doc-design.
      Done when: the grep is fully classified; the lockstep diff matches; the Reviewer PASSes.

## Coverage closure (every scenario and clause → one owning task)

| Clause | Task |
|---|---|
| FR-1 description (scheme-first, no userinfo, named host, canonical form, ≤ 255, empty → none, partner import exempt) | T-2 |
| 1.1 (stored, admin detail and audit show it) | T-2 (store, audit) · T-3 (admin detail display) |
| 1.2 (bare domain, upper case) | T-2 |
| 1.3 (unsafe schemes) · BUT not stored, not prefixed · AND IT MUST server-side | T-2 · T-3 (inline error display only) |
| 1.4 (malformed, `//`, credentials, IP, tab, > 255) | T-2 |
| 1.5 (import rows) | T-2 |
| 1.6 (registration, approval copy) | T-2 (backend) · T-3 (form) |
| 2.1 (list and detail value) | T-5 |
| 2.2 (non-granted absent) · BUT consent view shows it | T-5 |
| 2.3 (six renders: five links, consent preview plain text) · AND IT MUST new tab + `rel` | T-6 |
| 2.4 (no website, nothing shown) · BUT main type shows | T-6 |
| 2.5 (unsafe stored value, no link) | T-6 |
| 3.1 (no key on public paths) | T-4 |
| 3.2 (role filter main-only) | T-4 |
| 3.3 (counts main-only) · BUT not counting `PROCESSOR` | T-4 (`/metrics`) · T-6 (dashboard aggregate) |
| 3.4 (renders show no additional type) | T-6 |
| 3.5 (admin unchanged) · AND IT MUST still store | T-4 |
| 4.1 · AND IT MUST after the chips | T-1 |
| 4.2 · BUT chips still show | T-1 |
| 4.3, 4.4 | T-1 |
| 5.1 (no capacity input; create without it) | T-7 (backend) · T-8 (forms, template asset is T-7) |
| 5.2 (stale input not stored) · BUT existing value unchanged | T-7 |
| 5.3 (`v6` rejected) | T-7 |
| 5.4 (no key on public or admin actor reads; audit history excluded, amended 2026-12-11; audit-history screen excluded, amended 2026-12-12) | T-7 (API) · T-8 (admin UI) |
| 5.5 (dashboard without capacity) · AND the rest works | T-8 |
| 5.6 (legacy registration payload) | T-7 |
| 5.7 (no migration alters the column) | T-7 |
| 6.1, 6.2 · BUT no archived/kaizen rewrite · AND IT MUST dated notes | T-9 |
| NFR-1 | T-4 (types), T-5 (website), T-7 (capacity) |
| NFR-2 | T-2 |
| NFR-3 | T-7 (backend grep), T-8 (frontend grep) |
| NFR-4 | T-2 (bump to `v7`), T-7 (regenerate, keep `v7`) |
| NFR-5 | every task's Verify |
| Visual defect class (requirements §8) | T-8 captures |
| Stale-baseline defect class | T-9 |
| Design §2 Seeds row: seed websites (added 2026-12-11) | T-9 |

No `skip-eligible` task: every task touches a contract, a security path, a migration, or a constitutional file.
