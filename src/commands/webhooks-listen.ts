import { getBoolFlag, getStringFlag, type ParsedArgs } from "../args/parser";
import type { ConsolidateClient, FetchLike } from "../client/http-client";
import { signWebhookPayload } from "../client/signature";
import { usageError } from "../exit-codes";
import { padEndVisible, style } from "../ui/ansi";
import { resolveEffectiveFormat, type OutputOptions } from "../ui/output";
import { CLI_USER_AGENT } from "../version";
import {
  defaultSleep,
  formatEventTime,
  parseEventTypesFilter,
  type DomainEventRecord,
  type ListenOptions,
} from "./events-listen";

function generateLocalSecret(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `whsec_local_${hex}`;
}

/**
 * Local webhook forwarder (like `stripe listen --forward-to`).
 * Polls Consolidate's ordered `/api/v1/events` stream, signs each event with
 * HMAC-SHA256 (`Consolidate-Signature`), POSTs it to the local target URL,
 * and logs live status + latency inline into normal scrollback.
 */
export async function runWebhooksListen(
  flags: ParsedArgs["flags"],
  client: ConsolidateClient,
  output: OutputOptions,
  options: ListenOptions & { forwardFetch?: FetchLike } = {},
): Promise<void> {
  const forwardTo = getStringFlag(flags, "forward-to");
  if (!forwardTo) {
    throw usageError(
      "Missing required --forward-to <url> flag.",
      "Example: consolidate webhooks listen --forward-to http://localhost:3000/webhooks",
    );
  }

  try {
    new URL(forwardTo);
  } catch {
    throw usageError(`Invalid --forward-to URL: "${forwardTo}".`);
  }

  const secret = getStringFlag(flags, "secret") ?? generateLocalSecret();
  const intervalMs = Math.max(250, Number(getStringFlag(flags, "interval") ?? 2000) || 2000);
  const maxEvents = getStringFlag(flags, "max-events")
    ? Number(getStringFlag(flags, "max-events"))
    : undefined;
  const fromBeginning = getBoolFlag(flags, "from-beginning");
  const typeFilter = parseEventTypesFilter(flags);
  const singleTypeQuery = typeFilter && typeFilter.size === 1 ? [...typeFilter][0] : undefined;
  const sleep = options.sleep ?? defaultSleep;
  const forwardFetch = options.forwardFetch ?? fetch;
  const mode = resolveEffectiveFormat(output.format, output.isTTY);

  const controller = new AbortController();
  const signal = options.signal ?? controller.signal;
  const onSigint = () => controller.abort();
  if (!options.signal) {
    process.on("SIGINT", onSigint);
  }

  let cursor = getStringFlag(flags, "starting-after");

  try {
    if (!fromBeginning && !cursor) {
      let pageCursor: string | undefined;
      for (let i = 0; i < 20; i++) {
        const res = await client.request<{ data: DomainEventRecord[]; has_more: boolean }>({
          method: "GET",
          path: "/events",
          query: { limit: 100, ...(pageCursor ? { starting_after: pageCursor } : {}) },
        });
        const items = res.data?.data ?? [];
        if (items.length > 0) pageCursor = items[items.length - 1].id;
        if (!res.data?.has_more || items.length === 0) break;
      }
      cursor = pageCursor;
    }

    if (mode === "table") {
      output.stderr.write(
        `${style.brand("◆")} ${style.bold("Forwarding webhooks")} ${style.muted("→")} ${style.accent(forwardTo)}\n` +
          `  ${style.muted("Signing secret:")} ${style.bold(secret)}\n` +
          `  ${style.subtle(`Polling every ${intervalMs}ms · Ctrl+C to stop`)}\n\n`,
      );
    }

    let delivered = 0;
    while (!signal.aborted) {
      const res = await client.request<{ data: DomainEventRecord[]; has_more: boolean }>({
        method: "GET",
        path: "/events",
        query: {
          limit: 100,
          ...(cursor ? { starting_after: cursor } : {}),
          ...(singleTypeQuery ? { type: singleTypeQuery } : {}),
        },
      });

      const items = res.data?.data ?? [];
      for (const evt of items) {
        cursor = evt.id;
        if (typeFilter && !typeFilter.has(evt.type)) continue;

        const rawBody = JSON.stringify(evt);
        const signature = await signWebhookPayload(secret, rawBody);
        const started = performance.now();

        let status = 0;
        let errorMessage: string | undefined;
        try {
          const fwdRes = await forwardFetch(forwardTo, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "User-Agent": CLI_USER_AGENT,
              "Consolidate-Event-Id": evt.id,
              "Consolidate-Event-Type": evt.type,
              "Consolidate-Signature": signature,
            },
            body: rawBody,
          });
          status = fwdRes.status;
        } catch (err) {
          errorMessage = err instanceof Error ? err.message : String(err);
        }

        const durationMs = Math.round(performance.now() - started);

        if (mode === "json" || mode === "jsonl") {
          output.stdout.write(
            JSON.stringify({
              event_id: evt.id,
              event_type: evt.type,
              forward_to: forwardTo,
              status,
              duration_ms: durationMs,
              ...(errorMessage ? { error: errorMessage } : {}),
            }) + "\n",
          );
        } else if (mode === "quiet") {
          output.stdout.write(`${evt.id}\t${status}\n`);
        } else {
          const ts = style.muted(formatEventTime(evt.created_at));
          const statusBadge = errorMessage
            ? style.danger(`ERR (${errorMessage})`)
            : status >= 200 && status < 300
              ? style.success(`${status} OK`)
              : style.danger(`${status}`);
          const typeCol = padEndVisible(style.accent(evt.type), 26);
          output.stdout.write(
            `  ${ts}  ${padEndVisible(statusBadge, 12)}  ${typeCol}  ${style.subtle(`${durationMs}ms · ${evt.id}`)}\n`,
          );
        }

        delivered++;
        if (maxEvents !== undefined && delivered >= maxEvents) {
          return;
        }
      }

      if (!res.data?.has_more) {
        await sleep(intervalMs, signal);
      }
    }
  } finally {
    if (!options.signal) {
      process.off("SIGINT", onSigint);
    }
  }
}
