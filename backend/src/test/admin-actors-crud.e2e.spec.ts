import {
  CanActivate,
  ExecutionContext,
  INestApplication,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { ConsentStatus, Prisma } from '@prisma/client';
import request from 'supertest';
import { AppModule } from '../app.module';
import { createValidationPipe } from '../common/validation-pipe';
import { PrismaService } from '../prisma/prisma.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AuthUser } from '../auth/auth.types';
import {
  CONTACT_BLOCK_FIELDS,
  NEVER_PUBLIC_FIELDS,
} from '../common/pii-consent.policy';
import { ActingAdminResolver } from '../actors/acting-admin.resolver';
import { createActorSequenceMock } from './support/actor-sequence.mock';
import { validEmailOfLength } from './support/actor-input.fixture';
import { createConsentRequestMock } from './support/consent-request.mock';
import {
  RETIRED_CAPACITY_KEY,
  mentionsRetiredCapacity,
  retiredCapacity,
} from './support/retired-capacity';

/**
 * T-6 — End-to-end tests for Admin single-actor CRUD + audit history
 * (FR-1..FR-7, FR-11, FR-12, NFR-1, NFR-4, NFR-5).
 *
 * Spins up a real Nest app with AppModule, overrides PrismaService with an
 * in-memory fixture store that supports the new CRUD operations and audit log,
 * overrides JwtAuthGuard with a test guard that populates req.user from the
 * Bearer token, and overrides ActingAdminResolver so no Cognito call is made.
 *
 * Design refs: docs/specs/admin/actor-crud-audit/design.md §3, §4, §6, §10.
 */

/**
 * The complete set of keys that must NEVER appear in the PUBLIC LIST response
 * scanned below (`GET /api/v1/actors`): {@link NEVER_PUBLIC_FIELDS} (admin-only
 * metadata, absent on every public path) UNION {@link CONTACT_BLOCK_FIELDS}
 * (absent on the list path specifically, FR-9 — those fields ARE required
 * present on the detail path, so this union is deliberately NOT reused there).
 * This used to be `[...PII_ALLOWLIST, 'traderId', 'gpsAltitude',
 * 'gpsAccuracy']`; `actors/public-profile-disclosure` T-6 emptied
 * `PII_ALLOWLIST` and moved `technicalSupport` into `NEVER_PUBLIC_FIELDS` —
 * T-9 re-points this constant so that coverage (and the contact-block
 * coverage `PII_ALLOWLIST` used to also carry) is restored rather than
 * silently dropped (D-1c).
 */
const FORBIDDEN_KEYS: readonly string[] = [
  ...NEVER_PUBLIC_FIELDS,
  ...CONTACT_BLOCK_FIELDS,
];

/** A fully Prisma-shaped Actor row with EVERY PII field + full GPS populated. */
function fixtureActor(
  overrides: Partial<Record<string, unknown>> = {},
): Record<string, unknown> {
  return {
    id: 'actor-granted-1',
    traderId: 'TZ-SEED-0001',
    traderName: 'Meru Agro-Processing & Seeds',
    country: 'TZ',
    region: 'Arusha',
    district: 'Arusha Urban',
    traderType: 'seed_company',
    sex: 'M',
    position: 'Director',
    marketLocation: 'Arusha Central Market',
    // T-1 (intake-required-fields) — part of the required set (FR-1); a
    // COMPLETE fixture by default so unrelated PATCH tests aren't tripped by
    // the merged-state required check (design.md §4.4). `actor-incomplete-1`
    // below is the dedicated "legacy incomplete actor" fixture.
    contactPerson: 'Grace Mushi',
    technicalSupport: 'Needs cold storage',
    phone: '+255700000000',
    email: 'director@example.com',
    // FR-5 — a STORED capacity the API must neither return nor overwrite (5.2, 5.4).
    ...retiredCapacity(120),
    gpsLatitude: -3.3869,
    gpsLongitude: 36.683,
    gpsAltitude: 1400,
    gpsAccuracy: 5,
    consentStatus: ConsentStatus.GRANTED,
    // T-3 — registration source & consent provenance (FR-1, FR-2). Defaults
    // mirror the Prisma column defaults, so a plain fixtureActor() is a
    // LEGACY row exactly like the 436/436 live actors that are
    // GRANTED + NOT_RECORDED today (design.md FR-9, R-9).
    registrationSource: 'TEAM_MANAGED',
    consentMethod: 'NOT_RECORDED',
    consentObtainedAt: null,
    consentReference: null,
    crops: [{ crop: { name: 'sorghum' } }, { crop: { name: 'common_bean' } }],
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}

/** Initial fixtures: one public GRANTED actor for duplicate / public regression tests. */
const INITIAL_ACTORS: Record<string, unknown>[] = [
  fixtureActor(),
  fixtureActor({
    id: 'actor-unknown-1',
    traderId: 'TZ-UNK-0002',
    traderName: 'Unconsented Trader (UNKNOWN)',
    region: 'Dodoma',
    traderType: 'cooperative',
    consentStatus: ConsentStatus.UNKNOWN,
    crops: [{ crop: { name: 'groundnut' } }],
  }),
  // T-1 (intake-required-fields) FR-1 scenario 3 — a legacy actor stored
  // incomplete (no email), the way one created before this spec could be.
  // Only a WRITE on it is rejected (design.md §4.4); a read is unaffected
  // (the scenario's BUT clause).
  fixtureActor({
    id: 'actor-incomplete-1',
    traderId: 'TZ-INCOMPLETE-0001',
    traderName: 'Incomplete Legacy Actor',
    region: 'Mwanza',
    traderType: 'seed_company',
    // Kept off the public GRANTED list (same reasoning as actor-unknown-1)
    // so the "Public read + PII boundary" suite's actor count is unaffected.
    consentStatus: ConsentStatus.UNKNOWN,
    email: null,
  }),
  // Rework (attempt 2, review issue 2) — a separate legacy actor stored
  // incomplete on `contactPerson` specifically (kept apart from
  // actor-incomplete-1's PATCH scenarios, which are about `email` and would
  // otherwise also start failing on a missing `contactPerson`). Proves a
  // stored `null` contactPerson round-trips as `null` on the admin detail
  // read, now that `fixtureActor()`'s default supplies a non-null value.
  fixtureActor({
    id: 'actor-incomplete-2',
    traderId: 'TZ-INCOMPLETE-0002',
    traderName: 'Incomplete Legacy Actor (no contact person)',
    region: 'Tabora',
    traderType: 'seed_company',
    consentStatus: ConsentStatus.UNKNOWN,
    contactPerson: null,
  }),
  // T-3 (intake-required-fields) FR-3 — dedicated fixtures for the
  // duplicate-detection gate, with phone/email/traderName/GPS distinct from
  // every other fixture above (which all share `fixtureActor()`'s defaults),
  // so a duplicate test matches EXACTLY the actor it targets.
  fixtureActor({
    id: 'actor-dup-target-1',
    traderId: 'TZ-DUP-0001',
    traderName: 'Dup Target One',
    region: 'Kigoma',
    traderType: 'offtaker',
    consentStatus: ConsentStatus.UNKNOWN,
    phone: '+255788880001',
    email: 'dup-target-one@example.com',
    gpsLatitude: -4.5,
    gpsLongitude: 29.5,
  }),
  fixtureActor({
    id: 'actor-dup-target-2',
    traderId: 'TZ-DUP-0002',
    traderName: 'Dup Target Two',
    region: 'Kigoma',
    traderType: 'offtaker',
    consentStatus: ConsentStatus.UNKNOWN,
    phone: '+255788880002',
    email: 'dup-target-two@example.com',
    gpsLatitude: -5.5,
    gpsLongitude: 30.5,
  }),
];

/** Fixed 3-crop catalog used to resolve crop names → ids. */
const CROPS_CATALOG = [
  { id: 'crop-sorghum', name: 'sorghum' },
  { id: 'crop-common_bean', name: 'common_bean' },
  { id: 'crop-groundnut', name: 'groundnut' },
];

/** Pull the token out of an `Authorization: Bearer <token>` header. */
function extractBearer(header: string | undefined): string | undefined {
  if (!header) return undefined;
  const [scheme, token] = header.split(' ');
  return scheme?.toLowerCase() === 'bearer' && token ? token : undefined;
}

const TOKEN_USERS: Record<string, AuthUser> = {
  'admin-token': {
    sub: 'admin-sub',
    username: 'admin-user',
    groups: ['admin'],
    role: 'Admin',
  },
  'staff-token': {
    sub: 'staff-sub',
    username: 'staff-user',
    groups: ['staff'],
    role: 'Staff',
  },
  'public-token': {
    sub: 'public-sub',
    username: 'public-user',
    groups: [],
    role: 'Public',
  },
};

/**
 * Test guard replacing Cognito JWT verification. Maps known Bearer tokens to
 * fixed req.user identities; missing or unknown tokens throw 401.
 */
@Injectable()
class TestJwtAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const token = extractBearer(req.headers?.authorization);
    if (!token || !TOKEN_USERS[token]) {
      throw new UnauthorizedException('Invalid token');
    }
    req.user = TOKEN_USERS[token];
    return true;
  }
}

/** Recursively scan JSON, asserting no forbidden key appears anywhere. */
function expectNoPiiKeys(value: unknown, path = '$'): void {
  if (Array.isArray(value)) {
    value.forEach((item, i) => expectNoPiiKeys(item, `${path}[${i}]`));
    return;
  }
  if (value !== null && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      if (FORBIDDEN_KEYS.includes(key)) {
        throw new Error(
          `PII boundary violation: forbidden key "${key}" found at ${path}.${key}`,
        );
      }
      expectNoPiiKeys(child, `${path}.${key}`);
    }
  }
}

/** Collect every value found under any of the forbidden keys. */
function collectForbiddenValues(
  value: unknown,
  found: unknown[] = [],
): unknown[] {
  if (Array.isArray(value)) {
    value.forEach((item) => collectForbiddenValues(item, found));
  } else if (value !== null && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      if (FORBIDDEN_KEYS.includes(key)) found.push(child);
      collectForbiddenValues(child, found);
    }
  }
  return found;
}

/**
 * The exact PII values seeded into the fixtures — must never appear on the
 * public LIST path; some are disclosed on the single-actor detail read
 * (FR-1, `actors/public-profile-disclosure`).
 */
const LEAKABLE_PII_VALUES = [
  '+255700000000',
  'director@example.com',
  'Director',
  'Arusha Central Market',
  'Needs cold storage',
  'TZ-SEED-0001',
  '1400', // gpsAltitude
];

