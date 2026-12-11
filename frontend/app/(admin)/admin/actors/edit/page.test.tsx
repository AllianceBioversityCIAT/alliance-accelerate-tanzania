// @sdd-spec actors/registration-source-and-consent (validation-report.md R-1)
/**
 * Regression test for R-1 — cross-actor data corruption on the edit page.
 *
 * `edit/page.tsx` reads the actor id from `useSearchParams()`. App Router
 * does NOT unmount this route on a searchParams-only navigation
 * (`?id=actor-a` -> `?id=actor-b`, e.g. via browser back/forward) — the
 * component instance, and everything inside it, stays mounted. Before the
 * fix, `<ActorForm>` was rendered with no `key`, and `ActorForm` freezes its
 * field values in a one-shot `useState(() => toFormValues(initialValues))`
 * that never re-syncs to a changed `initialValues` prop. So after navigating
 * from actor A to actor B, the form kept showing A's field values while
 * `doSubmit` targeted `initialValues.id` (B) — a save would silently write
 * A's data onto B's row.
 *
 * This test simulates exactly that navigation (via RTL's `rerender`, which —
 * like the real App Router in this scenario — re-renders the same component
 * tree without unmounting it) and asserts both the rendered field value and
 * the actual submit target follow the newly-resolved actor, not the stale
 * one. It fails without `key={actor.id}` on `<ActorForm>` in `edit/page.tsx`.
 */

import React from 'react';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';

// ---------------------------------------------------------------------------
// Mock next/navigation — a mutable search-params store, like the real
// App Router: navigating only changes what useSearchParams() returns, it
// does not remount the route.
// ---------------------------------------------------------------------------

const mockRouterPush = jest.fn();
let mockSearchParams = new URLSearchParams({ id: 'actor-a' });

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockRouterPush }),
  useSearchParams: () => mockSearchParams,
}));

// ---------------------------------------------------------------------------
// Mock @/lib/auth/auth-client (getSession)
//
// jest.mock() factories are hoisted above module-scope const declarations
// (babel-plugin-jest-hoist), so the token literal is inlined here rather
// than referencing an outer `const TOKEN` (which would hit a TDZ
// ReferenceError at hoist time). `TOKEN` below is the same literal, used
// only in assertions.
// ---------------------------------------------------------------------------

jest.mock('@/lib/auth/auth-client', () => ({
  getSession: jest.fn().mockResolvedValue({
    role: 'Admin',
    user: { name: 'Admin' },
    accessToken: 'test-access-token',
  }),
}));

const TOKEN = 'test-access-token';

// ---------------------------------------------------------------------------
// Mock @/lib/api/client (AuthFailureError/ApiError — real behaviour, no
// Amplify import needed by the test).
// ---------------------------------------------------------------------------

jest.mock('@/lib/api/client', () => {
  class ApiError extends Error {
    readonly status: number;
    readonly details?: unknown;
    constructor(status: number, message: string, details?: unknown) {
      super(message);
      this.name = 'ApiError';
      this.status = status;
      this.details = details;
    }
  }
  class AuthFailureError extends Error {
    readonly status = 401;
    constructor(msg = 'Session expired') {
      super(msg);
      this.name = 'AuthFailureError';
    }
  }
  return { ApiError, AuthFailureError };
});

// ---------------------------------------------------------------------------
// Mock @/lib/api/actors-admin (adminGetActor, updateActor, getActorHistory)
// ---------------------------------------------------------------------------

const mockAdminGetActor = jest.fn();
const mockUpdateActor = jest.fn();
const mockCreateActor = jest.fn();
const mockGetActorHistory = jest.fn().mockResolvedValue({ data: [], page: 1, pageSize: 20, total: 0 });

jest.mock('@/lib/api/actors-admin', () => {
  const actual = jest.requireActual('@/lib/api/actors-admin');
  return {
    ...actual,
    adminGetActor: (...args: unknown[]) => mockAdminGetActor(...args),
    updateActor: (...args: unknown[]) => mockUpdateActor(...args),
    createActor: (...args: unknown[]) => mockCreateActor(...args),
    getActorHistory: (...args: unknown[]) => mockGetActorHistory(...args),
  };
});

