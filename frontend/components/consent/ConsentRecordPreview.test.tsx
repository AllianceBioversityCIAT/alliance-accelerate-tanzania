import React from 'react';
import { render, screen } from '@testing-library/react';
import ConsentRecordPreview from './ConsentRecordPreview';
import { ACTOR_FULL } from '@/components/profile/__fixtures__/actor';
import { ADDITIONAL_TYPE_LEAK, withStaleAdditionalTypes } from '@/test-utils/stale-additional-types';

describe('ConsentRecordPreview', () => {
  it('shows the country by name next to the region', () => {
    render(<ConsentRecordPreview record={{ ...ACTOR_FULL, country: 'KE', region: 'Nakuru' }} />);
    expect(screen.getByText('Country').nextElementSibling).toHaveTextContent('Kenya');
    expect(screen.getByText('Region').nextElementSibling).toHaveTextContent('Nakuru');
  });

  it('shows no coordinates although the record carries a non-null gps', () => {
    const record = { ...ACTOR_FULL, gps: { lat: -3.3869, long: 36.683 } };
    const { container } = render(<ConsentRecordPreview record={record} />);
    expect(screen.queryByText('Coordinates')).not.toBeInTheDocument();
    expect(container.textContent).not.toMatch(/°/);
    expect(screen.getByText('Country')).toBeInTheDocument();
  });

  // ── Website in place of the other types (pabra-display-changes T-6) ─────────

  it('shows the website as a plain-text "Website" row, not a link (FR-2 2.3)', () => {
    render(<ConsentRecordPreview record={{ ...ACTOR_FULL, website: 'https://www.dodoma-seeds.example.org/' }} />);
    expect(screen.getByText('Website').nextElementSibling).toHaveTextContent('https://www.dodoma-seeds.example.org/');
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('shows no additional type, "+N" or "Other types" row for a record that carries one (FR-3 3.4)', () => {
    const record = withStaleAdditionalTypes({ ...ACTOR_FULL, website: 'https://dodoma-seeds.example.org/' });
    const { container } = render(<ConsentRecordPreview record={record} />);
    // "Other crops" is a different, kept row; the leak pattern's "other types" is not it.
    expect(container.textContent).not.toMatch(ADDITIONAL_TYPE_LEAK);
    expect(screen.queryByText('Other types')).not.toBeInTheDocument();
    expect(screen.getByText('Type').nextElementSibling).toHaveTextContent('Seed Company');
  });

  it('without a website: no Website row, no empty label, and the main type still shows (FR-2 2.4)', () => {
    render(<ConsentRecordPreview record={withStaleAdditionalTypes({ ...ACTOR_FULL, website: null })} />);
    expect(screen.queryByText('Website')).not.toBeInTheDocument();
    expect(screen.getByText('Type').nextElementSibling).toHaveTextContent('Seed Company');
  });
});
