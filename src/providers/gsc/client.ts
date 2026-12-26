import { GOOGLE_SCOPES, type TokenProvider } from "../../config/auth.js";
import type { ProfileConfig } from "../../config/types.js";
import { httpJson, type FetchLike } from "../../utils/http.js";

const GSC_BASE = "https://searchconsole.googleapis.com";

export type GscDimension = "query" | "page" | "country" | "device" | "date" | "searchAppearance";

export interface GscDimensionFilter {
  dimension: GscDimension;
  operator: "equals" | "notEquals" | "contains" | "notContains" | "includingRegex" | "excludingRegex";
  expression: string;
}

export interface GscSearchAnalyticsParams {
  startDate: string;
  endDate: string;
  dimensions?: GscDimension[];
  rowLimit?: number;
  startRow?: number;
  searchType?: "web" | "image" | "video" | "news" | "discover" | "googleNews";
  filters?: GscDimensionFilter[];
  siteUrlOverride?: string;
}

export interface GscAnalyticsRow {
  keys: string[];
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export interface GscSearchAnalyticsResponse {
  rows?: GscAnalyticsRow[];
  responseAggregationType?: string;
}

export interface GscUrlInspectionResponse {
  inspectionResult?: {
    inspectionResultLink?: string;
    indexStatusResult?: {
      verdict?: string;
      coverageState?: string;
      robotsTxtState?: string;
      indexingState?: string;
      lastCrawlTime?: string;
      pageFetchState?: string;
      googleCanonical?: string;
      userCanonical?: string;
      crawledAs?: string;
      sitemap?: string[];
    };
    mobileUsabilityResult?: {
      verdict?: string;
    };
    richResultsResult?: {
      verdict?: string;
      detectedItems?: Array<{ richResultType?: string }>;
    };
  };
}

export interface GscSitemapEntry {
  path?: string;
  lastSubmitted?: string;
  isPending?: boolean;
  isSitemapsIndex?: boolean;
  type?: string;
  lastDownloaded?: string;
  warnings?: string;
  errors?: string;
  contents?: Array<{ type?: string; submitted?: string; indexed?: string }>;
}

export interface GscSiteEntry {
  siteUrl: string;
  permissionLevel: string;
}

export class GscClient {
  constructor(
    private readonly tokenProvider: TokenProvider,
    private readonly fetchImpl?: FetchLike,
  ) {}

  private resolveSiteUrl(profile: ProfileConfig, override?: string): string {
    const siteUrl = override ?? profile.gscSiteUrl;
    if (!siteUrl) {
      throw new Error(
        `No gscSiteUrl configured for profile "${profile.name}". Set gscSiteUrl or pass siteUrl explicitly.`,
      );
    }
    return siteUrl;
  }

  async listSites(profile: ProfileConfig): Promise<GscSiteEntry[]> {
    const token = await this.tokenProvider.getAccessToken(profile, [
      GOOGLE_SCOPES.GSC_READONLY,
    ]);
    const res = await httpJson<{ siteEntry?: GscSiteEntry[] }>(
      `${GSC_BASE}/webmasters/v3/sites`,
      {
        provider: "GSC",
        headers: { Authorization: `Bearer ${token}` },
        fetchImpl: this.fetchImpl,
      },
    );
    return res.siteEntry ?? [];
  }

  async querySearchAnalytics(
    profile: ProfileConfig,
    params: GscSearchAnalyticsParams,
  ): Promise<GscAnalyticsRow[]> {
    const siteUrl = this.resolveSiteUrl(profile, params.siteUrlOverride);
    const token = await this.tokenProvider.getAccessToken(profile, [
      GOOGLE_SCOPES.GSC_READONLY,
    ]);

    const body: Record<string, unknown> = {
      startDate: params.startDate,
      endDate: params.endDate,
      dimensions: params.dimensions ?? ["query"],
      rowLimit: params.rowLimit ?? 25,
      startRow: params.startRow ?? 0,
      type: params.searchType ?? "web",
    };

    if (params.filters && params.filters.length > 0) {
      body.dimensionFilterGroups = [
        {
          groupType: "and",
          filters: params.filters,
        },
      ];
    }

    const res = await httpJson<GscSearchAnalyticsResponse>(
      `${GSC_BASE}/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`,
      {
        provider: "GSC",
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body,
        fetchImpl: this.fetchImpl,
      },
    );

    return res.rows ?? [];
  }

  async inspectUrl(
    profile: ProfileConfig,
    inspectionUrl: string,
    options: { languageCode?: string; siteUrlOverride?: string } = {},
  ): Promise<GscUrlInspectionResponse> {
    const siteUrl = this.resolveSiteUrl(profile, options.siteUrlOverride);
    const token = await this.tokenProvider.getAccessToken(profile, [
      GOOGLE_SCOPES.GSC_READONLY,
    ]);

    return httpJson<GscUrlInspectionResponse>(
      `${GSC_BASE}/v1/urlInspection/index:inspect`,
      {
        provider: "GSC",
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: {
          inspectionUrl,
          siteUrl,
          languageCode: options.languageCode ?? "en-US",
        },
        fetchImpl: this.fetchImpl,
      },
    );
  }

  async listSitemaps(
    profile: ProfileConfig,
    siteUrlOverride?: string,
  ): Promise<GscSitemapEntry[]> {
    const siteUrl = this.resolveSiteUrl(profile, siteUrlOverride);
    const token = await this.tokenProvider.getAccessToken(profile, [
      GOOGLE_SCOPES.GSC_READONLY,
    ]);

    const res = await httpJson<{ sitemap?: GscSitemapEntry[] }>(
      `${GSC_BASE}/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/sitemaps`,
      {
        provider: "GSC",
        headers: { Authorization: `Bearer ${token}` },
        fetchImpl: this.fetchImpl,
      },
    );
    return res.sitemap ?? [];
  }

  async submitSitemap(
    profile: ProfileConfig,
    feedpath: string,
    siteUrlOverride?: string,
  ): Promise<void> {
    const siteUrl = this.resolveSiteUrl(profile, siteUrlOverride);
    const token = await this.tokenProvider.getAccessToken(profile, [
      GOOGLE_SCOPES.GSC_WRITE,
    ]);

    await httpJson<Record<string, never>>(
      `${GSC_BASE}/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/sitemaps/${encodeURIComponent(feedpath)}`,
      {
        provider: "GSC",
        method: "PUT",
        headers: { Authorization: `Bearer ${token}` },
        fetchImpl: this.fetchImpl,
      },
    );
  }
}