const mockPreview = jest.fn();
const mockEvidence = jest.fn();
const mockEnqueue = jest.fn();
const mockDispatch = jest.fn();
const mockDocumentStatus = jest.fn();
jest.mock('@/lib/api/consent-requests-admin', () => ({
  ...jest.requireActual('@/lib/api/consent-requests-admin'),
  getConsentDocumentStatus: (...args: unknown[]) => mockDocumentStatus(...args),
  previewConsentRequests: (...args: unknown[]) => mockPreview(...args),
  getActorConsentEvidence: (...args: unknown[]) => mockEvidence(...args),
  enqueueConsentRequests: (...args: unknown[]) => mockEnqueue(...args),
  dispatchConsentRequests: (...args: unknown[]) => mockDispatch(...args),
  retryConsentRequests: jest.fn(),
}));

import EditActorPage from './page';
import type { AdminActor } from '@/lib/api/actors-admin';
import { ApiError } from '@/lib/api/client';

// ---------------------------------------------------------------------------
// Fixtures — two distinct actors, both UNKNOWN consent (no acknowledge
// dialog involved) so the test isolates the field-freeze bug.
// ---------------------------------------------------------------------------

/**
 * T-6 (`actors/consent-intake/intake-required-fields`, FR-1) — contactPerson,
 * crops, capacityTons, phone, and email are now part of the required set
 * every intake path shares, enforced client-side before a save: an actor
 * missing any of them cannot be re-saved until they're filled (FR-1 scenario
 * 3). This fixture populates all five so the R-1 regression this file tests
 * (cross-actor field-freeze on a searchParams-only navigation) isn't masked
 * by an unrelated required-field validation error.
 */
