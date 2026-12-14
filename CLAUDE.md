# CLAUDE.md — PABRA Seed Actors Registry

Guidance for Claude (and any AI agent) working in this repository.

**Default Branch: `main`.** *(Added 2026-09-09. Its absence is why every archive so far resolved Branch Context to "spec branch" **by fallback rather than by fact**, deferring every constitution-sync write — including on runs that were genuinely on the default branch.)*

## What this project is
A public, serverless web platform that maps and visualizes seed-system actors across Africa (sorghum, common bean, groundnut value chains) for 1,000+ actors. Branded the **PABRA Seed Actors Registry**, a product of PABRA (Pan-Africa Bean Research Alliance). It began as the ACCELERATE Tanzania Seed Registry: internal identifiers (repo, AWS stacks, storage keys) keep that name on purpose, and the `v1.0` consent editions keep it as the text people accepted. The public domain is `pabra-registry.alliance.cgiar.org`; the old `accelerate-tz` one is retired (no DNS, no redirect). See `docs/prd.md` for the full product context.

## Constitutional baseline — read these first
These documents are the source of truth. Consult them before writing code or specs:

| Document | What it is | Consult when |
|---|---|---|
| `docs/prd.md` | Product requirements: problem, personas, goals, scope, user stories, acceptance criteria. | Clarifying *what* to build or *why*; checking scope. |
| `docs/ux-ui/design.md` | UI/UX system: IA, flows, screens, **design tokens**, components, accessibility. | Building/styling any UI; never hardcode colors/spacing — use the tokens here. |
| `docs/trd/trd.md` | Technical Requirements Document: architecture, quality-attribute scenarios, data model, API surface, RBAC/PII. | Implementing backend/frontend/data; matching schemas and contracts. |
| `docs/infrastructure.md` | Environments blueprint: cloud components, deploy strategy, network/security, and the **Local Environment contract**. | Deploying, provisioning, or starting the local stack. |
| `docs/specs/general-setup/` | Methodology templates (`requirements.md`, `design.md`, `task.md`) for every feature spec. | Running `/akili-specify`; formatting new specs. |

These form the **constitutional baseline** for all AKILI-SPECS work. Module/feature specs live under `docs/specs/<taxonomy>/<feature-slug>/` and must follow the general-setup templates.

> **Path migration (2026-08-03):** the UX/UI blueprint moved from `docs/system-design/design.md` → `docs/ux-ui/design.md`, and the technical blueprint from `docs/detailed-design/detailed-design.md` → `docs/trd/trd.md`. Archived specs under `docs/specs/archive/` are frozen historical records and still cite the old paths — read them with that mapping in mind.

## Mandated stack (do not substitute)
- **Frontend:** Next.js (App Router, TypeScript, Tailwind), **static export** → S3 → CloudFront.
- **Backend:** NestJS (TypeScript), serverless REST API → AWS Lambda + API Gateway (AWS SAM / CloudFormation; IaC defined under `infra/` as SAM templates).
- **Database:** AWS RDS **MySQL** via **Prisma**.
- **Maps:** **Leaflet**. **Auth/RBAC:** **AWS Cognito** (groups `admin`, `staff`; anonymous = `Public`).

