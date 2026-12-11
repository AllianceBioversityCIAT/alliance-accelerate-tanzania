/**
 * Pure aggregation functions for the Discovery Dashboard.
 *
 * FR-4, FR-5, OQ-3, design.md §5.5 — spec: dashboard/discovery-dashboard.
 *
 * NO React, NO fetch, NO I/O. Takes a PublicActor[] and returns
 * dashboard-ready KPIs + chart series. Safe for empty / null-heavy input.
 */

import type { PublicActor } from '@/lib/api/actors';

// ── Output types ────────────────────────────────────────────────────────────

export interface DashboardSeriesPoint {
  label: string;
  value: number;
}

export interface DashboardKpis {
  /** actors.length — all actors. */
  matchingCount: number;
  /** Distinct non-empty region count across all actors. */
  regionsCovered: number;
  /** Distinct traderType count across all actors. */
  actorTypes: number;
}

export interface DashboardAggregate {
  kpis: DashboardKpis;
  /**
   * Actor count per crop slug; only crops that actually occur are included,
   * desc by value. An actor counts toward each of its listed crops.
   */
  byCrop: DashboardSeriesPoint[];
  /** Actor count per traderType, desc by value. */
  byType: DashboardSeriesPoint[];
}

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Sort a DashboardSeriesPoint[] descending by value, in-place. */
function sortDesc(series: DashboardSeriesPoint[]): DashboardSeriesPoint[] {
  return series.sort((a, b) => b.value - a.value);
}

// ── Main export ───────────────────────────────────────────────────────────────

/**
 * Aggregate a list of public actors into dashboard KPIs and chart series.
 *
 * Empty input → all zeros / empty arrays, never throws.
 */
export function aggregate(actors: PublicActor[]): DashboardAggregate {
  // Accumulators
  const regionSet = new Set<string>();
  const typeSet = new Set<string>();
  const cropCount = new Map<string, number>();
  const typeCount = new Map<string, number>();

  for (const actor of actors) {
    // --- Distinct sets (all actors) ---
    if (actor.region && actor.region.trim() !== '') {
      regionSet.add(`${actor.country}|${actor.region}`);
    }
    // Main type only: the public no longer sees additional types, so neither
    // the type chart nor the "Actor types" KPI counts them (pabra-display-changes FR-3 3.3).
    const types = [actor.traderType];
    for (const t of types) typeSet.add(t);

    // --- byType (all actors) ---
    // One bar count per actor's main type, so the bars sum to the total.
    for (const t of types) typeCount.set(t, (typeCount.get(t) ?? 0) + 1);

    // --- byCrop (all actors, multi-crop) ---
    for (const crop of actor.crops) {
      cropCount.set(crop, (cropCount.get(crop) ?? 0) + 1);
    }
  }

  // --- KPIs ---
  const kpis: DashboardKpis = {
    matchingCount: actors.length,
    regionsCovered: regionSet.size,
    actorTypes: typeSet.size,
  };

  // --- Series ---
  const byCrop: DashboardSeriesPoint[] = sortDesc(
    Array.from(cropCount.entries()).map(([label, value]) => ({ label, value })),
  );

  const byType: DashboardSeriesPoint[] = sortDesc(
    Array.from(typeCount.entries()).map(([label, value]) => ({ label, value })),
  );

  return { kpis, byCrop, byType };
}
