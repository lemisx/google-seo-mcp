import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import type { AppConfig, ProfileCapabilities, ProfileConfig } from "./types.js";

const ProfileInputSchema = z.object({
  siteUrl: z.string().url().optional(),
  gscSiteUrl: z.string().min(1).optional(),
  ga4PropertyId: z.string().min(1).optional(),
  googleCredentialsPath: z.string().min(1).optional(),
  googleCredentialsJson: z.string().min(1).optional(),
  pagespeedApiKey: z.string().min(1).optional(),
  indexNowKey: z.string().min(1).optional(),
  indexNowKeyLocation: z.string().url().optional(),
});

const ProfilesFileSchema = z.object({
  defaultProfile: z.string().min(1).optional(),
  allowWrites: z.boolean().optional(),
  profiles: z.record(z.string().min(1), ProfileInputSchema),
});

export function expandHomePath(filePath: string): string {
  if (filePath === "~") {
    return os.homedir();
  }
  if (filePath.startsWith("~/")) {
    return path.join(os.homedir(), filePath.slice(2));
  }
  return filePath;
}

export function normalizeGa4PropertyId(raw: string): string {
  return raw.trim().replace(/^properties\//, "");
}

export function getDefaultConfigLocations(cwd = process.cwd()): string[] {
  return [
    path.join(cwd, "google-seo-mcp.json"),
    path.join(os.homedir(), ".config", "google-seo-mcp", "profiles.json"),
  ];
}

export interface LoadConfigOptions {
  configPath?: string;
  allowWritesFlag?: boolean;
  env?: NodeJS.ProcessEnv;
  cwd?: string;
}

export function loadConfig(options: LoadConfigOptions = {}): AppConfig {
  const env = options.env ?? process.env;
  const cwd = options.cwd ?? process.cwd();
  const explicitPath = options.configPath ?? env.SEO_MCP_CONFIG;

  const envAllowWrites =
    env.SEO_MCP_ALLOW_WRITES === "true" || env.SEO_MCP_ALLOW_WRITES === "1";

  let resolvedFilePath: string | undefined;
  if (explicitPath) {
    resolvedFilePath = path.resolve(expandHomePath(explicitPath));
    if (!fs.existsSync(resolvedFilePath)) {
      throw new Error(`Config file not found: ${resolvedFilePath}`);
    }
  } else {
    for (const candidate of getDefaultConfigLocations(cwd)) {
      if (fs.existsSync(candidate)) {
        resolvedFilePath = candidate;
        break;
      }
    }
  }

  if (resolvedFilePath) {
    const rawContent = fs.readFileSync(resolvedFilePath, "utf8");
    const parsedJson: unknown = JSON.parse(rawContent);
    const validated = ProfilesFileSchema.parse(parsedJson);

    const profiles: Record<string, ProfileConfig> = {};
    for (const [name, entry] of Object.entries(validated.profiles)) {
      profiles[name] = {
        name,
        ...entry,
        ga4PropertyId: entry.ga4PropertyId
          ? normalizeGa4PropertyId(entry.ga4PropertyId)
          : undefined,
        googleCredentialsPath: entry.googleCredentialsPath
          ? expandHomePath(entry.googleCredentialsPath)
          : undefined,
      };
    }

    const profileNames = Object.keys(profiles);
    const defaultProfile =
      validated.defaultProfile ??
      (profileNames.length === 1 ? profileNames[0] : undefined);

    if (defaultProfile && !profiles[defaultProfile]) {
      throw new Error(
        `defaultProfile "${defaultProfile}" does not exist in profiles (${profileNames.join(", ")})`,
      );
    }

    return {
      defaultProfile,
      allowWrites: Boolean(
        options.allowWritesFlag || envAllowWrites || validated.allowWrites,
      ),
      profiles,
      source: "file",
      configPath: resolvedFilePath,
    };
  }

  // Environment variable fallback (single default profile)
  const credentialsPath =
    env.GSC_CREDENTIALS_PATH ??
    env.GOOGLE_APPLICATION_CREDENTIALS ??
    env.SEO_MCP_GOOGLE_CREDENTIALS_PATH;
  const credentialsJson =
    env.SEO_MCP_GOOGLE_CREDENTIALS_JSON ?? env.GOOGLE_CREDENTIALS_JSON;
  const gscSiteUrl = env.GSC_SITE_URL ?? env.SEO_MCP_GSC_SITE_URL;
  const ga4PropertyId = env.GA4_PROPERTY_ID ?? env.SEO_MCP_GA4_PROPERTY_ID;
  const pagespeedApiKey =
    env.PAGESPEED_API_KEY ?? env.SEO_MCP_PAGESPEED_API_KEY;
  const indexNowKey = env.INDEXNOW_KEY ?? env.SEO_MCP_INDEXNOW_KEY;
  const indexNowKeyLocation =
    env.INDEXNOW_KEY_LOCATION ?? env.SEO_MCP_INDEXNOW_KEY_LOCATION;
  const siteUrl = env.SITE_URL ?? env.SEO_MCP_SITE_URL;

  const hasAnyEnvConfig = Boolean(
    credentialsPath ||
      credentialsJson ||
      gscSiteUrl ||
      ga4PropertyId ||
      pagespeedApiKey ||
      indexNowKey ||
      siteUrl,
  );

  const allowWrites = Boolean(options.allowWritesFlag || envAllowWrites);

  if (!hasAnyEnvConfig) {
    return {
      defaultProfile: "default",
      allowWrites,
      profiles: {
        default: { name: "default" },
      },
      source: "empty",
    };
  }

  return {
    defaultProfile: "default",
    allowWrites,
    profiles: {
      default: {
        name: "default",
        siteUrl,
        gscSiteUrl,
        ga4PropertyId: ga4PropertyId
          ? normalizeGa4PropertyId(ga4PropertyId)
          : undefined,
        googleCredentialsPath: credentialsPath
          ? expandHomePath(credentialsPath)
          : undefined,
        googleCredentialsJson: credentialsJson,
        pagespeedApiKey,
        indexNowKey,
        indexNowKeyLocation,
      },
    },
    source: "env",
  };
}

/**
 * Resolves a profile strictly so multi-client setups never leak across clients.
 */
export function resolveProfile(
  config: AppConfig,
  requestedProfile?: string,
): ProfileConfig {
  const names = Object.keys(config.profiles);
  if (names.length === 0) {
    throw new Error(
      "No profiles configured. Run `npx google-seo-mcp init` or set environment variables.",
    );
  }

  const targetName = requestedProfile ?? config.defaultProfile;
  if (!targetName) {
    throw new Error(
      `Multiple profiles are configured (${names.join(", ")}) and no defaultProfile is set. Please specify the "profile" parameter explicitly.`,
    );
  }

  const profile = config.profiles[targetName];
  if (!profile) {
    throw new Error(
      `Unknown profile "${targetName}". Available profiles: ${names.join(", ")}`,
    );
  }

  return profile;
}

export function getProfileCapabilities(
  profile: ProfileConfig,
  allowWrites: boolean,
): ProfileCapabilities {
  const hasGoogleAuth = Boolean(
    profile.googleCredentialsPath || profile.googleCredentialsJson,
  );
  return {
    gsc: Boolean(hasGoogleAuth && profile.gscSiteUrl),
    ga4: Boolean(hasGoogleAuth && profile.ga4PropertyId),
    pagespeed: true, // PageSpeed Insights works with or without an API key
    indexnow: Boolean(profile.indexNowKey),
    writesAllowed: allowWrites,
  };
}
