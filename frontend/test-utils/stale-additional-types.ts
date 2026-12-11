/**
 * Fixture for "the public renders must not show additional types"
 * (pabra-display-changes FR-3 3.4, design.md DD-5).
 *
 * `PublicActorListItem` / `PublicActorDetail` no longer declare
 * `additionalTraderTypes`, so a typed fixture cannot carry it — and a "no
 * additional type is shown" test on an actor that has none is inert: it passes
 * for a render that still reads the field. This helper hands a render an object
 * that DOES carry the key at runtime, the way a stale cached response or an
 * un-redeployed backend would, by casting through `unknown`. A render that
 * still forwards `actor.additionalTraderTypes` to `RoleBadges` shows these
 * labels and the test goes red.
 *
 * `processor` is deliberately not a member of the frontend's `traderType`
 * union (it would render as the raw slug), so the pair below also includes a
 * real one whose label is distinctive.
 */

export const STALE_ADDITIONAL_TYPES = ['processor', 'research_institute'] as const;

/**
 * What a leaking render would print for {@link STALE_ADDITIONAL_TYPES}, plus the
 * structural markers of the other-types UI: the "+N" suffix, and the "Other
 * types" heading / sr-only prefix. Case-insensitive.
 */
export const ADDITIONAL_TYPE_LEAK = /processor|research institute|other types|\+\d\b/i;

/** `actor` with a runtime-only `additionalTraderTypes`, typed as it was passed in. */
export function withStaleAdditionalTypes<T extends object>(actor: T): T {
  return { ...actor, additionalTraderTypes: [...STALE_ADDITIONAL_TYPES] } as unknown as T;
}