function buildActor(overrides: Partial<AdminActor>): AdminActor {
  return {
    id: 'actor-a',
    traderId: 'TZ-A-0001',
    traderName: 'Trader A',
    region: 'Arusha',
    country: 'TZ',
    district: null,
    traderType: 'seed_company',
    additionalTraderTypes: [],
    contactPerson: 'Asha Mwinyi',
    sex: null,
    position: null,
    marketLocation: null,
    website: null,
    capacityTons: 100,
    otherCrops: null,
    technicalSupport: null,
    phone: '+255700000000',
    email: 'asha@example.com',
    gpsLatitude: null,
    gpsLongitude: null,
    gpsAltitude: null,
    gpsAccuracy: null,
    consentStatus: 'UNKNOWN',
    registrationSource: 'TEAM_MANAGED',
    consentMethod: 'NOT_RECORDED',
    consentObtainedAt: null,
    consentReference: null,
    crops: ['sorghum'],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

const ACTOR_A = buildActor({ id: 'actor-a', traderId: 'TZ-A-0001', traderName: 'Trader A' });
const ACTOR_B = buildActor({
  id: 'actor-b',
  traderId: 'TZ-B-0002',
  traderName: 'Trader B',
  region: 'Dodoma',
  country: 'TZ',
});

const SKIPS_NONE = { no_email: 0, granted: 0, pending_request: 0, declined: 0 };

describe('EditActorPage — Send consent request (FR-3, T-10)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetActorHistory.mockResolvedValue({ data: [], page: 1, pageSize: 20, total: 0 });
    mockSearchParams = new URLSearchParams({ id: 'actor-a' });
    mockAdminGetActor.mockResolvedValue(ACTOR_A);
    mockPreview.mockResolvedValue({ total: 1, toSend: 1, skipped: SKIPS_NONE });
    mockEvidence.mockResolvedValue({ requests: [], documents: [] });
    mockDocumentStatus.mockResolvedValue({ enabled: false });
    mockEnqueue.mockResolvedValue({ batchId: 'b1', queued: 1, skipped: SKIPS_NONE });
    mockDispatch.mockResolvedValue({ sent: 1, failed: 0, remaining: 0 });
  });

  it('offers "Send consent request" when eligible and posts scope single with exactly one id', async () => {
    render(<EditActorPage />);
    const button = await screen.findByRole('button', { name: 'Send consent request' });
    expect(button).toHaveAttribute('aria-disabled', 'false');
    expect(mockPreview).toHaveBeenCalledWith(
      { target: { kind: 'ids', ids: ['actor-a'] }, scope: 'single' },
      TOKEN,
    );

    fireEvent.click(button);
    fireEvent.click(await screen.findByRole('button', { name: /send 1 request/i }));

    await waitFor(() =>
      expect(mockEnqueue).toHaveBeenCalledWith(
        { target: { kind: 'ids', ids: ['actor-a'] }, scope: 'single' },
        TOKEN,
      ),
    );
    await waitFor(() => expect(mockDispatch).toHaveBeenCalledWith({ batchId: 'b1' }, TOKEN));
  });

  it('is disabled with the FR-2 reason when the actor has no email', async () => {
    mockPreview.mockResolvedValue({ total: 1, toSend: 0, skipped: { ...SKIPS_NONE, no_email: 1 } });
    render(<EditActorPage />);
    const button = await screen.findByRole('button', { name: 'Send consent request' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveAccessibleDescription('No email address on file');
    fireEvent.click(button);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('is disabled with the reason when consent is already granted', async () => {
    mockPreview.mockResolvedValue({ total: 1, toSend: 0, skipped: { ...SKIPS_NONE, granted: 1 } });
    render(<EditActorPage />);
    const button = await screen.findByRole('button', { name: 'Send consent request' });
    expect(button).toHaveAccessibleDescription('Consent already granted');
  });

  it('reads "Resend consent request" when a pending request exists', async () => {
    mockEvidence.mockResolvedValue({ requests: [{ id: 'r1', status: 'SENT' }], documents: [] });
    render(<EditActorPage />);
    expect(await screen.findByRole('button', { name: 'Resend consent request' })).toBeInTheDocument();
  });

  it('keeps "Send" when the only request is EXPIRED or DECLINED', async () => {
    mockEvidence.mockResolvedValue({
      requests: [
        { id: 'r1', status: 'EXPIRED' },
        { id: 'r2', status: 'DECLINED' },
      ],
      documents: [],
    });
    render(<EditActorPage />);
    expect(await screen.findByRole('button', { name: 'Send consent request' })).toBeInTheDocument();
  });
});

describe('EditActorPage — cross-actor identity on a searchParams-only navigation (R-1)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetActorHistory.mockResolvedValue({ data: [], page: 1, pageSize: 20, total: 0 });
    mockSearchParams = new URLSearchParams({ id: 'actor-a' });
    mockAdminGetActor.mockImplementation((id: string) =>
      Promise.resolve(id === 'actor-a' ? ACTOR_A : ACTOR_B),
    );
    mockUpdateActor.mockResolvedValue(ACTOR_B);
    mockPreview.mockResolvedValue({ total: 1, toSend: 1, skipped: SKIPS_NONE });
    mockEvidence.mockResolvedValue({ requests: [], documents: [] });
  });

  it('remounts the form and targets the newly-resolved actor after id changes without unmounting the route', async () => {
    const { rerender } = render(<EditActorPage />);

    // Actor A loads first.
    await waitFor(() => expect(mockAdminGetActor).toHaveBeenCalledWith('actor-a', TOKEN));
    expect(await screen.findByDisplayValue('Trader A')).toBeInTheDocument();

    // Navigate to actor B via a searchParams-only change — the same
    // component tree re-renders (App Router does not unmount here).
    mockSearchParams = new URLSearchParams({ id: 'actor-b' });
    rerender(<EditActorPage />);

    await waitFor(() => expect(mockAdminGetActor).toHaveBeenCalledWith('actor-b', TOKEN));

    // The rendered form must now reflect actor B's data, not actor A's
    // frozen values. This is the assertion that fails without
    // `key={actor.id}` on <ActorForm> — the field keeps reading "Trader A".
    await waitFor(() => {
      expect(screen.getByLabelText(/Trader name/i)).toHaveValue('Trader B');
    });
    expect(screen.queryByDisplayValue('Trader A')).not.toBeInTheDocument();

    // Saving must write B's data to B's id, not A's stale values onto B.
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));

    await waitFor(() => expect(mockUpdateActor).toHaveBeenCalled());
    const [submittedId, submittedDto] = mockUpdateActor.mock.calls[0];
    expect(submittedId).toBe('actor-b');
    expect(submittedDto).toEqual(expect.objectContaining({ traderName: 'Trader B' }));
  });

  /**
   * R-1, delta-round item 3 — the effect's `error`/`loading` state was never
   * reset on an id change either. A failed fetch for one id (`error` set)
   * followed by a searchParams-only navigation to a DIFFERENT, VALID id used
   * to leave the page stuck on the stale "Could not load actor" message even
   * after the new fetch succeeded, because `if (error || !actor)` stayed
   * true regardless of the newly-populated `actor` state.
   */
  it('clears a stale error after navigating from a bad id to a valid one that resolves', async () => {
    mockAdminGetActor.mockImplementation((id: string) => {
      if (id === 'actor-bad') return Promise.reject(new Error('Network error'));
      return Promise.resolve(id === 'actor-a' ? ACTOR_A : ACTOR_B);
    });

    mockSearchParams = new URLSearchParams({ id: 'actor-bad' });
    const { rerender } = render(<EditActorPage />);

    await waitFor(() => expect(mockAdminGetActor).toHaveBeenCalledWith('actor-bad', TOKEN));
    expect(await screen.findByText(/could not load the requested actor/i)).toBeInTheDocument();

    // Navigate (e.g. back/forward) to a different, valid id — same route
    // tree, no unmount (rerender, not a fresh render, to match App Router).
    mockSearchParams = new URLSearchParams({ id: 'actor-a' });
    rerender(<EditActorPage />);

    await waitFor(() => expect(mockAdminGetActor).toHaveBeenCalledWith('actor-a', TOKEN));

    // The stale error must not keep the form hidden once the new fetch
    // succeeds. This is the assertion that fails without the
    // `setError(null); setLoading(true)` reset at the top of `init()`.
    await waitFor(() => {
      expect(screen.getByLabelText(/Trader name/i)).toHaveValue('Trader A');
    });
    expect(screen.queryByText(/could not load the requested actor/i)).not.toBeInTheDocument();
  });
});

