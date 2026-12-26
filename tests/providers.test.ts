import { describe, expect, it, vi } from "vitest";
import type { TokenProvider } from "../src/config/auth.js";
import type { ProfileConfig } from "../src/config/types.js";
import { Ga4Client } from "../src/providers/ga4/client.js";
import { GscClient } from "../src/providers/gsc/client.js";
import { IndexNowClient } from "../src/providers/indexnow/client.js";
import { PageSpeedClient } from "../src/providers/pagespeed/client.js";
import { redactUrlSecrets } from "../src/utils/http.js";

const mockTokenProvider: TokenProvider = {
  getAccessToken: vi.fn(async () => "fake-bearer-token"),
};

const sampleProfile: ProfileConfig = {
  name: "acme",
  siteUrl: "https://acme.example",
  gscSiteUrl: "sc-domain:acme.example",
  ga4PropertyId: "123456789",
  googleCredentialsPath: "/tmp/acme.json",
  pagespeedApiKey: "secret-psi-key",
  indexNowKey: "abcdef123456",
};

describe("providers", () => {
  it("redacts sensitive query parameters from URLs", () => {
    const clean = redactUrlSecrets(
      "https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=https://a.com&key=supersecret",
    );
    expect(clean).toContain("key=REDACTED");
    expect(clean).not.toContain("supersecret");
  });

  it("queries GSC search analytics with proper URL encoding and auth header", async () => {
    const mockFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          rows: [
            {
              keys: ["best seo mcp"],
              clicks: 42,
              impressions: 1000,
              ctr: 0.042,
              position: 5.3,
            },
          ],
        }),
        { status: 200 },
      ),
    );

    const gsc = new GscClient(mockTokenProvider, mockFetch as unknown as typeof fetch);
    const rows = await gsc.querySearchAnalytics(sampleProfile, {
      startDate: "2026-11-01",
      endDate: "2026-11-28",
      dimensions: ["query"],
    });

    expect(rows).toHaveLength(1);
    expect(rows[0]?.clicks).toBe(42);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [calledUrl, init] = mockFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(calledUrl).toContain("sc-domain%3Aacme.example");
    expect((init.headers as Record<string, string>).Authorization).toBe(
      "Bearer fake-bearer-token",
    );
  });

  it("parses GA4 organic report rows into typed dimensions and metrics", async () => {
    const mockFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          dimensionHeaders: [{ name: "landingPagePlusQueryString" }],
          metricHeaders: [{ name: "sessions" }, { name: "engagementRate" }],
          rows: [
            {
              dimensionValues: [{ value: "/blog/seo-guide" }],
              metricValues: [{ value: "320" }, { value: "0.68" }],
            },
          ],
          rowCount: 1,
        }),
        { status: 200 },
      ),
    );

    const ga4 = new Ga4Client(mockTokenProvider, mockFetch as unknown as typeof fetch);
    const result = await ga4.runReport(sampleProfile, {
      startDate: "28daysAgo",
      endDate: "yesterday",
      dimensions: ["landingPagePlusQueryString"],
      metrics: ["sessions", "engagementRate"],
      organicOnly: true,
    });

    expect(result.propertyId).toBe("123456789");
    expect(result.rows[0]?.dimensions.landingPagePlusQueryString).toBe(
      "/blog/seo-guide",
    );
    expect(result.rows[0]?.metrics.sessions).toBe(320);
    expect(result.rows[0]?.metrics.engagementRate).toBe(0.68);
  });

  it("extracts Lighthouse scores, CrUX metrics, and opportunities from PageSpeed Insights", async () => {
    const mockFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          loadingExperience: {
            overall_category: "FAST",
            metrics: {
              LARGEST_CONTENTFUL_PAINT_MS: { percentile: 1850, category: "FAST" },
              INTERACTION_TO_NEXT_PAINT: { percentile: 110, category: "FAST" },
            },
          },
          lighthouseResult: {
            finalUrl: "https://acme.example/",
            categories: {
              performance: { score: 0.92 },
              seo: { score: 0.98 },
              accessibility: { score: 0.95 },
              "best-practices": { score: 1 },
            },
            audits: {
              "largest-contentful-paint": { displayValue: "1.9 s" },
              "render-blocking-resources": {
                title: "Eliminate render-blocking resources",
                score: 0.4,
                displayValue: "Potential savings of 420 ms",
                details: { overallSavingsMs: 420 },
              },
            },
          },
        }),
        { status: 200 },
      ),
    );

    const psi = new PageSpeedClient(mockFetch as unknown as typeof fetch);
    const res = await psi.analyze(sampleProfile, {
      url: "https://acme.example/",
      strategy: "mobile",
    });

    expect(res.scores.performance).toBe(92);
    expect(res.scores.seo).toBe(98);
    expect(res.fieldData.overallCategory).toBe("FAST");
    expect(res.fieldData.lcpMs?.percentile).toBe(1850);
    expect(res.opportunities[0]?.id).toBe("render-blocking-resources");
  });

  it("validates same-host constraint in IndexNowClient and submits batch", async () => {
    const mockFetch = vi.fn(async () => new Response("", { status: 200 }));
    const indexNow = new IndexNowClient(mockFetch as unknown as typeof fetch);

    await expect(
      indexNow.submitUrls(sampleProfile, [
        "https://acme.example/a",
        "https://other.example/b",
      ]),
    ).rejects.toThrow(/same host/);

    const result = await indexNow.submitUrls(sampleProfile, [
      "https://acme.example/a",
      "https://acme.example/b",
    ]);

    expect(result.accepted).toBe(true);
    expect(result.submittedCount).toBe(2);
    expect(result.keyLocation).toBe("https://acme.example/abcdef123456.txt");
  });
});
