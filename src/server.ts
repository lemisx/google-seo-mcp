import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { GoogleTokenProvider, type TokenProvider } from "./config/auth.js";
import {
  getProfileCapabilities,
  resolveProfile,
} from "./config/profiles.js";
import type { AppConfig } from "./config/types.js";
import { Ga4Client } from "./providers/ga4/client.js";
import { GscClient } from "./providers/gsc/client.js";
import { IndexNowClient } from "./providers/indexnow/client.js";
import { PageSpeedClient } from "./providers/pagespeed/client.js";
import {
  formatDelta,
  formatNumber,
  formatPercent,
  getRecentDateRange,
  markdownTable,
  toToolError,
  toToolResponse,
} from "./utils/format.js";
import type { FetchLike } from "./utils/http.js";
import { findQuickWins } from "./workflows/quick-wins.js";
import { detectTrafficDrops } from "./workflows/traffic-drops.js";
import { auditUrlHealth } from "./workflows/url-health.js";

export const SERVER_VERSION = "0.1.0";

export interface CreateServerDeps {
  tokenProvider?: TokenProvider;
  fetchImpl?: FetchLike;
}

function assertWritesAllowed(config: AppConfig, action: string): void {
  if (!config.allowWrites) {
    throw new Error(
      `Write action "${action}" is disabled in read-only mode. Start the server with --allow-writes or set SEO_MCP_ALLOW_WRITES=true to enable write operations.`,
    );
  }
}

