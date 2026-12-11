/**
 * Unit tests for ActorCard — T-3, FR-1, NFR-1, NFR-3.
 *
 * Filter: `ActorCard` (matched via filename).
 *
 * Covers:
 *   (a) actor name (traderName) renders
 *   (b) role label renders via RoleBadge
 *   (c) region renders; district renders when present, absent when null
 *   (d) one crop chip per crops[] slug (≥2 crops — asserts each name)
 *   (e) no capacity line, however the actor is shaped (pabra-display-changes FR-5)
 *   (f) View Profile link href = /profile?id=<actor.id>
 *   (g) PII guard — no phone/email text in the rendered output (NFR-1)
 */

import React from 'react';
import { render, screen } from '@testing-library/react';
import ActorCard from './ActorCard';
import type { PublicActor } from '@/lib/api/actors';
import { ADDITIONAL_TYPE_LEAK, withStaleAdditionalTypes } from '@/test-utils/stale-additional-types';

// ── Fixtures ──────────────────────────────────────────────────────────────────

/** Actor with all optional fields populated, including district and ≥2 crops. */
const ACTOR_FULL: PublicActor = {
  id: 'actor-full',
  traderName: 'Dodoma Seeds Ltd',
  region: 'Dodoma',
  country: 'TZ',
  district: 'Dodoma Urban',
  traderType: 'seed_company',
  website: null,
  crops: ['sorghum', 'common_bean'],
  gps: { lat: -6.17, long: 35.74 },
  sex: null,
  otherCrops: null,
};

/** Actor with null-district and a single crop. */
const ACTOR_SPARSE: PublicActor = {
  id: 'actor-sparse',
  traderName: 'Mbeya Cooperative',
  region: 'Mbeya',
  country: 'TZ',
  district: null,
  traderType: 'cooperative',
  website: null,
  crops: ['groundnut'],
  gps: null,
  sex: null,
  otherCrops: null,
};

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('ActorCard', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  // ── (a) Actor name ─────────────────────────────────────────────────────────

  it('renders the actor traderName', () => {
    render(<ActorCard actor={ACTOR_FULL} />);

    expect(screen.getByText('Dodoma Seeds Ltd')).toBeInTheDocument();
  });

  it('renders the sparse actor name', () => {
    render(<ActorCard actor={ACTOR_SPARSE} />);

    expect(screen.getByText('Mbeya Cooperative')).toBeInTheDocument();
  });

  // ── (b) Role label (RoleBadge) ─────────────────────────────────────────────

  it('renders the role label via RoleBadge', () => {
    render(<ActorCard actor={ACTOR_FULL} />);

    // ROLES.seed_company.label = 'Seed Company'
    expect(screen.getByText('Seed Company')).toBeInTheDocument();
  });

  it('renders the cooperative role label', () => {
    render(<ActorCard actor={ACTOR_SPARSE} />);

    // ROLES.cooperative.label = 'Cooperative'
    expect(screen.getByText('Cooperative')).toBeInTheDocument();
  });

  // ── (c) Region and district ────────────────────────────────────────────────

  it('renders region · district when district is present', () => {
    render(<ActorCard actor={ACTOR_FULL} />);

    expect(screen.getByText('Dodoma, Tanzania · Dodoma Urban')).toBeInTheDocument();
  });

  it('renders only region when district is null (no null/undefined shown)', () => {
    render(<ActorCard actor={ACTOR_SPARSE} />);

    expect(screen.getByText('Mbeya, Tanzania')).toBeInTheDocument();
    // Must not display the word "null" or "undefined"
    expect(screen.queryByText(/null/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/undefined/i)).not.toBeInTheDocument();
  });

  // ── (d) Crop chips ─────────────────────────────────────────────────────────

  it('renders one crop chip per crops[] slug (multi-crop actor)', () => {
    render(<ActorCard actor={ACTOR_FULL} />);

    // ACTOR_FULL has ['sorghum', 'common_bean']
    expect(screen.getByText('Sorghum')).toBeInTheDocument();
    expect(screen.getByText('Common Bean')).toBeInTheDocument();
    // Groundnut is NOT in ACTOR_FULL
    expect(screen.queryByText('Groundnut')).not.toBeInTheDocument();
  });

  it('renders the single crop chip for a sparse actor', () => {
    render(<ActorCard actor={ACTOR_SPARSE} />);

    // ACTOR_SPARSE has ['groundnut']
    expect(screen.getByText('Groundnut')).toBeInTheDocument();
    expect(screen.queryByText('Sorghum')).not.toBeInTheDocument();
  });

  // ── (e) No capacity line ───────────────────────────────────────────────────

  it('renders no capacity line for a full actor', () => {
    render(<ActorCard actor={ACTOR_FULL} />);

    expect(screen.queryAllByText(/capacity/i)).toHaveLength(0);
  });

  it('renders no capacity line or "—" placeholder for a sparse actor', () => {
    render(<ActorCard actor={ACTOR_SPARSE} />);

    expect(screen.queryAllByText(/capacity/i)).toHaveLength(0);
    expect(screen.queryByText('—')).not.toBeInTheDocument();
  });

  it('ignores a stale capacityTons on the response', () => {
    render(<ActorCard actor={{ ...ACTOR_FULL, capacityTons: 500 } as PublicActor} />);

    expect(screen.queryAllByText(/500 t/)).toHaveLength(0);
    expect(screen.queryAllByText(/capacity/i)).toHaveLength(0);
  });

  // ── (f) View Profile link → /profile?id=<actor.id> ────────────────────────

  it('renders a View Profile link with href /profile?id=<actor.id>', () => {
    render(<ActorCard actor={ACTOR_FULL} />);

    const link = screen.getByRole('link', { name: /view profile for Dodoma Seeds Ltd/i });
    expect(link).toBeInTheDocument();
    expect(link).toHaveAttribute('href', '/profile?id=actor-full');
  });

  it('encodes the actor id correctly in the href', () => {
    render(<ActorCard actor={ACTOR_SPARSE} />);

    const link = screen.getByRole('link', { name: /view profile for Mbeya Cooperative/i });
    expect(link).toHaveAttribute('href', '/profile?id=actor-sparse');
  });

  // ── (g) PII guard — no phone/email ever rendered (NFR-1) ──────────────────

  it('does not render any phone or email text (PII guard)', () => {
    render(<ActorCard actor={ACTOR_FULL} />);

    // PublicActor carries no PII fields — guard at the test level.
    expect(screen.queryByText(/phone/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/email/i)).not.toBeInTheDocument();
  });

  it('does not render phone or email for the sparse actor (PII guard)', () => {
    render(<ActorCard actor={ACTOR_SPARSE} />);

    expect(screen.queryByText(/phone/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/email/i)).not.toBeInTheDocument();
  });
});

