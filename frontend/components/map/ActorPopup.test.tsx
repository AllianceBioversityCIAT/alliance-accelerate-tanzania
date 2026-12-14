/**
 * Unit tests for ActorPopup — T-3, FR-3, NFR-5.
 *
 * Filter: `ActorPopup` (matched via filename).
 *
 * Covers:
 *   (a) actor name (traderName) renders
 *   (b) role label renders via RoleBadge
 *   (c) region renders; district renders when present, absent when null
 *   (d) one crop chip per crops[] slug (≥2 crops — asserts each name)
 *   (e) no capacity line, however the actor is shaped (pabra-display-changes FR-5)
 *   (f) View Profile link exists with href = /profile?id=<id>
 *   (g) PII guard — no phone/email text in the rendered output (NFR-5)
 *
 * No Leaflet is rendered — ActorPopup is a pure React component.
 */

import React from 'react';
import { renderToString } from 'react-dom/server';
import { render, screen } from '@testing-library/react';
import ActorPopup from './ActorPopup';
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

describe('ActorPopup', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  // ── (a) Actor name ─────────────────────────────────────────────────────────

  it('renders the actor traderName', () => {
    render(<ActorPopup actor={ACTOR_FULL} />);

    expect(screen.getByText('Dodoma Seeds Ltd')).toBeInTheDocument();
  });

  // ── (b) Role label (RoleBadge) ─────────────────────────────────────────────

  it('renders the role label via RoleBadge', () => {
    render(<ActorPopup actor={ACTOR_FULL} />);

    // ROLES.seed_company.label = 'Seed Company'
    expect(screen.getByText('Seed Company')).toBeInTheDocument();
  });

  it('renders the cooperative role label', () => {
    render(<ActorPopup actor={ACTOR_SPARSE} />);

    // ROLES.cooperative.label = 'Cooperative'
    expect(screen.getByText('Cooperative')).toBeInTheDocument();
  });

  // ── (c) Region and district ────────────────────────────────────────────────

  it('renders region and district when district is present', () => {
    render(<ActorPopup actor={ACTOR_FULL} />);

    // Region + district are rendered together in the location paragraph.
    // Use getAllByText to handle the case where the region word also appears
    // in the actor name, and assert at least one match is the location row.
    const regionMatches = screen.getAllByText(/Dodoma/);
    expect(regionMatches.length).toBeGreaterThanOrEqual(1);
    // District text appears in exactly one element.
    expect(screen.getByText(/Dodoma Urban/)).toBeInTheDocument();
  });

  it('renders the location as "Region, Country" with the country by name', () => {
    render(<ActorPopup actor={{ ...ACTOR_FULL, country: 'KE', region: 'Nakuru' }} />);
    expect(screen.getByText(/Nakuru, Kenya/)).toBeInTheDocument();
  });

  it('renders only region when district is null', () => {
    render(<ActorPopup actor={ACTOR_SPARSE} />);

    // The region word appears at least once (could be in name and/or location row).
    const regionMatches = screen.getAllByText(/Mbeya/);
    expect(regionMatches.length).toBeGreaterThanOrEqual(1);
    // District is null — 'Dodoma Urban' should not appear in this render.
    expect(screen.queryByText(/Dodoma Urban/i)).not.toBeInTheDocument();
  });

  // ── (d) Crop chips ─────────────────────────────────────────────────────────

  it('renders one crop chip per crops[] slug (multi-crop actor)', () => {
    render(<ActorPopup actor={ACTOR_FULL} />);

    // ACTOR_FULL has ['sorghum', 'common_bean']
    expect(screen.getByText('Sorghum')).toBeInTheDocument();
    expect(screen.getByText('Common Bean')).toBeInTheDocument();
    // Groundnut is NOT in ACTOR_FULL — must be absent.
    expect(screen.queryByText('Groundnut')).not.toBeInTheDocument();
  });

  it('renders the single crop chip for a sparse actor', () => {
    render(<ActorPopup actor={ACTOR_SPARSE} />);

    // ACTOR_SPARSE has ['groundnut']
    expect(screen.getByText('Groundnut')).toBeInTheDocument();
    expect(screen.queryByText('Sorghum')).not.toBeInTheDocument();
  });

  // ── (e) No capacity line ───────────────────────────────────────────────────

  it('renders no capacity line for a full actor', () => {
    render(<ActorPopup actor={ACTOR_FULL} />);

    expect(screen.queryAllByText(/capacity/i)).toHaveLength(0);
  });

  it('renders no capacity line or "—" placeholder for a sparse actor', () => {
    render(<ActorPopup actor={ACTOR_SPARSE} />);

    expect(screen.queryAllByText(/capacity/i)).toHaveLength(0);
    expect(screen.queryByText('—')).not.toBeInTheDocument();
  });

  it('ignores a stale capacityTons on the response', () => {
    render(<ActorPopup actor={{ ...ACTOR_FULL, capacityTons: 500 } as PublicActor} />);

    expect(screen.queryAllByText(/500 t/)).toHaveLength(0);
    expect(screen.queryAllByText(/capacity/i)).toHaveLength(0);
  });

  // ── (f) View Profile link → /profile?id=<id> ──────────────────────────────

  it('renders a View Profile link deep-linking to /profile?id=<id>', () => {
    render(<ActorPopup actor={ACTOR_FULL} />);

    const link = screen.getByRole('link', { name: /view profile/i });
    expect(link).toBeInTheDocument();
    expect(link).toHaveAttribute('href', `/profile?id=${ACTOR_FULL.id}`);
  });

  /**
   * Guards the `!` in `!text-primary-fg`. This popup is injected into
   * Leaflet's DOM, where `leaflet.css`'s `.leaflet-container a { color:
   * #0078A8 }` (0,1,1) outranks Tailwind's `.text-primary-fg` (0,1,0) — so
   * without the important flag the label renders Leaflet blue on the dark
   * primary button.
   *
   * **This is a presence assertion, and presence is all it is (KZ-002).**
   * jsdom loads no stylesheet and resolves no cascade, so nothing here can
   * observe the rendered colour; a test claiming otherwise would pass with
   * the defect present. What it does buy is a tripwire on the one character
   * a future reader is most likely to delete as redundant.
   *
   * The colour itself was measured in headless Chrome against the real built
   * CSS bundle plus the real leaflet.css [2026-09-09]: with the `!`,
   * rgb(255,255,255); without it, rgb(0,120,168). On the button's
   * rgb(31,78,140) that is 8.31:1 versus 1.68:1 — the unfixed state failed
   * WCAG AA, so this is a contrast fix, not a preference.
   */
  it('keeps the important flag that defeats leaflet.css on the View Profile label', () => {
    render(<ActorPopup actor={ACTOR_FULL} />);

    const link = screen.getByRole('link', { name: /view profile/i });
    expect(link).toHaveClass('!text-primary-fg');
    // The token, never a hardcoded literal — no `text-white` here.
    expect(link.className).not.toMatch(/text-white|#fff/i);
  });

  // ── (g) PII guard — no phone/email ever rendered (NFR-5) ──────────────────

  it('does not render any phone or email text (PII guard)', () => {
    render(<ActorPopup actor={ACTOR_FULL} />);

    // PublicActor carries no PII fields — guard at the test level anyway.
    expect(screen.queryByText(/phone/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/email/i)).not.toBeInTheDocument();
  });

  it('does not render phone or email for the sparse actor (PII guard)', () => {
    render(<ActorPopup actor={ACTOR_SPARSE} />);

    expect(screen.queryByText(/phone/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/email/i)).not.toBeInTheDocument();
  });
});

