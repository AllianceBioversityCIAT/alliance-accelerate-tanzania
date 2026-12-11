/**
 * ActorListItem — website beside the main type, additional types gone
 * (pabra-display-changes T-6, FR-2 2.3/2.4/2.5, FR-3 3.4).
 *
 * The link is a SIBLING of the item's <button>: an anchor inside a button is
 * nested interactive content, and clicking it must not select the actor.
 */

import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import ActorListItem from './ActorListItem';
import type { PublicActor } from '@/lib/api/actors';
import { ADDITIONAL_TYPE_LEAK, withStaleAdditionalTypes } from '@/test-utils/stale-additional-types';

const ACTOR: PublicActor = {
  id: 'actor-1',
  traderName: 'Dodoma Seeds Ltd',
  region: 'Dodoma',
  country: 'TZ',
  district: 'Dodoma Urban',
  traderType: 'seed_company',
  website: null,
  capacityTons: 500,
  crops: ['sorghum'],
  gps: { lat: -6.17, long: 35.74 },
  sex: null,
  otherCrops: null,
};

function renderItem(actor: PublicActor, onSelect = jest.fn()) {
  return render(
    <ul>
      <ActorListItem actor={actor} selected={false} onSelect={onSelect} />
    </ul>,
  );
}

describe('ActorListItem — website and additional types', () => {
  it('shows the website as a new-tab link (FR-2 2.3)', () => {
    renderItem({ ...ACTOR, website: 'https://www.dodoma-seeds.example.org/' });
    const link = screen.getByRole('link', { name: /dodoma-seeds\.example\.org/ });
    expect(link).toHaveAttribute('href', 'https://www.dodoma-seeds.example.org/');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer nofollow');
  });

  it('keeps the link outside the select button and does not select on click', () => {
    const onSelect = jest.fn();
    renderItem({ ...ACTOR, website: 'https://dodoma-seeds.example.org/' }, onSelect);
    const link = screen.getByRole('link');
    expect(screen.getByRole('button')).not.toContainElement(link);
    fireEvent.click(link);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('shows no additional type, "+N" or "Other types" for an actor that carries one (FR-3 3.4)', () => {
    renderItem(withStaleAdditionalTypes({ ...ACTOR, website: 'https://dodoma-seeds.example.org/' }));
    expect(screen.getByRole('listitem').textContent).not.toMatch(ADDITIONAL_TYPE_LEAK);
    expect(screen.getByText('Seed Company')).toBeInTheDocument();
  });

  it('without a website: no link or placeholder, main type still shown (FR-2 2.4)', () => {
    renderItem(withStaleAdditionalTypes(ACTOR));
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByText('Seed Company')).toBeInTheDocument();
    expect(screen.queryByText(/opens in a new tab/)).not.toBeInTheDocument();
  });

  it('renders no link for an unsafe stored scheme (FR-2 2.5)', () => {
    renderItem({ ...ACTOR, website: 'javascript:alert(1)' });
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});
