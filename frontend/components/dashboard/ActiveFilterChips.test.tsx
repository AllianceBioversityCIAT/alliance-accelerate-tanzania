import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import ActiveFilterChips from './ActiveFilterChips';

describe('ActiveFilterChips — country', () => {
  it('shows the country by name, not by code', () => {
    render(<ActiveFilterChips filters={{ country: 'KE' }} onChange={jest.fn()} />);
    expect(screen.getByText('Country: Kenya')).toBeInTheDocument();
  });

  it('removing the country chip also clears the region that depended on it', () => {
    const onChange = jest.fn();
    render(
      <ActiveFilterChips filters={{ country: 'KE', region: 'Nakuru' }} onChange={onChange} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Remove filter Country: Kenya' }));
    expect(onChange).toHaveBeenCalledWith({ country: undefined, region: undefined, page: 1 });
  });

  it('"Clear all" clears the country too', () => {
    const onChange = jest.fn();
    render(<ActiveFilterChips filters={{ country: 'KE' }} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(onChange.mock.calls[0][0]).toMatchObject({ country: undefined, region: undefined });
  });
});

describe('ActiveFilterChips — capacity retired (pabra-display-changes FR-5 5.5)', () => {
  // A stale object (an old bookmark that slipped past the URL codec, or a test
  // fixture) still carrying the retired keys: the type no longer declares them,
  // so the cast is what lets the test send them.
  const STALE = { crop: 'sorghum', capacityMin: 50, capacityMax: 200 } as Record<string, unknown>;

  it('renders no capacity chip, even for stale capacityMin/capacityMax', () => {
    render(<ActiveFilterChips filters={STALE} onChange={jest.fn()} />);
    expect(screen.queryAllByText(/capacity/i)).toHaveLength(0);
    // The other filters still get their chip.
    expect(screen.getByText('Crop: Sorghum')).toBeInTheDocument();
  });

  it('renders the "no filters" line, not a chip, when only stale capacity keys are set', () => {
    render(<ActiveFilterChips filters={{ capacityMin: 5 } as Record<string, unknown>} onChange={jest.fn()} />);
    expect(screen.getByText(/No filters applied/i)).toBeInTheDocument();
  });

  it('"Clear all" does not name the retired keys', () => {
    const onChange = jest.fn();
    render(<ActiveFilterChips filters={{ crop: 'sorghum', role: 'cooperative' }} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(onChange.mock.calls[0][0]).not.toHaveProperty('capacityMin');
    expect(onChange.mock.calls[0][0]).not.toHaveProperty('capacityMax');
  });
});
