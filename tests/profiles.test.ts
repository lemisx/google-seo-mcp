import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  getProfileCapabilities,
  loadConfig,
  normalizeGa4PropertyId,
  resolveProfile,
} from "../src/config/profiles.js";

describe("profiles & multi-client isolation", () => {
  it("normalizes GA4 property IDs with or without prefix", () => {
    expect(normalizeGa4PropertyId("properties/123456789")).toBe("123456789");
    expect(normalizeGa4PropertyId(" 987654321 ")).toBe("987654321");
  });

  it("loads single default profile from environment variables", () => {
    const config = loadConfig({
      cwd: os.tmpdir(),
      env: {
        GSC_SITE_URL: "sc-domain:example.com",
        GA4_PROPERTY_ID: "properties/555111",
        GOOGLE_APPLICATION_CREDENTIALS: "/tmp/sa.json",
        PAGESPEED_API_KEY: "psi-key",
        INDEXNOW_KEY: "idx-key",
      },
    });

    expect(config.source).toBe("env");
    expect(config.allowWrites).toBe(false);
    const profile = resolveProfile(config);
    expect(profile.name).toBe("default");
    expect(profile.gscSiteUrl).toBe("sc-domain:example.com");
    expect(profile.ga4PropertyId).toBe("555111");

    const caps = getProfileCapabilities(profile, config.allowWrites);
    expect(caps).toEqual({
      gsc: true,
      ga4: true,
      pagespeed: true,
      indexnow: true,
      writesAllowed: false,
    });
  });

  it("enforces explicit profile selection when multiple profiles exist without defaultProfile", () => {
    const tmpFile = path.join(os.tmpdir(), `seo-mcp-test-${Date.now()}.json`);
    fs.writeFileSync(
      tmpFile,
      JSON.stringify({
        profiles: {
          "client-a": {
            gscSiteUrl: "sc-domain:client-a.com",
            googleCredentialsPath: "/tmp/a.json",
          },
          "client-b": {
            gscSiteUrl: "sc-domain:client-b.com",
            googleCredentialsPath: "/tmp/b.json",
          },
        },
      }),
    );

    try {
      const config = loadConfig({ configPath: tmpFile, env: {} });
      expect(config.source).toBe("file");
      expect(config.defaultProfile).toBeUndefined();

      expect(() => resolveProfile(config)).toThrow(/Multiple profiles are configured/);
      expect(resolveProfile(config, "client-a").gscSiteUrl).toBe(
        "sc-domain:client-a.com",
      );
      expect(resolveProfile(config, "client-b").gscSiteUrl).toBe(
        "sc-domain:client-b.com",
      );
      expect(() => resolveProfile(config, "unknown")).toThrow(/Unknown profile/);
    } finally {
      fs.unlinkSync(tmpFile);
    }
  });
});
