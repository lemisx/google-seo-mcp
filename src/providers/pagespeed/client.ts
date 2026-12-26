import type { ProfileConfig } from "../../config/types.js";
import { httpJson, type FetchLike } from "../../utils/http.js";

const PSI_ENDPOINT =
  "https://www.googleapis.com/pagespeedonline/v5/runPagespeed";

export type PsiStrategy = "mobile" | "desktop";
export type PsiCategory = "performance" | "seo" | "accessibility" | "best-practices";

export interface PsiAnalyzeParams {
  url: string;
  strategy?: PsiStrategy;
  categories?: PsiCategory[];
  locale?: string;
}

export interface PsiOpportunity {
  id: string;
  title: string;
  displayValue?: string;
  savingsMs?: number;
  savingsBytes?: number;
}

export interface PsiCruxMetric {
  percentile?: number;
  category?: string;
}

export interface PsiResult {
  url: string;
  finalUrl: string;
  strategy: PsiStrategy;
  fetchedAt?: string;
  scores: {
    performance?: number;
    seo?: number;
    accessibility?: number;
    bestPractices?: number;
  };
  labMetrics: {
    lcp?: string;
    fcp?: string;
    tbt?: string;
    cls?: string;
    speedIndex?: string;
  };
  fieldData: {
    overallCategory?: string;
    lcpMs?: PsiCruxMetric;
    inpMs?: PsiCruxMetric;
    cls?: PsiCruxMetric;
    ttfbMs?: PsiCruxMetric;
  };
  opportunities: PsiOpportunity[];
}

interface RawPsiResponse {
  id?: string;
  analysisUTCTimestamp?: string;
  loadingExperience?: {
    overall_category?: string;
    metrics?: Record<string, { percentile?: number; category?: string }>;
  };
  lighthouseResult?: {
    finalUrl?: string;
    categories?: Record<string, { score?: number | null }>;
    audits?: Record<
      string,
      {
        id?: string;
        title?: string;
        score?: number | null;
        displayValue?: string;
        details?: {
          type?: string;
          overallSavingsMs?: number;
          overallSavingsBytes?: number;
        };
      }
    >;
  };
}

function toScore100(score?: number | null): number | undefined {
  if (typeof score !== "number") return undefined;
  return Math.round(score * 100);
}

export class PageSpeedClient {
  constructor(private readonly fetchImpl?: FetchLike) {}

  async analyze(
    profile: ProfileConfig,
    params: PsiAnalyzeParams,
  ): Promise<PsiResult> {
    const strategy: PsiStrategy = params.strategy ?? "mobile";
    const categories: PsiCategory[] = params.categories ?? [
      "performance",
      "seo",
      "accessibility",
      "best-practices",
    ];

    const search = new URLSearchParams();
    search.set("url", params.url);
    search.set("strategy", strategy);
    if (params.locale) {
      search.set("locale", params.locale);
    }
    for (const cat of categories) {
      search.append("category", cat);
    }
    if (profile.pagespeedApiKey) {
      search.set("key", profile.pagespeedApiKey);
    }

    const raw = await httpJson<RawPsiResponse>(
      `${PSI_ENDPOINT}?${search.toString()}`,
      {
        provider: "PageSpeed",
        timeoutMs: 60_000,
        fetchImpl: this.fetchImpl,
      },
    );

    const lh = raw.lighthouseResult;
    const audits = lh?.audits ?? {};
    const cruxMetrics = raw.loadingExperience?.metrics ?? {};

    const opportunities: PsiOpportunity[] = Object.entries(audits)
      .filter(([, audit]) => {
        const hasSavings =
          (audit.details?.overallSavingsMs ?? 0) > 0 ||
          (audit.details?.overallSavingsBytes ?? 0) > 0;
        return hasSavings && (audit.score === null || (audit.score ?? 1) < 0.9);
      })
      .map(([id, audit]) => ({
        id,
        title: audit.title ?? id,
        displayValue: audit.displayValue,
        savingsMs: audit.details?.overallSavingsMs,
        savingsBytes: audit.details?.overallSavingsBytes,
      }))
      .sort((a, b) => (b.savingsMs ?? 0) - (a.savingsMs ?? 0))
      .slice(0, 8);

    return {
      url: params.url,
      finalUrl: lh?.finalUrl ?? params.url,
      strategy,
      fetchedAt: raw.analysisUTCTimestamp,
      scores: {
        performance: toScore100(lh?.categories?.performance?.score),
        seo: toScore100(lh?.categories?.seo?.score),
        accessibility: toScore100(lh?.categories?.accessibility?.score),
        bestPractices: toScore100(lh?.categories?.["best-practices"]?.score),
      },
      labMetrics: {
        lcp: audits["largest-contentful-paint"]?.displayValue,
        fcp: audits["first-contentful-paint"]?.displayValue,
        tbt: audits["total-blocking-time"]?.displayValue,
        cls: audits["cumulative-layout-shift"]?.displayValue,
        speedIndex: audits["speed-index"]?.displayValue,
      },
      fieldData: {
        overallCategory: raw.loadingExperience?.overall_category,
        lcpMs: cruxMetrics["LARGEST_CONTENTFUL_PAINT_MS"],
        inpMs: cruxMetrics["INTERACTION_TO_NEXT_PAINT"],
        cls: cruxMetrics["CUMULATIVE_LAYOUT_SHIFT_SCORE"],
        ttfbMs: cruxMetrics["EXPERIMENTAL_TIME_TO_FIRST_BYTE"],
      },
      opportunities,
    };
  }
}
