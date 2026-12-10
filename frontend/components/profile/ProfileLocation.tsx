// ProfileLocation — geographic detail section (FR-5, design.md §5).
// Server-renderable: no hooks, no 'use client'.
//
// Shows country, region and district only. No coordinate text is rendered:
// the public profile never discloses a position (approximate-public-gps FR-2).
// Token-driven: no raw hex (NFR-4).

import type { PublicActor } from '@/lib/api/actors';
import { countryName } from '@/lib/content/countries';

// ── Props ─────────────────────────────────────────────────────────────────────

export interface ProfileLocationProps {
  /** PII-safe actor shape — no phone/email (NFR-1). */
  actor: PublicActor;
}

// ── Component ─────────────────────────────────────────────────────────────────

/**
 * Location detail block: country, region and district. Never renders
 * coordinates, even when the actor carries a `gps` value.
 */
export default function ProfileLocation({ actor }: ProfileLocationProps) {
  return (
    <section aria-labelledby="profile-location-heading" className="mb-6">
      <h2
        id="profile-location-heading"
        className="mb-3 text-base font-semibold text-fg"
      >
        Location
      </h2>

      <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {/* Country */}
        <div className="rounded-md border border-border bg-surface-alt px-4 py-3">
          <dt className="mb-0.5 text-xs font-medium uppercase tracking-wide text-muted">
            Country
          </dt>
          <dd className="text-sm font-semibold text-fg">{countryName(actor.country) || '—'}</dd>
        </div>

        {/* Region */}
        <div className="rounded-md border border-border bg-surface-alt px-4 py-3">
          <dt className="mb-0.5 text-xs font-medium uppercase tracking-wide text-muted">
            Region
          </dt>
          <dd className="text-sm font-semibold text-fg">{actor.region}</dd>
        </div>

        {/* District */}
        <div className="rounded-md border border-border bg-surface-alt px-4 py-3">
          <dt className="mb-0.5 text-xs font-medium uppercase tracking-wide text-muted">
            District
          </dt>
          <dd className="text-sm font-semibold text-fg">
            {actor.district ?? '—'}
          </dd>
        </div>
      </dl>
    </section>
  );
}
