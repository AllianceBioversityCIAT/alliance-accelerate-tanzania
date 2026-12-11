/**
 * Unit tests for useDashboardActors() — dashboard/discovery-dashboard
 * FR-10, FR-11, NFR-6, design.md §3/§5.2
 *
 * Covers:
 *   (a) single page (total ≤ DASH_PAGE_SIZE) → all actors, truncated=false
 *   (b) total > bound (DASH_PAGE_SIZE × DASH_MAX_PAGES) → truncated=true, actors ≤ bound
 *   (c) first-page null → error=true, empty actors, no throw
 *   (d) no client-side filtering: every actor the API returns is kept, and the
 *       remaining filters are forwarded to the API as-is (capacity is retired,
 *       pabra-display-changes FR-5 5.5)
 */

import { renderHook, waitFor } from '@testing-library/react';
import { useDashboardActors, DASH_PAGE_SIZE, DASH_MAX_PAGES } from './useDashboardActors';
import type { PublicActor, PublicActorList } from '@/lib/api/actors';

// ---------------------------------------------------------------------------
// Module-level mock — hoisted before any imports are evaluated by Jest
// ---------------------------------------------------------------------------

jest.mock('@/lib/api/actors', () => ({
  getActors: jest.fn(),
}));

/* eslint-disable */
const { getActors } = require('@/lib/api/actors') as { getActors: jest.Mock };
/* eslint-enable */

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeActor(id: string, overrides: Partial<PublicActor> = {}): PublicActor {
  return {
    id,
    traderName: `Actor ${id}`,
    region: 'Dodoma',
    country: 'TZ',
    traderType: 'cooperative',
    website: null,
    crops: ['sorghum'],
    sex: null,
    otherCrops: null,
    ...overrides,
  };
}

function makeList(actors: PublicActor[], total?: number, page = 1): PublicActorList {
  return {
    data: actors,
    page,
    pageSize: DASH_PAGE_SIZE,
    total: total ?? actors.length,
  };
}

/** Build an array of n actors with sequential ids. */
function actorArray(n: number, startId = 1): PublicActor[] {
  return Array.from({ length: n }, (_, i) => makeActor(String(startId + i)));
}

// ---------------------------------------------------------------------------
// Setup / teardown
// ---------------------------------------------------------------------------

afterEach(() => {
  jest.clearAllMocks();
});

// ---------------------------------------------------------------------------
// (a) Single page — total ≤ DASH_PAGE_SIZE
// ---------------------------------------------------------------------------

