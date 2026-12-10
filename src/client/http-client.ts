import {
  authError,
  CliError,
  EXIT_CODE,
  exitCodeForHttpStatus,
} from "../exit-codes";
import { maskApiKey, type ResolvedAuthConfig } from "../config/store";
import { CLI_USER_AGENT } from "../version";

export interface HttpRequestOptions {
  method: "GET" | "POST" | "PATCH" | "DELETE";
  path: string;
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  headers?: Record<string, string>;
  cartToken?: string;
  dryRun?: boolean;
  maxRetries?: number;
}

export interface HttpResponse<T = unknown> {
  status: number;
  headers: Record<string, string>;
  data: T;
  durationMs: number;
  dryRun?: boolean;
}

export type FetchLike = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

export class ConsolidateClient {
  private readonly auth: ResolvedAuthConfig;
  private readonly fetchImpl: FetchLike;
  private readonly defaultMaxRetries: number;

  constructor(
    auth: ResolvedAuthConfig,
    options: {
      fetchImpl?: FetchLike;
      maxRetries?: number;
    } = {},
  ) {
    this.auth = auth;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.defaultMaxRetries = options.maxRetries ?? 2;
  }

  getAuth(): ResolvedAuthConfig {
    return this.auth;
  }

  buildUrl(
    path: string,
    query?: Record<string, string | number | boolean | undefined>,
  ): string {
    const normalizedPath = path.startsWith("/api/v1")
      ? path
      : `/api/v1${path.startsWith("/") ? path : `/${path}`}`;
    const url = new URL(`${this.auth.baseUrl}${normalizedPath}`);
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined && v !== "") {
          url.searchParams.set(k, String(v));
        }
      }
    }
    return url.toString();
  }

  async request<T = unknown>(options: HttpRequestOptions): Promise<HttpResponse<T>> {
    const url = this.buildUrl(options.path, options.query);
    const headers: Record<string, string> = {
      Accept: "application/json",
      "User-Agent": CLI_USER_AGENT,
      ...options.headers,
    };

    if (this.auth.apiKey) {
      headers.Authorization = `Bearer ${this.auth.apiKey}`;
    } else if (!options.dryRun) {
      throw authError("No API key configured.");
    }

    if (options.cartToken) {
      headers["Cart-Token"] = options.cartToken;
    }

    const hasBody =
      options.body !== undefined && (options.method === "POST" || options.method === "PATCH");
    if (hasBody) {
      headers["Content-Type"] = "application/json";
    }

    if (options.dryRun) {
      const redactedHeaders = { ...headers };
      if (redactedHeaders.Authorization) {
        redactedHeaders.Authorization = `Bearer ${maskApiKey(this.auth.apiKey ?? "")}`;
      }
      if (redactedHeaders["Cart-Token"]) {
        redactedHeaders["Cart-Token"] = "••••••••";
      }
      return {
        status: 0,
        headers: {},
        durationMs: 0,
        dryRun: true,
        data: {
          dry_run: true,
          method: options.method,
          url,
          headers: redactedHeaders,
          ...(hasBody ? { body: options.body } : {}),
        } as T,
      };
    }

    const maxRetries = options.maxRetries ?? this.defaultMaxRetries;
    let attempt = 0;

    while (true) {
      attempt++;
      const started = performance.now();
      let res: Response;
      try {
        res = await this.fetchImpl(url, {
          method: options.method,
          headers,
          body: hasBody ? JSON.stringify(options.body) : undefined,
        });
      } catch (err) {
        if (options.method === "GET" && attempt <= maxRetries) {
          await sleep(backoffMs(attempt));
          continue;
        }
        throw new CliError(
          `Network request failed: ${err instanceof Error ? err.message : String(err)}`,
          {
            code: "network_error",
            exitCode: EXIT_CODE.NETWORK,
            hint: `Verify connectivity and base URL (${this.auth.baseUrl}).`,
          },
        );
      }

      const durationMs = Math.round(performance.now() - started);

      // Retry transient 429 or 5xx on GET requests
      if (
        attempt <= maxRetries &&
        (res.status === 429 || (options.method === "GET" && res.status >= 500 && res.status <= 504))
      ) {
        const retryAfterHeader = res.headers.get("retry-after");
        const retryAfterSec = retryAfterHeader ? Number(retryAfterHeader) : NaN;
        const delayMs =
          !Number.isNaN(retryAfterSec) && retryAfterSec > 0
            ? Math.min(retryAfterSec * 1000, 10_000)
            : backoffMs(attempt);
        await sleep(delayMs);
        continue;
      }

      const responseHeaders: Record<string, string> = {};
      res.headers.forEach((value, key) => {
        responseHeaders[key.toLowerCase()] = value;
      });

      const rawText = await res.text();
      let parsed: unknown = null;
      if (rawText.length > 0) {
        try {
          parsed = JSON.parse(rawText);
        } catch {
          parsed = rawText;
        }
      }

      if (!res.ok) {
        const apiErr =
          parsed &&
          typeof parsed === "object" &&
          "error" in parsed &&
          parsed.error &&
          typeof parsed.error === "object"
            ? (parsed.error as { code?: string; message?: string })
            : null;

        const code = apiErr?.code ?? `http_${res.status}`;
        const message =
          apiErr?.message ??
          (typeof parsed === "string" && parsed.trim() ? parsed.trim() : `HTTP ${res.status}`);

        throw new CliError(message, {
          code,
          status: res.status,
          exitCode: exitCodeForHttpStatus(res.status),
          hint: hintForError(res.status, code, this.auth),
        });
      }

      return {
        status: res.status,
        headers: responseHeaders,
        data: parsed as T,
        durationMs,
      };
    }
  }

  /**
   * Auto-paginates a Stripe-style Consolidate list endpoint
   * (`{ object: "list", data: [...], has_more: boolean }`).
   */
  async paginateList(
    path: string,
    query: Record<string, string | number | boolean | undefined> = {},
    options: {
      maxPages?: number;
      onPage?: (countSoFar: number, page: number) => void;
    } = {},
  ): Promise<{ object: "list"; data: Array<Record<string, unknown>>; has_more: boolean }> {
    const all: Array<Record<string, unknown>> = [];
    let cursor = typeof query.starting_after === "string" ? query.starting_after : undefined;
    let hasMore = false;
    const maxPages = options.maxPages ?? 50;

    for (let page = 1; page <= maxPages; page++) {
      const res = await this.request<{
        object?: string;
        data?: Array<Record<string, unknown>>;
        has_more?: boolean;
      }>({
        method: "GET",
        path,
        query: {
          ...query,
          limit: query.limit ?? 100,
          ...(cursor ? { starting_after: cursor } : {}),
        },
      });

      const items = Array.isArray(res.data?.data) ? res.data.data : [];
      all.push(...items);
      hasMore = Boolean(res.data?.has_more);
      options.onPage?.(all.length, page);

      if (!hasMore || items.length === 0) break;
      const last = items[items.length - 1];
      if (typeof last.id !== "string") break;
      cursor = last.id;
    }

    return {
      object: "list",
      data: all,
      has_more: hasMore,
    };
  }
}

function backoffMs(attempt: number): number {
  return Math.min(300 * 2 ** (attempt - 1), 3000);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function hintForError(status: number, code: string, auth: ResolvedAuthConfig): string | undefined {
  if (status === 401) {
    return "Your API key is missing, invalid, or expired. Run `consolidate login` or check CONSOLIDATE_API_KEY.";
  }
  if (status === 403) {
    if (auth.keyType === "public") {
      return "You are using a public key (pk_), which only allows catalog reads and cart writes. Switch to a secret key (sk_).";
    }
    return "Grant the required permission to this API key in Consolidate Dashboard → Settings → API Keys.";
  }
  if (status === 404) {
    return "Double-check the resource ID or number. Run `list` to see available records.";
  }
  if (status === 429 || code === "rate_limited") {
    return "Rate limit reached. Wait a moment and retry, or reduce request concurrency.";
  }
  return undefined;
}