## Hard constraints
- **AWS profile:** every AWS CLI command, deploy script, and IaC/Serverless definition **MUST** use `--profile IBD-DEV` — **except `infra/scripts/deploy-frontend.sh`, which reads `AWS_PROFILE` and parses no flags** (`AWS_PROFILE=IBD-DEV ./infra/scripts/deploy-frontend.sh`); passing it `--profile` is silently ignored. An ambient non-`IBD-DEV` `AWS_PROFILE` no longer wins silently either: all seven `infra/scripts/*.sh` (including `deploy-frontend.sh`) now source a shared profile floor (`infra/scripts/_guard.sh`) that **aborts** unless `ALLOW_NON_IBD_DEV_PROFILE` is set to that exact same profile — `bugfix/deploy-script-guardrails`, closing the ATP-65 gap this line used to describe.
- **PII protection:** consent (`consentStatus = GRANTED`) gates disclosure, not field identity — `phone`/`email` are no longer a blanket "never exposed to `Public`" set (`actors/public-profile-disclosure` inverted that). A `GRANTED` actor's full contact block (`contactPerson`, `position`, `phone`, `email`, `marketLocation`) is public **only** on the single-actor detail read (`GET /api/v1/actors/:id`), never on any list/bulk path (`GET /api/v1/actors`, the map, the dashboard) — that split is structural (the list projection never names those fields), not a per-request check. `website` (the actor's organisational site, `enhancement/pabra-display-changes`) is a disclosed field that is not contact data (like `sex` and `otherCrops`): a `GRANTED` actor's website is published on the list read as well as the detail read, and the additional actor types are `Admin`-only and appear on no public path. A second single-actor path (the third disclosure path, after the list and detail reads) exists: the token-bearer read `POST /api/v1/consent/view` (emailed token in the request body, answerable once: only `respond` consumes it; `view` can be repeated until answered or expired) returns, for a NOT-yet-`GRANTED` actor, only the public-detail set projected as if granted (`toPublicDetail`) — never `NEVER_PUBLIC_FIELDS`, never on any list/bulk path. `POST /api/v1/consent/respond` is the only route that moves an actor to `GRANTED` without the admin acknowledgement, and `EMAIL_LINK` is never admin-assertable. `NEVER_PUBLIC_FIELDS` (operational metadata plus `technicalSupport`) stays absolute on every public path regardless of consent. Enforce server-side in the role-aware serializer (defense in depth), not just in the client.
- **Static export:** no Next.js SSR/ISR/route handlers — all server logic lives in the NestJS API.
- **Design tokens:** use tokens from `docs/ux-ui/design.md §7` — no hardcoded colors/geometry.

## Verification commands (agent-lean)
Agents run these on every task, so the canonical form is the **failure-only** variant — a green run should cost one summary line.

| Package | Verify | Lint | Build |
|---|---|---|---|
| `backend/` | `cd backend && npm test -- --silent` | `cd backend && npx eslint "{src,test}/**/*.ts" --quiet` | `cd backend && npm run build` |
| `frontend/` | `cd frontend && npm test -- --silent` | `cd frontend && npm run lint` | `cd frontend && npm run build` |
| `infra/` | `./infra/scripts/validate.sh` (SAM validate, `--profile IBD-DEV`) — **green across all three stacks again as of 2026-09-09** (ATP-60 bumped the Lambda runtime to `nodejs24.x`). A red result is now evidence about the change under test. As of `bugfix/deploy-script-guardrails`, this script also sources the shared profile floor (`infra/scripts/_guard.sh`): it still makes no STS call and creates no resources (safe for the agent loop), but it now **aborts** if the ambient `AWS_PROFILE` diverges from `IBD-DEV` without a matching `ALLOW_NON_IBD_DEV_PROFILE`. | — | — |
| `infra/` (scripts) | `./infra/scripts/tests/run-tests.sh` — 51 hermetic, stub-backed cases over `infra/scripts/*.sh`: the profile floor, and the **account-id scan** that enforces *no account id versioned under `infra/`*. ⚠️ **`validate.sh` does not cover `infra/scripts/` at all** — it validates templates and never reads a script. Omitting this row is how `auth/forgot-password-delivery` shipped a red account-id gate and recorded it as pre-existing. | — | — |
| `infra/10-data-auth/functions/custom-email-sender/` | `cd infra/10-data-auth/functions/custom-email-sender && npm test` — 61 tests. ⚠️ **`npm test`, never a bare `npx jest`**: the package is ESM and needs `node --experimental-vm-modules`; a bare invocation fails with a misleading `SyntaxError: Cannot use import statement outside a module`. | — | — |

The 18 `*.e2e.spec.ts` files run under `backend/`'s ordinary `npm test` — there is no separate e2e command. There used to be a `test:e2e` script; it pointed at a `test/jest-e2e.json` that does not exist, so it could not execute at all, and this table listed it as a gate anyway. **A gate that cannot run cannot fail** (KZ-002). Removed, script and row together, during `admin/registration-review-queue`'s validation.

