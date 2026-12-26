export interface ProfileConfig {
  /** Unique profile identifier (e.g. "default", "acme", "client-a") */
  name: string;
  /** Canonical website URL (e.g. "https://example.com") */
  siteUrl?: string;
  /** Google Search Console property (e.g. "sc-domain:example.com" or "https://example.com/") */
  gscSiteUrl?: string;
  /** Google Analytics 4 numeric property ID (e.g. "123456789") */
  ga4PropertyId?: string;
  /** Path to Google Service Account JSON key file (supports ~ expansion) */
  googleCredentialsPath?: string;
  /** Inline Google Service Account JSON string (alternative to path) */
  googleCredentialsJson?: string;
  /** Google PageSpeed Insights API v5 key (optional; works without key at lower quota) */
  pagespeedApiKey?: string;
  /** IndexNow API key */
  indexNowKey?: string;
  /** Optional explicit IndexNow key file URL */
  indexNowKeyLocation?: string;
}

export interface AppConfig {
  defaultProfile?: string;
  allowWrites: boolean;
  profiles: Record<string, ProfileConfig>;
  source: "file" | "env" | "empty";
  configPath?: string;
}

export interface ProfileCapabilities {
  gsc: boolean;
  ga4: boolean;
  pagespeed: boolean;
  indexnow: boolean;
  writesAllowed: boolean;
}