describe('EditActorPage — evidence panel and stale-form reload (T-11, FR-14, D-26)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetActorHistory.mockResolvedValue({ data: [], page: 1, pageSize: 20, total: 0 });
    mockSearchParams = new URLSearchParams({ id: 'actor-a' });
    mockAdminGetActor.mockResolvedValue(ACTOR_A);
    mockPreview.mockResolvedValue({ total: 1, toSend: 1, skipped: SKIPS_NONE });
    mockEvidence.mockResolvedValue({ requests: [], documents: [] });
    mockDocumentStatus.mockResolvedValue({ enabled: false });
  });

  it('mounts the Consent evidence panel between the form and the history', async () => {
    render(<EditActorPage />);

    const panel = await screen.findByRole('region', { name: 'Consent evidence' });
    expect(await within(panel).findByText('No consent evidence yet.')).toBeInTheDocument();
    expect(mockEvidence).toHaveBeenCalledWith('actor-a', TOKEN);
  });

  it('a 409 on expectedUpdatedAt shows the notice; Reload re-reads the actor and remounts the form on it', async () => {
    const answered = { ...ACTOR_A, consentStatus: 'GRANTED', consentMethod: 'EMAIL_LINK' as const, consentObtainedAt: '2026-10-02T14:05:00.000Z', consentReference: 'req-1', updatedAt: '2026-10-02T14:05:00.000Z' };
    // The mocked router is a fresh object per render, so the load effect may re-run: serve by state, not by call count.
    let served: AdminActor = ACTOR_A;
    mockAdminGetActor.mockImplementation(() => Promise.resolve(served));
    mockUpdateActor.mockRejectedValue(
      new ApiError(409, 'The actor changed since the form was loaded', [
        { field: 'expectedUpdatedAt', message: 'The actor changed since the form was loaded' },
      ]),
    );
    render(<EditActorPage />);

    fireEvent.change(await screen.findByLabelText(/trader name/i), { target: { value: 'Typed By The Admin' } });
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));

    // The save carried the loaded version, and the admin's typing is untouched.
    await waitFor(() => expect(mockUpdateActor).toHaveBeenCalled());
    expect(mockUpdateActor.mock.calls[0][1]).toHaveProperty('expectedUpdatedAt', ACTOR_A.updatedAt);
    const notice = await screen.findByText('This actor changed since you opened it — reload to see the latest');
    expect(screen.getByLabelText(/trader name/i)).toHaveValue('Typed By The Admin');

    served = answered;
    fireEvent.click(within(notice.closest('[role="alert"]') as HTMLElement).getByRole('button', { name: 'Reload' }));

    // Fresh record: the form shows the actor's own answer, read-only, and the notice is gone.
    await waitFor(() => expect(screen.getByLabelText('Consent method')).toHaveValue('Email link (actor)'));
    expect(screen.getByLabelText(/trader name/i)).toHaveValue('Trader A');
    expect(screen.queryByText(/changed since you opened it/i)).not.toBeInTheDocument();
    expect(mockAdminGetActor.mock.calls.length).toBeGreaterThanOrEqual(2);
  });
});
