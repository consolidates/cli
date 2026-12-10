import { CliError } from "../exit-codes";
import { style } from "./ansi";
import { renderDetail } from "./detail";
import { renderTable, type TableColumn } from "./table";

export type OutputFormat = "auto" | "table" | "json" | "jsonl" | "quiet";

export interface OutputOptions {
  format: OutputFormat;
  fields?: string[];
  wide?: boolean;
  isTTY: boolean;
  stdout: { write: (chunk: string) => unknown };
  stderr: { write: (chunk: string) => unknown };
}

export function resolveEffectiveFormat(format: OutputFormat, isTTY: boolean): Exclude<OutputFormat, "auto"> {
  if (format !== "auto") return format;
  return isTTY ? "table" : "json";
}

function projectRecord(
  record: Record<string, unknown>,
  fields?: string[],
): Record<string, unknown> {
  if (!fields || fields.length === 0) return record;
  const out: Record<string, unknown> = {};
  for (const field of fields) {
    if (field in record) {
      out[field] = record[field];
    }
  }
  return out;
}

export function renderResult(
  data: unknown,
  options: OutputOptions,
  meta: {
    columns?: TableColumn[];
    title?: string;
    emptyMessage?: string;
    hasMore?: boolean;
    nextCursor?: string;
  } = {},
): void {
  const mode = resolveEffectiveFormat(options.format, options.isTTY);
  const write = (text: string) => options.stdout.write(text.endsWith("\n") ? text : `${text}\n`);

  // Extract list items if this is a Consolidate paginated envelope { object: "list", data: [...], has_more }
  const isListEnvelope =
    data !== null &&
    typeof data === "object" &&
    !Array.isArray(data) &&
    (data as Record<string, unknown>).object === "list" &&
    Array.isArray((data as Record<string, unknown>).data);

  const listItems: Array<Record<string, unknown>> | null = isListEnvelope
    ? ((data as { data: Array<Record<string, unknown>> }).data ?? [])
    : Array.isArray(data)
      ? (data as Array<Record<string, unknown>>)
      : null;

  if (mode === "json") {
    if (options.fields && options.fields.length > 0) {
      if (isListEnvelope && listItems) {
        const envelope = data as Record<string, unknown>;
        write(
          JSON.stringify(
            { ...envelope, data: listItems.map((r) => projectRecord(r, options.fields)) },
            null,
            2,
          ),
        );
        return;
      }
      if (listItems) {
        write(JSON.stringify(listItems.map((r) => projectRecord(r, options.fields)), null, 2));
        return;
      }
      if (data && typeof data === "object") {
        write(JSON.stringify(projectRecord(data as Record<string, unknown>, options.fields), null, 2));
        return;
      }
    }
    write(JSON.stringify(data, null, 2));
    return;
  }

  if (mode === "jsonl") {
    if (listItems) {
      for (const item of listItems) {
        write(JSON.stringify(projectRecord(item, options.fields)));
      }
      return;
    }
    if (data && typeof data === "object") {
      write(JSON.stringify(projectRecord(data as Record<string, unknown>, options.fields)));
      return;
    }
    write(JSON.stringify(data));
    return;
  }

  if (mode === "quiet") {
    if (listItems) {
      for (const item of listItems) {
        const id = item.id ?? item.number ?? item.type ?? "";
        if (id !== "") write(String(id));
      }
      return;
    }
    if (data && typeof data === "object") {
      const rec = data as Record<string, unknown>;
      const id = rec.id ?? rec.number ?? "";
      if (id !== "") write(String(id));
      return;
    }
    if (data != null) write(String(data));
    return;
  }

  // Human-readable table / detail card mode
  if (listItems) {
    const rendered = renderTable(listItems, {
      columns: meta.columns,
      fields: options.fields,
      wide: options.wide,
      emptyMessage: meta.emptyMessage,
    });
    write(rendered);

    const hasMore =
      meta.hasMore ??
      (isListEnvelope ? Boolean((data as { has_more?: boolean }).has_more) : false);
    const lastId =
      meta.nextCursor ??
      (listItems.length > 0 && typeof listItems[listItems.length - 1].id === "string"
        ? (listItems[listItems.length - 1].id as string)
        : undefined);

    if (listItems.length > 0) {
      const parts = [style.muted(`${listItems.length} ${listItems.length === 1 ? "record" : "records"}`)];
      if (hasMore && lastId) {
        parts.push(style.muted(`more available — pass --starting-after ${lastId} or --all`));
      }
      write(parts.join(style.subtle("  ·  ")));
    }
    return;
  }

  if (data && typeof data === "object") {
    write(
      renderDetail(data as Record<string, unknown>, {
        title: meta.title,
        fields: options.fields,
        wide: options.wide,
      }),
    );
    return;
  }

  write(String(data ?? ""));
}

export function renderError(err: unknown, options: OutputOptions): void {
  const mode = resolveEffectiveFormat(options.format, options.isTTY);
  const cliErr =
    err instanceof CliError
      ? err
      : new CliError(err instanceof Error ? err.message : String(err), {
          code: "internal_error",
        });

  if (mode === "json" || mode === "jsonl") {
    options.stderr.write(JSON.stringify(cliErr.toJSON(), null, 2) + "\n");
    return;
  }

  const lines: string[] = [];
  const badge = cliErr.status ? `${cliErr.code} (${cliErr.status})` : cliErr.code;
  lines.push(`${style.danger("✕")} ${style.bold(cliErr.message)} ${style.muted(`[${badge}]`)}`);
  if (cliErr.hint) {
    lines.push(`  ${style.muted("→")} ${style.muted(cliErr.hint)}`);
  }
  options.stderr.write(lines.join("\n") + "\n");
}
