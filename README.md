# google-seo-mcp

[![npm version](https://img.shields.io/npm/v/@lemisx/google-seo-mcp.svg)](https://www.npmjs.com/package/@lemisx/google-seo-mcp)
[![Glama MCP Score](https://glama.ai/mcp/servers/lemisx/google-seo-mcp/badges/score.svg)](https://glama.ai/mcp/servers/lemisx/google-seo-mcp)
[![CI](https://github.com/lemisx/google-seo-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/lemisx/google-seo-mcp/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Node.js >= 20](https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg)](https://nodejs.org/)

**All-in-one, multi-client Model Context Protocol (MCP) server for Google Search Console, Google Analytics 4, PageSpeed Insights (CrUX), IndexNow, and automated SEO workflows.**

> Türkçe kurulum rehberi için: [docs/TR.md](./docs/TR.md)

---

## Why `google-seo-mcp`?

Most SEO MCP servers wrap a single API and dump raw JSON that bloats your LLM context window. `google-seo-mcp` is built for real-world SEO engineers and multi-client agencies:

- **4 SEO Providers, 1 MCP Server:** Google Search Console (GSC), Google Analytics 4 (GA4), PageSpeed Insights v5 (Lighthouse + real-user CrUX), and IndexNow.
- **Strict Multi-Client Isolation:** Manage multiple sites/clients in one `google-seo-mcp.json` file. Each profile has its own isolated credentials and token cache. When multiple profiles exist without a `defaultProfile`, the server requires an explicit `profile` parameter so you never query the wrong client.
- **Actionable Composite Workflows:** Go beyond raw API calls with built-in agency tools:
  - `seo_find_quick_wins` — finds striking-distance keywords (positions 4–15) and low-CTR top-10 queries ranked by estimated click upside.
  - `seo_detect_drops` — compares current vs. previous period in GSC to surface the biggest organic traffic drops.
  - `seo_url_health` — runs GSC URL Inspection + 28-day search performance + PageSpeed CWV in parallel for a single URL.
- **Read-Only by Default:** Write operations (`gsc_submit_sitemap`, `indexnow_submit`) are disabled unless you explicitly pass `--allow-writes` or set `SEO_MCP_ALLOW_WRITES=true`.
- **Zero-Bloat & Fast Cold Start:** Uses `google-auth-library` + native `fetch` (no 150 MB `googleapis` bundle). Token-efficient Markdown tables with optional `raw: true` JSON output.
- **30-Second Setup & Diagnostics:** Includes `init` wizard and `doctor` health-check CLI.

---

## Quick Start

### 1. Interactive Setup (Recommended)

```bash
npx -y @lemisx/google-seo-mcp init
npx -y @lemisx/google-seo-mcp doctor
```

### 2. Connect to Your MCP Client

#### Claude Desktop / Cursor / Windsurf / Antigravity

Using a multi-client config file:

```json
{
  "mcpServers": {
    "google-seo-mcp": {
      "command": "npx",
      "args": ["-y", "@lemisx/google-seo-mcp", "--config", "/absolute/path/to/google-seo-mcp.json"]
    }
  }
}
```

Or using environment variables for a single site:

```json
{
  "mcpServers": {
    "google-seo-mcp": {
      "command": "npx",
      "args": ["-y", "@lemisx/google-seo-mcp"],
      "env": {
        "GSC_SITE_URL": "sc-domain:example.com",
        "GA4_PROPERTY_ID": "123456789",
        "GOOGLE_APPLICATION_CREDENTIALS": "/absolute/path/to/service-account.json",
        "PAGESPEED_API_KEY": "optional-psi-api-key"
      }
    }
  }
}
```

> **Enable write tools** (sitemap submission & IndexNow) by adding `"--allow-writes"` to `args`.

---

## Multi-Client Agency Configuration

Create `google-seo-mcp.json` (see [examples/google-seo-mcp.example.json](./examples/google-seo-mcp.example.json)):

```json
{
  "allowWrites": false,
  "profiles": {
    "acme": {
      "siteUrl": "https://acme.example",
      "gscSiteUrl": "sc-domain:acme.example",
      "ga4PropertyId": "123456789",
      "googleCredentialsPath": "~/.config/google-seo-mcp/acme-sa.json",
      "pagespeedApiKey": "optional-key",
      "indexNowKey": "optional-indexnow-key"
    },
    "globex": {
      "siteUrl": "https://globex.example",
      "gscSiteUrl": "sc-domain:globex.example",
      "ga4PropertyId": "987654321",
      "googleCredentialsPath": "~/.config/google-seo-mcp/globex-sa.json"
    }
  }
}
```

> Omit `defaultProfile` in multi-client files to force explicit `profile` selection on every tool call.

---

## Available Tools (15)

### Discovery & Multi-Client
| Tool | Description |
|---|---|
| `seo_list_profiles` | Lists configured profiles and active capabilities (never exposes secrets). |

### Google Search Console
| Tool | Description |
|---|---|
| `gsc_list_sites` | Lists verified GSC properties accessible by the profile's service account. |
| `gsc_search_analytics` | Queries clicks, impressions, CTR, and position with filters & dimensions. |
| `gsc_inspect_url` | Checks live indexation verdict, canonical, robots state, and last crawl time. |
| `gsc_list_sitemaps` | Lists submitted XML sitemaps with error/warning counts. |
| `gsc_submit_sitemap` | *(Requires `--allow-writes`)* Submits a sitemap URL to GSC. |

### Google Analytics 4
| Tool | Description |
|---|---|
| `ga4_organic_report` | Organic Search landing pages (sessions, users, engagement rate, conversions). |
| `ga4_run_report` | Flexible GA4 Data API report with custom dimensions & metrics. |
| `ga4_realtime` | Live active users and top screens/pages right now. |

### PageSpeed Insights & CrUX
| Tool | Description |
|---|---|
| `psi_analyze` | Lighthouse scores, Lab CWV, CrUX real-user field metrics, and top opportunities. |
| `psi_compare` | Parallel Mobile vs. Desktop PageSpeed & CWV comparison. |

### IndexNow
| Tool | Description |
|---|---|
| `indexnow_submit` | *(Requires `--allow-writes`)* Submits URLs to IndexNow (Bing, Yandex, Seznam, Naver). |

### Composite SEO Workflows
| Tool | Description |
|---|---|
| `seo_find_quick_wins` | Finds striking-distance (pos 4–15) & low-CTR opportunities ranked by click upside. |
| `seo_detect_drops` | Period-over-period organic click & position drop detector (page or query level). |
| `seo_url_health` | Unified URL audit: GSC Inspection + 28-day GSC performance + PageSpeed CWV. |

---

## Example Prompts

- *"List my configured SEO profiles and check which providers are enabled."*
- *"Find the top 15 quick-win SEO keywords for `acme` over the last 28 days."*
- *"Detect which pages lost the most organic clicks on `acme` compared to the previous 28 days."*
- *"Run a full URL health check on `https://acme.example/pricing` including indexation and mobile CWV."*
- *"Compare mobile vs desktop PageSpeed scores for `https://acme.example/`."*

---

## Google Cloud Setup (2 Minutes)

1. Create a Google Cloud Project and enable:
   - **Google Search Console API**
   - **Google Analytics Data API**
   - *(Optional)* **PageSpeed Insights API**
2. Create a **Service Account** and download its JSON key.
3. Grant the service account email:
   - **Restricted** (or **Full** for sitemap submit) access in Google Search Console → *Settings → Users and permissions*.
   - **Viewer** access in GA4 → *Admin → Property Access Management*.
4. Run `npx -y @lemisx/google-seo-mcp doctor` to verify all connections.

---

## Development

```bash
git clone https://github.com/lemisx/google-seo-mcp.git
cd google-seo-mcp
npm install
npm run check   # typecheck + eslint + vitest + build
```

---

## Inspect & Try Online (Glama MCP)

Browse all 15 tools, inspect the server's quality score, or test it directly using the [Glama MCP Server Listing](https://glama.ai/mcp/servers/lemisx/google-seo-mcp) and [MCP Inspector](https://glama.ai/mcp/inspector).

<a href="https://glama.ai/mcp/servers/lemisx/google-seo-mcp">
  <img width="380" height="200" src="https://glama.ai/mcp/servers/lemisx/google-seo-mcp/badge" alt="google-seo-mcp MCP server" />
</a>

---

## Built by LemisX

Maintained by **[LemisX](https://lemisx.com)** — Software Engineering, AI Automation & Technical SEO/GEO Agency (creators of [Serproom](https://serproom.tech)).

Need a custom MCP server, automated SEO pipeline, or agency analytics integration? Reach out via [lemisx.com](https://lemisx.com) or [Fiverr](https://www.fiverr.com/lemisx).

---

## License

MIT © [LemisX](./LICENSE)