**Asymmetry rule — this is not a quiet-everything rule.** Suppress passing noise only. **Failures always print complete and verbatim**: an agent reporting a failure must paste the full output, because that output *is* the evidence a Reviewer audits. Note `npm run lint` in `backend/` runs `eslint --fix`, which **mutates** files; agents verifying a diff must use the `npx eslint … --quiet` form above so the lint pass never edits the change under review.

## Concurrency protocol (the checkout is a shared resource)
Binds **every** session that opens this repo, including ones that load no persona. These failures are filesystem-level, so no diff review catches them.

- **One AKILI session per checkout.** Additional concurrent sessions use `git worktree`. Two Leaders in one tree interleave commits and overwrite each other's `tasks.md` / `execution.md` transitions — the audit trail stops being an account of what happened.
- **Before starting or resuming a task, check whether another local branch already touches the files it will change** (`git log --oneline --all -20 -- <paths>` or equivalent). This rule is otherwise advisory-only and unenforced — a multi-week, 13-commit divergence across two branches editing the same forms went undetected until a user compared two screenshots (KZ-010).
  - **Corollary — a shared counter is not free just because you allocate it from `main`.** ADR numbers, and any other monotonic id in a shared document, must be checked against **unmerged branches** before allocation: `git log --oneline --all -20 -- docs/trd/trd.md`, then read the candidate number in the newest branch commit that touched it. The apply-phase gate ("allocate at apply time on the default branch, never from a spec branch") prevents a *branch* from allocating a number the trunk will later reuse — it does **not** make the number free, it only decides **who pays the renumbering**, and the answer is always the branch. Following the gate exactly and skipping this check still collides: ADR-011 was allocated on `admin/registration-review-queue` on 2026-09-01 23:46 and again on `main` on 2026-09-02 09:02, costing the branch a 14-citation forward sweep. Neither allocation was wrong; the missing step was this one.
- **Never run a measurement command while a delegated agent is active.** Builds, `next build`, Jest runs, and SAM validates are not read-only: they compete for `node_modules`, ports, lockfiles, `.next/`, and `dist/`. A measurement taken while an Implementer reinstalls dependencies is not a slow measurement, it is a **wrong** one — and it surfaces as an inexplicable error in the *other* worker.
- **Measure after the worker reports, never beside it.** You already wait for the completion report; take the measurement in that window, when the tree is quiet.

## Local stack
Do not guess start commands — the `## Local Environment` contract in `docs/infrastructure.md` records the primary route, the fallback, the pre-check, seed/reset, health check, and ports. The local environment is **disposable** (agents may freely start, seed, and reset it); cloud/PROD deploys are **governed** by `docs/infrastructure.md` §1–5 and are never improvised.

## Module Guides
Children of this file. A module gets a child guide only when its conventions genuinely diverge from the root; children **add to or narrow** these rules and never override them. A child guide missing from this index is drift.

