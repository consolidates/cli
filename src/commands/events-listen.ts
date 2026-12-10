import { getBoolFlag, getStringArrayFlag, getStringFlag, type ParsedArgs } from "../args/parser";
import type { ConsolidateClient } from "../client/http-client";
import { padEndVisible, style } from "../ui/ansi";
import { resolveEffectiveFormat, type OutputOptions } from "../ui/output";

export interface DomainEventRecord {
  id: string;
  type: string;
  created_at: string;
  subject_type: string;
  subject_id: string;
  data?: Record<string, unknown> | null;
}

export interface ListenOptions {
  signal?: AbortSignal;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

export function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export function parseEventTypesFilter(flags: ParsedArgs["flags"]): Set<string> | null {
  const raw = getStringArrayFlag(flags, "type")
    .flatMap((t) => t.split(","))
    .map((t) => t.trim())
    .filter(Boolean);
  return raw.length > 0 ? new Set(raw) : null;
}

export function formatEventTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(11, 19) || iso;
  return d.toISOString().slice(11, 19);
}

export async function runEventsListen(
  flags: ParsedArgs["flags"],
  client: ConsolidateClient,
  output: OutputOptions,
  options: ListenOptions = {},
): Promise<void> {
  const intervalMs = Math.max(250, Number(getStringFlag(flags, "interval") ?? 2000) || 2000);
  const maxEvents = getStringFlag(flags, "max-events")
    ? Number(getStringFlag(flags, "max-events"))
    : undefined;
  const fromBeginning = getBoolFlag(flags, "from-beginning");
  const typeFilter = parseEventTypesFilter(flags);
  const singleTypeQuery = typeFilter && typeFilter.size === 1 ? [...typeFilter][0] : undefined;
  const sleep = options.sleep ?? defaultSleep;
  const mode = resolveEffectiveFormat(output.format, output.isTTY);

  // Set up Ctrl+C handling if caller didn't pass an AbortSignal
  const controller = new AbortController();
  const signal = options.signal ?? controller.signal;
  const onSigint = () => controller.abort();
  if (!options.signal) {
    process.on("SIGINT", onSigint);
  }

  let cursor = getStringFlag(flags, "starting-after");

  try {
    // Unless --from-beginning or explicit --starting-after is set, seed cursor to latest event
    if (!fromBeginning && !cursor) {
      let pageCursor: string | undefined;
      for (let i = 0; i < 20; i++) {
        const res = await client.request<{ data: DomainEventRecord[]; has_more: boolean }>({
          method: "GET",
          path: "/events",
          query: { limit: 100, ...(pageCursor ? { starting_after: pageCursor } : {}) },
        });
        const items = res.data?.data ?? [];
        if (items.length > 0) {
          pageCursor = items[items.length - 1].id;
        }
        if (!res.data?.has_more || items.length === 0) break;
      }
      cursor = pageCursor;
    }

    if (mode === "table") {
      const filterText = typeFilter ? ` (${[...typeFilter].join(", ")})` : " (all types)";
      output.stderr.write(
        `${style.brand("◆")} ${style.bold("Listening for events")}${style.muted(filterText)} ${style.subtle(`· polling every ${intervalMs}ms · Ctrl+C to stop`)}\n`,
      );
    }

    let emitted = 0;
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

        if (mode === "json" || mode === "jsonl") {
          output.stdout.write(JSON.stringify(evt) + "\n");
        } else if (mode === "quiet") {
          output.stdout.write(`${evt.id}\n`);
        } else {
          const ts = style.muted(formatEventTime(evt.created_at));
          const typeCol = padEndVisible(style.accent(evt.type), 26);
          const subjectCol = padEndVisible(`${evt.subject_type}:${evt.subject_id}`, 28);
          output.stdout.write(`  ${ts}  ${typeCol}  ${subjectCol}  ${style.subtle(evt.id)}\n`);
        }

        emitted++;
        if (maxEvents !== undefined && emitted >= maxEvents) {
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
