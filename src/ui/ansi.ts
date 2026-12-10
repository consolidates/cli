/**
 * Terminal-native ANSI styling & measurement utilities.
 * Respects NO_COLOR, FORCE_COLOR, and TTY detection automatically.
 */

const ESC = String.fromCharCode(27);
const ANSI_ESCAPE_RE = new RegExp(`${ESC}\\[[0-9;?]*[ -/]*[@-~]`, "g");

export interface ColorConfig {
  enabled: boolean;
  truecolor: boolean;
}

export function detectColorSupport(
  isTTY = Boolean(process.stdout.isTTY),
  env: Record<string, string | undefined> = process.env,
): ColorConfig {
  if ("NO_COLOR" in env && env.NO_COLOR !== "") {
    return { enabled: false, truecolor: false };
  }
  if (env.FORCE_COLOR === "0") {
    return { enabled: false, truecolor: false };
  }
  if (env.FORCE_COLOR && env.FORCE_COLOR !== "0") {
    return { enabled: true, truecolor: true };
  }
  if (!isTTY || env.TERM === "dumb") {
    return { enabled: false, truecolor: false };
  }
  const ct = (env.COLORTERM ?? "").toLowerCase();
  const truecolor = ct === "truecolor" || ct === "24bit";
  return { enabled: true, truecolor };
}

let colorState: ColorConfig = detectColorSupport();

export function setColorConfig(next: ColorConfig): void {
  colorState = next;
}

export function isColorEnabled(): boolean {
  return colorState.enabled;
}

function wrap(open: string, close: string, text: string): string {
  if (!colorState.enabled || text.length === 0) return text;
  return `\x1b[${open}m${text}\x1b[${close}m`;
}

function fg24(r: number, g: number, b: number, fallbackCode: string, text: string): string {
  if (!colorState.enabled || text.length === 0) return text;
  if (colorState.truecolor) {
    return `\x1b[38;2;${r};${g};${b}m${text}\x1b[39m`;
  }
  return `\x1b[${fallbackCode}m${text}\x1b[39m`;
}

export const style = {
  bold: (s: string) => wrap("1", "22", s),
  dim: (s: string) => wrap("2", "22", s),
  italic: (s: string) => wrap("3", "23", s),
  underline: (s: string) => wrap("4", "24", s),
  inverse: (s: string) => wrap("7", "27", s),

  // Semantic palette (crisp, restrained, Claude Code-inspired)
  brand: (s: string) => fg24(217, 119, 87, "33", s), // warm terracotta accent
  accent: (s: string) => fg24(110, 168, 254, "36", s), // soft sky blue
  muted: (s: string) => fg24(138, 143, 152, "90", s), // slate gray
  subtle: (s: string) => fg24(92, 98, 108, "90", s), // darker hairline gray
  success: (s: string) => fg24(74, 222, 128, "32", s), // emerald
  warning: (s: string) => fg24(250, 204, 21, "33", s), // amber
  danger: (s: string) => fg24(248, 113, 113, "31", s), // coral red
  info: (s: string) => fg24(56, 189, 248, "36", s), // cyan
  purple: (s: string) => fg24(192, 132, 252, "35", s), // violet
  white: (s: string) => wrap("97", "39", s),
};

export function stripAnsi(input: string): string {
  return input.replace(ANSI_ESCAPE_RE, "");
}

export function visibleLength(input: string): number {
  return stripAnsi(input).length;
}

export function padEndVisible(input: string, width: number): string {
  const diff = width - visibleLength(input);
  return diff > 0 ? input + " ".repeat(diff) : input;
}

export function padStartVisible(input: string, width: number): string {
  const diff = width - visibleLength(input);
  return diff > 0 ? " ".repeat(diff) + input : input;
}

export function truncateVisible(input: string, maxWidth: number): string {
  if (maxWidth <= 0) return "";
  const plain = stripAnsi(input);
  if (plain.length <= maxWidth) return input;
  if (maxWidth === 1) return "…";
  return plain.slice(0, maxWidth - 1) + "…";
}

export function terminalWidth(stream: NodeJS.WriteStream = process.stdout): number {
  return stream.columns && stream.columns > 0 ? stream.columns : 100;
}

/** DEC Mode 2026 synchronized output prevents flicker during inline redraws. */
export const SYNC_START = "\x1b[?2026h";
export const SYNC_END = "\x1b[?2026l";
export const CLEAR_LINE = "\x1b[2K\r";
export const CLEAR_TO_END = "\x1b[J";
export const HIDE_CURSOR = "\x1b[?25l";
export const SHOW_CURSOR = "\x1b[?25h";
