/**
 * WebsiteLink — pabra-display-changes T-6, FR-2 2.3 / 2.4 / 2.5, design.md §5.1.
 *
 * Pure link component: renders nothing for null / a non-http(s) value, else a
 * new-tab anchor with the exact `rel` tokens. The `renderToString` case is the
 * map-popup path (LeafletMap serializes ActorPopup to static HTML, P-17).
 */

import React from 'react';
import { renderToString } from 'react-dom/server';
import { render, screen } from '@testing-library/react';
import WebsiteLink from './WebsiteLink';

describe('WebsiteLink', () => {
  it('renders nothing for null', () => {
    const { container } = render(<WebsiteLink website={null} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing for an empty or blank string', () => {
    expect(render(<WebsiteLink website="" />).container).toBeEmptyDOMElement();
    expect(render(<WebsiteLink website="   " />).container).toBeEmptyDOMElement();
  });

  it.each([
    ['a javascript: URL', 'javascript:alert(1)'],
    ['an ftp: URL', 'ftp://x.org'],
    ['a data: URL', 'data:text/html,<script>alert(1)</script>'],
    ['a schemeless host', 'seeds.example.org'],
    ['unparseable text', 'http://'],
  ])('renders nothing for %s (FR-2 2.5)', (_label, value) => {
    const { container } = render(<WebsiteLink website={value} />);
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('renders a new-tab anchor with the exact rel tokens (FR-2 2.3)', () => {
    render(<WebsiteLink website="https://www.seeds.example.org/about" />);
    const link = screen.getByRole('link');
    expect(link).toHaveAttribute('href', 'https://www.seeds.example.org/about');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer nofollow');
  });

  it('shows the host without "www." and keeps the full URL in title', () => {
    render(<WebsiteLink website="https://www.seeds.example.org/about" />);
    const link = screen.getByRole('link');
    expect(link).toHaveTextContent('seeds.example.org');
    expect(link).not.toHaveTextContent('www.');
    expect(link).not.toHaveTextContent('/about');
    expect(link).toHaveAttribute('title', 'https://www.seeds.example.org/about');
    expect(link).toHaveClass('truncate');
  });

  it('announces that it opens in a new tab', () => {
    render(<WebsiteLink website="http://seeds.example.org" />);
    const link = screen.getByRole('link', { name: /seeds\.example\.org \(opens in a new tab\)/ });
    expect(link.querySelector('.sr-only')).toHaveTextContent('(opens in a new tab)');
  });

  // jsdom cannot measure layout; this pins the class the capture check showed
  // is needed: the absolutely-positioned sr-only span must be clipped by the
  // truncating anchor, or a long website widens the whole page.
  it('is a positioned, truncating anchor, so its sr-only text cannot widen the page', () => {
    render(<WebsiteLink website="https://a-very-long-organisation-name.example.org/some/path" />);
    const link = screen.getByRole('link');
    expect(link).toHaveClass('relative', 'truncate', 'max-w-full');
  });

  it('serializes to static HTML with renderToString (the map popup path)', () => {
    const html = renderToString(<WebsiteLink website="https://seeds.example.org/" />);
    expect(html).toContain('<a ');
    expect(html).toContain('href="https://seeds.example.org/"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer nofollow"');
  });

  it('serializes to an empty string for an unsafe value', () => {
    expect(renderToString(<WebsiteLink website="javascript:alert(1)" />)).toBe('');
  });
});