describe('ActorPopup — website and additional types (pabra-display-changes T-6)', () => {
  it('shows the website as a new-tab link below the main badge (FR-2 2.3)', () => {
    render(<ActorPopup actor={{ ...ACTOR_FULL, website: 'https://www.dodoma-seeds.example.org/' }} />);
    const link = screen.getByRole('link', { name: /dodoma-seeds\.example\.org/ });
    expect(link).toHaveAttribute('href', 'https://www.dodoma-seeds.example.org/');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer nofollow');
    expect(screen.getByText('Seed Company')).toBeInTheDocument();
  });

  it('survives renderToString — the Leaflet popup path (P-17)', () => {
    const html = renderToString(<ActorPopup actor={{ ...ACTOR_FULL, website: 'https://dodoma-seeds.example.org/' }} />);
    expect(html).toContain('href="https://dodoma-seeds.example.org/"');
    expect(html).toContain('rel="noopener noreferrer nofollow"');
    expect(html).toContain('target="_blank"');
  });

  it('shows no additional type, "+N" or "Other types" for an actor that carries one (FR-3 3.4)', () => {
    const actor = withStaleAdditionalTypes({ ...ACTOR_FULL, website: 'https://dodoma-seeds.example.org/' });
    const { container } = render(<ActorPopup actor={actor} />);
    expect(container.textContent).not.toMatch(ADDITIONAL_TYPE_LEAK);
    expect(screen.getByText('Seed Company')).toBeInTheDocument();
  });

  it('without a website: no website link or placeholder, main type still shown (FR-2 2.4)', () => {
    render(<ActorPopup actor={withStaleAdditionalTypes(ACTOR_FULL)} />);
    expect(screen.getAllByRole('link')).toHaveLength(1); // View Profile only
    expect(screen.getByText('Seed Company')).toBeInTheDocument();
    expect(screen.queryByText(/opens in a new tab/)).not.toBeInTheDocument();
  });

  it('renders no link for an unsafe stored scheme (FR-2 2.5)', () => {
    render(<ActorPopup actor={{ ...ACTOR_FULL, website: 'ftp://x.org' }} />);
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });
});
