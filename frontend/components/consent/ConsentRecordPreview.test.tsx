import React from 'react';
import { render, screen } from '@testing-library/react';
import ConsentRecordPreview from './ConsentRecordPreview';
import { ACTOR_FULL } from '@/components/profile/__fixtures__/actor';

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
});
