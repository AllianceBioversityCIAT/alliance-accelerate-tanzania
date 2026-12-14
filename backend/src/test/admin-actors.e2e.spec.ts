import {
  CanActivate,
  ExecutionContext,
  INestApplication,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { ConsentStatus } from '@prisma/client';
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
import { createConsentRequestMock } from './support/consent-request.mock';
import { mentionsRetiredCapacity, retiredCapacity } from './support/retired-capacity';

/**
 * T-4 — End-to-end tests for Admin bulk actor operations (FR-1, FR-3, FR-4,
 * FR-5, FR-6, FR-7, NFR-1, NFR-4, NFR-5).
 *
 * Spins up a real Nest app with AppModule, overrides PrismaService with an
 * in-memory fixture store, and overrides JwtAuthGuard with a test guard that
 * populates req.user from the Bearer token. Proves the Admin routes are
 * RBAC-gated and that the public read path + PII boundary are unchanged.
 *
 * Design refs: docs/specs/admin/bulk-actor-operations/design.md §4, §10.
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
    technicalSupport: 'Needs cold storage',
    phone: '+255700000000',
    email: 'director@example.com',
    // FR-5 — stored, never returned: the admin list read below asserts its absence (5.4).
    ...retiredCapacity(120),
    gpsLatitude: -3.3869,
    gpsLongitude: 36.683,
    gpsAltitude: 1400,
    gpsAccuracy: 5,
    consentStatus: ConsentStatus.GRANTED,
    // T-4 — registration source & consent provenance (FR-1, FR-2) defaults,
    // matching a legacy row (design.md FR-9): NOT_RECORDED/null until a
    // write path fills them.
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

/**
 * In-memory fixture set: one GRANTED, one DENIED, one UNKNOWN actor — all fully
 * PII-populated. The non-granted rows MUST be invisible to public reads and
 * fully visible (with PII) to Admin reads.
 */
const ACTORS: Record<string, unknown>[] = [
  fixtureActor(),
  fixtureActor({
    id: 'actor-denied-1',
    traderId: 'TZ-DEN-0002',
    traderName: 'Opted-out Cooperative (DENIED)',
    region: 'Dodoma',
    traderType: 'cooperative',
    consentStatus: ConsentStatus.DENIED,
    crops: [{ crop: { name: 'groundnut' } }],
  }),
  fixtureActor({
    id: 'actor-unknown-1',
    traderId: 'TZ-UNK-0003',
    traderName: 'Unconsented Trader (UNKNOWN)',
    region: 'Iringa',
    traderType: 'offtaker',
    consentStatus: ConsentStatus.UNKNOWN,
    crops: [{ crop: { name: 'sorghum' } }],
  }),
  // T-4 — mixed-batch bulk-consent fixtures (design.md DD-4, R-8). One
  // legacy/unevidenced actor and one already carrying ITS OWN evidence with
  // values DIFFERENT from any batch used in tests below, so an overwrite bug
  // would be detectable rather than accidentally masked by equal values.
  fixtureActor({
    id: 'actor-mixed-unevidenced-1',
    traderId: 'TZ-MIX-0004',
    traderName: 'Unevidenced Legacy Actor',
    region: 'Mbeya',
    traderType: 'seed_company',
    consentStatus: ConsentStatus.UNKNOWN,
    consentMethod: 'NOT_RECORDED',
    consentObtainedAt: null,
    consentReference: null,
    crops: [{ crop: { name: 'sorghum' } }],
  }),
  fixtureActor({
    id: 'actor-mixed-evidenced-1',
    traderId: 'TZ-MIX-0005',
    traderName: 'Evidenced Legacy Actor',
    region: 'Mbeya',
    traderType: 'seed_company',
    consentStatus: ConsentStatus.UNKNOWN,
    consentMethod: 'SIGNED_FORM',
    consentObtainedAt: new Date('2025-06-01T00:00:00Z'),
    consentReference: 'DOC-100',
    crops: [{ crop: { name: 'groundnut' } }],
  }),
  // T-8 — GRANTED-with-evidence, so the FR-9 enumeration filter
  // (consentStatus=GRANTED&consentMethod=NOT_RECORDED) has something to
  // correctly EXCLUDE, proving the two filters AND-compose rather than
  // either one alone deciding the result.
  fixtureActor({
    id: 'actor-granted-evidenced-1',
    traderId: 'TZ-EVD-0006',
    traderName: 'Evidenced Published Actor',
    region: 'Morogoro',
    traderType: 'offtaker',
    consentStatus: ConsentStatus.GRANTED,
    consentMethod: 'SIGNED_FORM',
    consentObtainedAt: new Date('2026-02-01T00:00:00Z'),
    consentReference: 'DOC-200',
    crops: [{ crop: { name: 'sorghum' } }],
  }),
  // T-8 — a SELF_REGISTERED actor to exercise the registrationSource filter
  // on its own (FR-1).
  fixtureActor({
    id: 'actor-self-registered-1',
    traderId: 'TZ-SELF-0007',
    traderName: 'Self-Registered Actor',
    region: 'Singida',
    traderType: 'cooperative',
    consentStatus: ConsentStatus.UNKNOWN,
    registrationSource: 'SELF_REGISTERED',
    crops: [],
  }),
];

const GRANTED_IDS = ACTORS.filter(
  (a) => a.consentStatus === ConsentStatus.GRANTED,
).map((a) => a.id as string);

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

/**
 * Minimal in-memory Prisma `actor` delegate that evaluates the SAME query shapes
 * the production services issue (consent WHERE, region/traderType filters,
 * pagination, id.in, updateMany, deleteMany, $transaction). Adapted from
 * pii-boundary.spec.ts with write operations added.
 */
function buildPrismaMock(initialActors: Record<string, unknown>[]) {
  let actors = [...initialActors];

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
    // T-8 — registrationSource + consentMethod filters (FR-9's enumeration
    // mechanism), AND-composed with the checks above.
    if (
      where.registrationSource &&
      actor.registrationSource !== where.registrationSource
    ) {
      return false;
    }
    if (where.consentMethod && actor.consentMethod !== where.consentMethod) {
      return false;
    }

    if (where.id?.in && Array.isArray(where.id.in)) {
      if (!where.id.in.includes(actor.id)) return false;
    }
    if (where.id?.equals && actor.id !== where.id.equals) return false;

    if (where.crops?.some?.crop?.name) {
      const wanted = where.crops.some.crop.name;
      const names = (actor.crops as { crop?: { name?: string } }[] | undefined)
        ?.map((c) => c.crop?.name)
        .filter(Boolean);
      if (!names?.includes(wanted)) return false;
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
        return applyPagination(filtered, args);
      },
    ),
    count: jest.fn(async (args: { where?: Record<string, any> }) => {
      return actors.filter((a) => matchesWhere(a, args?.where)).length;
    }),
    findUnique: jest.fn(async (args: { where: { id: string } }) => {
      return actors.find((a) => a.id === args.where.id) ?? null;
    }),
    findFirst: jest.fn(async (args: { where?: Record<string, any> }) => {
      return actors.find((a) => matchesWhere(a, args?.where)) ?? null;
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
      actors = actors.filter((a) => !matchesWhere(a, args.where));
      return { count: before - actors.length };
    }),
  };

  const actorAuditLog = {
    findMany: jest.fn(async () => []),
    count: jest.fn(async () => 0),
    create: jest.fn(async (args: { data: Record<string, unknown> }) => args.data),
    createMany: jest.fn(async () => ({ count: 0 })),
  };

  // T-3 (consent-request-email, design.md §5.5) — `ConsentSupersessionService`
  // reaches `tx.consentRequest.updateMany` from `bulkSetConsent`/`bulkDelete`;
  // this suite does not exercise consent-request behaviour itself, so a
  // plain in-memory delegate just needs to not crash.
  const consentRequestMock = createConsentRequestMock();

  const tx = { actor, actorAuditLog, consentRequest: consentRequestMock.consentRequest };

  const $transaction = jest.fn(async (arg: any) => {
    if (typeof arg === 'function') {
      return await arg(tx);
    }
    return Promise.all(arg);
  });

  const reset = () => {
    actors = [...initialActors];
    consentRequestMock.reset();
  };

  return {
    actor,
    actorAuditLog,
    consentRequest: consentRequestMock.consentRequest,
    $transaction,
    reset,
  };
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

