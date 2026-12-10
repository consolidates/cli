import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { tokenizeCommandLine } from "../args/parser";
import { RESOURCE_CATALOG } from "../catalog/resources";
import { getHistoryPath, maskApiKey, resolveAuthConfig } from "../config/store";
import {
  CLEAR_TO_END,
  padEndVisible,
  style,
  SYNC_END,
  SYNC_START,
  terminalWidth,
} from "../ui/ansi";
import { CLI_VERSION } from "../version";

export interface Suggestion {
  insert: string;
  label: string;
  description: string;
}

const SLASH_SUGGESTIONS: Suggestion[] = [
  { insert: "orders list", label: "/orders", description: "List customer orders" },
  { insert: "customers list", label: "/customers", description: "List customers" },
  { insert: "products list", label: "/products", description: "List catalog products" },
  { insert: "inventory levels", label: "/inventory", description: "Inspect stock levels" },
  { insert: "events listen", label: "/events", description: "Stream live domain events" },
  { insert: "webhooks list", label: "/webhooks", description: "List webhook endpoints" },
  { insert: "api GET /", label: "/api", description: "Make a raw /api/v1 request" },
  { insert: "whoami", label: "/whoami", description: "Show active profile & API status" },
  { insert: "profile list", label: "/profile", description: "List or switch profiles" },
  { insert: "login", label: "/login", description: "Authenticate with an API key" },
  { insert: "schema", label: "/schema", description: "Print JSON CLI schema" },
  { insert: "/clear", label: "/clear", description: "Clear terminal screen" },
  { insert: "/help", label: "/help", description: "Show help and commands" },
  { insert: "/exit", label: "/exit", description: "Exit interactive session" },
];

export function computeSuggestions(buffer: string): Suggestion[] {
  const trimmed = buffer.trimStart();
  if (!trimmed) return [];

  if (trimmed.startsWith("/")) {
    const q = trimmed.toLowerCase();
    return SLASH_SUGGESTIONS.filter(
      (s) => s.label.startsWith(q) || s.description.toLowerCase().includes(q.slice(1)),
    ).slice(0, 6);
  }

  const parts = trimmed.trimEnd().split(/\s+/);
  const trailingSpace = /\s$/.test(buffer);
  if (parts.length === 1 && !trailingSpace) {
    const q = parts[0].toLowerCase();
    const candidates: Suggestion[] = [
      ...RESOURCE_CATALOG.map((r) => ({
        insert: `${r.name} `,
        label: r.name,
        description: r.summary,
      })),
      { insert: "api ", label: "api", description: "Raw /api/v1 request" },
      { insert: "whoami", label: "whoami", description: "Show auth status" },
      { insert: "login", label: "login", description: "Authenticate with an API key" },
      { insert: "profile ", label: "profile", description: "Manage saved profiles" },
      { insert: "config ", label: "config", description: "Manage CLI configuration" },
      { insert: "schema", label: "schema", description: "Machine-readable CLI schema" },
    ];
    return candidates.filter((c) => c.label.startsWith(q) && c.label !== q).slice(0, 6);
  }

  const resource = RESOURCE_CATALOG.find(
    (r) => r.name === parts[0] || r.aliases?.includes(parts[0]),
  );
  if (resource && ((parts.length === 1 && trailingSpace) || (parts.length === 2 && !trailingSpace))) {
    const actionQuery = (parts[1] ?? "").toLowerCase();
    const actions: Suggestion[] = resource.actions.map((a) => ({
      insert: `${resource.name} ${a.name}${a.params?.length ? " " : ""}`,
      label: `${resource.name} ${a.name}`,
      description: a.summary,
    }));
    if (resource.name === "events") {
      actions.push({
        insert: "events listen",
        label: "events listen",
        description: "Stream live domain events",
      });
    }
    if (resource.name === "webhooks") {
      actions.push({
        insert: "webhooks listen --forward-to http://localhost:3000/webhooks",
        label: "webhooks listen",
        description: "Forward live events to localhost",
      });
    }
    return actions
      .filter((a) => a.label.split(" ")[1].startsWith(actionQuery) && a.label.split(" ")[1] !== actionQuery)
      .slice(0, 6);
  }

  return [];
}