export function createGoogleSeoMcpServer(
  config: AppConfig,
  deps: CreateServerDeps = {},
): McpServer {
  const tokenProvider = deps.tokenProvider ?? new GoogleTokenProvider();
  const gsc = new GscClient(tokenProvider, deps.fetchImpl);
  const ga4 = new Ga4Client(tokenProvider, deps.fetchImpl);
  const psi = new PageSpeedClient(deps.fetchImpl);
  const indexNow = new IndexNowClient(deps.fetchImpl);

  const server = new McpServer({
    name: "google-seo-mcp",
    version: SERVER_VERSION,
  });

  // ---------------------------------------------------------------------------
  // 1. Profile Discovery
  // ---------------------------------------------------------------------------
  server.tool(
    "seo_list_profiles",
    "List all configured client/site profiles and their enabled capabilities (GSC, GA4, PageSpeed, IndexNow). Credentials are never exposed.",
    {},
    async () => {
      try {
        const entries = Object.values(config.profiles).map((p) => {
          const caps = getProfileCapabilities(p, config.allowWrites);
          return {
            profile: p.name,
            isDefault: config.defaultProfile === p.name,
            siteUrl: p.siteUrl ?? "-",
            gscSiteUrl: p.gscSiteUrl ?? "-",
            ga4PropertyId: p.ga4PropertyId ?? "-",
            capabilities: caps,
          };
        });

        const table = markdownTable(
          ["Profile", "Default", "GSC", "GA4", "PageSpeed", "IndexNow", "Writes"],
          entries.map((e) => [
            e.profile,
            e.isDefault ? "Yes" : "",
            e.capabilities.gsc ? "Ready" : "Off",
            e.capabilities.ga4 ? "Ready" : "Off",
            "Ready",
            e.capabilities.indexnow ? "Ready" : "Off",
            e.capabilities.writesAllowed ? "Enabled" : "Read-only",
          ]),
        );

        const summary = [
          `### Configured SEO Profiles (source: \`${config.source}\`)`,
          table,
        ].join("\n\n");

        return toToolResponse(summary, entries, false);
      } catch (err) {
        return toToolError(err);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // 2. Google Search Console Tools
  // ---------------------------------------------------------------------------
  server.tool(
    "gsc_list_sites",
    "List all Google Search Console properties accessible by the selected profile's credentials.",
    {
      profile: z.string().optional().describe("Profile name (optional if defaultProfile is set)"),
      raw: z.boolean().optional().describe("Include raw JSON payload"),
    },
    async ({ profile: profileName, raw }) => {
      try {
        const profile = resolveProfile(config, profileName);
        const sites = await gsc.listSites(profile);
        const table =
          sites.length > 0
            ? markdownTable(
                ["Site URL", "Permission Level"],
                sites.map((s) => [s.siteUrl, s.permissionLevel]),
              )
            : "_No verified Search Console properties found for these credentials._";
        return toToolResponse(
          `### Search Console Properties (${profile.name})\n\n${table}`,
          sites,
          raw,
        );
      } catch (err) {
        return toToolError(err);
      }
    },
  );

  server.tool(
    "gsc_search_analytics",
    "Query Google Search Console clicks, impressions, CTR, and average position by query, page, country, device, or date.",
    {
      profile: z.string().optional().describe("Profile name"),
      siteUrl: z.string().optional().describe("Override GSC site URL (e.g. sc-domain:example.com)"),
      startDate: z.string().optional().describe("YYYY-MM-DD (defaults to last 28 days)"),
      endDate: z.string().optional().describe("YYYY-MM-DD (defaults to 2 days ago)"),
      days: z.number().int().min(1).max(480).optional().describe("Lookback days if startDate/endDate omitted (default 28)"),
      dimensions: z
        .array(z.enum(["query", "page", "country", "device", "date", "searchAppearance"]))
        .optional()
        .describe("Dimensions to group by (default: ['query'])"),
      rowLimit: z.number().int().min(1).max(1000).optional().describe("Max rows to return (default 25)"),
      searchType: z
        .enum(["web", "image", "video", "news", "discover", "googleNews"])
        .optional()
        .describe("Search type (default: web)"),
      filterQueryContains: z.string().optional().describe("Optional substring filter on query"),
      filterPageContains: z.string().optional().describe("Optional substring filter on page URL"),
      raw: z.boolean().optional().describe("Include raw JSON payload"),
    },
    async (args) => {
      try {
        const profile = resolveProfile(config, args.profile);
        const range =
          args.startDate && args.endDate
            ? { startDate: args.startDate, endDate: args.endDate }
            : getRecentDateRange(args.days ?? 28);

        const dimensions = args.dimensions ?? ["query"];
        const filters = [];
        if (args.filterQueryContains) {
          filters.push({
            dimension: "query" as const,
            operator: "contains" as const,
            expression: args.filterQueryContains,
          });
        }
        if (args.filterPageContains) {
          filters.push({
            dimension: "page" as const,
            operator: "contains" as const,
            expression: args.filterPageContains,
          });
        }

        const rows = await gsc.querySearchAnalytics(profile, {
          startDate: range.startDate,
          endDate: range.endDate,
          dimensions,
          rowLimit: args.rowLimit ?? 25,
          searchType: args.searchType,
          filters,
          siteUrlOverride: args.siteUrl,
        });

        const totalClicks = rows.reduce((s, r) => s + r.clicks, 0);
        const totalImpr = rows.reduce((s, r) => s + r.impressions, 0);

        const table =
          rows.length > 0
            ? markdownTable(
                [...dimensions, "Clicks", "Impressions", "CTR", "Position"],
                rows.map((r) => [
                  ...dimensions.map((_, i) => r.keys[i] ?? ""),
                  formatNumber(r.clicks),
                  formatNumber(r.impressions),
                  formatPercent(r.ctr),
                  r.position.toFixed(1),
                ]),
              )
            : "_No Search Console rows matched this query._";

        const summary = [
          `### GSC Search Analytics — ${profile.name} (${range.startDate} to ${range.endDate})`,
          `Returned **${rows.length}** rows | Sum Clicks: **${formatNumber(totalClicks)}** | Sum Impressions: **${formatNumber(totalImpr)}**`,
          table,
        ].join("\n\n");

        return toToolResponse(summary, { range, rows }, args.raw);
      } catch (err) {
        return toToolError(err);
      }
    },
  );

  server.tool(
    "gsc_inspect_url",
    "Inspect a URL's live Google indexation status, canonical selection, robots state, and last crawl time.",
    {
      profile: z.string().optional().describe("Profile name"),
      url: z.string().url().describe("Full URL to inspect"),
      siteUrl: z.string().optional().describe("Override GSC property URL"),
      languageCode: z.string().optional().describe("Response language code (default en-US)"),
      raw: z.boolean().optional().describe("Include raw JSON payload"),
    },
    async ({ profile: profileName, url, siteUrl, languageCode, raw }) => {
      try {
        const profile = resolveProfile(config, profileName);
        const res = await gsc.inspectUrl(profile, url, {
          siteUrlOverride: siteUrl,
          languageCode,
        });
        const idx = res.inspectionResult?.indexStatusResult;
        const rich = res.inspectionResult?.richResultsResult;

        const table = markdownTable(
          ["Field", "Value"],
          [
            ["Verdict", idx?.verdict ?? "UNKNOWN"],
            ["Coverage State", idx?.coverageState ?? "-"],
            ["Indexing State", idx?.indexingState ?? "-"],
            ["Robots.txt State", idx?.robotsTxtState ?? "-"],
            ["Page Fetch State", idx?.pageFetchState ?? "-"],
            ["Last Crawl Time", idx?.lastCrawlTime ?? "-"],
            ["Crawled As", idx?.crawledAs ?? "-"],
            ["Google Canonical", idx?.googleCanonical ?? "-"],
            ["User Canonical", idx?.userCanonical ?? "-"],
            [
              "Rich Results",
              rich?.detectedItems?.map((i) => i.richResultType).filter(Boolean).join(", ") ||
                rich?.verdict ||
                "-",
            ],
          ],
        );

        return toToolResponse(
          `### GSC URL Inspection: ${url}\n\n${table}`,
          res,
          raw,
        );
      } catch (err) {
        return toToolError(err);
      }
    },
  );

  server.tool(
    "gsc_list_sitemaps",
    "List XML sitemaps submitted to Google Search Console along with errors, warnings, and last download date.",
    {
      profile: z.string().optional().describe("Profile name"),
      siteUrl: z.string().optional().describe("Override GSC site URL"),
      raw: z.boolean().optional().describe("Include raw JSON payload"),
    },
    async ({ profile: profileName, siteUrl, raw }) => {
      try {
        const profile = resolveProfile(config, profileName);
        const sitemaps = await gsc.listSitemaps(profile, siteUrl);

        const table =
          sitemaps.length > 0
            ? markdownTable(
                ["Sitemap", "Last Downloaded", "Warnings", "Errors", "Pending"],
                sitemaps.map((s) => [
                  s.path ?? "-",
                  s.lastDownloaded ?? "-",
                  s.warnings ?? "0",
                  s.errors ?? "0",
                  s.isPending ? "Yes" : "No",
                ]),
              )
            : "_No sitemaps submitted yet._";

        return toToolResponse(
          `### GSC Sitemaps (${profile.name})\n\n${table}`,
          sitemaps,
          raw,
        );
      } catch (err) {
        return toToolError(err);
      }
    },
  );

  server.tool(
    "gsc_submit_sitemap",
    "Submit a sitemap URL to Google Search Console. Requires --allow-writes mode.",
    {
      profile: z.string().optional().describe("Profile name"),
      sitemapUrl: z.string().url().describe("Full XML sitemap URL to submit"),
      siteUrl: z.string().optional().describe("Override GSC site URL"),
    },
    async ({ profile: profileName, sitemapUrl, siteUrl }) => {
      try {
        assertWritesAllowed(config, "gsc_submit_sitemap");
        const profile = resolveProfile(config, profileName);
        await gsc.submitSitemap(profile, sitemapUrl, siteUrl);
        return toToolResponse(
          `Submitted sitemap **${sitemapUrl}** to Search Console for profile \`${profile.name}\`.`,
        );
      } catch (err) {
        return toToolError(err);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // 3. Google Analytics 4 Tools
  // ---------------------------------------------------------------------------
  server.tool(
    "ga4_organic_report",
    "Get GA4 Organic Search landing page report (sessions, users, engagement rate, conversions).",
    {
      profile: z.string().optional().describe("Profile name"),
      propertyId: z.string().optional().describe("Override GA4 property ID"),
      startDate: z.string().optional().describe("YYYY-MM-DD or relative (e.g. 28daysAgo)"),
      endDate: z.string().optional().describe("YYYY-MM-DD or relative (e.g. yesterday)"),
      limit: z.number().int().min(1).max(200).optional().describe("Max rows (default 20)"),
      raw: z.boolean().optional().describe("Include raw JSON payload"),
    },
    async ({ profile: profileName, propertyId, startDate, endDate, limit, raw }) => {
      try {
        const profile = resolveProfile(config, profileName);
        const start = startDate ?? "28daysAgo";
        const end = endDate ?? "yesterday";
        const report = await ga4.runReport(profile, {
          startDate: start,
          endDate: end,
          dimensions: ["landingPagePlusQueryString"],
          metrics: ["sessions", "totalUsers", "engagementRate", "conversions"],
          limit: limit ?? 20,
          organicOnly: true,
          propertyIdOverride: propertyId,
        });

        const table =
          report.rows.length > 0
            ? markdownTable(
                ["Landing Page", "Sessions", "Users", "Engagement Rate", "Conversions"],
                report.rows.map((r) => [
                  r.dimensions.landingPagePlusQueryString ?? "(not set)",
                  formatNumber(r.metrics.sessions ?? 0),
                  formatNumber(r.metrics.totalUsers ?? 0),
                  formatPercent(r.metrics.engagementRate ?? 0),
                  formatNumber(r.metrics.conversions ?? 0),
                ]),
              )
            : "_No organic traffic rows found for this date range._";

        return toToolResponse(
          `### GA4 Organic Landing Pages — ${profile.name} (${start} to ${end})\n\n${table}`,
          report,
          raw,
        );
      } catch (err) {
        return toToolError(err);
      }
    },
  );

  server.tool(
    "ga4_run_report",
    "Run a custom Google Analytics 4 Data API report with chosen dimensions and metrics.",
    {
      profile: z.string().optional().describe("Profile name"),
      propertyId: z.string().optional().describe("Override GA4 property ID"),
      startDate: z.string().default("28daysAgo").describe("YYYY-MM-DD or NdaysAgo"),
      endDate: z.string().default("yesterday").describe("YYYY-MM-DD or yesterday"),
      dimensions: z.array(z.string().min(1)).min(1).describe("GA4 dimension names (e.g. ['sessionDefaultChannelGroup'])"),
      metrics: z.array(z.string().min(1)).min(1).describe("GA4 metric names (e.g. ['sessions', 'totalUsers'])"),
      organicOnly: z.boolean().optional().describe("Filter to Organic Search channel only"),
      limit: z.number().int().min(1).max(200).optional().describe("Max rows (default 25)"),
      raw: z.boolean().optional().describe("Include raw JSON payload"),
    },
    async (args) => {
      try {
        const profile = resolveProfile(config, args.profile);
        const report = await ga4.runReport(profile, {
          startDate: args.startDate,
          endDate: args.endDate,
          dimensions: args.dimensions,
          metrics: args.metrics,
          organicOnly: args.organicOnly,
          limit: args.limit ?? 25,
          propertyIdOverride: args.propertyId,
        });

        const table =
          report.rows.length > 0
            ? markdownTable(
                [...args.dimensions, ...args.metrics],
                report.rows.map((r) => [
                  ...args.dimensions.map((d) => r.dimensions[d] ?? ""),
                  ...args.metrics.map((m) => formatNumber(r.metrics[m] ?? 0)),
                ]),
              )
            : "_No GA4 rows returned._";

        return toToolResponse(
          `### GA4 Report — ${profile.name} (${args.startDate} to ${args.endDate})\n\n${table}`,
          report,
          args.raw,
        );
      } catch (err) {
        return toToolError(err);
      }
    },
  );

  server.tool(
    "ga4_realtime",
    "Fetch live Google Analytics 4 active users and top screens/pages right now.",
    {
      profile: z.string().optional().describe("Profile name"),
      propertyId: z.string().optional().describe("Override GA4 property ID"),
      limit: z.number().int().min(1).max(100).optional().describe("Max rows (default 20)"),
      raw: z.boolean().optional().describe("Include raw JSON payload"),
    },
    async ({ profile: profileName, propertyId, limit, raw }) => {
      try {
        const profile = resolveProfile(config, profileName);
        const report = await ga4.runRealtimeReport(profile, {
          limit,
          propertyIdOverride: propertyId,
        });

        const totalActive = report.rows.reduce(
          (sum, r) => sum + (r.metrics.activeUsers ?? 0),
          0,
        );

        const table =
          report.rows.length > 0
            ? markdownTable(
                ["Screen / Page", "Country", "Active Users", "Views"],
                report.rows.map((r) => [
                  r.dimensions.unifiedScreenName ?? "-",
                  r.dimensions.country ?? "-",
                  formatNumber(r.metrics.activeUsers ?? 0),
                  formatNumber(r.metrics.screenPageViews ?? 0),
                ]),
              )
            : "_No active users in realtime window._";

        return toToolResponse(
          `### GA4 Realtime — ${profile.name} (Active Users: **${formatNumber(totalActive)}**)\n\n${table}`,
          report,
          raw,
        );
      } catch (err) {
        return toToolError(err);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // 4. PageSpeed Insights & CrUX Tools
  // ---------------------------------------------------------------------------
  server.tool(
    "psi_analyze",
    "Analyze a URL with Google PageSpeed Insights v5: Lighthouse scores, Lab CWV, CrUX real-user field data, and top opportunities.",
    {
      profile: z.string().optional().describe("Profile name (used for optional API key)"),
      url: z.string().url().describe("Target URL to test"),
      strategy: z.enum(["mobile", "desktop"]).optional().describe("Device strategy (default mobile)"),
      raw: z.boolean().optional().describe("Include raw JSON payload"),
    },
    async ({ profile: profileName, url, strategy, raw }) => {
      try {
        const profile = resolveProfile(config, profileName);
        const result = await psi.analyze(profile, { url, strategy });

        const scoreTable = markdownTable(
          ["Category", "Score"],
          [
            ["Performance", String(result.scores.performance ?? "-")],
            ["SEO", String(result.scores.seo ?? "-")],
            ["Accessibility", String(result.scores.accessibility ?? "-")],
            ["Best Practices", String(result.scores.bestPractices ?? "-")],
          ],
        );

        const metricsTable = markdownTable(
          ["Metric", "Lab Value", "CrUX Field (p75)", "Field Status"],
          [
            [
              "LCP",
              result.labMetrics.lcp ?? "-",
              result.fieldData.lcpMs?.percentile
                ? `${result.fieldData.lcpMs.percentile} ms`
                : "-",
              result.fieldData.lcpMs?.category ?? "-",
            ],
            [
              "INP",
              "-",
              result.fieldData.inpMs?.percentile
                ? `${result.fieldData.inpMs.percentile} ms`
                : "-",
              result.fieldData.inpMs?.category ?? "-",
            ],
            [
              "CLS",
              result.labMetrics.cls ?? "-",
              result.fieldData.cls?.percentile !== undefined
                ? String(result.fieldData.cls.percentile / 100)
                : "-",
              result.fieldData.cls?.category ?? "-",
            ],
            ["FCP", result.labMetrics.fcp ?? "-", "-", "-"],
            ["TBT", result.labMetrics.tbt ?? "-", "-", "-"],
          ],
        );

        const opps =
          result.opportunities.length > 0
            ? "#### Top Opportunities\n" +
              result.opportunities
                .map(
                  (o) =>
                    `- **${o.title}**${o.displayValue ? ` (${o.displayValue})` : ""}`,
                )
                .join("\n")
            : "";

        const summary = [
          `### PageSpeed Insights (${result.strategy.toUpperCase()}): ${result.finalUrl}`,
          `CrUX Overall: **${result.fieldData.overallCategory ?? "No Field Data"}**`,
          scoreTable,
          metricsTable,
          opps,
        ]
          .filter(Boolean)
          .join("\n\n");

        return toToolResponse(summary, result, raw);
      } catch (err) {
        return toToolError(err);
      }
    },
  );

  server.tool(
    "psi_compare",
    "Compare Mobile vs Desktop PageSpeed Insights scores and Core Web Vitals for a URL in parallel.",
    {
      profile: z.string().optional().describe("Profile name"),
      url: z.string().url().describe("Target URL"),
      raw: z.boolean().optional().describe("Include raw JSON payload"),
    },
    async ({ profile: profileName, url, raw }) => {
      try {
        const profile = resolveProfile(config, profileName);
        const [mobile, desktop] = await Promise.all([
          psi.analyze(profile, { url, strategy: "mobile" }),
          psi.analyze(profile, { url, strategy: "desktop" }),
        ]);

        const table = markdownTable(
          ["Metric", "Mobile", "Desktop"],
          [
            ["Performance", String(mobile.scores.performance ?? "-"), String(desktop.scores.performance ?? "-")],
            ["SEO", String(mobile.scores.seo ?? "-"), String(desktop.scores.seo ?? "-")],
            ["Accessibility", String(mobile.scores.accessibility ?? "-"), String(desktop.scores.accessibility ?? "-")],
            ["Best Practices", String(mobile.scores.bestPractices ?? "-"), String(desktop.scores.bestPractices ?? "-")],
            ["Lab LCP", mobile.labMetrics.lcp ?? "-", desktop.labMetrics.lcp ?? "-"],
            ["Lab TBT", mobile.labMetrics.tbt ?? "-", desktop.labMetrics.tbt ?? "-"],
            ["Lab CLS", mobile.labMetrics.cls ?? "-", desktop.labMetrics.cls ?? "-"],
            ["CrUX Overall", mobile.fieldData.overallCategory ?? "-", desktop.fieldData.overallCategory ?? "-"],
          ],
        );

        return toToolResponse(
          `### PageSpeed Mobile vs Desktop: ${url}\n\n${table}`,
          { mobile, desktop },
          raw,
        );
      } catch (err) {
        return toToolError(err);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // 5. IndexNow Tool
  // ---------------------------------------------------------------------------
  server.tool(
    "indexnow_submit",
    "Submit one or more URLs to IndexNow (Bing, Yandex, Seznam, Naver) for instant indexing. Requires --allow-writes mode.",
    {
      profile: z.string().optional().describe("Profile name"),
      urls: z.array(z.string().url()).min(1).max(10_000).describe("URLs to submit (must share the same host)"),
      raw: z.boolean().optional().describe("Include raw JSON payload"),
    },
    async ({ profile: profileName, urls, raw }) => {
      try {
        assertWritesAllowed(config, "indexnow_submit");
        const profile = resolveProfile(config, profileName);
        const result = await indexNow.submitUrls(profile, urls);

        return toToolResponse(
          `### IndexNow Submission (${profile.name})\n\nSubmitted **${result.submittedCount}** URL(s) for \`${result.host}\` — HTTP **${result.status}** (${result.accepted ? "Accepted" : "Check response"}).`,
          result,
          raw,
        );
      } catch (err) {
        return toToolError(err);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // 6. Composite SEO Workflows (Agency Intelligence)
  // ---------------------------------------------------------------------------
  server.tool(
    "seo_find_quick_wins",
    "Find high-impact SEO quick-win opportunities in GSC: striking-distance keywords (positions 4-15) and top-10 queries with below-benchmark CTR, ranked by estimated click upside.",
    {
      profile: z.string().optional().describe("Profile name"),
      siteUrl: z.string().optional().describe("Override GSC site URL"),
      days: z.number().int().min(7).max(90).optional().describe("Lookback days (default 28)"),
      minImpressions: z.number().int().min(10).optional().describe("Minimum impressions filter (default 100)"),
      limit: z.number().int().min(1).max(100).optional().describe("Max opportunities (default 20)"),
      raw: z.boolean().optional().describe("Include raw JSON payload"),
    },
    async (args) => {
      try {
        const profile = resolveProfile(config, args.profile);
        const result = await findQuickWins(gsc, profile, {
          days: args.days,
          minImpressions: args.minImpressions,
          limit: args.limit,
          siteUrlOverride: args.siteUrl,
        });

        const table =
          result.opportunities.length > 0
            ? markdownTable(
                ["Query", "Page", "Pos", "Impr.", "CTR", "Est. +Clicks", "Type"],
                result.opportunities.map((o) => [
                  o.query,
                  o.page,
                  o.position.toFixed(1),
                  formatNumber(o.impressions),
                  formatPercent(o.ctr),
                  `+${formatNumber(o.estimatedClickUpside)}`,
                  o.reason === "striking_distance" ? "Pos 4-15" : "Low CTR",
                ]),
              )
            : "_No quick-win opportunities matched the current thresholds._";

        const summary = [
          `### SEO Quick-Win Opportunities — ${profile.name} (${result.dateRange.startDate} to ${result.dateRange.endDate})`,
          `Scanned **${result.totalScanned}** query-page pairs | Found **${result.opportunities.length}** top opportunities.`,
          table,
        ].join("\n\n");

        return toToolResponse(summary, result, args.raw);
      } catch (err) {
        return toToolError(err);
      }
    },
  );

  server.tool(
    "seo_detect_drops",
    "Compare the latest period against the previous equal period in GSC to detect the largest organic click drops by page or query.",
    {
      profile: z.string().optional().describe("Profile name"),
      siteUrl: z.string().optional().describe("Override GSC site URL"),
      dimension: z.enum(["page", "query"]).optional().describe("Analyze by 'page' or 'query' (default 'page')"),
      days: z.number().int().min(7).max(90).optional().describe("Period length in days (default 28)"),
      minPreviousClicks: z.number().int().min(1).optional().describe("Minimum clicks in previous period (default 10)"),
      limit: z.number().int().min(1).max(100).optional().describe("Max drops to show (default 20)"),
      raw: z.boolean().optional().describe("Include raw JSON payload"),
    },
    async (args) => {
      try {
        const profile = resolveProfile(config, args.profile);
        const result = await detectTrafficDrops(gsc, profile, {
          dimension: args.dimension,
          days: args.days,
          minPreviousClicks: args.minPreviousClicks,
          limit: args.limit,
          siteUrlOverride: args.siteUrl,
        });

        const table =
          result.drops.length > 0
            ? markdownTable(
                [result.dimension === "page" ? "Page" : "Query", "Prev Clicks", "Curr Clicks", "Change", "Pos Shift"],
                result.drops.map((d) => [
                  d.key,
                  formatNumber(d.previousClicks),
                  formatNumber(d.currentClicks),
                  `${formatNumber(d.clickDiff)} (${formatDelta(d.currentClicks, d.previousClicks)})`,
                  d.currentPosition > 0
                    ? `${d.previousPosition.toFixed(1)} -> ${d.currentPosition.toFixed(1)}`
                    : "Lost visibility",
                ]),
              )
            : "_No significant traffic drops detected in this window._";

        const summary = [
          `### Organic Traffic Drop Detector — ${profile.name}`,
          `Comparing **${result.currentRange.startDate}..${result.currentRange.endDate}** vs **${result.previousRange.startDate}..${result.previousRange.endDate}**`,
          table,
        ].join("\n\n");

        return toToolResponse(summary, result, args.raw);
      } catch (err) {
        return toToolError(err);
      }
    },
  );

  server.tool(
    "seo_url_health",
    "Run a unified single-URL SEO health check combining GSC URL Inspection, 28-day GSC search performance, and PageSpeed Insights CWV.",
    {
      profile: z.string().optional().describe("Profile name"),
      url: z.string().url().describe("Full URL to audit"),
      strategy: z.enum(["mobile", "desktop"]).optional().describe("PageSpeed strategy (default mobile)"),
      days: z.number().int().min(7).max(90).optional().describe("GSC performance window in days (default 28)"),
      siteUrl: z.string().optional().describe("Override GSC site URL"),
      raw: z.boolean().optional().describe("Include raw JSON payload"),
    },
    async (args) => {
      try {
        const profile = resolveProfile(config, args.profile);
        const result = await auditUrlHealth(gsc, psi, profile, {
          url: args.url,
          strategy: args.strategy,
          days: args.days,
          siteUrlOverride: args.siteUrl,
        });

        const sections: string[] = [
          `### Unified URL SEO Health: ${result.url}`,
        ];

        if (result.issues.length > 0) {
          sections.push(
            "#### Detected Issues\n" +
              result.issues.map((i) => `- ${i}`).join("\n"),
          );
        } else {
          sections.push("#### Status\n- No critical issues detected.");
        }

        const idx = result.inspection?.indexStatusResult;
        const summaryRows: string[][] = [
          [
            "GSC Indexation",
            idx
              ? `${idx.verdict ?? "UNKNOWN"} (${idx.coverageState ?? "-"})`
              : `Unavailable (${result.inspectionError ?? "-"})`,
          ],
          [
            `GSC Traffic (${result.dateRange.startDate}..${result.dateRange.endDate})`,
            result.searchPerformance
              ? `${formatNumber(result.searchPerformance.clicks)} clicks / ${formatNumber(result.searchPerformance.impressions)} impr. (pos ${result.searchPerformance.position.toFixed(1)})`
              : `Unavailable (${result.searchPerformanceError ?? "-"})`,
          ],
          [
            `PageSpeed (${result.strategy})`,
            result.pagespeed
              ? `Perf ${result.pagespeed.scores.performance ?? "-"} | SEO ${result.pagespeed.scores.seo ?? "-"} | LCP ${result.pagespeed.labMetrics.lcp ?? "-"} | CrUX ${result.pagespeed.fieldData.overallCategory ?? "N/A"}`
              : `Unavailable (${result.pagespeedError ?? "-"})`,
          ],
        ];

        sections.push(markdownTable(["Check", "Result"], summaryRows));

        return toToolResponse(sections.join("\n\n"), result, args.raw);
      } catch (err) {
        return toToolError(err);
      }
    },
  );

  return server;
}
