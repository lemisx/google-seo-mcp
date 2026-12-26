import type { ProfileConfig } from "../config/types.js";
import type {
  GscAnalyticsRow,
  GscClient,
  GscUrlInspectionResponse,
} from "../providers/gsc/client.js";
import type {
  PageSpeedClient,
  PsiResult,
  PsiStrategy,
} from "../providers/pagespeed/client.js";
import { getRecentDateRange } from "../utils/format.js";

export interface UrlHealthOptions {
  url: string;
  strategy?: PsiStrategy;
  days?: number;
  siteUrlOverride?: string;
}

export interface UrlHealthResult {
  url: string;
  strategy: PsiStrategy;
  dateRange: { startDate: string; endDate: string };
  inspection?: GscUrlInspectionResponse["inspectionResult"];
  inspectionError?: string;
  searchPerformance?: {
    clicks: number;
    impressions: number;
    ctr: number;
    position: number;
    topQueries: GscAnalyticsRow[];
  };
  searchPerformanceError?: string;
  pagespeed?: PsiResult;
  pagespeedError?: string;
  issues: string[];
}

export async function auditUrlHealth(
  gsc: GscClient,
  psi: PageSpeedClient,
  profile: ProfileConfig,
  options: UrlHealthOptions,
): Promise<UrlHealthResult> {
  const strategy: PsiStrategy = options.strategy ?? "mobile";
  const days = options.days ?? 28;
  const dateRange = getRecentDateRange(days);

  const hasGsc = Boolean(
    (options.siteUrlOverride ?? profile.gscSiteUrl) &&
      (profile.googleCredentialsPath || profile.googleCredentialsJson),
  );

  const [inspectionOutcome, perfOutcome, psiOutcome] = await Promise.allSettled([
    hasGsc
      ? gsc.inspectUrl(profile, options.url, {
          siteUrlOverride: options.siteUrlOverride,
        })
      : Promise.reject(new Error("GSC not configured for this profile")),
    hasGsc
      ? gsc.querySearchAnalytics(profile, {
          startDate: dateRange.startDate,
          endDate: dateRange.endDate,
          dimensions: ["query"],
          rowLimit: 10,
          filters: [
            {
              dimension: "page",
              operator: "equals",
              expression: options.url,
            },
          ],
          siteUrlOverride: options.siteUrlOverride,
        })
      : Promise.reject(new Error("GSC not configured for this profile")),
    psi.analyze(profile, { url: options.url, strategy }),
  ]);

  const result: UrlHealthResult = {
    url: options.url,
    strategy,
    dateRange,
    issues: [],
  };

  if (inspectionOutcome.status === "fulfilled") {
    result.inspection = inspectionOutcome.value.inspectionResult;
    const idx = result.inspection?.indexStatusResult;
    if (idx?.verdict && idx.verdict !== "PASS") {
      result.issues.push(
        `Index status is ${idx.verdict} (${idx.coverageState ?? "unknown coverage"})`,
      );
    }
    if (
      idx?.googleCanonical &&
      idx?.userCanonical &&
      idx.googleCanonical !== idx.userCanonical
    ) {
      result.issues.push(
        `Canonical mismatch: Google selected "${idx.googleCanonical}" vs user "${idx.userCanonical}"`,
      );
    }
  } else {
    result.inspectionError =
      inspectionOutcome.reason instanceof Error
        ? inspectionOutcome.reason.message
        : String(inspectionOutcome.reason);
  }

  if (perfOutcome.status === "fulfilled") {
    const rows = perfOutcome.value;
    const clicks = rows.reduce((sum, r) => sum + r.clicks, 0);
    const impressions = rows.reduce((sum, r) => sum + r.impressions, 0);
    const ctr = impressions > 0 ? clicks / impressions : 0;
    const weightedPos =
      impressions > 0
        ? rows.reduce((sum, r) => sum + r.position * r.impressions, 0) /
          impressions
        : 0;
    result.searchPerformance = {
      clicks,
      impressions,
      ctr,
      position: weightedPos,
      topQueries: rows.slice(0, 5),
    };
    if (impressions === 0) {
      result.issues.push(`Zero search impressions in the last ${days} days`);
    }
  } else {
    result.searchPerformanceError =
      perfOutcome.reason instanceof Error
        ? perfOutcome.reason.message
        : String(perfOutcome.reason);
  }

  if (psiOutcome.status === "fulfilled") {
    result.pagespeed = psiOutcome.value;
    const perfScore = psiOutcome.value.scores.performance;
    const seoScore = psiOutcome.value.scores.seo;
    if (typeof perfScore === "number" && perfScore < 70) {
      result.issues.push(
        `Low ${strategy} Lighthouse Performance score: ${perfScore}/100`,
      );
    }
    if (typeof seoScore === "number" && seoScore < 90) {
      result.issues.push(
        `Lighthouse SEO score below 90: ${seoScore}/100`,
      );
    }
    if (psiOutcome.value.fieldData.overallCategory === "SLOW") {
      result.issues.push("Real-user CrUX Core Web Vitals status is SLOW");
    }
  } else {
    result.pagespeedError =
      psiOutcome.reason instanceof Error
        ? psiOutcome.reason.message
        : String(psiOutcome.reason);
  }

  return result;
}
