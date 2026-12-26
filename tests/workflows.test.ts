import { describe, expect, it, vi } from "vitest";
import type { ProfileConfig } from "../src/config/types.js";
import type { GscClient } from "../src/providers/gsc/client.js";
import type { PageSpeedClient } from "../src/providers/pagespeed/client.js";
import { findQuickWins } from "../src/workflows/quick-wins.js";
import { detectTrafficDrops } from "../src/workflows/traffic-drops.js";
import { auditUrlHealth } from "../src/workflows/url-health.js";

const profile: ProfileConfig = {
  name: "acme",
  gscSiteUrl: "sc-domain:acme.example",
  googleCredentialsPath: "/tmp/acme.json",
};

describe("composite SEO workflows", () => {
  it("finds striking-distance and low-CTR quick wins sorted by estimated click upside", async () => {
    const mockGsc = {
      querySearchAnalytics: vi.fn(async () => [
        {
          keys: ["striking query", "https://acme.example/guide"],
          clicks: 25,
          impressions: 2000,
          ctr: 0.0125,
          position: 7.4,
        },
        {
          keys: ["already winning", "https://acme.example/top"],
          clicks: 400,
          impressions: 1000,
          ctr: 0.4,
          position: 1.2,
        },
        {
          keys: ["low ctr top 3", "https://acme.example/pricing"],
          clicks: 15,
          impressions: 1000,
          ctr: 0.015,
          position: 2.1,
        },
      ]),
    } as unknown as GscClient;

    const result = await findQuickWins(mockGsc, profile, { minImpressions: 100 });
    expect(result.opportunities).toHaveLength(2);
    expect(result.opportunities[0]?.query).toBe("striking query");
    expect(result.opportunities[0]?.reason).toBe("striking_distance");
    expect(result.opportunities[1]?.query).toBe("low ctr top 3");
    expect(result.opportunities[1]?.reason).toBe("low_ctr");
  });

  it("detects period-over-period traffic drops sorted by largest click loss", async () => {
    const mockGsc = {
      querySearchAnalytics: vi
        .fn()
        // First call: current period
        .mockResolvedValueOnce([
          {
            keys: ["https://acme.example/drop"],
            clicks: 40,
            impressions: 800,
            ctr: 0.05,
            position: 9.2,
          },
          {
            keys: ["https://acme.example/grow"],
            clicks: 200,
            impressions: 2000,
            ctr: 0.1,
            position: 3.1,
          },
        ])
        // Second call: previous period
        .mockResolvedValueOnce([
          {
            keys: ["https://acme.example/drop"],
            clicks: 140,
            impressions: 1600,
            ctr: 0.0875,
            position: 4.5,
          },
          {
            keys: ["https://acme.example/grow"],
            clicks: 100,
            impressions: 1500,
            ctr: 0.066,
            position: 5.0,
          },
        ]),
    } as unknown as GscClient;

    const result = await detectTrafficDrops(mockGsc, profile, {
      dimension: "page",
      minPreviousClicks: 10,
    });

    expect(result.drops).toHaveLength(1);
    expect(result.drops[0]?.key).toBe("https://acme.example/drop");
    expect(result.drops[0]?.clickDiff).toBe(-100);
  });

  it("combines GSC inspection, traffic, and PageSpeed into unified URL health issues", async () => {
    const mockGsc = {
      inspectUrl: vi.fn(async () => ({
        inspectionResult: {
          indexStatusResult: {
            verdict: "NEUTRAL",
            coverageState: "Crawled - currently not indexed",
            googleCanonical: "https://acme.example/other",
            userCanonical: "https://acme.example/target",
          },
        },
      })),
      querySearchAnalytics: vi.fn(async () => []),
    } as unknown as GscClient;

    const mockPsi = {
      analyze: vi.fn(async () => ({
        url: "https://acme.example/target",
        finalUrl: "https://acme.example/target",
        strategy: "mobile" as const,
        scores: { performance: 54, seo: 85, accessibility: 90, bestPractices: 95 },
        labMetrics: { lcp: "4.1 s", cls: "0.05" },
        fieldData: { overallCategory: "SLOW" },
        opportunities: [],
      })),
    } as unknown as PageSpeedClient;

    const health = await auditUrlHealth(mockGsc, mockPsi, profile, {
      url: "https://acme.example/target",
    });

    expect(health.issues.length).toBeGreaterThanOrEqual(4);
    expect(health.issues.some((i) => i.includes("Index status"))).toBe(true);
    expect(health.issues.some((i) => i.includes("Canonical mismatch"))).toBe(true);
    expect(health.issues.some((i) => i.includes("Performance score"))).toBe(true);
    expect(health.issues.some((i) => i.includes("CrUX"))).toBe(true);
  });
});
