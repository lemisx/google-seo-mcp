import fs from "node:fs";
import { GoogleTokenProvider } from "../config/auth.js";
import {
  getProfileCapabilities,
  loadConfig,
} from "../config/profiles.js";
import { Ga4Client } from "../providers/ga4/client.js";
import { GscClient } from "../providers/gsc/client.js";

export interface DoctorOptions {
  configPath?: string;
  allowWritesFlag?: boolean;
}

export async function runDoctor(options: DoctorOptions = {}): Promise<number> {
  console.log("\n=== google-seo-mcp doctor ===\n");

  let config;
  try {
    config = loadConfig({
      configPath: options.configPath,
      allowWritesFlag: options.allowWritesFlag,
    });
  } catch (err) {
    console.error(
      `[FAIL] Config load error: ${err instanceof Error ? err.message : String(err)}`,
    );
    return 1;
  }

  console.log(`Config source : ${config.source}${config.configPath ? ` (${config.configPath})` : ""}`);
  console.log(`Write mode    : ${config.allowWrites ? "ENABLED (--allow-writes)" : "Read-only (default)"}`);
  console.log(`Default prof. : ${config.defaultProfile ?? "(none — explicit profile required)"}\n`);

  const tokenProvider = new GoogleTokenProvider();
  const gsc = new GscClient(tokenProvider);
  const ga4 = new Ga4Client(tokenProvider);

  let failures = 0;

  for (const profile of Object.values(config.profiles)) {
    const caps = getProfileCapabilities(profile, config.allowWrites);
    console.log(`--- Profile: ${profile.name} ---`);

    if (profile.googleCredentialsPath) {
      if (fs.existsSync(profile.googleCredentialsPath)) {
        console.log(`  [OK]   Credentials file exists (${profile.googleCredentialsPath})`);
      } else {
        console.log(`  [FAIL] Credentials file missing (${profile.googleCredentialsPath})`);
        failures++;
      }
    } else if (profile.googleCredentialsJson) {
      console.log("  [OK]   Inline Google credentials JSON provided");
    } else {
      console.log("  [WARN] No Google Service Account credentials configured (GSC & GA4 disabled)");
    }

    if (caps.gsc) {
      try {
        const sites = await gsc.listSites(profile);
        const match = sites.find((s) => s.siteUrl === profile.gscSiteUrl);
        if (match) {
          console.log(`  [OK]   GSC connected: ${match.siteUrl} (${match.permissionLevel})`);
        } else {
          console.log(
            `  [WARN] GSC auth succeeded (${sites.length} properties), but "${profile.gscSiteUrl}" was not in the returned list.`,
          );
        }
      } catch (err) {
        console.log(
          `  [FAIL] GSC check failed: ${err instanceof Error ? err.message : String(err)}`,
        );
        failures++;
      }
    } else {
      console.log("  [SKIP] GSC not configured");
    }

    if (caps.ga4) {
      try {
        await ga4.runReport(profile, {
          startDate: "7daysAgo",
          endDate: "yesterday",
          dimensions: ["date"],
          metrics: ["sessions"],
          limit: 1,
        });
        console.log(`  [OK]   GA4 connected: properties/${profile.ga4PropertyId}`);
      } catch (err) {
        console.log(
          `  [FAIL] GA4 check failed: ${err instanceof Error ? err.message : String(err)}`,
        );
        failures++;
      }
    } else {
      console.log("  [SKIP] GA4 not configured");
    }

    console.log(
      profile.pagespeedApiKey
        ? "  [OK]   PageSpeed Insights API key configured"
        : "  [INFO] PageSpeed Insights works without key (add pagespeedApiKey for higher quota)",
    );

    console.log(
      profile.indexNowKey
        ? `  [OK]   IndexNow key configured${config.allowWrites ? "" : " (enable --allow-writes to submit)"}`
        : "  [SKIP] IndexNow not configured",
    );
    console.log("");
  }

  if (failures > 0) {
    console.log(`Doctor finished with ${failures} error(s).`);
    return 1;
  }

  console.log("Doctor finished: all configured checks passed.");
  return 0;
}
