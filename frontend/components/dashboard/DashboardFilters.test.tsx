/**
 * Unit tests for DashboardFilters — T-10, FR-2, FR-3, NFR-4, design.md §5.3.
 *
 * Filter: `DashboardFilters` (matched via filename).
 *
 * Covers:
 *   (a) Changing the crop select calls onChange with { crop: <slug>, page: 1 } merged.
 *   (b) The capacity range control is gone, and the remaining filters still
 *       combine with AND (pabra-display-changes FR-5 5.5).
 *   (c) Every control has an associated accessible label (queried by label text).
 */

import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import DashboardFilters from './DashboardFilters';
import type { ActorsQuery } from '@/lib/api/actors';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const EMPTY_FILTERS: ActorsQuery = {};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Renders DashboardFilters with the given filters and returns a Jest mock
 * function pre-wired as the onChange handler.
 */
function setup(filters: ActorsQuery = EMPTY_FILTERS) {
  const onChange = jest.fn();
  render(<DashboardFilters filters={filters} onChange={onChange} />);
  return { onChange };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('DashboardFilters', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  // ── (a) Crop select ──────────────────────────────────────────────────────

  describe('(a) crop select', () => {
    it('calls onChange with { crop: slug, page: 1 } merged when a crop is selected', () => {
      const { onChange } = setup({ region: 'Arusha', page: 3 });

      const cropSelect = screen.getByLabelText('Filter by crop');
      fireEvent.change(cropSelect, { target: { value: 'sorghum' } });

      expect(onChange).toHaveBeenCalledTimes(1);
      const nextQuery: ActorsQuery = onChange.mock.calls[0][0];
      // Crop slug set
      expect(nextQuery.crop).toBe('sorghum');
      // Page reset to 1
      expect(nextQuery.page).toBe(1);
      // Pre-existing filters preserved
      expect(nextQuery.region).toBe('Arusha');
    });

    it('clears crop (undefined) when "All crops" is selected', () => {
      const { onChange } = setup({ crop: 'groundnut' });

      const cropSelect = screen.getByLabelText('Filter by crop');
      fireEvent.change(cropSelect, { target: { value: '' } });

      expect(onChange).toHaveBeenCalledTimes(1);
      const nextQuery: ActorsQuery = onChange.mock.calls[0][0];
      expect(nextQuery.crop).toBeUndefined();
      expect(nextQuery.page).toBe(1);
    });

    it('calls onChange with common_bean slug', () => {
      const { onChange } = setup();

      fireEvent.change(screen.getByLabelText('Filter by crop'), {
        target: { value: 'common_bean' },
      });

      expect(onChange.mock.calls[0][0].crop).toBe('common_bean');
    });
  });

  // ── (b) No capacity control; remaining filters still AND ─────────────────

  describe('(b) no capacity control, remaining filters still combine', () => {
    it('renders no capacity input or clear button', () => {
      setup();
      expect(screen.queryAllByLabelText(/capacity/i)).toHaveLength(0);
      expect(screen.queryAllByText(/capacity/i)).toHaveLength(0);
      expect(screen.queryByRole('button', { name: /capacity/i })).not.toBeInTheDocument();
    });

    it('keeps the other active filters when one filter changes (AND)', () => {
      const { onChange } = setup({ crop: 'sorghum', country: 'TZ', search: 'seed' });

      fireEvent.change(screen.getByLabelText('Filter by actor type'), {
        target: { value: 'cooperative' },
      });

      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange.mock.calls[0][0]).toEqual({
        crop: 'sorghum',
        country: 'TZ',
        search: 'seed',
        role: 'cooperative',
        page: 1,
      });
    });
  });

  // ── (c) Accessible labels ────────────────────────────────────────────────

  describe('(c) every control has an accessible label', () => {
    beforeEach(() => {
      setup();
    });

    it('has an accessible label for the crop select', () => {
      expect(screen.getByLabelText('Filter by crop')).toBeInTheDocument();
    });

    it('has accessible labels for the country and region selects', () => {
      expect(screen.getByLabelText(/^country$/i)).toBeInTheDocument();
      expect(screen.getByLabelText(/^region$/i)).toBeInTheDocument();
    });

    it('has an accessible label for the district input', () => {
      expect(screen.getByLabelText('Filter by district')).toBeInTheDocument();
    });

    it('has an accessible label for the actor type select', () => {
      expect(screen.getByLabelText('Filter by actor type')).toBeInTheDocument();
    });

    it('has an accessible label for the search input', () => {
      expect(screen.getByLabelText('Search actors by name')).toBeInTheDocument();
    });
  });

  // ── Additional integration ───────────────────────────────────────────────

  describe('additional filter integration', () => {
    it('sets the region and its country, and resets the page, when a region is picked with no country', async () => {
      const user = userEvent.setup();
      const { onChange } = setup({ page: 5 });

      await user.click(screen.getByLabelText(/^region$/i));
      await user.click(screen.getByRole('option', { name: 'Dodoma (Tanzania)' }));

      expect(onChange.mock.calls[0][0]).toMatchObject({ country: 'TZ', region: 'Dodoma', page: 1 });
    });

    it('clears a region that does not belong to the newly chosen country', async () => {
      const user = userEvent.setup();
      const { onChange } = setup({ country: 'TZ', region: 'Dodoma', page: 5 });

      await user.click(screen.getByLabelText(/^country$/i));
      await user.click(screen.getByRole('option', { name: 'Kenya' }));

      expect(onChange.mock.calls[0][0]).toMatchObject({ country: 'KE', region: undefined, page: 1 });
    });

    it('calls onChange with role set and page reset when actor type is selected', () => {
      const { onChange } = setup();

      fireEvent.change(screen.getByLabelText('Filter by actor type'), {
        target: { value: 'cooperative' },
      });

      expect(onChange.mock.calls[0][0].role).toBe('cooperative');
      expect(onChange.mock.calls[0][0].page).toBe(1);
    });

    it('calls onChange with search set when search input changes', () => {
      const { onChange } = setup();

      fireEvent.change(screen.getByLabelText('Search actors by name'), {
        target: { value: 'TARI' },
      });

      expect(onChange.mock.calls[0][0].search).toBe('TARI');
      expect(onChange.mock.calls[0][0].page).toBe(1);
    });

    it('clears search to undefined for empty search input', () => {
      const { onChange } = setup({ search: 'TARI' });

      fireEvent.change(screen.getByLabelText('Search actors by name'), {
        target: { value: '' },
      });

      expect(onChange.mock.calls[0][0].search).toBeUndefined();
    });

    it('calls onChange with district set when district input changes', () => {
      const { onChange } = setup();

      fireEvent.change(screen.getByLabelText('Filter by district'), {
        target: { value: 'Moshi' },
      });

      expect(onChange.mock.calls[0][0].district).toBe('Moshi');
      expect(onChange.mock.calls[0][0].page).toBe(1);
    });

    it('clears role to undefined when "All types" is selected', () => {
      const { onChange } = setup({ role: 'ngo' });

      fireEvent.change(screen.getByLabelText('Filter by actor type'), {
        target: { value: '' },
      });

      expect(onChange.mock.calls[0][0].role).toBeUndefined();
    });
  });
});
