import fs from "node:fs";
import { GoogleAuth } from "google-auth-library";
import type { ProfileConfig } from "./types.js";

export const GOOGLE_SCOPES = {
  GSC_READONLY: "https://www.googleapis.com/auth/webmasters.readonly",
  GSC_WRITE: "https://www.googleapis.com/auth/webmasters",
  GA4_READONLY: "https://www.googleapis.com/auth/analytics.readonly",
} as const;

export interface TokenProvider {
  getAccessToken(profile: ProfileConfig, scopes: string[]): Promise<string>;
}

/**
 * Profile-isolated Google OAuth2 / Service Account token provider.
 * Each profile gets its own cached GoogleAuth instance so credentials never cross clients.
 */
export class GoogleTokenProvider implements TokenProvider {
  private readonly cache = new Map<string, GoogleAuth>();

  async getAccessToken(
    profile: ProfileConfig,
    scopes: string[],
  ): Promise<string> {
    const cacheKey = `${profile.name}::${scopes.slice().sort().join(",")}`;
    let auth = this.cache.get(cacheKey);

    if (!auth) {
      auth = this.createAuth(profile, scopes);
      this.cache.set(cacheKey, auth);
    }

    const client = await auth.getClient();
    const tokenResponse = await client.getAccessToken();
    const token =
      typeof tokenResponse === "string" ? tokenResponse : tokenResponse?.token;

    if (!token) {
      throw new Error(
        `Failed to obtain Google OAuth access token for profile "${profile.name}". Check service account credentials and API permissions.`,
      );
    }

    return token;
  }

  private createAuth(profile: ProfileConfig, scopes: string[]): GoogleAuth {
    if (profile.googleCredentialsJson) {
      let credentials: Record<string, unknown>;
      try {
        credentials = JSON.parse(profile.googleCredentialsJson) as Record<
          string,
          unknown
        >;
      } catch {
        throw new Error(
          `Invalid googleCredentialsJson in profile "${profile.name}". Expected valid JSON.`,
        );
      }
      return new GoogleAuth({ credentials, scopes });
    }

    if (profile.googleCredentialsPath) {
      if (!fs.existsSync(profile.googleCredentialsPath)) {
        throw new Error(
          `Google credentials file not found for profile "${profile.name}": ${profile.googleCredentialsPath}`,
        );
      }
      return new GoogleAuth({
        keyFilename: profile.googleCredentialsPath,
        scopes,
      });
    }

    throw new Error(
      `No Google credentials configured for profile "${profile.name}". Set googleCredentialsPath or GOOGLE_APPLICATION_CREDENTIALS.`,
    );
  }
}
