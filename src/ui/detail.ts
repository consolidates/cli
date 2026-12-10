import { padEndVisible, style } from "./ansi";
import { formatCellAuto, renderTable } from "./table";

/**
 * Renders a single record as a clean terminal-native detail card.
 * Nested arrays of objects (e.g. line_items, variants, deliveries) are rendered
 * as indented mini-tables directly beneath the scalar fields.
 */
export function renderDetail(
  record: Record<string, unknown>,
  options: {
    title?: string;
    fields?: string[];
    wide?: boolean;
  } = {},
): string {
  const wide = Boolean(options.wide);
  const lines: string[] = [];

  if (options.title) {
    lines.push(`${style.brand("◆")} ${style.bold(options.title)}`);
    lines.push(style.subtle("─".repeat(Math.max(24, options.title.length + 4))));
  }

  const entries = Object.entries(record).filter(([k]) => {
    if (k === "object") return false;
    if (options.fields && options.fields.length > 0) {
      return options.fields.includes(k);
    }
    return true;
  });

  const scalars: Array<[string, unknown]> = [];
  const nestedObjects: Array<[string, Record<string, unknown>]> = [];
  const nestedArrays: Array<[string, Array<Record<string, unknown>>]> = [];

  for (const [key, val] of entries) {
    if (Array.isArray(val) && val.length > 0 && typeof val[0] === "object" && val[0] !== null) {
      nestedArrays.push([key, val as Array<Record<string, unknown>>]);
    } else if (val !== null && typeof val === "object" && !Array.isArray(val)) {
      nestedObjects.push([key, val as Record<string, unknown>]);
    } else {
      scalars.push([key, val]);
    }
  }

  const labelWidth = Math.min(
    24,
    Math.max(10, ...scalars.map(([k]) => k.replace(/_/g, " ").length)),
  );

  for (const [key, val] of scalars) {
    const label = style.muted(padEndVisible(key.replace(/_/g, " "), labelWidth));
    const formatted =
      key === "id" || key.endsWith("_id")
        ? String(val ?? style.muted("—"))
        : formatCellAuto(key, val, wide);
    lines.push(`  ${label}  ${formatted}`);
  }

  for (const [key, obj] of nestedObjects) {
    lines.push("");
    lines.push(`  ${style.bold(key.replace(/_/g, " "))}`);
    const subEntries = Object.entries(obj);
    const subWidth = Math.min(
      22,
      Math.max(8, ...subEntries.map(([k]) => k.replace(/_/g, " ").length)),
    );
    for (const [sk, sv] of subEntries) {
      const label = style.muted(padEndVisible(sk.replace(/_/g, " "), subWidth));
      lines.push(`    ${label}  ${formatCellAuto(sk, sv, wide)}`);
    }
  }

  for (const [key, arr] of nestedArrays) {
    lines.push("");
    lines.push(`  ${style.bold(`${key.replace(/_/g, " ")} (${arr.length})`)}`);
    const rendered = renderTable(arr, { wide });
    for (const tableLine of rendered.split("\n")) {
      lines.push(`    ${tableLine}`);
    }
  }

  return lines.join("\n");
}