/**
 * Minimal in-memory Prisma delegate that supports the CRUD + audit history paths
 * exercised by this spec. It emulates the same query shapes the production
 * services issue, including crop links, unique-constraint errors, and audit-log
 * pagination.
 */
function buildPrismaMock(initialActors: Record<string, unknown>[]) {
  let actors = initialActors.map((a) => ({ ...a }));
  let auditLog: Record<string, unknown>[] = [];
  let cropLinks: Array<{ actorId: string; cropId: string }> = [];
  let additionalTypeRows: Array<{ actorId: string; traderType: string }> = [];

  // Seed initial crop links from the fixture crops arrays.
  for (const actor of actors) {
    const names = ((actor.crops as { crop?: { name?: string } }[] | undefined) ?? [])
      .map((link) => link.crop?.name)
      .filter((name): name is string => typeof name === 'string');
    for (const name of names) {
      const crop = CROPS_CATALOG.find((c) => c.name === name);
      if (crop) {
        cropLinks.push({ actorId: actor.id as string, cropId: crop.id });
      }
    }
    // The actor row itself no longer carries the computed crops property;
    // findMany/findUnique attach it on demand.
    delete actor.crops;
  }

  let actorSeq = 0;
  let auditSeq = 0;

  function nextActorId(): string {
    actorSeq += 1;
    return `actor-mock-${String(actorSeq).padStart(4, '0')}`;
  }

  function nextAuditId(): string {
    auditSeq += 1;
    return `audit-mock-${String(auditSeq).padStart(4, '0')}`;
  }

  function matchesWhere(
    actor: Record<string, unknown>,
    where: Record<string, any> | undefined,
  ): boolean {
    if (!where) return true;

    if (where.consentStatus && actor.consentStatus !== where.consentStatus) {
      return false;
    }
    if (where.country && actor.country !== where.country) return false;
    if (where.region && actor.region !== where.region) return false;
    if (where.traderType && actor.traderType !== where.traderType) return false;

    // The admin type filter nests `{ OR: [{ traderType }, { additionalTypes:
    // { some: { traderType } } }] }` in `AND` (`buildAdminActorWhere`): the main
    // type OR an additional one. Evaluated here so the admin regression below
    // (`pabra-display-changes` FR-3 3.5) proves the actor is really returned.
    for (const clause of where.AND ?? []) {
      const alternatives: Record<string, any>[] = clause.OR ?? [clause];
      const additional = additionalTypeRows
        .filter((row) => row.actorId === actor.id)
        .map((row) => row.traderType);
      const hit = alternatives.some((alt) =>
        alt.traderType !== undefined
          ? actor.traderType === alt.traderType
          : additional.includes(alt.additionalTypes?.some?.traderType),
      );
      if (!hit) return false;
    }

    if (where.id?.in && Array.isArray(where.id.in)) {
      if (!where.id.in.includes(actor.id)) return false;
    }
    if (where.id?.equals && actor.id !== where.id.equals) return false;
    if (where.id && typeof where.id === 'string' && actor.id !== where.id) {
      return false;
    }

    if (where.crops?.some?.crop?.name) {
      const wanted = where.crops.some.crop.name;
      const names = cropLinks
        .filter((link) => link.actorId === actor.id)
        .map((link) => CROPS_CATALOG.find((c) => c.id === link.cropId)?.name)
        .filter((name): name is string => typeof name === 'string');
      if (!names.includes(wanted)) return false;
    }

    if (where.OR && Array.isArray(where.OR)) {
      return where.OR.some((clause: Record<string, any>) =>
        Object.entries(clause).every(([field, op]) => {
          if (op && typeof op === 'object' && 'contains' in op) {
            const value = actor[field];
            return (
              typeof value === 'string' &&
              value.toLowerCase().includes((op.contains as string).toLowerCase())
            );
          }
          return actor[field] === op;
        }),
      );
    }

    return true;
  }

  function applyPagination(
    items: Record<string, unknown>[],
    args: { skip?: number; take?: number },
  ): Record<string, unknown>[] {
    const skip = args?.skip ?? 0;
    const take = args?.take ?? items.length;
    return items.slice(skip, skip + take);
  }

  function attachCrops(
    actor: Record<string, unknown> | null | undefined,
    include?: any,
  ): Record<string, unknown> | null {
    if (!actor) return null;
    if (!include?.crops) return actor;
    const additionalTypes = additionalTypeRows
      .filter((row) => row.actorId === actor.id)
      .map((row) => ({ actorId: row.actorId, traderType: row.traderType }));

    const links = cropLinks
      .filter((link) => link.actorId === actor.id)
      .map((link) => {
        const crop = CROPS_CATALOG.find((c) => c.id === link.cropId);
        return { actorId: actor.id, cropId: link.cropId, crop };
      });
    return { ...actor, crops: links, additionalTypes };
  }

  function applyOrderBy(
    items: Record<string, unknown>[],
    orderBy: any,
  ): Record<string, unknown>[] {
    if (!orderBy) return items;

    const clauses: Array<{ field: string; dir: 'asc' | 'desc' }> = [];
    const normalize = (o: any) => {
      if (Array.isArray(o)) {
        o.forEach((entry) => normalize(entry));
      } else if (o && typeof o === 'object') {
        for (const [field, dir] of Object.entries(o)) {
          clauses.push({ field, dir: dir as 'asc' | 'desc' });
        }
      }
    };
    normalize(orderBy);

    return [...items].sort((a, b) => {
      for (const { field, dir } of clauses) {
        const av = a[field];
        const bv = b[field];
        if (av === bv) continue;
        if (av == null) return dir === 'asc' ? -1 : 1;
        if (bv == null) return dir === 'asc' ? 1 : -1;
        const cmp = av < bv ? -1 : 1;
        return dir === 'asc' ? cmp : -cmp;
      }
      return 0;
    });
  }

  function throwUniqueViolation(target: string[] | string): never {
    throw new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
      code: 'P2002',
      clientVersion: '0.0.0',
      meta: { target },
    });
  }

  const actor = {
    findMany: jest.fn(
      async (args: {
        where?: Record<string, any>;
        skip?: number;
        take?: number;
        include?: any;
        orderBy?: any;
        select?: any;
      }) => {
        const filtered = actors.filter((a) => matchesWhere(a, args?.where));
        const ordered = applyOrderBy(filtered, args?.orderBy);
        const page = applyPagination(ordered, args);
        return page.map((a) => attachCrops(a, args?.include) ?? a);
      },
    ),
    count: jest.fn(async (args: { where?: Record<string, any> }) => {
      return actors.filter((a) => matchesWhere(a, args?.where)).length;
    }),
    findUnique: jest.fn(async (args: { where: { id: string }; include?: any }) => {
      const found = actors.find((a) => a.id === args.where.id) ?? null;
      return attachCrops(found, args?.include);
    }),
    findFirst: jest.fn(async (args: { where?: Record<string, any> }) => {
      const found = actors.find((a) => matchesWhere(a, args?.where)) ?? null;
      return found;
    }),
    groupBy: jest.fn(
      async (args: { by: string[]; where?: Record<string, any> }) => {
        const filtered = actors.filter((a) => matchesWhere(a, args?.where));
        const key = args.by[0];
        const seen = new Map<unknown, Record<string, unknown>>();
        for (const a of filtered) {
          if (!seen.has(a[key])) seen.set(a[key], { [key]: a[key] });
        }
        return Array.from(seen.values());
      },
    ),
    create: jest.fn(async (args: { data: Record<string, unknown> }) => {
      const data = args.data;
      if (actors.some((a) => a.traderId === data.traderId)) {
        // Real MySQL P2002 shape (design.md §4.4): meta.target is the index-name string.
        throwUniqueViolation('Actor_traderId_key');
      }
      const now = new Date();
      const created = {
        ...data,
        id: nextActorId(),
        createdAt: now,
        updatedAt: now,
      };
      actors.push(created);
      return created;
    }),
    update: jest.fn(
      async (args: {
        where: { id: string };
        data: Record<string, unknown>;
      }) => {
        const idx = actors.findIndex((a) => a.id === args.where.id);
        if (idx === -1) throwUniqueViolation(['id']);
        // Nested relation write: replace this actor's additional types.
        const { additionalTypes, ...scalars } = args.data as Record<string, any>;
        if (additionalTypes) {
          additionalTypeRows = additionalTypeRows.filter((row) => row.actorId !== args.where.id);
          for (const c of additionalTypes.create ?? []) {
            additionalTypeRows.push({ actorId: args.where.id, traderType: c.traderType });
          }
        }
        actors[idx] = { ...actors[idx], ...scalars, updatedAt: new Date() };
        return actors[idx];
      },
    ),
    delete: jest.fn(async (args: { where: { id: string } }) => {
      const idx = actors.findIndex((a) => a.id === args.where.id);
      if (idx === -1) throwUniqueViolation(['id']);
      const removed = actors[idx];
      actors.splice(idx, 1);
      cropLinks = cropLinks.filter((link) => link.actorId !== args.where.id);
      return removed;
    }),
    updateMany: jest.fn(
      async (args: {
        where?: Record<string, any>;
        data: Record<string, unknown>;
      }) => {
        let count = 0;
        actors = actors.map((a) => {
          if (matchesWhere(a, args.where)) {
            count++;
            return { ...a, ...args.data };
          }
          return a;
        });
        return { count };
      },
    ),
    deleteMany: jest.fn(async (args: { where?: Record<string, any> }) => {
      const before = actors.length;
      const removed = actors.filter((a) => matchesWhere(a, args.where));
      actors = actors.filter((a) => !matchesWhere(a, args.where));
      for (const a of removed) {
        cropLinks = cropLinks.filter((link) => link.actorId !== a.id);
      }
      return { count: before - actors.length };
    }),
  };

  const actorAdditionalType = {
    createMany: jest.fn(
      async (args: { data: Array<{ actorId: string; traderType: string }> }) => {
        additionalTypeRows.push(...args.data);
        return { count: args.data.length };
      },
    ),
  };

  const cropsOnActors = {
    createMany: jest.fn(
      async (args: { data: Array<{ actorId: string; cropId: string }> }) => {
        for (const link of args.data) {
          cropLinks.push({ actorId: link.actorId, cropId: link.cropId });
        }
        return { count: args.data.length };
      },
    ),
    deleteMany: jest.fn(async (args: { where?: { actorId?: string } }) => {
      const before = cropLinks.length;
      if (args.where?.actorId) {
        cropLinks = cropLinks.filter(
          (link) => link.actorId !== args.where!.actorId,
        );
      }
      return { count: before - cropLinks.length };
    }),
  };

  const crop = {
    findMany: jest.fn(
      async (args: {
        where?: { name?: { in: string[] } | string };
        select?: any;
      }) => {
        let filtered = CROPS_CATALOG;
        if (args.where?.name && typeof args.where.name === 'object' && 'in' in args.where.name) {
          const wanted = new Set(args.where.name.in as string[]);
          filtered = filtered.filter((c) => wanted.has(c.name));
        } else if (typeof args.where?.name === 'string') {
          filtered = filtered.filter((c) => c.name === args.where!.name);
        }
        return filtered.map((c) => ({ ...c }));
      },
    ),
  };

  const actorAuditLog = {
    findMany: jest.fn(
      async (args: {
        where?: { actorId?: string };
        orderBy?: any;
        skip?: number;
        take?: number;
      }) => {
        let filtered = auditLog;
        if (args.where?.actorId) {
          filtered = filtered.filter(
            (entry) => entry.actorId === args.where!.actorId,
          );
        }
        const ordered = applyOrderBy(filtered, args?.orderBy);
        return applyPagination(ordered, args);
      },
    ),
    count: jest.fn(async (args: { where?: { actorId?: string } }) => {
      if (args.where?.actorId) {
        return auditLog.filter((entry) => entry.actorId === args.where!.actorId)
          .length;
      }
      return auditLog.length;
    }),
    create: jest.fn(
      async (args: { data: Record<string, unknown> }) => {
        const created = {
          ...args.data,
          id: nextAuditId(),
          createdAt: new Date(),
        };
        auditLog.push(created);
        return created;
      },
    ),
    createMany: jest.fn(async (args: { data: Record<string, unknown>[] }) => {
      for (const row of args.data) {
        auditLog.push({
          ...row,
          id: nextAuditId(),
          createdAt: new Date(),
        });
      }
      return { count: args.data.length };
    }),
  };

  // T-2 — in-memory ActorSequence counter (design.md §4.2). Reachable
  // through the SAME $transaction as create/update, since allocateTraderIds
  // opens its own transaction before the caller's.
  const actorSequence = createActorSequenceMock();
  const { $executeRaw, $queryRaw } = actorSequence;

  // T-3 (consent-request-email, design.md §5.5) — `ConsentSupersessionService`
  // is now wired into `update`/`bulkSetConsent`/`remove`/`bulkDelete` and
  // reaches `tx.consentRequest.updateMany` inside the SAME transaction; this
  // suite does not exercise consent-request behaviour itself, so a plain
  // in-memory delegate (no seeded rows) just needs to not crash.
  const consentRequestMock = createConsentRequestMock();

  const tx = {
    actor,
    cropsOnActors,
    actorAdditionalType,
    crop,
    actorAuditLog,
    consentRequest: consentRequestMock.consentRequest,
    $executeRaw,
    $queryRaw,
  };

  const $transaction = jest.fn(async (arg: any) => {
    if (typeof arg === 'function') {
      return await arg(tx);
    }
    return Promise.all(arg);
  });

  const reset = () => {
    actors = initialActors.map((a) => ({ ...a }));
    auditLog = [];
    cropLinks = [];
    additionalTypeRows = [];
    actorSeq = 0;
    auditSeq = 0;
    actorSequence.reset();
    consentRequestMock.reset();

    for (const actorRow of actors) {
      const names = (
        (actorRow.crops as { crop?: { name?: string } }[] | undefined) ?? []
      )
        .map((link) => link.crop?.name)
        .filter((name): name is string => typeof name === 'string');
      for (const name of names) {
        const cropItem = CROPS_CATALOG.find((c) => c.name === name);
        if (cropItem) {
          cropLinks.push({ actorId: actorRow.id as string, cropId: cropItem.id });
        }
      }
      delete actorRow.crops;
    }
  };

  return {
    actor,
    cropsOnActors,
    crop,
    actorAuditLog,
    consentRequest: consentRequestMock.consentRequest,
    $transaction,
    $executeRaw,
    $queryRaw,
    reset,
  };
}

