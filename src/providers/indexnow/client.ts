import type { ProfileConfig } from "../../config/types.js";
import { ApiError, type FetchLike } from "../../utils/http.js";

const DEFAULT_INDEXNOW_ENDPOINT = "https://api.indexnow.org/IndexNow";

export interface IndexNowSubmitResult {
  endpoint: string;
  host: string;
  keyLocation: string;
  submittedCount: number;
  status: number;
  accepted: boolean;
}

export class IndexNowClient {
  constructor(private readonly fetchImpl?: FetchLike) {}

  async submitUrls(
    profile: ProfileConfig,
    urls: string[],
    endpoint = DEFAULT_INDEXNOW_ENDPOINT,
  ): Promise<IndexNowSubmitResult> {
    if (!profile.indexNowKey) {
      throw new Error(
        `No indexNowKey configured for profile "${profile.name}". Set indexNowKey in profile config or INDEXNOW_KEY env var.`,
      );
    }

    if (urls.length === 0) {
      throw new Error("At least one URL is required for IndexNow submission.");
    }

    const parsedUrls = urls.map((u) => {
      try {
        return new URL(u);
      } catch {
        throw new Error(`Invalid URL for IndexNow: ${u}`);
      }
    });

    const host = parsedUrls[0]!.host;
    for (const parsed of parsedUrls) {
      if (parsed.host !== host) {
        throw new Error(
          `All IndexNow URLs in a batch must share the same host. Found "${parsed.host}" and "${host}".`,
        );
      }
    }

    const keyLocation =
      profile.indexNowKeyLocation ??
      `https://${host}/${profile.indexNowKey}.txt`;

    const fetchImpl = this.fetchImpl ?? fetch;
    const response = await fetchImpl(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({
        host,
        key: profile.indexNowKey,
        keyLocation,
        urlList: parsedUrls.map((u) => u.toString()),
      }),
      signal: AbortSignal.timeout(20_000),
    });

    if (!response.ok && response.status !== 202) {
      const bodyText = await response.text().catch(() => "");
      throw new ApiError(
        "IndexNow",
        response.status,
        bodyText.slice(0, 200) || response.statusText,
      );
    }

    return {
      endpoint,
      host,
      keyLocation,
      submittedCount: parsedUrls.length,
      status: response.status,
      accepted: response.status === 200 || response.status === 202,
    };
  }
}
