import { GOOGLE_SCOPES, type TokenProvider } from "../../config/auth.js";
import type { ProfileConfig } from "../../config/types.js";
import { httpJson, type FetchLike } from "../../utils/http.js";

const GA4_BASE = "https://analyticsdata.googleapis.com/v1beta";

export interface Ga4RunReportParams {
  startDate: string;
  endDate: string;
  dimensions: string[];
  metrics: string[];
  limit?: number;
  organicOnly?: boolean;
  propertyIdOverride?: string;
}

export interface Ga4ReportRow {
  dimensions: Record<string, string>;
  metrics: Record<string, number>;
}

export interface Ga4ReportResult {
  propertyId: string;
  rowCount: number;
  rows: Ga4ReportRow[];
}

interface Ga4RawReportResponse {
  dimensionHeaders?: Array<{ name: string }>;
  metricHeaders?: Array<{ name: string }>;
  rows?: Array<{
    dimensionValues?: Array<{ value: string }>;
    metricValues?: Array<{ value: string }>;
  }>;
  rowCount?: number;
}

export class Ga4Client {
  constructor(
    private readonly tokenProvider: TokenProvider,
    private readonly fetchImpl?: FetchLike,
  ) {}

  private resolvePropertyId(profile: ProfileConfig, override?: string): string {
    const raw = override ?? profile.ga4PropertyId;
    if (!raw) {
      throw new Error(
        `No ga4PropertyId configured for profile "${profile.name}". Set ga4PropertyId or pass propertyId explicitly.`,
      );
    }
    return raw.replace(/^properties\//, "");
  }

  private parseRows(
    res: Ga4RawReportResponse,
    fallbackDims: string[],
    fallbackMetrics: string[],
  ): Ga4ReportRow[] {
    const dimNames =
      res.dimensionHeaders?.map((h) => h.name) ?? fallbackDims;
    const metricNames =
      res.metricHeaders?.map((h) => h.name) ?? fallbackMetrics;

    return (res.rows ?? []).map((row) => {
      const dimensions: Record<string, string> = {};
      dimNames.forEach((name, idx) => {
        dimensions[name] = row.dimensionValues?.[idx]?.value ?? "";
      });

      const metrics: Record<string, number> = {};
      metricNames.forEach((name, idx) => {
        const val = Number(row.metricValues?.[idx]?.value ?? 0);
        metrics[name] = Number.isFinite(val) ? val : 0;
      });

      return { dimensions, metrics };
    });
  }

  async runReport(
    profile: ProfileConfig,
    params: Ga4RunReportParams,
  ): Promise<Ga4ReportResult> {
    const propertyId = this.resolvePropertyId(
      profile,
      params.propertyIdOverride,
    );
    const token = await this.tokenProvider.getAccessToken(profile, [
      GOOGLE_SCOPES.GA4_READONLY,
    ]);

    const body: Record<string, unknown> = {
      dateRanges: [{ startDate: params.startDate, endDate: params.endDate }],
      dimensions: params.dimensions.map((name) => ({ name })),
      metrics: params.metrics.map((name) => ({ name })),
      limit: String(params.limit ?? 25),
      orderBys: [
        {
          metric: { metricName: params.metrics[0] },
          desc: true,
        },
      ],
    };

    if (params.organicOnly) {
      body.dimensionFilter = {
        filter: {
          fieldName: "sessionDefaultChannelGroup",
          stringFilter: {
            matchType: "EXACT",
            value: "Organic Search",
          },
        },
      };
    }

    const res = await httpJson<Ga4RawReportResponse>(
      `${GA4_BASE}/properties/${encodeURIComponent(propertyId)}:runReport`,
      {
        provider: "GA4",
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body,
        fetchImpl: this.fetchImpl,
      },
    );

    const rows = this.parseRows(res, params.dimensions, params.metrics);
    return {
      propertyId,
      rowCount: res.rowCount ?? rows.length,
      rows,
    };
  }

  async runRealtimeReport(
    profile: ProfileConfig,
    options: { limit?: number; propertyIdOverride?: string } = {},
  ): Promise<Ga4ReportResult> {
    const propertyId = this.resolvePropertyId(
      profile,
      options.propertyIdOverride,
    );
    const token = await this.tokenProvider.getAccessToken(profile, [
      GOOGLE_SCOPES.GA4_READONLY,
    ]);

    const dimensions = ["unifiedScreenName", "country"];
    const metrics = ["activeUsers", "screenPageViews"];

    const res = await httpJson<Ga4RawReportResponse>(
      `${GA4_BASE}/properties/${encodeURIComponent(propertyId)}:runRealtimeReport`,
      {
        provider: "GA4",
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: {
          dimensions: dimensions.map((name) => ({ name })),
          metrics: metrics.map((name) => ({ name })),
          limit: String(options.limit ?? 20),
        },
        fetchImpl: this.fetchImpl,
      },
    );

    const rows = this.parseRows(res, dimensions, metrics);
    return {
      propertyId,
      rowCount: res.rowCount ?? rows.length,
      rows,
    };
  }
}
