export type FetchLike = typeof fetch;

export class ApiError extends Error {
  readonly status: number;
  readonly provider: string;
  readonly details?: string;

  constructor(
    provider: string,
    status: number,
    message: string,
    details?: string,
  ) {
    super(`[${provider}] HTTP ${status}: ${message}`);
    this.name = "ApiError";
    this.provider = provider;
    this.status = status;
    this.details = details;
  }
}

export function redactUrlSecrets(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    for (const sensitive of ["key", "api_key", "apikey", "token", "access_token"]) {
      if (parsed.searchParams.has(sensitive)) {
        parsed.searchParams.set(sensitive, "REDACTED");
      }
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

export interface HttpJsonOptions {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  headers?: Record<string, string>;
  body?: unknown;
  timeoutMs?: number;
  fetchImpl?: FetchLike;
  provider: string;
}

export async function httpJson<T>(
  url: string,
  options: HttpJsonOptions,
): Promise<T> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 25_000;

  const headers: Record<string, string> = {
    Accept: "application/json",
    ...options.headers,
  };

  let body: string | undefined;
  if (options.body !== undefined) {
    headers["Content-Type"] = headers["Content-Type"] ?? "application/json";
    body = JSON.stringify(options.body);
  }

  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: options.method ?? "GET",
      headers,
      body,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    throw new ApiError(
      options.provider,
      0,
      `Network error calling ${redactUrlSecrets(url)}: ${reason}`,
    );
  }

  const text = await response.text();

  if (!response.ok) {
    let apiMessage = response.statusText || "Request failed";
    try {
      const parsed = JSON.parse(text) as {
        error?: { message?: string } | string;
        message?: string;
      };
      if (typeof parsed.error === "string") {
        apiMessage = parsed.error;
      } else if (parsed.error?.message) {
        apiMessage = parsed.error.message;
      } else if (parsed.message) {
        apiMessage = parsed.message;
      }
    } catch {
      if (text.trim().length > 0) {
        apiMessage = text.slice(0, 300);
      }
    }
    throw new ApiError(options.provider, response.status, apiMessage, text.slice(0, 500));
  }

  if (!text.trim()) {
    return {} as T;
  }

  return JSON.parse(text) as T;
}
