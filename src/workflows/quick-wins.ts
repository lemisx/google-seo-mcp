import type { ProfileConfig } from "../config/types.js";
import type { GscClient } from "../providers/gsc/client.js";
import { getRecentDateRange } from "../utils/format.js";

export interface QuickWinItem {
  query: string;
  page: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
  expectedCtr: number;
  estimatedClickUpside: number;
  reason: "striking_distance" | "low_ctr";
}

export interface FindQuickWinsOptions {
  days?: number;
  minImpressions?: number;
  minPosition?: number;
  maxPosition?: number;
  limit?: number;
  siteUrlOverride?: string;
}

export interface FindQuickWinsResult {
  dateRange: { startDate: string; endDate: string };
  totalScanned: number;
  opportunities: QuickWinItem[];
}

/**
 * Rough organic CTR curve benchmark by rounded rank position (1..15).
 */
function benchmarkCtrForPosition(position: number): number {
  const rank = Math.max(1, Math.min(15, Math.round(position)));
  const curve: Record<number, number> = {
    1: 0.28,
    2: 0.15,
    3: 0.11,
    4: 0.08,
    5: 0.065,
    6: 0.05,
    7: 0.04,
    8: 0.032,
    9: 0.026,
    10: 0.022,
    11: 0.015,
    12: 0.012,
    13: 0.01,
    14: 0.009,
    15: 0.008,
  };
  return curve[rank] ?? 0.01;
}

export async function findQuickWins(
  gsc: GscClient,
  profile: ProfileConfig,
  options: FindQuickWinsOptions = {},
): Promise<FindQuickWinsResult> {
  const days = options.days ?? 28;
  const minImpressions = options.minImpressions ?? 100;
  const minPosition = options.minPosition ?? 4;
  const maxPosition = options.maxPosition ?? 15;
  const limit = options.limit ?? 20;

  const dateRange = getRecentDateRange(days);
  const rows = await gsc.querySearchAnalytics(profile, {
    startDate: dateRange.startDate,
    endDate: dateRange.endDate,
    dimensions: ["query", "page"],
    rowLimit: 500,
    siteUrlOverride: options.siteUrlOverride,
  });

  const opportunities: QuickWinItem[] = [];

  for (const row of rows) {
    if (row.impressions < minImpressions) continue;
    const query = row.keys[0] ?? "";
    const page = row.keys[1] ?? "";

    const isStrikingDistance =
      row.position >= minPosition && row.position <= maxPosition;
    const expectedCtr = benchmarkCtrForPosition(row.position);
    const isLowCtrTop10 = row.position <= 10 && row.ctr < expectedCtr * 0.65;

    if (!isStrikingDistance && !isLowCtrTop10) continue;

    // Target CTR if promoted into top 3 (for striking distance) or benchmark (for low CTR)
    const targetCtr = isStrikingDistance
      ? Math.max(expectedCtr, 0.08)
      : expectedCtr;
    const upside = Math.max(
      0,
      Math.round(row.impressions * Math.max(0, targetCtr - row.ctr)),
    );

    opportunities.push({
      query,
      page,
      clicks: row.clicks,
      impressions: row.impressions,
      ctr: row.ctr,
      position: row.position,
      expectedCtr,
      estimatedClickUpside: upside,
      reason: isStrikingDistance ? "striking_distance" : "low_ctr",
    });
  }

  opportunities.sort((a, b) => b.estimatedClickUpside - a.estimatedClickUpside);

  return {
    dateRange,
    totalScanned: rows.length,
    opportunities: opportunities.slice(0, limit),
  };
}