// ── Website in the role slot; additional types gone (pabra-display-changes T-6) ──

describe('ActorCard — website and additional types', () => {
  it('shows the website as a new-tab link below the main badge (FR-2 2.3)', () => {
    render(<ActorCard actor={{ ...ACTOR_FULL, website: 'https://www.dodoma-seeds.example.org/' }} />);
    const link = screen.getByRole('link', { name: /dodoma-seeds\.example\.org/ });
    expect(link).toHaveAttribute('href', 'https://www.dodoma-seeds.example.org/');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer nofollow');
    expect(screen.getByText('Seed Company')).toBeInTheDocument();
  });

  it('shows no additional type, "+N" or "Other types" for an actor that carries one (FR-3 3.4)', () => {
    render(<ActorCard actor={withStaleAdditionalTypes({ ...ACTOR_FULL, website: 'https://x.example.org' })} />);
    const text = screen.getByRole('article').textContent ?? '';
    expect(text).not.toMatch(ADDITIONAL_TYPE_LEAK);
    expect(screen.getByText('Seed Company')).toBeInTheDocument();
  });

  it('without a website: no website link or placeholder, main type still shown (FR-2 2.4)', () => {
    render(<ActorCard actor={withStaleAdditionalTypes(ACTOR_FULL)} />);
    expect(screen.getAllByRole('link')).toHaveLength(1); // View Profile only
    expect(screen.getByText('Seed Company')).toBeInTheDocument();
    expect(screen.queryByText(/opens in a new tab/)).not.toBeInTheDocument();
  });

  it('renders no link for an unsafe stored scheme (FR-2 2.5)', () => {
    render(<ActorCard actor={{ ...ACTOR_FULL, website: 'javascript:alert(1)' }} />);
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });
});
