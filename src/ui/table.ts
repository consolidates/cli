import {
  padEndVisible,
  padStartVisible,
  stripAnsi,
  style,
  terminalWidth,
  truncateVisible,
  visibleLength,
} from "./ansi";

export interface TableColumn {
  key: string;
  header?: string;
  align?: "left" | "right";
  maxWidth?: number;
  format?: (value: unknown, row: Record<string, unknown>) => string;
}

const STATUS_SUCCESS = new Set([
  "active",
  "confirmed",
  "fulfilled",
  "paid",
  "delivered",
  "completed",
  "received",
  "open",
]);
const STATUS_WARNING = new Set([
  "draft",
  "quote",
  "pending",
  "sent",
  "partially_paid",
  "partially_received",
  "completing",
  "packed",
  "shipped",
]);
const STATUS_DANGER = new Set([
  "cancelled",
  "canceled",
  "failed",
  "overdue",
  "void",
  "expired",
  "terminated",
  "inactive",
  "archived",
]);

export function formatStatusBadge(raw: unknown): string {
  if (raw == null) return style.muted("—");
  const s = String(raw);
  const lower = s.toLowerCase();
  if (STATUS_SUCCESS.has(lower)) return `${style.success("●")} ${style.success(s)}`;
  if (STATUS_WARNING.has(lower)) return `${style.warning("◐")} ${style.warning(s)}`;
  if (STATUS_DANGER.has(lower)) return `${style.danger("✕")} ${style.danger(s)}`;
  return `${style.muted("○")} ${s}`;
}

export function formatMoney(raw: unknown): string {
  if (raw == null || raw === "") return style.muted("—");
  const num = Number(raw);
  if (Number.isNaN(num)) return String(raw);
  const formatted = num.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `$${formatted}`;
}

export function formatShortId(raw: unknown, wide = false): string {
  if (raw == null) return style.muted("—");
  const s = String(raw);
  if (wide || s.length <= 16) return style.muted(s);
  return style.muted(`${s.slice(0, 8)}…${s.slice(-4)}`);
}

export function formatDateCell(raw: unknown): string {
  if (raw == null || raw === "") return style.muted("—");
  const s = String(raw);
  // Keep YYYY-MM-DD as-is; shorten ISO timestamps cleanly
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return style.muted(s);
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  const datePart = d.toISOString().slice(0, 10);
  const timePart = d.toISOString().slice(11, 16);
  return style.muted(`${datePart} ${timePart}`);
}

export function formatBoolean(raw: unknown): string {
  if (raw === true) return style.success("yes");
  if (raw === false) return style.muted("no");
  return style.muted("—");
}

