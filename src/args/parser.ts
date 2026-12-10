export interface ParsedArgs {
  positionals: string[];
  flags: Record<string, string | boolean | string[]>;
}

const SHORT_FLAG_MAP: Record<string, { name: string; takesValue: boolean }> = {
  h: { name: "help", takesValue: false },
  v: { name: "version", takesValue: false },
  q: { name: "quiet", takesValue: false },
  y: { name: "yes", takesValue: false },
  f: { name: "field", takesValue: true },
  F: { name: "raw-field", takesValue: true },
  H: { name: "header", takesValue: true },
  X: { name: "method", takesValue: true },
  d: { name: "body", takesValue: true },
  i: { name: "include", takesValue: false },
  p: { name: "profile", takesValue: true },
  l: { name: "limit", takesValue: true },
};

const BOOLEAN_FLAGS = new Set([
  "help",
  "version",
  "json",
  "jsonl",
  "ndjson",
  "table",
  "pretty",
  "quiet",
  "wide",
  "all",
  "paginate",
  "dry-run",
  "yes",
  "no-input",
  "no-color",
  "include",
  "verbose",
]);

const MULTI_VALUE_FLAGS = new Set(["field", "raw-field", "header", "type"]);

function setFlag(
  flags: Record<string, string | boolean | string[]>,
  name: string,
  value: string | boolean,
): void {
  if (MULTI_VALUE_FLAGS.has(name) && typeof value === "string") {
    const existing = flags[name];
    if (Array.isArray(existing)) {
      existing.push(value);
    } else if (typeof existing === "string") {
      flags[name] = [existing, value];
    } else {
      flags[name] = [value];
    }
    return;
  }
  flags[name] = value;
}

export function parseArgs(argv: string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags: Record<string, string | boolean | string[]> = {};
  let afterDoubleDash = false;

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];

    if (afterDoubleDash) {
      positionals.push(token);
      continue;
    }

    if (token === "--") {
      afterDoubleDash = true;
      continue;
    }

    if (token.startsWith("--")) {
      const eqIdx = token.indexOf("=");
      if (eqIdx !== -1) {
        const name = token.slice(2, eqIdx);
        const value = token.slice(eqIdx + 1);
        setFlag(flags, name, value);
        continue;
      }

      const name = token.slice(2);
      if (BOOLEAN_FLAGS.has(name)) {
        setFlag(flags, name, true);
        continue;
      }

      if (name.startsWith("no-") && BOOLEAN_FLAGS.has(name.slice(3))) {
        setFlag(flags, name.slice(3), false);
        continue;
      }

      // Check if next token is a value or another flag
      const next = argv[i + 1];
      if (next !== undefined && (!next.startsWith("-") || next === "-")) {
        setFlag(flags, name, next);
        i++;
      } else {
        setFlag(flags, name, true);
      }
      continue;
    }

    if (token.startsWith("-") && token.length > 1) {
      const shortChar = token[1];
      const spec = SHORT_FLAG_MAP[shortChar];
      if (spec) {
        if (spec.takesValue) {
          if (token.length > 2) {
            setFlag(flags, spec.name, token.slice(2));
          } else if (argv[i + 1] !== undefined) {
            setFlag(flags, spec.name, argv[i + 1]);
            i++;
          } else {
            setFlag(flags, spec.name, "");
          }
        } else {
          // Allow combined boolean short flags like -qi
          for (const ch of token.slice(1)) {
            const sub = SHORT_FLAG_MAP[ch];
            if (sub && !sub.takesValue) {
              setFlag(flags, sub.name, true);
            }
          }
        }
        continue;
      }
    }

    positionals.push(token);
  }

  return { positionals, flags };
}

export function getStringFlag(
  flags: ParsedArgs["flags"],
  name: string,
): string | undefined {
  const val = flags[name];
  if (typeof val === "string") return val;
  if (Array.isArray(val) && val.length > 0) return val[val.length - 1];
  return undefined;
}

export function getStringArrayFlag(flags: ParsedArgs["flags"], name: string): string[] {
  const val = flags[name];
  if (Array.isArray(val)) return val;
  if (typeof val === "string") return [val];
  return [];
}

export function getBoolFlag(flags: ParsedArgs["flags"], name: string): boolean {
  return flags[name] === true;
}

/** Splits a shell-like command line (used in the interactive REPL). */
export function tokenizeCommandLine(input: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let quote: '"' | "'" | null = null;
  let escaped = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (escaped) {
      current += ch;
      escaped = false;
      continue;
    }
    if (ch === "\\" && quote !== "'") {
      escaped = true;
      continue;
    }
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = "";
      }
      continue;
    }
    current += ch;
  }

  if (current.length > 0) tokens.push(current);
  return tokens;
}
