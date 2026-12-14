/**
 * Filter ⇄ URL codec — FR-2, NFR-7, design.md §5.3
 *
 * Two pure functions that round-trip dashboard filter state to/from URLSearchParams.
 * `page` and `pageSize` are intentionally excluded — they are not shared filter state.
 *
 * encodeFilters: omits fields that are undefined or empty strings.
 * decodeFilters: never throws; any param outside the field list (including a stale
 * bookmark's retired keys) is ignored, not an error (pabra-display-changes P-8).
 */

import type { ActorsQuery } from '@/lib/api/actors';
import { cleanGeo } from '@/lib/content/countries';

// Fields handled by this codec (excludes page / pageSize)
const STRING_FIELDS = ['crop', 'role', 'country', 'region', 'district', 'search'] as const;

type StringField = (typeof STRING_FIELDS)[number];

/**
 * Encode filter state into URLSearchParams.
 * A param is set only when the field is defined and non-empty.
 */
export function encodeFilters(q: ActorsQuery): URLSearchParams {
  const params = new URLSearchParams();

  for (const key of STRING_FIELDS) {
    const val = q[key as StringField];
    if (val !== undefined && val !== '') {
      params.set(key, val);
    }
  }

  return params;
}

/**
 * Decode URLSearchParams back into an ActorsQuery filter object.
 * - String fields: included only when present and non-empty.
 * - Never throws; unknown params are ignored.
 */
export function decodeFilters(params: URLSearchParams): ActorsQuery {
  const q: ActorsQuery = {};

  for (const key of STRING_FIELDS) {
    const raw = params.get(key);
    if (raw !== null && raw !== '') {
      q[key as StringField] = raw;
    }
  }

  const { country, region } = cleanGeo(q.country, q.region);
  if (country) q.country = country;
  else delete q.country;
  if (region) q.region = region;
  else delete q.region;

  return q;
}
