'use client';

// LeafletMap — the actual client-only Leaflet map (DD-1, NFR-1).
// This module is the dynamic-import target from ActorMap.tsx; Leaflet and its
// CSS are imported HERE so they stay out of the static bundle (NFR-1).
//
// Seed-map spec's T-3 additions (pins/popup/legend — that spec's FR-2, FR-3,
// FR-5 partial, FR-6, NFR-4). Unrelated to enhancement/map-coordinate-picker's
// own T-3, which built CoordinatePickerMap.tsx and imports the shared constants
// from ./map-constants:
//   - Role-colored divIcon markers (one per actor with gps).
//     Color via CSS custom-property inline style (purge-proof, token-compliant NFR-4).
//   - Marker click → onSelectActor(actor.id) + opens popup.
//   - Popup content = renderToString(<ActorPopup>) (static HTML, no PII).
//   - Fly-to on selectedActorId change (motion-reduce guarded — NFR-3).
//   - MapLegend overlay rendered via a Leaflet custom Control.
//   - Marker layer group: cleared + rebuilt when actors prop changes.
//
// Original seed-map spec's T-2 baseline remains (unrelated to
// enhancement/map-coordinate-picker's own T-2, `map-constants.ts`, below):
//   - OSM TileLayer, Africa bounds, container aria-label (NFR-3).
//   - useRef + useEffect lifecycle (init once, remove on unmount).

import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import React, { useEffect, useRef } from 'react';
import { renderToString } from 'react-dom/server';
import type { PublicActor } from '@/lib/api/actors';
import type { TraderType } from '@/lib/content/roles';
import { ROLE_CSS_VAR } from './RoleBadge';
import ActorPopup from './ActorPopup';
import MapLegend from './MapLegend';
import {
  AFRICA_BOUNDS,
  OSM_TILE_URL,
  OSM_ATTRIBUTION,
  PUBLIC_MAP_MAX_ZOOM,
  ACTOR_ZOOM,
  FIT_MAX_ZOOM,
} from './map-constants';
import { countryBounds } from '@/lib/content/countries';
import { spreadSharedPoints } from '@/lib/geo/public-gps';

// ── Constants ────────────────────────────────────────────────────────────────

// FIT_MAX_ZOOM / ACTOR_ZOOM / PUBLIC_MAP_MAX_ZOOM live in ./map-constants.
const FIT_PADDING: L.PointExpression = [40, 40];

// ── Marker helpers ────────────────────────────────────────────────────────────

/**
 * Creates a role-colored divIcon for a given traderType.
 *
 * Color strategy (NFR-4 / "divIcon purge" concern):
 *   We use `style="background: var(--<token>)"` with the CSS custom property
 *   from ROLE_CSS_VAR, NOT a Tailwind class. This is purge-proof because the
 *   divIcon HTML string is injected at runtime and is not scanned by Tailwind.
 *   The CSS variables are defined in globals.css (@layer base) and always
 *   present in the browser regardless of Tailwind purge.
 *   No raw hex values — only CSS var references (token-compliant).
 *
 * Accessible name: the `title` attribute on the outer div surfaces the actor
 * name to screen readers via the marker's accessible label (NFR-3).
 */