- `backend/CLAUDE.md` — NestJS/Lambda specifics: two-entrypoint shared-bootstrap discipline, serverless-http body-parsing gotcha + the handler-level test harness, Prisma migrations runbook, PII/audit rules, e2e naming/harness conventions, import-template generator.
- `infra/10-data-auth/functions/custom-email-sender/` — the Cognito `CustomEmailSender` trigger (`auth/forgot-password-delivery`). **Plain JavaScript (ESM) — the only JS in a TypeScript repo** (that spec's design.md DD-1b): SAM's `nodejs24.x` builder installs but does not transpile. Its own `package.json` and jest runner; see the verification table for the test command.
- `frontend/CLAUDE.md` — static-export rules, query-param routing pattern, token discipline, API client/type-fidelity conventions, admin shell mobile patterns, per-table table/card breakpoints and sticky-column conventions, generated assets.

- `AGENTS.md` (this directory) — the **root mirror** other tools read. It carries the same constitution as this file and
  must be updated in lockstep with it. *(Indexed 2026-09-22. Its absence from this list was real drift: it is why
  `bugfix/deploy-script-guardrails` scoped its diff to root `CLAUDE.md` alone and synced one mirror and not the other,
  leaving `AGENTS.md` silent about a profile guard `CLAUDE.md` documented — KZ-015.)*

Mirrored for other tools by `backend/AGENTS.md` / `frontend/AGENTS.md`.

## Validation dispatch

**Sequential per-task Reviewers cannot see a cross-task claim.** Each audits a diff against its own task, which is the right scope and the reason they miss anything that is *not* a defect in a diff — a stale baseline, a closure claim that does not close, a ledger describing a different run than the one it recorded. One spec shipped seven Reviewer PASSes and still carried four blocking findings of that kind (`legal/legal-notices-and-consent-copy`).

Before archiving, run **validators scoped by dimension, in parallel, each explicitly told not to defer to the Leader's framing.** Three dimensions that earned their keep: clause-level coverage closure across the whole spec · mutual consistency of the spec's decisions · every factual claim in the spec documents checked against the code. This is KZ-012's countermeasure, and it works because it is **structural** — an author cannot audit their own closure claim, however carefully they read.

## Spec taxonomy under `docs/specs/`
- `general-setup/` — methodology templates (this baseline).
- `<domain>/<feature-slug>/` — feature specs (e.g. `actors/`, `seed-map/`, `import-export/`, `legal/`).
- Use `enhancement/`, `bugfix/`, or `epic/` prefixes when a change is not a new domain feature.
- `archive/<YYYY-MM-DD>-<domain>--<slug>/` — completed, archived specs (frozen records).

Each active spec folder holds `requirements.md`, `design.md`, `tasks.md`, and (during execution) `execution.md`.

## AKILI multi-agent execution
`.agents/{leader,implementer,reviewer,tester}.md` define the personas. `/akili-execute` runs Leader → Implementer → Reviewer; `/akili-test` runs Leader → Tester(s). Do not bypass or inline these personas when executing specs. Commits use `[SPEC:<spec-path>] <message>`.

**Reviewer dispatch is decided by blast radius, not diff size (`contact/contact-channels`).** Any task touching a constitutional baseline — `docs/prd.md`, `docs/ux-ui/design.md`, `docs/trd/trd.md`, `docs/infrastructure.md`, `CLAUDE.md` — gets a Reviewer even when it is "just docs". Those files train every future agent and no test covers them.

**Evidence before checkbox:** append the `execution.md` entry with the Reviewer's PASS *first*, then flip `tasks.md` to `[x]`, then commit. The writes are not atomic — evidence-without-checkbox is recoverable; checkbox-without-evidence is an unfalsifiable completion.

## Model Routing

Criteria-first: match the model to the **dominant cognitive demand** of the phase, not to a global "best model" ranking. Guiding principles — **ARCHITECT = BUILDER** (whoever designs is strong enough to build); **author ≠ auditor** (the Reviewer must never be the same model as the Implementer); reserve deep-reasoning tiers for propose/specify/verify **and the orchestrating Leader**; fast & cheap is for archive and formatting only — **`tasks.md` decomposition is T1, not cheap formatting**.

### Capability tiers

| Tier | Demand |
|---|---|
| **T1 Architect** | Architecture reasoning, **task decomposition**, and **live orchestration judgment** (decomposition in flight, runtime skill selection, FAIL adjudication, pivot decisions). |
| **T2 Coder** | High-throughput correct code and test authoring against a settled design. |
| **T3 Auditor** | Adversarial reading of someone else's diff; conformance and defect detection. |
| **T4 Context-Ingest** | Large-context repository ingestion and summarization. |
| **T5 Fast-Cheap** | Mechanical formatting, archiving, status sweeps. |
| **T6 Multimodal** | Vision — screenshots, design comps, rendered-UI comparison. |

### Phase → tier

| Phase | Tier |
|---|---|
| `/akili-constitution`, `/akili-propose`, `/akili-specify` | T1 (repo ingestion within them: T4) |
| `/akili-execute` — **Leader** | T1 — orchestration judgment: writes no code, but selects skills, adjudicates FAILs, decides pivots |
| `/akili-execute` — **Implementer** | T2 |
| `/akili-execute` — **Reviewer** | T3 — **must differ from the Implementer's model** |
| `/akili-test` — **Leader** | T1 (orchestration) |
| `/akili-test` — **Tester(s)** | T2 — prefer a model different from the Implementer (author ≠ tester) |
| `/akili-validate`, `/akili-audit` | T3 |
| `/akili-archive`, status sweeps | T5 |
| Visual/UI comparison against comps | T6 |

### Model registry — *Updated: 2026-08*

| Tier | Claude Code (`claude`) | OpenCode (`opencode`) | Antigravity (`agy`) | Fallback |
|---|---|---|---|---|
| **T1 Architect** | `opus` | `opencode/claude-opus-5` | `gemini-3.1-pro-high` | `sonnet` |
| **T2 Coder** | `sonnet` | `opencode/claude-sonnet-5` | `gemini-3.6-flash-high` | `haiku` |
| **T3 Auditor** | `opus` | `opencode/gpt-5.5-pro` | `claude-opus-4-6-thinking` | `sonnet` |
| **T4 Context-Ingest** | `sonnet` | `opencode/gemini-3.1-pro` | `gemini-3.1-pro-high` | `haiku` |
| **T5 Fast-Cheap** | `haiku` | `opencode/gemini-3.6-flash` | `gemini-3.6-flash-low` | `sonnet` |
| **T6 Multimodal** | `opus` | `opencode/gemini-3.1-pro` | `gemini-3.1-pro-high` | — |

CLI invocations confirmed on this machine: **Claude Code** `claude` · **OpenCode** `opencode` (v1.18.8) · **Antigravity** `agy` (v1.1.8, *not* `antigravity`). OpenCode slugs are from `opencode models`; Antigravity identifiers from `agy models` (that host exposes effort-suffixed identifiers rather than bare `pro`/`flash` aliases).

**Cross-host dispatch:** T6 Multimodal → **Antigravity** (Gemini vision). Reach across hosts before degrading within one — but only for a genuine capability gap, since a cross-host spawn costs a fresh context that a one-tier difference does not repay. This records the routing preference only, never the dispatcher.

**To change models, edit only this registry table.** Never pin a dated model name where a floating alias exists (the Claude Code column uses floating aliases on purpose, so it survives model churn with zero edits). Model selection is guidance only in command prompts — **never add `model:` to command frontmatter**; enforced bindings live only in the agent wrappers under `.claude/agents/`, `.opencode/agent/`, and `.agents/agents/`.

### Effort dial

Effort is the second, **per-task** routing dimension, orthogonal to the tier: the tier picks the model, effort picks how hard it thinks on *this* task.

| Signal | Effort |
|---|---|
| Trivial / mechanical (copy, config, rename) | `low` |
| Standard, well-specified scope | `medium` |
| Complex — algorithm, concurrency, security, ambiguity | `xhigh` |
| Correctness-critical (PII boundary, auth, migrations) | `max` |

**Defaults by role:** T1 propose/specify/Leader `high` · T2 Implementer/Tester `medium` (flex by task) · T3 Reviewer `high` · T5 archive `low`.

- **Rework rule:** bump effort one level on every retry — a fix that failed is usually under-thinking, not missing instructions.
- **Tier ↔ effort rule:** never `max` a cheaper tier; escalate the tier instead.
- **Re-baseline rule:** these defaults are **per-generation** and must be re-swept (`medium`/`high`/`xhigh` on a real spec) whenever the underlying model generation changes. The tier mapping survives model churn; these defaults do not. A task arriving *under*-specified — a `[~]` resume with thin `execution.md`, or a post-Pivot retry — starts one level higher.
- **Effort is not a verbosity dial:** lowering effort does not reliably shorten output. Fix long reports in the brief (`caveman`, `cognitive-doc-design`), never by dropping effort.

## Skill Map

Stack skills are **never hard-referenced by AKILI commands** — this map is how they reach the agents.

| Skill | Applies To | When to load |
|---|---|---|
| `nestjs-expert` | `backend/src/**` | Any NestJS module, guard, interceptor, DI, or Jest/Supertest work. |
| `api-design-principles` | `backend/src/**` (controllers, DTOs) | Adding or changing an `/api/v1` endpoint, pagination, or response envelope. |
| `error-handling-patterns` | `backend/src/common/**` | Exception filters, error envelopes, partial-failure paths (CSV import). |
| `aws-serverless` | `backend/src/lambda.ts`, `infra/**` | Lambda cold-start, SAM templates, API Gateway, RDS-from-Lambda connection strategy. |
| `tailwind-design-system` | `frontend/**` | Token work in `tailwind.config.ts`; enforcing `docs/ux-ui/design.md §7`. |
| `shadcn-ui` | `frontend/components/ui/**` | Adding or adapting a shadcn primitive. |
| `vercel-react-best-practices` | `frontend/**` | React/Next performance, bundle, data-fetching review. |
| `react-doctor` | `frontend/**` | After a substantive React change, before reporting completion. |
| `frontend-design` / `ui-ux-pro-max` | `frontend/app/**`, `frontend/components/**` | Visual craft on a screen or component; layout and interaction quality. |
| `product-manager-toolkit` | `docs/prd.md`, `docs/specs/**` | PRD edits, personas, success metrics, requirement authoring. |
| `software-architect` | `docs/trd/trd.md` | TRD changes: quality-attribute scenarios, tactics, ADRs, C4 views. |
| `systematic-debugging` | anywhere | Any bug, test failure, or unexpected behavior — before proposing a fix. |
| `tdd` | `backend/src/**` (logic-heavy) | **Leader-assigned per task, never blanket.** Earns its cost on business rules, PII/consent gating, and import/export logic; pure overhead on copy, styling, or config. |
| `playwright-cli` | E2E / browser verification | *Only when installed in the running environment* — the token-lean alternative to loading Playwright MCP schemas. Not vendored into this repo; teammates without it must still be able to run every command. |
| `orchestration` | Leader, before cross-host or parallel dispatch | *Only when the environment provides it* (Orca). Never a prerequisite — every task must remain completable with the host's own subagents. |

During `/akili-specify`, derive each task's required skills from this map. During `/akili-execute` and `/akili-test`, the **Leader assigns** these skills and the Implementer/Tester must load them before writing code or tests.

## CodeGraph
**Per-checkout, and not initialized by default — check before relying on it.** Only `.codegraph/config.json` is committed; the generated database is gitignored, so a fresh clone has **no graph** and every `codegraph_*` call fails with *"CodeGraph not initialized"* until someone runs `codegraph init` in that working copy. **This guide deliberately records no per-checkout status — check the working copy, never read it here.** *(It has now gone stale twice for the same reason. First: "Re-indexed 2026-08-03 — 290 files, 2,688 nodes, 6,881 edges", which described a different machine and sent every agent to tools that could not run here. Then its own correction, "Verified absent in this checkout on 2026-08-04", which was true when written and became false the moment someone ran `codegraph init`. Whether an index exists — and how large it is — is a property of a working copy, not of the repository. Recording either here is the same defect wearing the opposite sign.)*

When the graph **is** built, prefer the `codegraph_*` tools for symbol lookup (`codegraph_search`), tracing flow (`codegraph_callers`/`codegraph_callees`), and pre-change impact analysis (`codegraph_impact`) instead of broad grep scans; tell Explore agents to do the same. Targeted graph lookups do **not** count toward the Leader's 4-file delegation threshold — that threshold counts full-file reads. After merging a spec (or any large change), re-index with `codegraph index` so the graph tracks reality. `.codegraph/config.json` is committed; the generated database is gitignored — never commit it.