const admin = { Authorization: 'Bearer admin-token' };
const staff = { Authorization: 'Bearer staff-token' };
const pub = { Authorization: 'Bearer public-token' };

/**
 * Valid create payload (no consent acknowledgement needed). `traderId` is
 * left in on purpose — the system assigns its own, so every test here also
 * proves a client-sent value is ignored (design.md §4.2).
 */
const validCreatePayload = (): Record<string, unknown> => ({
  traderId: 'TZ-NEW-0001',
  traderName: 'New Seed Actor',
  country: 'TZ',
  region: 'Arusha',
  district: 'Arusha Urban',
  traderType: 'seed_company',
  sex: 'M',
  position: 'Manager',
  marketLocation: 'Arusha Market',
  contactPerson: 'Jane Mwakyusa',
  technicalSupport: 'Irrigation support',
  phone: '+255711111111',
  email: 'manager@example.com',
  gpsLatitude: -3.4,
  gpsLongitude: 36.7,
  gpsAltitude: 1300,
  gpsAccuracy: 4,
  consentStatus: 'UNKNOWN',
  crops: ['sorghum', 'common_bean'],
});

// `validEmailOfLength` lives in `./support/actor-input.fixture` (shared with
// `actor-dto.spec.ts` / `admin-actor-dto.spec.ts`).

