/**
 * `Actor.capacityTons` was retired by `enhancement/pabra-display-changes` (FR-5,
 * 2026-12-11): the column stays in the schema, but nothing may read or write it.
 * The tests that prove that (stale input ignored, absent from every response,
 * legacy payload not approved onto the actor) have to NAME the retired key to
 * send it or to look for it. NFR-3 allows test files to do so; production code
 * never imports this file.
 */
export const RETIRED_CAPACITY_KEY = 'capacityTons';

/**
 * A distinctive stored capacity for fixtures whose responses are swept by VALUE as
 * well as by key (`pii-boundary.spec.ts`): long enough not to collide with an
 * unrelated digit run, so a hit in a response can only be a leaked capacity.
 */
export const STORED_CAPACITY_SENTINEL = 718293.5;

/** `{ <retired key>: value }` — for a request body, a stored-row seed or a legacy payload. */
export function retiredCapacity(value: number | null): Record<string, number | null> {
  return { [RETIRED_CAPACITY_KEY]: value };
}

/** True when `value` is an object that carries the retired key anywhere in its JSON form. */
export function mentionsRetiredCapacity(value: unknown): boolean {
  return JSON.stringify(value).includes(`"${RETIRED_CAPACITY_KEY}"`);
}