/** 501 unique ids used to assert the bounded batch-size validation (FR-8). */
const OVER_CAP_IDS = Array.from({ length: 501 }, (_, i) => `id-${i}`);

describe('Admin actors e2e (HTTP + in-memory Prisma)', () => {
  let app: INestApplication;
  let prismaMock: ReturnType<typeof buildPrismaMock>;

  beforeAll(async () => {
    prismaMock = buildPrismaMock(ACTORS);

    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock as unknown as PrismaService)
      .overrideGuard(JwtAuthGuard)
      .useValue(new TestJwtAuthGuard())
      .compile();

    app = moduleRef.createNestApplication();
    // Mirror production bootstrap (main.ts / lambda.ts) exactly.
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

  const admin = { Authorization: 'Bearer admin-token' };
  const staff = { Authorization: 'Bearer staff-token' };
  const pub = { Authorization: 'Bearer public-token' };

  describe('GET /api/v1/admin/actors', () => {
    it('returns 401 without a token', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/admin/actors')
        .expect(401);
    });

    it('returns 403 with a Staff token', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/admin/actors')
        .set(staff)
        .expect(403);
    });

    it('returns 403 with a Public token', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/admin/actors')
        .set(pub)
        .expect(403);
    });

    it('returns 200 for Admin with PII + consentStatus for every status', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/admin/actors')
        .set(admin)
        .expect(200);

      expect(res.body.total).toBe(ACTORS.length);
      expect(res.body.data).toHaveLength(ACTORS.length);

      const byStatus = Object.fromEntries(
        res.body.data.map((a: { id: string; consentStatus: string }) => [
          a.id,
          a.consentStatus,
        ]),
      );
      expect(byStatus['actor-granted-1']).toBe('GRANTED');
      expect(byStatus['actor-denied-1']).toBe('DENIED');
      expect(byStatus['actor-unknown-1']).toBe('UNKNOWN');

      // PII must be present on a non-granted row (FR-1).
      const denied = res.body.data.find(
        (a: { id: string }) => a.id === 'actor-denied-1',
      );
      expect(denied).toMatchObject({
        phone: '+255700000000',
        email: 'director@example.com',
        sex: 'M',
        position: 'Director',
        marketLocation: 'Arusha Central Market',
        technicalSupport: 'Needs cold storage',
        gpsAltitude: 1400,
        gpsAccuracy: 5,
      });
      // FR-5 5.4 — every ACTOR in this admin read holds a stored capacity; none is returned.
      expect(mentionsRetiredCapacity(res.body)).toBe(false);
    });

    it('filters by consentStatus for Admin', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/admin/actors?consentStatus=DENIED')
        .set(admin)
        .expect(200);

      expect(res.body.total).toBe(1);
      expect(res.body.data[0].id).toBe('actor-denied-1');
    });

    it('filters by country and rejects an unknown country or a region of another country', async () => {
      const tz = await request(app.getHttpServer())
        .get('/api/v1/admin/actors?country=TZ')
        .set(admin)
        .expect(200);
      expect(tz.body.total).toBeGreaterThan(0);
      for (const row of tz.body.data) expect(row.country).toBe('TZ');

      const ke = await request(app.getHttpServer())
        .get('/api/v1/admin/actors?country=KE')
        .set(admin)
        .expect(200);
      expect(ke.body.total).toBe(0);

      await request(app.getHttpServer())
        .get('/api/v1/admin/actors?country=XX')
        .set(admin)
        .expect(400);
      const mismatch = await request(app.getHttpServer())
        .get('/api/v1/admin/actors?country=KE&region=Arusha')
        .set(admin)
        .expect(400);
      expect(mismatch.body.details[0].field).toBe('region');
    });

    it('filters by region and traderType for Admin', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/admin/actors?region=Arusha&traderType=seed_company')
        .set(admin)
        .expect(200);

      expect(res.body.total).toBe(1);
      expect(res.body.data[0].id).toBe('actor-granted-1');
    });

    // T-8 (FR-9) — `consentStatus=GRANTED&consentMethod=NOT_RECORDED` is the
    // enumeration mechanism staff use to find the legacy unevidenced set.
    // `actor-granted-evidenced-1` is GRANTED but has recorded provenance, so
    // this proves the two filters AND-compose rather than either deciding
    // the result alone.
    it('filters by consentStatus=GRANTED AND consentMethod=NOT_RECORDED to find the legacy unevidenced set', async () => {
      const res = await request(app.getHttpServer())
        .get(
          '/api/v1/admin/actors?consentStatus=GRANTED&consentMethod=NOT_RECORDED',
        )
        .set(admin)
        .expect(200);

      expect(res.body.total).toBe(1);
      expect(res.body.data[0].id).toBe('actor-granted-1');
    });

    it('filters by registrationSource for Admin', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/admin/actors?registrationSource=SELF_REGISTERED')
        .set(admin)
        .expect(200);

      expect(res.body.total).toBe(1);
      expect(res.body.data[0].id).toBe('actor-self-registered-1');
    });

    it('returns 400 with a field-level error for an invalid consentMethod', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/admin/actors?consentMethod=NOT_A_METHOD')
        .set(admin)
        .expect(400);

      expect(JSON.stringify(res.body)).toContain('consentMethod');
    });

    it('returns 400 with a field-level error for an invalid registrationSource', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/admin/actors?registrationSource=NOT_A_SOURCE')
        .set(admin)
        .expect(400);

      expect(JSON.stringify(res.body)).toContain('registrationSource');
    });
  });

  describe('PATCH /api/v1/admin/actors/bulk/consent', () => {
    it('returns 401 without a token', async () => {
      await request(app.getHttpServer())
        .patch('/api/v1/admin/actors/bulk/consent')
        .send({ ids: ['actor-denied-1'], consentStatus: 'GRANTED' })
        .expect(401);
    });

    it('returns 403 with a Staff token', async () => {
      await request(app.getHttpServer())
        .patch('/api/v1/admin/actors/bulk/consent')
        .set(staff)
        .send({ ids: ['actor-denied-1'], consentStatus: 'GRANTED' })
        .expect(403);
    });

    it('returns 403 with a Public token', async () => {
      await request(app.getHttpServer())
        .patch('/api/v1/admin/actors/bulk/consent')
        .set(pub)
        .send({ ids: ['actor-denied-1'], consentStatus: 'GRANTED' })
        .expect(403);
    });

    it('returns 400 when unlocking without acknowledged: true', async () => {
      await request(app.getHttpServer())
        .patch('/api/v1/admin/actors/bulk/consent')
        .set(admin)
        .send({ ids: ['actor-denied-1'], consentStatus: 'GRANTED' })
        .expect(400);
    });

    // T-4 — FR-3's bulk scenario: the DTO carries acknowledged but no
    // provenance. Rejected before any read/write happens, so zero rows move.
    it('returns 400 when unlocking without consentMethod/consentObtainedAt, and modifies zero rows', async () => {
      await request(app.getHttpServer())
        .patch('/api/v1/admin/actors/bulk/consent')
        .set(admin)
        .send({
          ids: ['actor-denied-1'],
          consentStatus: 'GRANTED',
          acknowledged: true,
        })
        .expect(400);

      // Zero partial writes — the actor's consentStatus is unchanged.
      const adminRes = await request(app.getHttpServer())
        .get('/api/v1/admin/actors')
        .set(admin)
        .expect(200);
      const denied = adminRes.body.data.find(
        (a: { id: string }) => a.id === 'actor-denied-1',
      );
      expect(denied.consentStatus).toBe('DENIED');
    });

    /**
     * Delta-round item 1 (R-2/E-1 symmetry) — `bulkSetConsent` has NO
     * try/catch at all (unlike the single-actor create/update path, which at
     * least reaches `mapPrismaError`), so a date-only `consentObtainedAt`
     * used to reach Prisma untransformed and raise an UNHANDLED 500 on this
     * path — worse than the one already fixed in `actor-create.dto.ts`.
     * `@IsFullInstant()` (now shared via `common/consent-date-validators.ts`)
     * rejects it at the DTO layer before the request ever reaches Prisma.
     */
    it('rejects a date-only consentObtainedAt on bulk unlock — field-level 400, not a 500 (R-2/E-1 symmetry)', async () => {
      const res = await request(app.getHttpServer())
        .patch('/api/v1/admin/actors/bulk/consent')
        .set(admin)
        .send({
          ids: ['actor-denied-1'],
          consentStatus: 'GRANTED',
          acknowledged: true,
          consentMethod: 'PORTAL_CHECKBOX',
          consentObtainedAt: '2026-07-01',
        })
        .expect(400);

      expect(res.body.message).toBe('Validation failed');
      expect(Array.isArray(res.body.details)).toBe(true);
      const detail = (res.body.details as { field: string; message: string }[]).find(
        (d) => d.field === 'consentObtainedAt',
      );
      expect(detail).toBeDefined();
      expect(detail!.message).toMatch(/full RFC-3339 instant/i);
      expect(detail!.message).toMatch(/date-only/i);

      // Zero partial writes — the actor's consentStatus is unchanged.
      const adminRes = await request(app.getHttpServer())
        .get('/api/v1/admin/actors')
        .set(admin)
        .expect(200);
      const denied = adminRes.body.data.find(
        (a: { id: string }) => a.id === 'actor-denied-1',
      );
      expect(denied.consentStatus).toBe('DENIED');
    });

    it('unlocks with acknowledged: true + provenance and reports notFound ids', async () => {
      const res = await request(app.getHttpServer())
        .patch('/api/v1/admin/actors/bulk/consent')
        .set(admin)
        .send({
          ids: ['actor-denied-1', 'missing-1'],
          consentStatus: 'GRANTED',
          acknowledged: true,
          consentMethod: 'PORTAL_CHECKBOX',
          consentObtainedAt: '2026-07-01T00:00:00.000Z',
        })
        .expect(200);

      expect(res.body).toEqual({
        requested: 2,
        applied: 1,
        notFound: ['missing-1'],
        preserved: 0,
      });

      // The unlocked actor now appears in public reads.
      const pubRes = await request(app.getHttpServer())
        .get('/api/v1/actors')
        .expect(200);
      const ids = pubRes.body.data.map((a: { id: string }) => a.id);
      expect(ids).toContain('actor-denied-1');

      // And it carries the batch's provenance (FR-3).
      const adminRes = await request(app.getHttpServer())
        .get('/api/v1/admin/actors')
        .set(admin)
        .expect(200);
      const denied = adminRes.body.data.find(
        (a: { id: string }) => a.id === 'actor-denied-1',
      );
      expect(denied.consentMethod).toBe('PORTAL_CHECKBOX');
    });

    // T-4 — the "not done if" case: a batch mixing an actor that already
    // carries its own evidence with one that has none. Proves the write is
    // PARTITIONED (design.md DD-4) rather than a uniform updateMany that
    // would silently overwrite the evidenced actor's provenance (R-8).
    it('mixed batch: fills the unevidenced actor and leaves the evidenced actor byte-identical (R-8, FR-3)', async () => {
      const res = await request(app.getHttpServer())
        .patch('/api/v1/admin/actors/bulk/consent')
        .set(admin)
        .send({
          ids: ['actor-mixed-unevidenced-1', 'actor-mixed-evidenced-1'],
          consentStatus: 'GRANTED',
          acknowledged: true,
          consentMethod: 'PORTAL_CHECKBOX',
          consentObtainedAt: '2026-07-01T00:00:00.000Z',
          consentReference: 'BATCH-2026-07',
        })
        .expect(200);

      expect(res.body).toEqual({
        requested: 2,
        applied: 2,
        notFound: [],
        preserved: 1,
      });

      const adminRes = await request(app.getHttpServer())
        .get('/api/v1/admin/actors')
        .set(admin)
        .expect(200);
      const byId = Object.fromEntries(
        adminRes.body.data.map((a: { id: string }) => [a.id, a]),
      );

      // Filled actor gets the batch's provenance.
      const filled = byId['actor-mixed-unevidenced-1'];
      expect(filled.consentStatus).toBe('GRANTED');
      expect(filled.consentMethod).toBe('PORTAL_CHECKBOX');
      expect(filled.consentReference).toBe('BATCH-2026-07');
      expect(new Date(filled.consentObtainedAt).toISOString()).toBe(
        '2026-07-01T00:00:00.000Z',
      );

      // Already-evidenced actor is unlocked (status changes) but its OWN
      // method, date, and reference are byte-identical to before — NOT the
      // batch's values, which are all deliberately different above.
      const evidenced = byId['actor-mixed-evidenced-1'];
      expect(evidenced.consentStatus).toBe('GRANTED');
      expect(evidenced.consentMethod).toBe('SIGNED_FORM');
      expect(evidenced.consentReference).toBe('DOC-100');
      expect(new Date(evidenced.consentObtainedAt).toISOString()).toBe(
        new Date('2025-06-01T00:00:00Z').toISOString(),
      );
    });

    it('locks actors and they disappear from public reads', async () => {
      const res = await request(app.getHttpServer())
        .patch('/api/v1/admin/actors/bulk/consent')
        .set(admin)
        .send({
          ids: ['actor-granted-1'],
          consentStatus: 'DENIED',
        })
        .expect(200);

      expect(res.body).toEqual({
        requested: 1,
        applied: 1,
        notFound: [],
        preserved: 0,
      });

      const pubRes = await request(app.getHttpServer())
        .get('/api/v1/actors')
        .expect(200);
      const ids = pubRes.body.data.map((a: { id: string }) => a.id);
      expect(ids).not.toContain('actor-granted-1');
    });

    it('returns 400 when ids exceeds the maximum batch size', async () => {
      const res = await request(app.getHttpServer())
        .patch('/api/v1/admin/actors/bulk/consent')
        .set(admin)
        .send({ ids: OVER_CAP_IDS, consentStatus: 'DENIED' })
        .expect(400);

      expect(JSON.stringify(res.body)).toContain('no more than 500');
    });
  });

  describe('POST /api/v1/admin/actors/bulk/delete', () => {
    it('returns 401 without a token', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/admin/actors/bulk/delete')
        .send({ ids: ['actor-unknown-1'] })
        .expect(401);
    });

    it('returns 403 with a Staff token', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/admin/actors/bulk/delete')
        .set(staff)
        .send({ ids: ['actor-unknown-1'] })
        .expect(403);
    });

    it('returns 403 with a Public token', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/admin/actors/bulk/delete')
        .set(pub)
        .send({ ids: ['actor-unknown-1'] })
        .expect(403);
    });

    it('deletes actors and reports notFound ids', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/admin/actors/bulk/delete')
        .set(admin)
        .send({ ids: ['actor-unknown-1', 'missing-1'] })
        .expect(200);

      expect(res.body).toEqual({
        requested: 2,
        applied: 1,
        notFound: ['missing-1'],
      });

      // The deleted actor is gone from the Admin list too.
      const adminRes = await request(app.getHttpServer())
        .get('/api/v1/admin/actors')
        .set(admin)
        .expect(200);
      const ids = adminRes.body.data.map((a: { id: string }) => a.id);
      expect(ids).not.toContain('actor-unknown-1');
    });

    it('returns 400 when ids exceeds the maximum batch size', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/admin/actors/bulk/delete')
        .set(admin)
        .send({ ids: OVER_CAP_IDS })
        .expect(400);

      expect(JSON.stringify(res.body)).toContain('no more than 500');
    });
  });

  describe('Public read regression', () => {
    it('GET /api/v1/actors returns only GRANTED actors', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/actors')
        .expect(200);

      expect(res.body.total).toBe(GRANTED_IDS.length);
      const ids = res.body.data
        .map((a: { id: string }) => a.id)
        .sort();
      expect(ids).toEqual([...GRANTED_IDS].sort());

      const bodyText = JSON.stringify(res.body);
      expect(bodyText).not.toContain('actor-denied-1');
      expect(bodyText).not.toContain('actor-unknown-1');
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