describe('Admin actors CRUD e2e (HTTP + in-memory Prisma)', () => {
  let app: INestApplication;
  let prismaMock: ReturnType<typeof buildPrismaMock>;

  beforeAll(async () => {
    prismaMock = buildPrismaMock(INITIAL_ACTORS);

    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock as unknown as PrismaService)
      .overrideGuard(JwtAuthGuard)
      .useValue(new TestJwtAuthGuard())
      .overrideProvider(ActingAdminResolver)
      .useValue({ resolve: jest.fn().mockResolvedValue('admin@example.com') })
      .compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(createValidationPipe());
    await app.init();
  });

  beforeEach(() => {
    prismaMock.reset();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('POST /api/v1/admin/actors', () => {
    it('returns 401 without a token', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .send(validCreatePayload())
        .expect(401);
    });

    it('returns 403 with a Staff token', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(staff)
        .send(validCreatePayload())
        .expect(403);
    });

    it('returns 403 with a Public token', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(pub)
        .send(validCreatePayload())
        .expect(403);
    });

    it('creates an actor and returns 201 with the Admin projection', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send(validCreatePayload())
        .expect(201);

      // T-2 (intake-required-fields) FR-2 — the system assigns the id; the
      // payload's own `traderId: 'TZ-NEW-0001'` is never stored.
      expect(res.body.traderId).toMatch(/^TM-\d{4}-\d{4}$/);
      expect(res.body.traderId).not.toBe('TZ-NEW-0001');
      expect(res.body.traderName).toBe('New Seed Actor');
      expect(res.body.consentStatus).toBe('UNKNOWN');
      expect(res.body.crops).toEqual(['sorghum', 'common_bean']);
      expect(res.body.phone).toBe('+255 711111111');
      expect(res.body.email).toBe('manager@example.com');
      expect(res.body.id).toMatch(/^actor-mock-/);
    });

    it('creates a Kenyan actor (201) with the country on the projection', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send({
          ...validCreatePayload(),
          country: 'KE',
          region: 'Mombasa',
          phone: '+254712345678',
          email: 'kenya@example.com',
        })
        .expect(201);

      expect(res.body.country).toBe('KE');
      expect(res.body.region).toBe('Mombasa');
    });

    it('rejects a create without a country, with an unknown country, or with a region of another country', async () => {
      const { country: _omit, ...withoutCountry } = validCreatePayload();
      void _omit;
      const missing = await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send(withoutCountry)
        .expect(400);
      expect(missing.body.details.map((d: { field: string }) => d.field)).toContain('country');

      const unknown = await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send({ ...validCreatePayload(), country: 'XX' })
        .expect(400);
      expect(unknown.body.details.map((d: { field: string }) => d.field)).toContain('country');

      const mismatch = await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send({ ...validCreatePayload(), country: 'KE', region: 'Arusha', phone: '+254712345678' })
        .expect(400);
      expect(mismatch.body.details).toEqual([
        { field: 'region', message: "Region must be one of Kenya's regions." },
      ]);
    });

    it('returns 400 when changing only the country leaves the stored region outside it', async () => {
      const res = await request(app.getHttpServer())
        .patch('/api/v1/admin/actors/actor-granted-1')
        .set(admin)
        .send({ country: 'KE' })
        .expect(400);

      expect(res.body.details).toEqual([
        { field: 'region', message: "Region must be one of Kenya's regions." },
      ]);
    });

    it('returns 400 when consentStatus GRANTED is submitted without acknowledgement', async () => {
      const payload = {
        ...validCreatePayload(),
        consentStatus: 'GRANTED',
        acknowledged: false,
      };
      await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send(payload)
        .expect(400);
    });

    it('returns 400 with per-field details for DTO validation failures (W-1 envelope)', async () => {
      const payload = {
        ...validCreatePayload(),
        region: 'Not-A-Region',
        email: 'not-an-email',
      };
      const res = await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send(payload)
        .expect(400);

      expect(res.body.message).toBe('Validation failed');
      expect(Array.isArray(res.body.details)).toBe(true);
      const fields = (res.body.details as { field: string; message: string }[]).map(
        (d) => d.field,
      );
      expect(fields).toContain('region');
      expect(fields).toContain('email');
      for (const d of res.body.details as { field: string; message: string }[]) {
        expect(typeof d.field).toBe('string');
        expect(typeof d.message).toBe('string');
      }
    });

    // design.md §4.2 — a client-sent traderId matching an existing actor no
    // longer collides; it's ignored and a fresh id is assigned.
    it('ignores a client-sent traderId even when it matches an existing actor — the create still succeeds with a generated id (FR-2 scenario 3)', async () => {
      const payload = { ...validCreatePayload(), traderId: 'TZ-SEED-0001' };
      const res = await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send(payload)
        .expect(201);

      expect(res.body.traderId).toMatch(/^TM-\d{4}-\d{4}$/);
      expect(res.body.traderId).not.toBe('TZ-SEED-0001');
    });
  });

  describe('GET /api/v1/admin/actors/:id', () => {
    it('returns 401 without a token', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/admin/actors/actor-granted-1')
        .expect(401);
    });

    it('returns 403 with a Staff token', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/admin/actors/actor-granted-1')
        .set(staff)
        .expect(403);
    });

    it('returns 403 with a Public token', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/admin/actors/actor-granted-1')
        .set(pub)
        .expect(403);
    });

    it('returns 200 with the full Admin projection for an existing actor', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/admin/actors/actor-granted-1')
        .set(admin)
        .expect(200);

      expect(res.body.id).toBe('actor-granted-1');
      expect(res.body.traderId).toBe('TZ-SEED-0001');
      expect(res.body.phone).toBe('+255700000000');
      expect(res.body.email).toBe('director@example.com');
      expect(res.body.consentStatus).toBe('GRANTED');
      expect(res.body.crops).toEqual(['sorghum', 'common_bean']);
    });

    // enhancement/approximate-public-gps FR-5 Scenario 5.1: public reads return
    // the 0.1° cell centre (-3.35, 36.65); the Admin read keeps the stored
    // point. The seed is not a cell centre, so a projected value fails here.
    it('returns the exact stored GPS point to Admin, not the public cell centre (FR-5 5.1)', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/admin/actors/actor-granted-1')
        .set(admin)
        .expect(200);

      expect(res.body.gpsLatitude).toBe(-3.3869);
      expect(res.body.gpsLongitude).toBe(36.683);
    });

    it('returns 404 for an unknown id', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/admin/actors/does-not-exist')
        .set(admin)
        .expect(404);
    });
  });

  describe('PATCH /api/v1/admin/actors/:id', () => {
    // FR-5 5.2 incl. BUT — the stored capacity is 120 (fixtureActor); the request
    // sends 999. Reading the row back through the mock's own Prisma surface (not
    // the API, which no longer shows the field) is what makes this non-inert.
    it('ignores a stale capacity on update: 200, no capacity key, the STORED value is still 120 (5.2)', async () => {
      const before = await prismaMock.actor.findUnique({ where: { id: 'actor-granted-1' } });
      expect((before as Record<string, unknown>)[RETIRED_CAPACITY_KEY]).toBe(120);

      const res = await request(app.getHttpServer())
        .patch('/api/v1/admin/actors/actor-granted-1')
        .set(admin)
        .send({ district: 'Mbeya Rural', ...retiredCapacity(999) })
        .expect(200);

      expect(res.body.district).toBe('Mbeya Rural');
      expect(mentionsRetiredCapacity(res.body)).toBe(false);
      expect(mentionsRetiredCapacity(prismaMock.actor.update.mock.calls[0][0].data)).toBe(false);
      const after = await prismaMock.actor.findUnique({ where: { id: 'actor-granted-1' } });
      expect((after as Record<string, unknown>)[RETIRED_CAPACITY_KEY]).toBe(120);
    });

    it('returns 401 without a token', async () => {
      await request(app.getHttpServer())
        .patch('/api/v1/admin/actors/actor-granted-1')
        .send({ region: 'Dodoma' })
        .expect(401);
    });

    it('returns 403 with a Staff token', async () => {
      await request(app.getHttpServer())
        .patch('/api/v1/admin/actors/actor-granted-1')
        .set(staff)
        .send({ region: 'Dodoma' })
        .expect(403);
    });

    it('returns 403 with a Public token', async () => {
      await request(app.getHttpServer())
        .patch('/api/v1/admin/actors/actor-granted-1')
        .set(pub)
        .send({ region: 'Dodoma' })
        .expect(403);
    });

    it('returns 400 when transitioning to GRANTED without acknowledgement', async () => {
      await request(app.getHttpServer())
        .patch('/api/v1/admin/actors/actor-unknown-1')
        .set(admin)
        .send({ consentStatus: 'GRANTED' })
        .expect(400);
    });

    it('partially updates an actor and returns the Admin projection', async () => {
      const res = await request(app.getHttpServer())
        .patch('/api/v1/admin/actors/actor-granted-1')
        .set(admin)
        .send({ region: 'Dodoma', phone: '+255799999999' })
        .expect(200);

      expect(res.body.id).toBe('actor-granted-1');
      expect(res.body.region).toBe('Dodoma');
      expect(res.body.phone).toBe('+255 799999999');
      // Unchanged fields are preserved.
      expect(res.body.traderName).toBe('Meru Agro-Processing & Seeds');
      expect(res.body.email).toBe('director@example.com');
    });

    // D-26 (consent-request-email, design.md §5.7a) — over the real pipe + filter.
    it('D-26: accepts a matching expectedUpdatedAt, then 409s the same version once the row moved on, writing nothing', async () => {
      const loadedAt = '2026-01-01T00:00:00.000Z'; // fixtureActor().updatedAt

      await request(app.getHttpServer())
        .patch('/api/v1/admin/actors/actor-granted-1')
        .set(admin)
        .send({ region: 'Dodoma', expectedUpdatedAt: loadedAt })
        .expect(200);

      // The first save bumped updatedAt; a second form still holding `loadedAt` is stale.
      const stale = await request(app.getHttpServer())
        .patch('/api/v1/admin/actors/actor-granted-1')
        .set(admin)
        .send({ region: 'Mbeya', expectedUpdatedAt: loadedAt })
        .expect(409);

      expect(stale.body).toMatchObject({
        statusCode: 409,
        error: 'Conflict',
        details: [{ field: 'expectedUpdatedAt' }],
      });

      const current = await request(app.getHttpServer())
        .get('/api/v1/admin/actors/actor-granted-1')
        .set(admin)
        .expect(200);
      expect(current.body.region).toBe('Dodoma');
    });

    it('D-26: a malformed expectedUpdatedAt is a field-level 400', async () => {
      const res = await request(app.getHttpServer())
        .patch('/api/v1/admin/actors/actor-granted-1')
        .set(admin)
        .send({ region: 'Dodoma', expectedUpdatedAt: 'not-a-date' })
        .expect(400);
      expect((res.body.details as { field: string }[]).map((d) => d.field)).toContain(
        'expectedUpdatedAt',
      );
    });

    it('replaces crop assignments when crops is supplied', async () => {
      const res = await request(app.getHttpServer())
        .patch('/api/v1/admin/actors/actor-granted-1')
        .set(admin)
        .send({ crops: ['groundnut'] })
        .expect(200);

      expect(res.body.crops).toEqual(['groundnut']);
    });

    it('returns 404 for an unknown id', async () => {
      await request(app.getHttpServer())
        .patch('/api/v1/admin/actors/does-not-exist')
        .set(admin)
        .send({ region: 'Dodoma' })
        .expect(404);
    });

    // W-3 — the identity scalars are required on create via DTO decorators,
    // but PartialType's @IsOptional() waves an explicit null through them;
    // that null used to reach Prisma's NOT NULL column as an unhandled 500.
    it.each(['traderName', 'traderType', 'region'])(
      'rejects %s set to null with a field-level 400, not a 500',
      async (field) => {
        const res = await request(app.getHttpServer())
          .patch('/api/v1/admin/actors/actor-granted-1')
          .set(admin)
          .send({ [field]: null })
          .expect(400);

        const fields = (res.body.details as { field: string }[]).map((d) => d.field);
        expect(fields).toContain(field);
      },
    );
  });

  describe('DELETE /api/v1/admin/actors/:id', () => {
    it('returns 401 without a token', async () => {
      await request(app.getHttpServer())
        .delete('/api/v1/admin/actors/actor-granted-1')
        .expect(401);
    });

    it('returns 403 with a Staff token', async () => {
      await request(app.getHttpServer())
        .delete('/api/v1/admin/actors/actor-granted-1')
        .set(staff)
        .expect(403);
    });

    it('returns 403 with a Public token', async () => {
      await request(app.getHttpServer())
        .delete('/api/v1/admin/actors/actor-granted-1')
        .set(pub)
        .expect(403);
    });

    it('deletes an actor and returns the confirmation envelope', async () => {
      const res = await request(app.getHttpServer())
        .delete('/api/v1/admin/actors/actor-granted-1')
        .set(admin)
        .expect(200);

      expect(res.body).toEqual({ deleted: true, id: 'actor-granted-1' });

      await request(app.getHttpServer())
        .get('/api/v1/admin/actors/actor-granted-1')
        .set(admin)
        .expect(404);
    });

    it('returns 404 for an unknown id', async () => {
      await request(app.getHttpServer())
        .delete('/api/v1/admin/actors/does-not-exist')
        .set(admin)
        .expect(404);
    });
  });

  describe('GET /api/v1/admin/actors/:id/history', () => {
    it('returns 401 without a token', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/admin/actors/actor-granted-1/history')
        .expect(401);
    });

    it('returns 403 with a Staff token', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/admin/actors/actor-granted-1/history')
        .set(staff)
        .expect(403);
    });

    it('returns 403 with a Public token', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/admin/actors/actor-granted-1/history')
        .set(pub)
        .expect(403);
    });

    it('returns a paginated audit history for an actor', async () => {
      await request(app.getHttpServer())
        .patch('/api/v1/admin/actors/actor-granted-1')
        .set(admin)
        .send({ region: 'Dodoma' })
        .expect(200);

      const res = await request(app.getHttpServer())
        .get('/api/v1/admin/actors/actor-granted-1/history')
        .set(admin)
        .expect(200);

      expect(res.body.page).toBe(1);
      expect(res.body.pageSize).toBe(20);
      expect(res.body.total).toBe(1);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].action).toBe('UPDATE');
      expect(res.body.data[0].actorId).toBe('actor-granted-1');
      expect(res.body.data[0].actingSub).toBe('admin-sub');
      expect(res.body.data[0].actingEmail).toBe('admin@example.com');
      expect(res.body.data[0].changes.kind).toBe('diff');
      expect(res.body.data[0].changes.fields.region).toEqual({
        from: 'Arusha',
        to: 'Dodoma',
      });
    });

    it('respects page and pageSize query parameters', async () => {
      await request(app.getHttpServer())
        .patch('/api/v1/admin/actors/actor-granted-1')
        .set(admin)
        .send({ region: 'Dodoma' })
        .expect(200);
      await request(app.getHttpServer())
        .patch('/api/v1/admin/actors/actor-granted-1')
        .set(admin)
        .send({ region: 'Mbeya' })
        .expect(200);

      const res = await request(app.getHttpServer())
        .get('/api/v1/admin/actors/actor-granted-1/history?page=1&pageSize=1')
        .set(admin)
        .expect(200);

      expect(res.body.total).toBe(2);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].changes.fields.region.to).toBe('Mbeya');
    });
  });

  describe('Full lifecycle with history-after-delete', () => {
    it('create → detail → update → history → delete → history still returns entries', async () => {
      const createRes = await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send(validCreatePayload())
        .expect(201);

      const id = createRes.body.id as string;
      // T-2 (intake-required-fields) FR-2 — the system-assigned id, never
      // the payload's own `traderId: 'TZ-NEW-0001'`.
      const generatedTraderId = createRes.body.traderId as string;
      expect(generatedTraderId).toMatch(/^TM-\d{4}-\d{4}$/);

      const detailRes = await request(app.getHttpServer())
        .get(`/api/v1/admin/actors/${id}`)
        .set(admin)
        .expect(200);
      expect(detailRes.body.traderName).toBe('New Seed Actor');

      await request(app.getHttpServer())
        .patch(`/api/v1/admin/actors/${id}`)
        .set(admin)
        .send({ region: 'Dodoma', crops: ['groundnut'] })
        .expect(200);

      const historyRes1 = await request(app.getHttpServer())
        .get(`/api/v1/admin/actors/${id}/history`)
        .set(admin)
        .expect(200);
      expect(historyRes1.body.total).toBe(2);
      const updateEntry1 = historyRes1.body.data.find(
        (e: { action: string }) => e.action === 'UPDATE',
      );
      expect(updateEntry1).toBeDefined();
      expect(updateEntry1.changes.fields.region).toEqual({
        from: 'Arusha',
        to: 'Dodoma',
      });
      expect(updateEntry1.changes.fields.crops).toEqual({
        from: ['sorghum', 'common_bean'],
        to: ['groundnut'],
      });

      await request(app.getHttpServer())
        .delete(`/api/v1/admin/actors/${id}`)
        .set(admin)
        .expect(200);

      await request(app.getHttpServer())
        .get(`/api/v1/admin/actors/${id}`)
        .set(admin)
        .expect(404);

      const historyRes2 = await request(app.getHttpServer())
        .get(`/api/v1/admin/actors/${id}/history`)
        .set(admin)
        .expect(200);
      expect(historyRes2.body.total).toBe(3);
      expect(historyRes2.body.data.map((e: { action: string }) => e.action)).toEqual([
        'DELETE',
        'UPDATE',
        'CREATE',
      ]);
      expect(historyRes2.body.data[0].actorId).toBe(id);
      expect(historyRes2.body.data[0].traderId).toBe(generatedTraderId);
      expect(historyRes2.body.data[0].traderName).toBe('New Seed Actor');
      expect(historyRes2.body.data[0].changes.kind).toBe('snapshot');
    });
  });

  /**
   * T-3 — Registration source & consent provenance wired into admin create
   * and update (FR-1, FR-2, FR-3, NFR-6). `isConsentProvenanceSatisfied`
   * itself (the full §4.1 truth table) is unit-tested in
   * `consent-provenance.policy.spec.ts` (T-2); these are the per-path,
   * over-HTTP integration tests design.md §12 calls for.
   */
  describe('Registration source & consent provenance (FR-1, FR-2, FR-3, NFR-6)', () => {
    it('round-trips all four fields on create — write then read back (R-1)', async () => {
      const payload = {
        ...validCreatePayload(),
        consentStatus: 'GRANTED',
        acknowledged: true,
        registrationSource: 'SELF_REGISTERED',
        consentMethod: 'SIGNED_FORM',
        consentObtainedAt: '2026-01-01T00:00:00.000Z',
        consentReference: 'DOC-CREATE-1',
      };

      const createRes = await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send(payload)
        .expect(201);

      expect(createRes.body.registrationSource).toBe('SELF_REGISTERED');
      expect(createRes.body.consentMethod).toBe('SIGNED_FORM');
      expect(createRes.body.consentObtainedAt).toBe('2026-01-01T00:00:00.000Z');
      expect(createRes.body.consentReference).toBe('DOC-CREATE-1');

      // The read-back, not the 201, is what proves SCALAR_FIELDS was updated (R-1).
      const getRes = await request(app.getHttpServer())
        .get(`/api/v1/admin/actors/${createRes.body.id}`)
        .set(admin)
        .expect(200);

      expect(getRes.body.registrationSource).toBe('SELF_REGISTERED');
      expect(getRes.body.consentMethod).toBe('SIGNED_FORM');
      expect(getRes.body.consentObtainedAt).toBe('2026-01-01T00:00:00.000Z');
      expect(getRes.body.consentReference).toBe('DOC-CREATE-1');
    });

    it('round-trips all four fields on update — write then read back (R-1)', async () => {
      const patchRes = await request(app.getHttpServer())
        .patch('/api/v1/admin/actors/actor-unknown-1')
        .set(admin)
        .send({
          consentStatus: 'GRANTED',
          acknowledged: true,
          registrationSource: 'SELF_REGISTERED',
          consentMethod: 'EMAIL',
          consentObtainedAt: '2026-02-01T00:00:00.000Z',
          consentReference: 'EMAIL-THREAD-99',
        })
        .expect(200);

      expect(patchRes.body.registrationSource).toBe('SELF_REGISTERED');
      expect(patchRes.body.consentMethod).toBe('EMAIL');
      expect(patchRes.body.consentObtainedAt).toBe('2026-02-01T00:00:00.000Z');
      expect(patchRes.body.consentReference).toBe('EMAIL-THREAD-99');

      const getRes = await request(app.getHttpServer())
        .get('/api/v1/admin/actors/actor-unknown-1')
        .set(admin)
        .expect(200);

      expect(getRes.body.registrationSource).toBe('SELF_REGISTERED');
      expect(getRes.body.consentMethod).toBe('EMAIL');
      expect(getRes.body.consentObtainedAt).toBe('2026-02-01T00:00:00.000Z');
      expect(getRes.body.consentReference).toBe('EMAIL-THREAD-99');
    });

    it('defaults registrationSource=TEAM_MANAGED, consentMethod=NOT_RECORDED, consentObtainedAt/consentReference=null when never set (FR-1, FR-2)', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/admin/actors/actor-unknown-1')
        .set(admin)
        .expect(200);

      expect(res.body.registrationSource).toBe('TEAM_MANAGED');
      expect(res.body.consentMethod).toBe('NOT_RECORDED');
      expect(res.body.consentObtainedAt).toBeNull();
      expect(res.body.consentReference).toBeNull();
    });

    it('rejects create with GRANTED but no provenance — field-level 400 (FR-3)', async () => {
      const payload = {
        ...validCreatePayload(),
        consentStatus: 'GRANTED',
        acknowledged: true,
      };

      const res = await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send(payload)
        .expect(400);

      const fields = (res.body.details as { field: string }[]).map((d) => d.field);
      expect(fields).toEqual(
        expect.arrayContaining(['consentMethod', 'consentObtainedAt']),
      );
    });

    it('rejects an update transitioning into GRANTED without provenance — field-level 400 (FR-3)', async () => {
      const res = await request(app.getHttpServer())
        .patch('/api/v1/admin/actors/actor-unknown-1')
        .set(admin)
        .send({ consentStatus: 'GRANTED', acknowledged: true })
        .expect(400);

      const fields = (res.body.details as { field: string }[]).map((d) => d.field);
      expect(fields).toEqual(
        expect.arrayContaining(['consentMethod', 'consentObtainedAt']),
      );

      // acknowledged alone must not have moved the status (DD-2 — independent gates).
      const getRes = await request(app.getHttpServer())
        .get('/api/v1/admin/actors/actor-unknown-1')
        .set(admin)
        .expect(200);
      expect(getRes.body.consentStatus).toBe('UNKNOWN');
    });

    it(
      'allows editing district on a legacy GRANTED + NOT_RECORDED actor when the ' +
        'request body is the FULL object ActorForm.buildDto() actually sends (R-9, DD-3 — ' +
        'the highest-value test in this spec)',
      async () => {
        // Mirrors frontend/components/admin/ActorForm.tsx buildDto() (~L186-207)
        // exactly: a full-object PATCH that always resends consentStatus,
        // built from actor-granted-1's OWN current values with only
        // `district` changed — NOT a sparse `{ district: ... }` body, which
        // would pass vacuously and prove nothing about R-9.
        const fullBodyLikeActorForm = {
          traderId: 'TZ-SEED-0001',
          traderName: 'Meru Agro-Processing & Seeds',
          country: 'TZ',
          region: 'Arusha',
          traderType: 'seed_company',
          consentStatus: 'GRANTED',
          district: 'Mbeya Rural', // <- the only field the Admin actually changed
          sex: 'M',
          position: 'Director',
          marketLocation: 'Arusha Central Market',
          technicalSupport: 'Needs cold storage',
          phone: '+255700000000',
          email: 'director@example.com',
          gpsLatitude: -3.3869,
          gpsLongitude: 36.683,
          gpsAltitude: 1400,
          gpsAccuracy: 5,
          crops: ['sorghum', 'common_bean'],
        };

        const res = await request(app.getHttpServer())
          .patch('/api/v1/admin/actors/actor-granted-1')
          .set(admin)
          .send(fullBodyLikeActorForm)
          .expect(200);

        expect(res.body.district).toBe('Mbeya Rural');
        expect(res.body.consentStatus).toBe('GRANTED');
        // Unchanged BECAUSE no value changed, not because it was skipped.
        expect(res.body.consentMethod).toBe('NOT_RECORDED');
        expect(res.body.consentObtainedAt).toBeNull();
      },
    );

    it('rejects stripping consent evidence from a GRANTED actor while it remains GRANTED (FR-3)', async () => {
      const createRes = await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send({
          ...validCreatePayload(),
          traderId: 'TZ-EVIDENCED-1',
          consentStatus: 'GRANTED',
          acknowledged: true,
          consentMethod: 'SIGNED_FORM',
          consentObtainedAt: '2026-01-01T00:00:00.000Z',
          consentReference: 'DOC-EVIDENCED-1',
        })
        .expect(201);

      const id = createRes.body.id as string;

      await request(app.getHttpServer())
        .patch(`/api/v1/admin/actors/${id}`)
        .set(admin)
        .send({ consentMethod: 'NOT_RECORDED' })
        .expect(400);

      const getRes = await request(app.getHttpServer())
        .get(`/api/v1/admin/actors/${id}`)
        .set(admin)
        .expect(200);
      // Stored evidence is unchanged after the rejected write.
      expect(getRes.body.consentMethod).toBe('SIGNED_FORM');
    });

    it('allows un-publish-then-strip: moving consentStatus off GRANTED while clearing provenance (FR-3)', async () => {
      const createRes = await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send({
          ...validCreatePayload(),
          traderId: 'TZ-EVIDENCED-2',
          consentStatus: 'GRANTED',
          acknowledged: true,
          consentMethod: 'SIGNED_FORM',
          consentObtainedAt: '2026-01-01T00:00:00.000Z',
          consentReference: 'DOC-EVIDENCED-2',
        })
        .expect(201);

      const id = createRes.body.id as string;

      const patchRes = await request(app.getHttpServer())
        .patch(`/api/v1/admin/actors/${id}`)
        .set(admin)
        .send({
          consentStatus: 'DENIED',
          consentMethod: 'NOT_RECORDED',
          consentObtainedAt: null,
          consentReference: null,
        })
        .expect(200);

      expect(patchRes.body.consentStatus).toBe('DENIED');
      expect(patchRes.body.consentMethod).toBe('NOT_RECORDED');
      expect(patchRes.body.consentObtainedAt).toBeNull();
    });

    it('produces an ActorAuditLog diff row for an update touching only provenance fields (NFR-6)', async () => {
      await request(app.getHttpServer())
        .patch('/api/v1/admin/actors/actor-granted-1')
        .set(admin)
        .send({
          consentMethod: 'SIGNED_FORM',
          consentObtainedAt: '2026-01-01T00:00:00.000Z',
          consentReference: 'DOC-AUDIT-1',
        })
        .expect(200);

      const historyRes = await request(app.getHttpServer())
        .get('/api/v1/admin/actors/actor-granted-1/history')
        .set(admin)
        .expect(200);

      const updateEntry = historyRes.body.data.find(
        (e: { action: string }) => e.action === 'UPDATE',
      );
      expect(updateEntry).toBeDefined();
      expect(updateEntry.changes.fields.consentMethod).toEqual({
        from: 'NOT_RECORDED',
        to: 'SIGNED_FORM',
      });
      expect(updateEntry.changes.fields.consentObtainedAt).toEqual({
        from: null,
        to: '2026-01-01T00:00:00.000Z',
      });
      expect(updateEntry.changes.fields.consentReference).toEqual({
        from: null,
        to: 'DOC-AUDIT-1',
      });
    });

    it('rejects a registrationSource value outside the enum — 400 (FR-1)', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send({ ...validCreatePayload(), registrationSource: 'NOT_A_SOURCE' })
        .expect(400);
    });

    it('rejects a consentMethod value outside the enum — 400 (FR-2)', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send({ ...validCreatePayload(), consentMethod: 'CARRIER_PIGEON' })
        .expect(400);
    });

    it('rejects a consentObtainedAt in the future — 400 (FR-2)', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send({ ...validCreatePayload(), consentObtainedAt: '2099-01-01T00:00:00.000Z' })
        .expect(400);
    });

    it('rejects a consentReference longer than 255 characters — 400 (NFR-3)', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send({ ...validCreatePayload(), consentReference: 'x'.repeat(256) })
        .expect(400);
    });

    /**
     * validation-report.md R-2/E-1 — `@IsDateString()` alone accepts a bare
     * `YYYY-MM-DD` date-only string, which reaches Prisma untransformed and
     * raises an unhandled 500 (`PrismaClientValidationError` is not a
     * `PrismaClientKnownRequestError`, so `mapPrismaError` rethrows it). Both
     * frontend callers already build a full instant before sending
     * (`ActorForm.tsx`'s `dateOnlyToInstant`), so this is unreachable through
     * the UI — but reachable by any direct Admin API call. These two tests
     * assert the DTO rejects it with a clean, field-level 400 BEFORE the
     * request ever reaches Prisma, on both write paths.
     */
    it('rejects a date-only consentObtainedAt on create — field-level 400, not a 500 (R-2/E-1)', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send({ ...validCreatePayload(), consentObtainedAt: '2026-01-15' })
        .expect(400);

      expect(res.body.message).toBe('Validation failed');
      expect(Array.isArray(res.body.details)).toBe(true);
      const detail = (res.body.details as { field: string; message: string }[]).find(
        (d) => d.field === 'consentObtainedAt',
      );
      expect(detail).toBeDefined();
      // Names the actual problem (a full instant is required) rather than a
      // generic "must be a valid date" (R-10 — one message per fault).
      expect(detail!.message).toMatch(/full RFC-3339 instant/i);
      expect(detail!.message).toMatch(/date-only/i);
    });

    it('rejects a date-only consentObtainedAt on update — field-level 400, not a 500 (R-2/E-1)', async () => {
      const res = await request(app.getHttpServer())
        .patch('/api/v1/admin/actors/actor-unknown-1')
        .set(admin)
        .send({ consentObtainedAt: '2026-01-15' })
        .expect(400);

      expect(res.body.message).toBe('Validation failed');
      const detail = (res.body.details as { field: string; message: string }[]).find(
        (d) => d.field === 'consentObtainedAt',
      );
      expect(detail).toBeDefined();
      expect(detail!.message).toMatch(/full RFC-3339 instant/i);
      expect(detail!.message).toMatch(/date-only/i);
    });

    /**
     * validation-report.md R-2/E-2 — `consentReference: ''` used to read as
     * *changed* against a stored `null` in `isConsentProvenanceSatisfied`'s
     * comparison, wrongly firing the FR-3 guard and rejecting an edit that
     * changed nothing relevant. `actor-granted-1` is exactly the legacy shape
     * FR-9 describes: GRANTED + NOT_RECORDED + null date + null reference,
     * live on 436/436 actors today — this is the reachable, user-facing half
     * of R-2, unlike E-1 above.
     *
     * Delta-round item 2 — the original fix (`value === '' ? null : value`)
     * did not trim, so `'   '` (whitespace-only) would still read as
     * *changed* against stored `null` and re-fire the same guard, one space
     * away from the bug just closed. Covering both `''` and `'   '` proves
     * the fix actually trims first, matching the doc comment's claimed
     * `trim() || null` parity with `ActorForm.tsx`.
     */
    it.each([
      ['an empty string', ''],
      ['a whitespace-only string', '   '],
    ])(
      'allows %s consentReference on a legacy GRANTED + NOT_RECORDED actor ' +
        'without re-triggering the FR-3 guard (R-2/E-2)',
      async (_label, submitted) => {
        const res = await request(app.getHttpServer())
          .patch('/api/v1/admin/actors/actor-granted-1')
          .set(admin)
          .send({ consentReference: submitted })
          .expect(200);

        expect(res.body.consentStatus).toBe('GRANTED');
        expect(res.body.consentMethod).toBe('NOT_RECORDED');
        expect(res.body.consentObtainedAt).toBeNull();
        // Both '' and '   ' are trimmed and normalized to null, not stored
        // as a literal empty/whitespace string.
        expect(res.body.consentReference).toBeNull();
      },
    );
  });

  // `actors/public-profile-disclosure` T-2 — mirrors the "Registration source
  // & consent provenance" block above exactly (R-1 precedent): a populated
  // round-trip is the only thing that proves SCALAR_FIELDS carries a new
  // field into the write, not just that the DTO validates it or the 201/200
  // echoes it back. Disqualifier: submitting a contactPerson and reading
  // back null.
  describe('Additional actor types', () => {
    it('round-trips on create, replaces on update, leaves untouched when omitted', async () => {
      const createRes = await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send({ ...validCreatePayload(), additionalTraderTypes: ['offtaker', 'ngo'] })
        .expect(201);
      expect(createRes.body.additionalTraderTypes).toEqual(['ngo', 'offtaker']);
      const id = createRes.body.id;

      const untouched = await request(app.getHttpServer())
        .patch(`/api/v1/admin/actors/${id}`)
        .set(admin)
        .send({ district: 'Meru' })
        .expect(200);
      expect(untouched.body.additionalTraderTypes).toEqual(['ngo', 'offtaker']);

      const replaced = await request(app.getHttpServer())
        .patch(`/api/v1/admin/actors/${id}`)
        .set(admin)
        .send({ additionalTraderTypes: ['cooperative'] })
        .expect(200);
      expect(replaced.body.additionalTraderTypes).toEqual(['cooperative']);

      const cleared = await request(app.getHttpServer())
        .patch(`/api/v1/admin/actors/${id}`)
        .set(admin)
        .send({ additionalTraderTypes: [] })
        .expect(200);
      expect(cleared.body.additionalTraderTypes).toEqual([]);

      await request(app.getHttpServer())
        .patch(`/api/v1/admin/actors/${id}`)
        .set(admin)
        .send({ additionalTraderTypes: null })
        .expect(400);
    });

    it.each([
      ['contains the main type', ['seed_company']],
      ['contains an unknown value', ['banana']],
      ['has duplicates', ['ngo', 'ngo']],
    ])('400s on additionalTraderTypes when it %s', async (_label, value) => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send({ ...validCreatePayload(), additionalTraderTypes: value })
        .expect(400);
      const fields = (res.body.details ?? []).map((d: { field: string }) => d.field);
      expect(fields).toContain('additionalTraderTypes');
    });

    it('400s on update when the new main type is already an additional type', async () => {
      const id = (
        await request(app.getHttpServer())
          .post('/api/v1/admin/actors')
          .set(admin)
          .send({ ...validCreatePayload(), additionalTraderTypes: ['ngo'] })
          .expect(201)
      ).body.id;

      const res = await request(app.getHttpServer())
        .patch(`/api/v1/admin/actors/${id}`)
        .set(admin)
        .send({ traderType: 'ngo' })
        .expect(400);
      const fields = (res.body.details ?? []).map((d: { field: string }) => d.field);
      expect(fields).toContain('additionalTraderTypes');
    });

    // `pabra-display-changes` FR-3 Scenario 3.5 — hiding additional types from
    // the PUBLIC must leave the admin surface exactly as it was. The actor is a
    // `seed_company` that also holds `ngo`: the admin list filtered by `ngo`
    // still returns it (main OR additional), and the admin read still carries
    // `additionalTraderTypes`. Only the public filter and projections moved.
    it('R4 admin regression: the admin list filtered by an additional type still returns the actor, and the admin read still has additionalTraderTypes (3.5)', async () => {
      const created = await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send({ ...validCreatePayload(), additionalTraderTypes: ['ngo'] })
        .expect(201);
      const id = created.body.id;
      expect(created.body.traderType).toBe('seed_company');

      const byAdditional = await request(app.getHttpServer())
        .get('/api/v1/admin/actors?traderType=ngo')
        .set(admin)
        .expect(200);
      expect(byAdditional.body.data.map((a: { id: string }) => a.id)).toContain(id);

      const byMain = await request(app.getHttpServer())
        .get('/api/v1/admin/actors?traderType=seed_company')
        .set(admin)
        .expect(200);
      expect(byMain.body.data.map((a: { id: string }) => a.id)).toContain(id);

      const read = await request(app.getHttpServer())
        .get(`/api/v1/admin/actors/${id}`)
        .set(admin)
        .expect(200);
      expect(read.body.additionalTraderTypes).toEqual(['ngo']);
    });
  });

  describe('Contact person and other crops (FR-4)', () => {
    it('round-trips both fields on create — write then read back', async () => {
      const payload = {
        ...validCreatePayload(),
        contactPerson: 'Neema Shirima',
        otherCrops: 'Sesame trial plot',
      };

      const createRes = await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send(payload)
        .expect(201);

      expect(createRes.body.contactPerson).toBe('Neema Shirima');
      expect(createRes.body.otherCrops).toBe('Sesame trial plot');

      const getRes = await request(app.getHttpServer())
        .get(`/api/v1/admin/actors/${createRes.body.id}`)
        .set(admin)
        .expect(200);

      expect(getRes.body.contactPerson).toBe('Neema Shirima');
      expect(getRes.body.otherCrops).toBe('Sesame trial plot');
    });

    it('round-trips both fields on update — write then read back', async () => {
      const patchRes = await request(app.getHttpServer())
        .patch('/api/v1/admin/actors/actor-unknown-1')
        .set(admin)
        .send({
          contactPerson: 'Amina Hassan',
          otherCrops: 'Cassava',
        })
        .expect(200);

      expect(patchRes.body.contactPerson).toBe('Amina Hassan');
      expect(patchRes.body.otherCrops).toBe('Cassava');

      const getRes = await request(app.getHttpServer())
        .get('/api/v1/admin/actors/actor-unknown-1')
        .set(admin)
        .expect(200);

      expect(getRes.body.contactPerson).toBe('Amina Hassan');
      expect(getRes.body.otherCrops).toBe('Cassava');
    });

    // T-1 (intake-required-fields) — `contactPerson` is now part of the
    // required set and the shared `fixtureActor()` default supplies it, so
    // this null-default proof moves to `otherCrops` alone (still genuinely
    // optional and genuinely unset on every fixture). `contactPerson`'s
    // "stored null" case is covered by `actor-incomplete-2` below instead
    // (review issue 2, attempt 2 rework).
    it('defaults otherCrops to null when never set', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/admin/actors/actor-granted-1')
        .set(admin)
        .expect(200);

      expect(res.body.otherCrops).toBeNull();
    });

    // Rework (attempt 2, review issue 2) — restores the "stored null
    // contactPerson round-trips as null" proof the "defaults both fields to
    // null" test used to carry, on the actor dedicated to this (see
    // actor-incomplete-2 above), since actor-granted-1 no longer stores null
    // there.
    it('returns a stored null contactPerson as null (actor-incomplete-2)', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/admin/actors/actor-incomplete-2')
        .set(admin)
        .expect(200);

      expect(res.body.traderName).toBe('Incomplete Legacy Actor (no contact person)');
      expect(res.body.contactPerson).toBeNull();
    });

    it('rejects a contactPerson over 120 characters — field-level 400', async () => {
      const payload = { ...validCreatePayload(), contactPerson: 'x'.repeat(121) };
      const res = await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send(payload)
        .expect(400);

      const fields = (res.body.details as { field: string }[]).map((d) => d.field);
      expect(fields).toContain('contactPerson');
    });

    it('rejects an otherCrops over 300 characters — field-level 400', async () => {
      const payload = { ...validCreatePayload(), otherCrops: 'x'.repeat(301) };
      const res = await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send(payload)
        .expect(400);

      const fields = (res.body.details as { field: string }[]).map((d) => d.field);
      expect(fields).toContain('otherCrops');
    });
  });

  /**
   * pabra-display-changes T-2 (FR-1) — the admin path of the website. Over real
   * HTTP through the real global pipe. The mock persists exactly what
   * `ActorsAdminService.buildScalarData` hands it, so a `website` missing from
   * `SCALAR_FIELDS` (P-16) shows up here as a create that returns 201 and a
   * detail read that returns `website: null`.
   */
  describe('Website (pabra-display-changes FR-1)', () => {
    const createCalls = () => prismaMock.actor.create.mock.calls.length;
    const updateCalls = () => prismaMock.actor.update.mock.calls.length;

    it('persists the stored form on create, shows it on the admin detail and in the audit snapshot (Scenario 1.1)', async () => {
      const createRes = await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send({ ...validCreatePayload(), website: 'https://seeds.example.org' })
        .expect(201);

      expect(createRes.body.website).toBe('https://seeds.example.org/');

      const getRes = await request(app.getHttpServer())
        .get(`/api/v1/admin/actors/${createRes.body.id}`)
        .set(admin)
        .expect(200);
      expect(getRes.body.website).toBe('https://seeds.example.org/');

      const history = await request(app.getHttpServer())
        .get(`/api/v1/admin/actors/${createRes.body.id}/history`)
        .set(admin)
        .expect(200);
      expect(history.body.data[0].action).toBe('CREATE');
      expect(history.body.data[0].changes.values.website).toBe('https://seeds.example.org/');
    });

    it.each<[string, string]>([
      ['www.seeds.example.org', 'https://www.seeds.example.org/'],
      ['HTTPS://Seeds.Example.org', 'https://seeds.example.org/'],
    ])('stores %j as %j (Scenario 1.2)', async (typed, stored) => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send({ ...validCreatePayload(), website: typed })
        .expect(201);

      expect(res.body.website).toBe(stored);
    });

    it.each<[string, unknown]>([
      ['omitted', undefined],
      ['an empty string', ''],
      ['whitespace only', '   '],
      ['null', null],
    ])('stores no website when the value is %s', async (_label, value) => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send({ ...validCreatePayload(), website: value })
        .expect(201);

      expect(res.body.website).toBeNull();
    });

    it.each<string>([
      'javascript:alert(1)@evil.com',
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'ftp://x.org',
      'mailto:a@b.org',
      '//evil.com',
      'https://google.com@evil.com',
      'http://127.0.0.1',
      'not a url',
      `https://x.org/${'a'.repeat(300)}`,
    ])('rejects %j with a field-level 400 on website and stores nothing (Scenarios 1.3, 1.4)', async (value) => {
      const before = createCalls();

      const res = await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send({ ...validCreatePayload(), website: value })
        .expect(400);

      expect(res.body.details).toHaveLength(1);
      expect(res.body.details[0].field).toBe('website');
      expect(typeof res.body.details[0].message).toBe('string');
      expect(createCalls()).toBe(before);
    });

    it('sets, normalizes and audits a website on update; a later unrelated edit leaves it; an empty value clears it', async () => {
      const setRes = await request(app.getHttpServer())
        .patch('/api/v1/admin/actors/actor-granted-1')
        .set(admin)
        .send({ website: 'Www.Seeds.Example.org' })
        .expect(200);
      expect(setRes.body.website).toBe('https://www.seeds.example.org/');

      const history = await request(app.getHttpServer())
        .get('/api/v1/admin/actors/actor-granted-1/history')
        .set(admin)
        .expect(200);
      expect(history.body.data[0].changes.kind).toBe('diff');
      expect(history.body.data[0].changes.fields.website).toEqual({
        from: null,
        to: 'https://www.seeds.example.org/',
      });

      // A partial update that does not mention the website must not clear it.
      const unrelated = await request(app.getHttpServer())
        .patch('/api/v1/admin/actors/actor-granted-1')
        .set(admin)
        .send({ region: 'Dodoma' })
        .expect(200);
      expect(unrelated.body.website).toBe('https://www.seeds.example.org/');

      const cleared = await request(app.getHttpServer())
        .patch('/api/v1/admin/actors/actor-granted-1')
        .set(admin)
        .send({ website: '' })
        .expect(200);
      expect(cleared.body.website).toBeNull();
    });

    it('rejects an unsafe website on update with a field-level 400 and leaves the stored value', async () => {
      await request(app.getHttpServer())
        .patch('/api/v1/admin/actors/actor-granted-1')
        .set(admin)
        .send({ website: 'https://seeds.example.org' })
        .expect(200);
      const before = updateCalls();

      const res = await request(app.getHttpServer())
        .patch('/api/v1/admin/actors/actor-granted-1')
        .set(admin)
        .send({ website: 'javascript:alert(1)@evil.com' })
        .expect(400);

      expect(res.body.details).toHaveLength(1);
      expect(res.body.details[0].field).toBe('website');
      expect(updateCalls()).toBe(before);

      const getRes = await request(app.getHttpServer())
        .get('/api/v1/admin/actors/actor-granted-1')
        .set(admin)
        .expect(200);
      expect(getRes.body.website).toBe('https://seeds.example.org/');
    });
  });

  /**
   * T-1 (intake-required-fields) — the API-side proof of FR-1's "same
   * required set on every intake path", over real HTTP through the real
   * global pipe (not a direct service call). The DTO's own black-box specs
   * (`actor-dto.spec.ts`, `admin-actor-dto.spec.ts`) and the NFR-1 metadata
   * test are the primary gate (DD-1); these are the "a direct POST … cannot
   * bypass the rule" scenarios requirements.md calls for explicitly.
   */
  describe('FR-1 — the required set, enforced by the API directly', () => {
    it('rejects create missing phone — 400 naming phone', async () => {
      const payload = { ...validCreatePayload() } as Record<string, unknown>;
      delete payload.phone;

      const res = await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send(payload)
        .expect(400);

      const fields = (res.body.details as { field: string }[]).map((d) => d.field);
      expect(fields).toContain('phone');
    });

    it('rejects create with no crop, only otherCrops — 400 naming crops', async () => {
      const payload = { ...validCreatePayload(), otherCrops: 'millet' } as Record<
        string,
        unknown
      >;
      delete payload.crops;

      const res = await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send(payload)
        .expect(400);

      const fields = (res.body.details as { field: string }[]).map((d) => d.field);
      expect(fields).toContain('crops');
    });

    // FR-5 5.1 — no capacity in the payload: still a 201 (it is not a required field any more).
    it('creates an actor without any capacity and returns no capacity key (5.1, 5.4)', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send(validCreatePayload())
        .expect(201);

      expect(mentionsRetiredCapacity(res.body)).toBe(false);
      expect(mentionsRetiredCapacity(prismaMock.actor.create.mock.calls[0][0].data)).toBe(false);
    });

    // FR-5 5.2 — a stale client still sends capacity on create: accepted, never stored.
    it('ignores a stale capacity sent on create: 201, nothing stored, none returned (5.2)', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send({ ...validCreatePayload(), ...retiredCapacity(999) })
        .expect(201);

      expect(mentionsRetiredCapacity(res.body)).toBe(false);
      expect(mentionsRetiredCapacity(prismaMock.actor.create.mock.calls[0][0].data)).toBe(false);
    });

    it.each([
      { field: 'traderName', maxLength: 200 },
      { field: 'phone', maxLength: 40 },
    ])('rejects $field over its $maxLength-char bound — 400', async ({ field, maxLength }) => {
      const payload = { ...validCreatePayload(), [field]: 'x'.repeat(maxLength + 1) };

      const res = await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send(payload)
        .expect(400);

      const fields = (res.body.details as { field: string }[]).map((d) => d.field);
      expect(fields).toContain(field);
    });

    it('rejects email over its 191-char bound — 400', async () => {
      // A 193-char email built by padding the LOCAL part (`'x'.repeat(181) +
      // '@example.com'`) would fail `@IsEmail()`'s format check on its own
      // (local part > 64 chars), independent of the `@MaxLength` bound this
      // test targets — an inert fixture that can't tell the two apart.
      // `validEmailOfLength` pads the domain instead, staying a valid email
      // shape at any length.
      const payload = {
        ...validCreatePayload(),
        email: validEmailOfLength(192),
      };

      const res = await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send(payload)
        .expect(400);

      const fields = (res.body.details as { field: string }[]).map((d) => d.field);
      expect(fields).toContain('email');
    });

    it('accepts an email exactly at the 191-char bound', async () => {
      const payload = { ...validCreatePayload(), email: validEmailOfLength(191) };

      const res = await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send(payload)
        .expect(201);

      expect(res.body.email).toBe(validEmailOfLength(191));
    });

    it('rejects an explicit empty crops array on update — 400 naming crops (design.md §4.4)', async () => {
      const res = await request(app.getHttpServer())
        .patch('/api/v1/admin/actors/actor-granted-1')
        .set(admin)
        .send({ crops: [] })
        .expect(400);

      const fields = (res.body.details as { field: string }[]).map((d) => d.field);
      expect(fields).toContain('crops');
    });

    // Advisory (tasks.md T-1 rework) — `crops: null` reaches the service
    // through `AdminActorUpdateDto`'s `@IsOptional` (which skips validation
    // on `null`, not just `undefined`), the same way `crops: []` does. It
    // must be treated identically: a clean 400 naming `crops`, never a 500
    // from `patch.crops.length` throwing on `null`.
    it('rejects crops: null on update — 400 naming crops, not a 500', async () => {
      const res = await request(app.getHttpServer())
        .patch('/api/v1/admin/actors/actor-granted-1')
        .set(admin)
        .send({ crops: null })
        .expect(400);

      const fields = (res.body.details as { field: string }[]).map((d) => d.field);
      expect(fields).toContain('crops');
    });
  });

  /**
   * FR-1 scenario 3 — an actor stored incomplete (legacy data, D-3: no
   * back-fill) is still readable and unaltered by merely existing; a WRITE
   * on it is rejected until the missing field is supplied.
   */
  describe('FR-1 — an incomplete legacy actor (actor-incomplete-1, no email)', () => {
    it('is returned normally by the detail read, unaltered and unflagged', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/admin/actors/actor-incomplete-1')
        .set(admin)
        .expect(200);

      expect(res.body.traderName).toBe('Incomplete Legacy Actor');
      expect(res.body.email).toBeNull();
    });

    it('rejects an unrelated-field edit until email is filled — 400 naming email', async () => {
      const res = await request(app.getHttpServer())
        .patch('/api/v1/admin/actors/actor-incomplete-1')
        .set(admin)
        .send({ region: 'Shinyanga' })
        .expect(400);

      const fields = (res.body.details as { field: string }[]).map((d) => d.field);
      expect(fields).toContain('email');

      // Rejected — the stored actor is unchanged.
      const getRes = await request(app.getHttpServer())
        .get('/api/v1/admin/actors/actor-incomplete-1')
        .set(admin)
        .expect(200);
      expect(getRes.body.region).toBe('Mwanza');
    });

    it('allows the same edit once email is supplied in the same patch', async () => {
      const res = await request(app.getHttpServer())
        .patch('/api/v1/admin/actors/actor-incomplete-1')
        .set(admin)
        .send({ region: 'Shinyanga', email: 'now-complete@example.com' })
        .expect(200);

      expect(res.body.region).toBe('Shinyanga');
      expect(res.body.email).toBe('now-complete@example.com');
    });
  });

  /**
   * T-3 (intake-required-fields) FR-3 — the duplicate-detection gate on
   * admin create, over real HTTP through the real global pipe (design.md
   * §3, §4.3, §4.4). `actor-dup-target-1`/`-2` above are dedicated fixtures
   * so a test's match is unambiguous.
   */
  describe('FR-3 — duplicate detection gate on admin create', () => {
    it('returns 409 with duplicateCandidates on a strong (email) match, naming it (case-insensitive) — the direct-POST enforcement', async () => {
      const payload = {
        ...validCreatePayload(),
        email: 'Dup-Target-One@Example.com',
      };

      const res = await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send(payload)
        .expect(409);

      expect(res.body.statusCode).toBe(409);
      expect(res.body.message).toBe('Possible duplicate');
      expect(res.body.duplicateCandidates).toEqual([
        {
          actorId: 'actor-dup-target-1',
          traderId: 'TZ-DUP-0001',
          traderName: 'Dup Target One',
          matchedOn: ['email'],
        },
      ]);

      // Nothing was created.
      const listRes = await request(app.getHttpServer())
        .get('/api/v1/admin/actors')
        .set(admin)
        .expect(200);
      expect(listRes.body.total).toBe(INITIAL_ACTORS.length);
    });

    it('creates and records the confirmation when the strong candidate is named in confirmedNotDuplicateOf', async () => {
      const payload = {
        ...validCreatePayload(),
        email: 'dup-target-one@example.com',
        confirmedNotDuplicateOf: ['actor-dup-target-1'],
      };

      const res = await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send(payload)
        .expect(201);

      expect(res.body.email).toBe('dup-target-one@example.com');
      expect(res.body.duplicateWarnings).toEqual([]);

      const historyRes = await request(app.getHttpServer())
        .get(`/api/v1/admin/actors/${res.body.id}/history`)
        .set(admin)
        .expect(200);
      const createEntry = historyRes.body.data.find(
        (e: { action: string }) => e.action === 'CREATE',
      );
      expect(createEntry.duplicateConfirmation).toEqual([
        {
          kind: 'actor',
          actorId: 'actor-dup-target-1',
          traderId: 'TZ-DUP-0001',
          traderName: 'Dup Target One',
          matchedOn: ['email'],
        },
      ]);
    });

    it('creates without confirmation and returns duplicateWarnings when only a weak (name) match exists — MUST NOT ask', async () => {
      const payload = {
        ...validCreatePayload(),
        traderName: 'Dup Target One', // matches actor-dup-target-1's name only
      };

      const res = await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send(payload)
        .expect(201);

      expect(res.body.duplicateWarnings).toEqual([
        {
          actorId: 'actor-dup-target-1',
          traderId: 'TZ-DUP-0001',
          traderName: 'Dup Target One',
          matchedOn: ['traderName'],
        },
      ]);
    });

    it('re-asks when the confirmed id does not cover a DIFFERENT actor the current email strongly matches (confirmation not reusable)', async () => {
      const payload = {
        ...validCreatePayload(),
        email: 'dup-target-two@example.com',
        confirmedNotDuplicateOf: ['actor-dup-target-1'], // confirms the WRONG actor
      };

      const res = await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send(payload)
        .expect(409);

      expect(res.body.duplicateCandidates).toEqual([
        {
          actorId: 'actor-dup-target-2',
          traderId: 'TZ-DUP-0002',
          traderName: 'Dup Target Two',
          matchedOn: ['email'],
        },
      ]);
    });

    // Falsifier 5 (tasks.md T-3) — an empty confirmedNotDuplicateOf must not
    // read as "fully confirmed".
    it('does not bypass the gate when confirmedNotDuplicateOf is present but empty', async () => {
      const payload = {
        ...validCreatePayload(),
        email: 'dup-target-one@example.com',
        confirmedNotDuplicateOf: [],
      };

      const before = await prismaMock.actor.count({});

      const res = await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send(payload);

      expect(res.status).toBe(409);
      const after = await prismaMock.actor.count({});
      expect(after).toBe(before);
    });

    it('rejects confirmedNotDuplicateOf with more than 50 entries — 400', async () => {
      const payload = {
        ...validCreatePayload(),
        confirmedNotDuplicateOf: Array.from({ length: 51 }, (_, i) => `actor-${i}`),
      };

      const res = await request(app.getHttpServer())
        .post('/api/v1/admin/actors')
        .set(admin)
        .send(payload);

      expect(res.status).toBe(400);
    });
  });

  describe('Public read + PII boundary regression', () => {
    it('GET /api/v1/actors returns only GRANTED actors', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/actors')
        .expect(200);

      expect(res.body.total).toBe(1);
      expect(res.body.data[0].id).toBe('actor-granted-1');
      const ids = res.body.data.map((a: { id: string }) => a.id);
      expect(ids).not.toContain('actor-unknown-1');
    });

    it('deep-scan: no never-public/contact-block key or seeded PII value anywhere in the public LIST response', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/actors')
        .expect(200);

      const wire = JSON.parse(JSON.stringify(res.body));
      expectNoPiiKeys(wire);
      expect(collectForbiddenValues(wire)).toHaveLength(0);
      const bodyText = JSON.stringify(wire);
      for (const piiValue of LEAKABLE_PII_VALUES) {
        expect(bodyText).not.toContain(piiValue);
      }
    });

    it('exposes approximate { lat, long } GPS for GRANTED actors only', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/actors')
        .expect(200);

      for (const item of res.body.data) {
        expect(item.gps).toEqual({
          lat: expect.any(Number),
          long: expect.any(Number),
        });
        expect(Object.keys(item.gps)).toEqual(['lat', 'long']);
      }
    });
  });
});