function getNestedValue(row: Record<string, unknown>, path: string): unknown {
  if (path in row) return row[path];
  const parts = path.split(".");
  let current: unknown = row;
  for (const part of parts) {
    if (current == null || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

export function formatCellAuto(key: string, value: unknown, wide = false): string {
  if (value === null || value === undefined || value === "") return style.muted("—");
  if (key === "status") return formatStatusBadge(value);
  if (key === "is_active" || key === "is_default" || key === "track_inventory") {
    return formatBoolean(value);
  }
  if (
    key === "total_amount" ||
    key === "amount_paid" ||
    key === "subtotal" ||
    key === "price" ||
    key === "unit_price" ||
    key === "line_total" ||
    key === "delivery_fee" ||
    key === "tax_amount" ||
    key === "shipping_cost" ||
    key === "discount_amount"
  ) {
    return formatMoney(value);
  }
  if (key === "id" || key.endsWith("_id")) {
    return formatShortId(value, wide);
  }
  if (key.endsWith("_at") || key.endsWith("_date")) {
    return formatDateCell(value);
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return style.muted("—");
    if (typeof value[0] === "string") return value.join(", ");
    return style.muted(`${value.length} items`);
  }
  if (typeof value === "boolean") return formatBoolean(value);
  if (typeof value === "object") return style.muted(JSON.stringify(value));
  return String(value);
}

export function inferColumns(
  rows: Array<Record<string, unknown>>,
  preferredFields?: string[],
): TableColumn[] {
  if (preferredFields && preferredFields.length > 0) {
    return preferredFields.map((key) => ({
      key,
      header: key.replace(/_/g, " ").toUpperCase(),
      align: isNumericColumn(key) ? "right" : "left",
    }));
  }

  const first = rows[0] ?? {};
  const keys = Object.keys(first).filter((k) => {
    const val = first[k];
    return k !== "object" && (typeof val !== "object" || val === null || Array.isArray(val));
  });
  const selected = keys.slice(0, 6);
  return selected.map((key) => ({
    key,
    header: key.replace(/_/g, " ").toUpperCase(),
    align: isNumericColumn(key) ? "right" : "left",
  }));
}

function isNumericColumn(key: string): boolean {
  return (
    key === "number" ||
    key === "quantity" ||
    key === "on_hand" ||
    key === "committed" ||
    key === "available" ||
    key === "attempts" ||
    key === "price" ||
    key.endsWith("_amount") ||
    key.endsWith("_paid") ||
    key.endsWith("_cost") ||
    key.endsWith("_fee") ||
    key === "subtotal"
  );
}

export function renderTable(
  rows: Array<Record<string, unknown>>,
  options: {
    columns?: TableColumn[];
    fields?: string[];
    wide?: boolean;
    maxWidth?: number;
    emptyMessage?: string;
  } = {},
): string {
  if (rows.length === 0) {
    return style.muted(options.emptyMessage ?? "No records found.");
  }

  const wide = Boolean(options.wide);
  const cols =
    options.fields && options.fields.length > 0
      ? inferColumns(rows, options.fields)
      : (options.columns ?? inferColumns(rows));

  const headers = cols.map((c) => (c.header ?? c.key.replace(/_/g, " ")).toUpperCase());

  const formattedRows = rows.map((row) =>
    cols.map((col) => {
      const raw = getNestedValue(row, col.key);
      return col.format ? col.format(raw, row) : formatCellAuto(col.key, raw, wide);
    }),
  );

  // Calculate natural column widths
  const widths = cols.map((col, idx) => {
    let w = visibleLength(headers[idx]);
    for (const r of formattedRows) {
      w = Math.max(w, visibleLength(r[idx]));
    }
    if (!wide && col.maxWidth && w > col.maxWidth) {
      w = col.maxWidth;
    }
    return w;
  });

  // Shrink widest flexible columns if total exceeds terminal width
  const gap = 2;
  const maxTermWidth = options.maxWidth ?? terminalWidth();
  const totalWidth = () =>
    widths.reduce((sum, w) => sum + w, 0) + gap * Math.max(0, widths.length - 1);

  if (!wide) {
    let guard = 0;
    while (totalWidth() > maxTermWidth && guard < 100) {
      guard++;
      let widestIdx = -1;
      let widestVal = 10;
      for (let i = 0; i < widths.length; i++) {
        if (widths[i] > widestVal) {
          widestVal = widths[i];
          widestIdx = i;
        }
      }
      if (widestIdx === -1) break;
      widths[widestIdx] -= 1;
    }
  }

  const lines: string[] = [];

  // Header row
  const headerLine = cols
    .map((col, i) => {
      const text = style.muted(style.bold(truncateVisible(headers[i], widths[i])));
      return col.align === "right" ? padStartVisible(text, widths[i]) : padEndVisible(text, widths[i]);
    })
    .join(" ".repeat(gap));
  lines.push(headerLine);

  // Hairline rule
  const ruleWidth = Math.min(totalWidth(), maxTermWidth);
  lines.push(style.subtle("─".repeat(Math.max(12, ruleWidth))));

  // Data rows
  for (const row of formattedRows) {
    const line = cols
      .map((col, i) => {
        const cell = row[i];
        const clipped =
          visibleLength(cell) > widths[i]
            ? truncateVisible(stripAnsi(cell), widths[i])
            : cell;
        return col.align === "right"
          ? padStartVisible(clipped, widths[i])
          : padEndVisible(clipped, widths[i]);
      })
      .join(" ".repeat(gap));
    lines.push(line);
  }

  return lines.join("\n");
}
