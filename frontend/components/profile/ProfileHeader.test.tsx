/**
 * ProfileHeader — website beside the main type, additional types gone
 * (pabra-display-changes T-6, FR-2 2.3/2.4/2.5, FR-3 3.4).
 */

import React from 'react';
import { render, screen } from '@testing-library/react';
import ProfileHeader from './ProfileHeader';
import { ACTOR_FULL } from './__fixtures__/actor';
import { ADDITIONAL_TYPE_LEAK, withStaleAdditionalTypes } from '@/test-utils/stale-additional-types';

describe('ProfileHeader — website and additional types', () => {
  it('shows the website as a new-tab link next to the main type (FR-2 2.3)', () => {
    render(<ProfileHeader actor={{ ...ACTOR_FULL, website: 'https://www.dodoma-seeds.example.org/' }} />);
    const link = screen.getByRole('link', { name: /dodoma-seeds\.example\.org/ });
    expect(link).toHaveAttribute('href', 'https://www.dodoma-seeds.example.org/');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer nofollow');
    expect(screen.getByText('Main type')).toBeInTheDocument();
    expect(screen.getByText('Seed Company')).toBeInTheDocument();
  });

  it('shows no additional type, "+N" or "Other types" for an actor that carries one (FR-3 3.4)', () => {
    const actor = withStaleAdditionalTypes({ ...ACTOR_FULL, website: 'https://dodoma-seeds.example.org/' });
    const { container } = render(<ProfileHeader actor={actor} />);
    expect(container.textContent).not.toMatch(ADDITIONAL_TYPE_LEAK);
    expect(screen.getByText('Seed Company')).toBeInTheDocument();
  });

  it('without a website: no link or placeholder, main type still shown (FR-2 2.4)', () => {
    render(<ProfileHeader actor={withStaleAdditionalTypes({ ...ACTOR_FULL, website: null })} />);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByText('Seed Company')).toBeInTheDocument();
    expect(screen.queryByText(/opens in a new tab/)).not.toBeInTheDocument();
  });

  it('renders no link for an unsafe stored scheme (FR-2 2.5)', () => {
    render(<ProfileHeader actor={{ ...ACTOR_FULL, website: 'javascript:alert(1)' }} />);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});