function buildDivIcon(actor: PublicActor): L.DivIcon {
  const cssVar  = ROLE_CSS_VAR[actor.traderType as TraderType] ?? '--color-muted';
  const bgStyle = `background: var(${cssVar})`;
  // Encode the actor name for safe embedding in HTML attribute.
  const safeName = actor.traderName.replace(/"/g, '&quot;');

  return L.divIcon({
    // NFR-3: title used as the marker's accessible label.
    html: `
      <div
        title="${safeName}"
        aria-label="${safeName}"
        style="
          ${bgStyle};
          width: 14px;
          height: 14px;
          border-radius: 50%;
          border: 2px solid var(--color-surface);
          box-shadow: var(--shadow-sm);
        "
      ></div>
    `.trim(),
    className: '',      // Clear Leaflet's default white box background.
    iconSize:    [18, 18],
    iconAnchor:  [9, 9],
    popupAnchor: [0, -12],
  });
}

/**
 * Renders the popup HTML for an actor using ActorPopup.
 * renderToString is appropriate here: the popup content is static (no
 * browser-only hooks needed), and Leaflet manages the DOM node itself.
 */
function buildPopupContent(actor: PublicActor): string {
  return renderToString(React.createElement(ActorPopup, { actor }));
}

// ── Legend Control ────────────────────────────────────────────────────────────

/**
 * Adds the MapLegend as a custom Leaflet Control so it lives within the Leaflet
 * DOM tree (respects z-index stacking, pointer events, etc.).
 *
 * renderToString is used for the same reason as popups — static HTML, no hooks.
 */
function addLegendControl(map: L.Map): L.Control {
  const LegendControl = L.Control.extend({
    options: { position: 'bottomleft' as L.ControlPosition },
    onAdd() {
      const container = L.DomUtil.create('div', '');
      container.innerHTML = renderToString(React.createElement(MapLegend));
      // Prevent map drag/click from passing through the legend panel.
      L.DomEvent.disableClickPropagation(container);
      L.DomEvent.disableScrollPropagation(container);
      return container;
    },
  });
  const control = new LegendControl();
  control.addTo(map);
  return control;
}

// ── Props ─────────────────────────────────────────────────────────────────────

export interface LeafletMapProps {
  /** Actors to plot. Those without gps are skipped (list-only — T-4 scope). */
  actors: PublicActor[];
  /**
   * Currently selected actor ID (forwarded from page via ActorMap).
   * When set, the map flies to that actor's pin and opens its popup (FR-5 partial).
   */
  selectedActorId: string | null;
  /**
   * Callback fired when a pin is clicked — updates page-level selectedActorId.
   */
  onSelectActor: (id: string | null) => void;
  /** Country filter; when set the view frames that country (and any actor outside it). */
  country?: string;
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function LeafletMap({
  actors,
  selectedActorId,
  onSelectActor,
  country,
}: LeafletMapProps) {
  const containerRef   = useRef<HTMLDivElement | null>(null);
  const mapRef         = useRef<L.Map | null>(null);
  // Stable marker layer group — rebuilt when actors change.
  const markerGroupRef = useRef<L.LayerGroup | null>(null);
  // Map: actorId → marker, so we can locate a marker by selectedActorId.
  const markerMapRef   = useRef<Map<string, L.Marker>>(new Map());

  // ── Map initialization (runs once) ──────────────────────────────────────────
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      // map-constants.ts exports plain readonly tuples
      // (enhancement/map-coordinate-picker FR-8) so the
      // module stays importable without pulling in `leaflet`; Leaflet's own
      // LatLngExpression/LatLngBoundsExpression types are structurally
      // identical but declared mutable, so we spread into fresh mutable
      // tuples here rather than loosen the shared module's contract.
      maxBounds: AFRICA_BOUNDS.map((corner) => [...corner]) as L.LatLngBoundsExpression,
      maxBoundsViscosity: 0.85,
      // Public points are approximate (cell centres): never resolve buildings.
      maxZoom: PUBLIC_MAP_MAX_ZOOM,
    });
    map.fitBounds(AFRICA_BOUNDS.map((corner) => [...corner]) as L.LatLngBoundsExpression);

    // OSM raster tile layer (NFR-4: OSM attribution required).
    L.tileLayer(OSM_TILE_URL, {
      attribution: OSM_ATTRIBUTION,
      maxZoom: 18,
    }).addTo(map);

    // T-9: Leaflet's default attribution control sits bottom-right, where the
    // fixed consent banner (z-[1100]) can occlude it — a licensing control,
    // not decoration (design.md §5.4). Top-right is the only free corner:
    // the zoom control holds top-left, MapLegend holds bottom-left.
    map.attributionControl.setPosition('topright');

    // Create the marker layer group (cleared + repopulated in the actors effect).
    const group = L.layerGroup().addTo(map);
    markerGroupRef.current = group;

    // Add the legend control (FR-2, FR-6).
    addLegendControl(map);

    mapRef.current = map;

    // Capture ref values at effect-run time for safe use in cleanup
    // (react-hooks/exhaustive-deps: ref.current may change before cleanup fires).
    const markerMap = markerMapRef.current;

    return () => {
      map.remove();
      mapRef.current         = null;
      markerGroupRef.current = null;
      markerMap.clear();
    };
  }, []); // Only once — bounds are constants.

  // ── Marker layer (rebuilt when actors changes) ───────────────────────────────
  useEffect(() => {
    const map   = mapRef.current;
    const group = markerGroupRef.current;
    if (!map || !group) return;

    // Clear previous markers.
    group.clearLayers();
    markerMapRef.current.clear();

    // Actors sharing an approximate point are fanned out inside their cell so
    // each stays selectable (FR-4); framing (fitBounds) keeps using `gps`.
    const displayPositions = spreadSharedPoints(actors);

    // Add one marker per actor that has valid GPS data.
    actors
      .filter((a) => a.gps != null)
      .forEach((actor) => {
        const position = displayPositions.get(actor.id) ?? actor.gps!;
        const latlng: L.LatLngExpression = [position.lat, position.long];

        const marker = L.marker(latlng, {
          icon:  buildDivIcon(actor),
          // `title` provides the native browser tooltip and is used by some
          // assistive technologies as the marker's accessible name (NFR-3).
          title: actor.traderName,
          alt:   actor.traderName,
        });

        // Bind popup with rendered ActorPopup HTML.
        marker.bindPopup(buildPopupContent(actor), {
          // Widen the default popup slightly to fit the ActorPopup card.
          maxWidth: 240,
          // Keep popup DOM accessible by allowing focus within it.
          autoPan: true,
        });

        // On click: update page-level selection AND open popup.
        marker.on('click', () => {
          onSelectActor(actor.id);
          marker.openPopup();
        });

        markerMapRef.current.set(actor.id, marker);
        group.addLayer(marker);
      });
  }, [actors, onSelectActor]); // Rebuild whenever the actors array reference changes.

  // ── Fit the view to the displayed actors (re-fits when the filtered set changes) ──
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const points = actors
      .filter((a) => a.gps != null)
      .map((a) => [a.gps!.lat, a.gps!.long] as L.LatLngTuple);
    const frame = countryBounds(country);
    if (frame) {
      const bounds = L.latLngBounds(frame.map((corner) => [...corner]) as L.LatLngTuple[]);
      points.forEach((point) => bounds.extend(point));
      map.fitBounds(bounds, { padding: FIT_PADDING });
      return;
    }
    if (points.length === 0) {
      map.fitBounds(AFRICA_BOUNDS.map((corner) => [...corner]) as L.LatLngBoundsExpression);
      return;
    }
    map.fitBounds(L.latLngBounds(points), { padding: FIT_PADDING, maxZoom: FIT_MAX_ZOOM });
  }, [actors, country]);

  // ── Fly-to on selection change (FR-5 partial, NFR-3 motion-reduce) ───────────
  useEffect(() => {
    const map    = mapRef.current;
    if (!map || selectedActorId == null) return;

    const marker = markerMapRef.current.get(selectedActorId);
    if (!marker) return;

    const latlng = marker.getLatLng();

    // Respect user's motion-preference setting (NFR-3 / prefers-reduced-motion).
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      // Instant jump — no animation.
      map.setView(latlng, ACTOR_ZOOM);
    } else {
      // Smooth fly-to.
      map.flyTo(latlng, ACTOR_ZOOM);
    }

    // Open the popup after positioning the view.
    marker.openPopup();
  }, [selectedActorId]);

  // ── Render ────────────────────────────────────────────────────────────────────
  return (
    // h-full + min-h-[480px]: ensures the map region has a concrete height (NFR-2).
    // w-full: map fills its horizontal space in the two-region layout.
    // relative: required for the MapLegend Leaflet control z-index context.
    // Tokens drive any chrome — no raw hex (NFR-4).
    <div
      ref={containerRef}
      className="relative h-full min-h-[480px] w-full"
      // NFR-3: non-decorative interactive region — accessible label for screen readers.
      aria-label="Map of seed-system actors"
      // role="application" tells assistive technology this is an interactive
      // region with its own keyboard interaction model (Leaflet pan/zoom).
      role="application"
    />
  );
}