describe('useDashboardActors — (a) single page fetch', () => {
  it('returns all actors and truncated=false when total fits in one page', async () => {
    const actors = actorArray(3);
    getActors.mockResolvedValueOnce(makeList(actors));

    const { result } = renderHook(() => useDashboardActors({ crop: 'sorghum' }));

    expect(result.current.loading).toBe(true);

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.actors).toHaveLength(3);
    expect(result.current.total).toBe(3);
    expect(result.current.truncated).toBe(false);
    expect(result.current.error).toBe(false);

    // Only one API call is needed when everything fits on page 1.
    expect(getActors).toHaveBeenCalledTimes(1);
    expect(getActors).toHaveBeenCalledWith(
      expect.objectContaining({ page: 1, pageSize: DASH_PAGE_SIZE }),
    );
  });

  it('starts in loading=true before the promise settles', () => {
    // Never-resolving promise so we can inspect the initial state.
    getActors.mockReturnValue(new Promise(() => {}));

    const { result } = renderHook(() => useDashboardActors());

    expect(result.current.loading).toBe(true);
    expect(result.current.actors).toEqual([]);
    expect(result.current.error).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// (b) Total exceeds the bound (DASH_PAGE_SIZE × DASH_MAX_PAGES)
// ---------------------------------------------------------------------------

describe('useDashboardActors — (b) total > bound → truncated', () => {
  it('fetches up to DASH_MAX_PAGES pages and sets truncated=true', async () => {
    // Simulate a server with more actors than the cap.
    const serverTotal = DASH_PAGE_SIZE * DASH_MAX_PAGES + 50; // e.g. 1 050

    // Page-aware mock: returns a full DASH_PAGE_SIZE page for any requested
    // page (robust to DASH_MAX_PAGES so the bound — not the mock — is tested).
    getActors.mockImplementation(async (q?: { page?: number }) => {
      const page = q?.page ?? 1;
      return makeList(actorArray(DASH_PAGE_SIZE, (page - 1) * DASH_PAGE_SIZE + 1), serverTotal, page);
    });

    const { result } = renderHook(() => useDashboardActors());

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.actors).toHaveLength(DASH_PAGE_SIZE * DASH_MAX_PAGES);
    expect(result.current.total).toBe(serverTotal);
    expect(result.current.truncated).toBe(true);
    expect(result.current.error).toBe(false);

    // Should have fetched exactly DASH_MAX_PAGES pages (the bound).
    expect(getActors).toHaveBeenCalledTimes(DASH_MAX_PAGES);
  });

  it('does not fetch beyond DASH_MAX_PAGES even if more actors remain', async () => {
    const serverTotal = DASH_PAGE_SIZE * (DASH_MAX_PAGES + 5); // well beyond the cap

    getActors.mockImplementation(async (q?: { page?: number }) => {
      const page = q?.page ?? 1;
      return makeList(actorArray(DASH_PAGE_SIZE, (page - 1) * DASH_PAGE_SIZE + 1), serverTotal, page);
    });

    const { result } = renderHook(() => useDashboardActors());

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(getActors).toHaveBeenCalledTimes(DASH_MAX_PAGES);
    expect(result.current.truncated).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// (c) First-page null → error state
// ---------------------------------------------------------------------------

describe('useDashboardActors — (c) first-page null → error', () => {
  it('sets error=true and returns empty actors without throwing', async () => {
    getActors.mockResolvedValueOnce(null);

    const { result } = renderHook(() => useDashboardActors());

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.error).toBe(true);
    expect(result.current.actors).toEqual([]);
    expect(result.current.total).toBe(0);
    expect(result.current.truncated).toBe(false);
  });

  it('does not attempt additional pages when page 1 returns null', async () => {
    getActors.mockResolvedValueOnce(null);

    const { result } = renderHook(() => useDashboardActors());

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(getActors).toHaveBeenCalledTimes(1);
  });

  it('stops accumulating and sets truncated when a later page returns null', async () => {
    const serverTotal = DASH_PAGE_SIZE + 10; // triggers page 2 fetch
    const page1Actors = actorArray(DASH_PAGE_SIZE, 1);

    getActors
      .mockResolvedValueOnce(makeList(page1Actors, serverTotal, 1))
      .mockResolvedValueOnce(null); // page 2 fails

    const { result } = renderHook(() => useDashboardActors());

    await waitFor(() => expect(result.current.loading).toBe(false));

    // Returns what was accumulated from page 1.
    expect(result.current.actors).toHaveLength(DASH_PAGE_SIZE);
    // truncated because server total > what we returned.
    expect(result.current.truncated).toBe(true);
    // error is false — only first-page null triggers error=true.
    expect(result.current.error).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// (d) No client-side filtering — the remaining filters are the API's job
// ---------------------------------------------------------------------------

describe('useDashboardActors — (d) no client-side filter', () => {
  it('returns every actor the API returned, whatever its stale capacityTons', async () => {
    // Runtime-only stale values (the type no longer declares the key): none may
    // exclude an actor, which the retired capacity fallback used to do.
    const stale = [
      { ...makeActor('a1'), capacityTons: 100 },
      { ...makeActor('a2'), capacityTons: null },
      { ...makeActor('a3'), capacityTons: NaN },
    ] as unknown as PublicActor[];
    getActors.mockResolvedValueOnce(makeList(stale));

    const { result } = renderHook(() => useDashboardActors({ crop: 'sorghum' }));

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.actors.map((a) => a.id)).toEqual(['a1', 'a2', 'a3']);
    expect(result.current.truncated).toBe(false);
  });

  it('forwards the remaining filters to the API together (AND)', async () => {
    getActors.mockResolvedValueOnce(makeList(actorArray(2)));

    const { result } = renderHook(() =>
      useDashboardActors({ crop: 'sorghum', role: 'cooperative', country: 'TZ' }),
    );

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(getActors).toHaveBeenCalledWith(
      expect.objectContaining({ crop: 'sorghum', role: 'cooperative', country: 'TZ' }),
    );
    expect(getActors.mock.calls[0][0]).not.toHaveProperty('capacityMin');
  });
});

// ---------------------------------------------------------------------------
// Unmount guard — no setState-after-unmount
// ---------------------------------------------------------------------------

describe('useDashboardActors — unmount guard', () => {
  it('does not update state after unmount', async () => {
    let resolveFn!: (v: PublicActorList | null) => void;
    getActors.mockReturnValue(
      new Promise<PublicActorList | null>((resolve) => { resolveFn = resolve; }),
    );

    const { result, unmount } = renderHook(() => useDashboardActors());

    expect(result.current.loading).toBe(true);

    unmount();

    // Settle after unmount — must not throw or cause React warnings.
    await Promise.resolve(resolveFn(makeList(actorArray(2))));

    // State frozen at the pre-unmount snapshot.
    expect(result.current.loading).toBe(true);
    expect(result.current.actors).toEqual([]);
  });
});
