import type { ProfileConfig } from "../config/types.js";
import type { GscClient } from "../providers/gsc/client.js";
import { getPreviousDateRange, getRecentDateRange } from "../utils/format.js";

export interface TrafficDropItem {
  key: string;
  previousClicks: number;
  currentClicks: number;
  clickDiff: number;
  clickDropPct: number;
  previousImpressions: number;
  currentImpressions: number;
  previousPosition: number;
  currentPosition: number;
  positionChange: number;
}

export interface DetectDropsOptions {
  days?: number;
  dimension?: "page" | "query";
  minPreviousClicks?: number;
  limit?: number;
  siteUrlOverride?: string;
}

export interface DetectDropsResult {
  dimension: "page" | "query";
  currentRange: { startDate: string; endDate: string };
  previousRange: { startDate: string; endDate: string };
  drops: TrafficDropItem[];
}

export async function detectTrafficDrops(
  gsc: GscClient,
  profile: ProfileConfig,
  options: DetectDropsOptions = {},
): Promise<DetectDropsResult> {
  const days = options.days ?? 28;
  const dimension = options.dimension ?? "page";
  const minPreviousClicks = options.minPreviousClicks ?? 10;
  const limit = options.limit ?? 20;

  const currentRange = getRecentDateRange(days);
  const previousRange = getPreviousDateRange(currentRange);

  const [currentRows, previousRows] = await Promise.all([
    gsc.querySearchAnalytics(profile, {
      startDate: currentRange.startDate,
      endDate: currentRange.endDate,
      dimensions: [dimension],
      rowLimit: 500,
      siteUrlOverride: options.siteUrlOverride,
    }),
    gsc.querySearchAnalytics(profile, {
      startDate: previousRange.startDate,
      endDate: previousRange.endDate,
      dimensions: [dimension],
      rowLimit: 500,
      siteUrlOverride: options.siteUrlOverride,
    }),
  ]);

  const currentMap = new Map(
    currentRows.map((row) => [row.keys[0] ?? "", row]),
  );

  const drops: TrafficDropItem[] = [];
  for (const prev of previousRows) {
    if (prev.clicks < minPreviousClicks) continue;
    const key = prev.keys[0] ?? "";
    const curr = currentMap.get(key);
    const currentClicks = curr?.clicks ?? 0;
    const clickDiff = currentClicks - prev.clicks;
    if (clickDiff >= 0) continue;

    const clickDropPct = (clickDiff / prev.clicks) * 100;
    const currentPosition = curr?.position ?? 0;
    const positionChange =
      currentPosition > 0 ? currentPosition - prev.position : 0;

    drops.push({
      key,
      previousClicks: prev.clicks,
      currentClicks,
      clickDiff,
      clickDropPct,
      previousImpressions: prev.impressions,
      currentImpressions: curr?.impressions ?? 0,
      previousPosition: prev.position,
      currentPosition,
      positionChange,
    });
  }

  drops.sort((a, b) => a.clickDiff - b.clickDiff);

  return {
    dimension,
    currentRange,
    previousRange,
    drops: drops.slice(0, limit),
  };
}
