/**
 * public-gps.ts — the frontend half of the approximate-public-GPS rule
 * (enhancement/approximate-public-gps FR-4, NFR-5; design.md §5.2 DD-4, JD-2).
 *
 * The API returns the centre of a `PUBLIC_GPS_CELL_DEGREES` cell, so several
 * actors can share one `gps`. This module separates those markers on the map
 * so each stays individually selectable, keeping every displayed position
 * inside the actor's cell.
 *
 * Pure over numbers and strings: it imports nothing from `leaflet`, `react`,
 * or any component (same seam discipline as `coordinates.ts`).
 */

/**
 * Cell size, in degrees, of the grid the backend rounds public points to.
 * MUST equal `PUBLIC_GPS_CELL_DEGREES` in `backend/src/common/pii-consent.policy.ts`;
 * `backend/src/common/public-gps-parity.spec.ts` reads this file and fails if they differ.
 */
export const PUBLIC_GPS_CELL_DEGREES = 0.1;

/** Ring-to-ring distance as a fraction of a cell. */
const SPREAD_STEP_CELLS = 0.15;

/** Spread step (degrees) at the default cell size; every distance below derives from the cell. */
export const SPREAD_STEP = SPREAD_STEP_CELLS * PUBLIC_GPS_CELL_DEGREES;

/** Concentric rings used at most: capacity 6 + 12 + 18 = 36 markers. Outer radius = 0.45 cells. */
export const MAX_RINGS = 3;

export interface SpreadInput {
  id: string;
  gps?: { lat: number; long: number } | null;
}

export interface DisplayPosition {
  lat: number;
  long: number;
}

/** Ordinal id comparison — not localeCompare, whose locale-dependent order would break the deterministic spread (FR-4 4.2). */
function compareIds(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * Returns the display position per actor id (actors without `gps` are omitted).
 *
 * Actors sharing an identical `gps` pair are sorted by `id` and placed on
 * concentric rings: ring k holds up to 6k markers at radius k × step, filled
 * inner to outer; the last occupied ring spaces its markers evenly over 360°.
 * Markers beyond MAX_RINGS capacity reuse ring-3 positions. A lone actor keeps
 * its point. No randomness: output depends only on ids and `gps`.
 *
 * `cell` defaults to PUBLIC_GPS_CELL_DEGREES; step is derived from it.
 */
export function spreadSharedPoints(
  actors: readonly SpreadInput[],
  cell: number = PUBLIC_GPS_CELL_DEGREES,
): Map<string, DisplayPosition> {
  const step = SPREAD_STEP_CELLS * cell;
  const groups = new Map<string, { id: string; lat: number; long: number }[]>();

  for (const actor of actors) {
    if (!actor.gps) continue;
    const { lat, long } = actor.gps;
    const groupKey = `${lat},${long}`;
    const group = groups.get(groupKey);
    const member = { id: actor.id, lat, long };
    if (group) group.push(member);
    else groups.set(groupKey, [member]);
  }

  const out = new Map<string, DisplayPosition>();

  for (const group of groups.values()) {
    if (group.length === 1) {
      out.set(group[0].id, { lat: group[0].lat, long: group[0].long });
      continue;
    }

    const sorted = [...group].sort((a, b) => compareIds(a.id, b.id));
    const { lat, long } = sorted[0];

    // Occupants per ring: fill inner to outer; overflow lands on the last ring.
    const occupants: number[] = [];
    let remaining = sorted.length;
    for (let ring = 1; ring <= MAX_RINGS && remaining > 0; ring += 1) {
      const taken = Math.min(remaining, 6 * ring);
      occupants.push(taken);
      remaining -= taken;
    }

    // Slots (ring index, slot index within the ring), in fill order.
    const slots: { ring: number; slot: number; of: number }[] = [];
    occupants.forEach((count, i) => {
      for (let slot = 0; slot < count; slot += 1) slots.push({ ring: i + 1, slot, of: count });
    });
    const lastRing = occupants.length;
    const lastRingCapacity = 6 * lastRing;

    sorted.forEach((member, index) => {
      const place =
        index < slots.length
          ? slots[index]
          : // Over capacity: reuse the (full) outer ring's positions.
            { ring: lastRing, slot: (index - slots.length) % lastRingCapacity, of: lastRingCapacity };
      const angle = (2 * Math.PI * place.slot) / place.of;
      const radius = place.ring * step;
      out.set(member.id, {
        lat: lat + radius * Math.sin(angle),
        long: long + radius * Math.cos(angle),
      });
    });
  }

  return out;
}
