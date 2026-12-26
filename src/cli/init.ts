import fs from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

export async function runInit(): Promise<number> {
  const rl = createInterface({ input, output });

  try {
    console.log("\n=== google-seo-mcp setup wizard ===\n");
    console.log("Leave any field blank to skip that provider.\n");

    const profileName =
      (await rl.question("Profile name [default]: ")).trim() || "default";
    const siteUrl = (await rl.question("Website URL (e.g. https://example.com): ")).trim();
    const gscSiteUrl = (
      await rl.question("GSC property (e.g. sc-domain:example.com): ")
    ).trim();
    const ga4PropertyId = (
      await rl.question("GA4 Property ID (numeric, e.g. 123456789): ")
    ).trim();
    const googleCredentialsPath = (
      await rl.question(
        "Path to Google Service Account JSON (e.g. ~/.config/google-seo-mcp/sa.json): ",
      )
    ).trim();
    const pagespeedApiKey = (
      await rl.question("PageSpeed Insights API key (optional): ")
    ).trim();
    const indexNowKey = (
      await rl.question("IndexNow API key (optional): ")
    ).trim();

    const targetPath = path.resolve(process.cwd(), "google-seo-mcp.json");

    const profileEntry: Record<string, string> = {};
    if (siteUrl) profileEntry.siteUrl = siteUrl;
    if (gscSiteUrl) profileEntry.gscSiteUrl = gscSiteUrl;
    if (ga4PropertyId) profileEntry.ga4PropertyId = ga4PropertyId;
    if (googleCredentialsPath) {
      profileEntry.googleCredentialsPath = googleCredentialsPath;
    }
    if (pagespeedApiKey) profileEntry.pagespeedApiKey = pagespeedApiKey;
    if (indexNowKey) profileEntry.indexNowKey = indexNowKey;

    const filePayload = {
      defaultProfile: profileName,
      allowWrites: false,
      profiles: {
        [profileName]: profileEntry,
      },
    };

    fs.writeFileSync(
      targetPath,
      JSON.stringify(filePayload, null, 2) + "\n",
      "utf8",
    );

    console.log(`\nSaved config to: ${targetPath}`);
    console.log("\nAdd this to your Claude Desktop / Cursor / Antigravity MCP config:\n");
    console.log(
      JSON.stringify(
        {
          mcpServers: {
            "google-seo-mcp": {
              command: "npx",
              args: ["-y", "google-seo-mcp", "--config", targetPath],
            },
          },
        },
        null,
        2,
      ),
    );
    console.log("\nNext step: run `npx google-seo-mcp doctor` to verify connections.\n");
    return 0;
  } finally {
    rl.close();
  }
}