function loadHistory(env: Record<string, string | undefined>): string[] {
  const path = getHistoryPath(env);
  if (!existsSync(path)) return [];
  try {
    return readFileSync(path, "utf8")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(-200);
  } catch {
    return [];
  }
}

function saveHistory(history: string[], env: Record<string, string | undefined>): void {
  const path = getHistoryPath(env);
  try {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    writeFileSync(path, history.slice(-200).join("\n") + "\n", { mode: 0o600 });
  } catch {
    // Non-fatal
  }
}

export interface ReplOptions {
  executeCommand: (argv: string[]) => Promise<number>;
  env: Record<string, string | undefined>;
  profileOverride?: string;
  baseUrlOverride?: string;
  apiKeyOverride?: string;
}

/**
 * Claude Code-style terminal-native inline interactive session.
 * Stays in the normal terminal buffer so native scrollback, copy/paste,
 * and terminal search work seamlessly.
 */
export async function startInteractiveRepl(options: ReplOptions): Promise<void> {
  const stdin = process.stdin;
  const stdout = process.stdout;
  const history = loadHistory(options.env);

  const printHeader = () => {
    const auth = resolveAuthConfig(
      {
        profile: options.profileOverride,
        apiKey: options.apiKeyOverride,
        baseUrl: options.baseUrlOverride,
      },
      options.env,
    );
    const keyInfo = auth.apiKey
      ? `${style.success("●")} ${auth.profileName} ${style.muted(`(${maskApiKey(auth.apiKey)})`)}`
      : `${style.warning("◐")} ${style.muted("not authenticated — run")} ${style.accent("login")}`;

    stdout.write(
      `\n${style.brand("◆")} ${style.bold("consolidate")} ${style.muted(`v${CLI_VERSION}`)}\n` +
        `  ${keyInfo} ${style.subtle("·")} ${style.muted(auth.baseUrl)}\n` +
        `  ${style.subtle("Type a command (e.g. orders list) or / for slash commands · Ctrl+D to exit")}\n\n`,
    );
  };

  printHeader();

  while (true) {
    const line = await readInlinePrompt({
      stdin,
      stdout,
      history,
      getStatusLine: () => {
        const auth = resolveAuthConfig(
          {
            profile: options.profileOverride,
            apiKey: options.apiKeyOverride,
            baseUrl: options.baseUrlOverride,
          },
          options.env,
        );
        const host = auth.baseUrl.replace(/^https?:\/\//, "");
        return `${style.muted(auth.profileName)} ${style.subtle("·")} ${style.muted(host)} ${style.subtle("· / commands · Tab complete · ↑↓ history")}`;
      },
    });

    if (line === null) {
      stdout.write(`${style.muted("Goodbye.")}\n`);
      return;
    }

    const trimmed = line.trim();
    if (!trimmed) continue;

    if (history[history.length - 1] !== trimmed) {
      history.push(trimmed);
      saveHistory(history, options.env);
    }

    if (trimmed === "/exit" || trimmed === "exit" || trimmed === "quit" || trimmed === "/quit") {
      stdout.write(`${style.muted("Goodbye.")}\n`);
      return;
    }

    if (trimmed === "/clear" || trimmed === "clear") {
      stdout.write("\x1b[2J\x1b[H");
      printHeader();
      continue;
    }

    if (trimmed === "/help" || trimmed === "help" || trimmed === "?") {
      await options.executeCommand(["--help"]);
      continue;
    }

    // Resolve slash shortcuts (e.g. /orders -> orders list)
    let resolvedLine = trimmed;
    if (trimmed.startsWith("/")) {
      const match = SLASH_SUGGESTIONS.find((s) => s.label === trimmed.split(/\s+/)[0]);
      if (match && !match.insert.startsWith("/")) {
        const rest = trimmed.slice(trimmed.split(/\s+/)[0].length).trim();
        resolvedLine = rest ? `${match.insert.split(" ")[0]} ${rest}` : match.insert;
      } else {
        resolvedLine = trimmed.slice(1);
      }
    }

    const argv = tokenizeCommandLine(resolvedLine);
    if (argv.length === 0) continue;

    // Preserve global overrides in session
    if (options.profileOverride && !argv.includes("--profile") && !argv.includes("-p")) {
      argv.push("--profile", options.profileOverride);
    }
    if (options.baseUrlOverride && !argv.includes("--base-url")) {
      argv.push("--base-url", options.baseUrlOverride);
    }
    if (options.apiKeyOverride && !argv.includes("--api-key")) {
      argv.push("--api-key", options.apiKeyOverride);
    }

    await options.executeCommand(argv);
    stdout.write("\n");
  }
}

async function readInlinePrompt(params: {
  stdin: NodeJS.ReadStream;
  stdout: NodeJS.WriteStream;
  history: string[];
  getStatusLine: () => string;
}): Promise<string | null> {
  const { stdin, stdout, history, getStatusLine } = params;

  return new Promise<string | null>((resolve) => {
    let buffer = "";
    let cursor = 0;
    let historyIdx = history.length;
    let savedDraft = "";
    let suggestionIdx = 0;
    let menuDismissed = false;
    let linesBelowPrompt = 0;

    const wasRaw = Boolean(stdin.isRaw);
    stdin.setRawMode(true);
    stdin.resume();

    const clearRenderedBlock = () => {
      // Move cursor to start of prompt line (1 line below top rule), then up 1 line to top rule, and clear to end
      stdout.write(`\r\x1b[1A${CLEAR_TO_END}`);
      linesBelowPrompt = 0;
    };

    let hasRenderedOnce = false;

    const render = () => {
      const width = Math.min(terminalWidth(stdout), 96);
      const rule = style.subtle("─".repeat(Math.max(20, width)));
      const suggestions = menuDismissed ? [] : computeSuggestions(buffer);
      if (suggestionIdx >= suggestions.length) suggestionIdx = 0;

      const belowLines: string[] = [];
      belowLines.push(rule);

      if (suggestions.length > 0) {
        for (let i = 0; i < suggestions.length; i++) {
          const s = suggestions[i];
          const active = i === suggestionIdx;
          const marker = active ? style.brand("▸") : " ";
          const label = active ? style.bold(style.accent(s.label)) : style.muted(s.label);
          belowLines.push(`  ${marker} ${padEndVisible(label, 22)} ${style.subtle(s.description)}`);
        }
      } else {
        belowLines.push(`  ${getStatusLine()}`);
      }

      stdout.write(SYNC_START);
      if (hasRenderedOnce) {
        clearRenderedBlock();
      }
      hasRenderedOnce = true;

      // Top rule + prompt line + below lines
      stdout.write(`${rule}\n`);
      const promptPrefix = `${style.brand("❯")} `;
      const placeholder =
        buffer.length === 0 ? style.subtle("Type a command or / for slash commands") : "";
      stdout.write(`${promptPrefix}${buffer}${placeholder}\n`);
      stdout.write(belowLines.join("\n"));

      // Move cursor back up to the prompt line and position at cursor offset
      linesBelowPrompt = belowLines.length;
      stdout.write(`\x1b[${linesBelowPrompt}A\r\x1b[${2 + cursor}C`);
      stdout.write(SYNC_END);
    };

    const finish = (result: string | null) => {
      stdin.off("data", onData);
      stdin.setRawMode(wasRaw);
      stdin.pause();

      stdout.write(SYNC_START);
      if (hasRenderedOnce) {
        clearRenderedBlock();
      }
      if (result !== null && result.trim().length > 0) {
        stdout.write(`${style.brand("❯")} ${style.bold(result.trim())}\n`);
      }
      stdout.write(SYNC_END);
      resolve(result);
    };

    const onData = (chunk: Buffer) => {
      const key = chunk.toString("utf8");
      const suggestions = menuDismissed ? [] : computeSuggestions(buffer);

      // Ctrl+D on empty buffer exits cleanly
      if (key === "\x04") {
        if (buffer.length === 0) {
          finish(null);
        }
        return;
      }

      // Ctrl+C clears current line (or exits if already empty)
      if (key === "\x03") {
        if (buffer.length === 0) {
          finish(null);
          return;
        }
        buffer = "";
        cursor = 0;
        menuDismissed = false;
        render();
        return;
      }

      // Enter
      if (key === "\r" || key === "\n") {
        if (suggestions.length > 0 && buffer.startsWith("/")) {
          const chosen = suggestions[suggestionIdx];
          if (chosen && buffer.trim() !== chosen.label) {
            finish(chosen.insert);
            return;
          }
        }
        finish(buffer);
        return;
      }

      // Tab autocomplete
      if (key === "\t") {
        if (suggestions.length > 0) {
          const chosen = suggestions[suggestionIdx];
          if (chosen) {
            buffer = chosen.insert;
            cursor = buffer.length;
            suggestionIdx = 0;
            render();
          }
        }
        return;
      }

      // Escape dismisses suggestion menu
      if (key === "\x1b") {
        menuDismissed = true;
        render();
        return;
      }

      // Arrow Up
      if (key === "\x1b[A") {
        if (suggestions.length > 0) {
          suggestionIdx = (suggestionIdx - 1 + suggestions.length) % suggestions.length;
          render();
          return;
        }
        if (history.length > 0 && historyIdx > 0) {
          if (historyIdx === history.length) savedDraft = buffer;
          historyIdx--;
          buffer = history[historyIdx];
          cursor = buffer.length;
          menuDismissed = true;
          render();
        }
        return;
      }

      // Arrow Down
      if (key === "\x1b[B") {
        if (suggestions.length > 0) {
          suggestionIdx = (suggestionIdx + 1) % suggestions.length;
          render();
          return;
        }
        if (historyIdx < history.length) {
          historyIdx++;
          buffer = historyIdx === history.length ? savedDraft : history[historyIdx];
          cursor = buffer.length;
          menuDismissed = true;
          render();
        }
        return;
      }

      // Arrow Right
      if (key === "\x1b[C") {
        if (cursor < buffer.length) {
          cursor++;
          render();
        }
        return;
      }

      // Arrow Left
      if (key === "\x1b[D") {
        if (cursor > 0) {
          cursor--;
          render();
        }
        return;
      }

      // Ctrl+A (Home) / Ctrl+E (End)
      if (key === "\x01") {
        cursor = 0;
        render();
        return;
      }
      if (key === "\x05") {
        cursor = buffer.length;
        render();
        return;
      }

      // Ctrl+U (clear before cursor)
      if (key === "\x15") {
        buffer = buffer.slice(cursor);
        cursor = 0;
        menuDismissed = false;
        render();
        return;
      }

      // Ctrl+W (delete previous word)
      if (key === "\x17") {
        const before = buffer.slice(0, cursor).replace(/\S+\s*$/, "");
        buffer = before + buffer.slice(cursor);
        cursor = before.length;
        menuDismissed = false;
        render();
        return;
      }

      // Backspace
      if (key === "\x7f" || key === "\b") {
        if (cursor > 0) {
          buffer = buffer.slice(0, cursor - 1) + buffer.slice(cursor);
          cursor--;
          menuDismissed = false;
          suggestionIdx = 0;
          render();
        }
        return;
      }

      // Ignore unknown escape sequences
      if (key.startsWith("\x1b")) return;

      // Printable text (including paste)
      const printable = key.replace(/[\r\n]/g, "");
      if (printable.length > 0) {
        buffer = buffer.slice(0, cursor) + printable + buffer.slice(cursor);
        cursor += printable.length;
        menuDismissed = false;
        suggestionIdx = 0;
        render();
      }
    };

    stdin.on("data", onData);
    render();
  });
}
