import { readFileSync } from "node:fs";
import { usageError } from "../exit-codes";
import { getStringArrayFlag, getStringFlag, type ParsedArgs } from "./parser";

function setNestedPath(target: Record<string, unknown>, keyPath: string, value: unknown): void {
  const parts = keyPath.split(".");
  let cursor = target;
  for (let i = 0; i < parts.length - 1; i++) {
    const part = parts[i];
    if (cursor[part] == null || typeof cursor[part] !== "object" || Array.isArray(cursor[part])) {
      cursor[part] = {};
    }
    cursor = cursor[part] as Record<string, unknown>;
  }
  cursor[parts[parts.length - 1]] = value;
}

function parseKeyValue(entry: string): [string, string] {
  const idx = entry.indexOf("=");
  if (idx <= 0) {
    throw usageError(
      `Invalid field syntax "${entry}". Expected key=value.`,
      "Example: -f first_name=Maya -F quantity=3",
    );
  }
  return [entry.slice(0, idx), entry.slice(idx + 1)];
}

export function coerceTypedValue(raw: string): unknown {
  if (raw === "true") return true;
  if (raw === "false") return false;
  if (raw === "null") return null;
  if (/^-?\d+(\.\d+)?$/.test(raw)) return Number(raw);
  if ((raw.startsWith("{") && raw.endsWith("}")) || (raw.startsWith("[") && raw.endsWith("]"))) {
    try {
      return JSON.parse(raw);
    } catch {
      return raw;
    }
  }
  if (raw.startsWith("@")) {
    const filePath = raw.slice(1);
    try {
      const content = readFileSync(filePath, "utf8");
      try {
        return JSON.parse(content);
      } catch {
        return content;
      }
    } catch (err) {
      throw usageError(
        `Could not read file "${filePath}": ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
  return raw;
}

/**
 * Builds a JSON request body from:
 *   1. --body '{...}' / --input '{...}' / --body @file.json / --body - (stdin)
 *   2. -f key=value (always string)
 *   3. -F key=value (typed: numbers, booleans, null, JSON, @file)
 *   4. Named CLI flags mapped from kebab-case to snake_case (optional allow-list)
 */
export async function buildRequestBody(
  flags: ParsedArgs["flags"],
  options: {
    namedFields?: Array<{ flag: string; bodyKey: string; type?: "string" | "number" | "boolean" | "json" }>;
    readStdin?: () => Promise<string>;
  } = {},
): Promise<Record<string, unknown> | undefined> {
  let body: Record<string, unknown> | undefined;

  const rawBodyArg = getStringFlag(flags, "body") ?? getStringFlag(flags, "input");
  if (rawBodyArg !== undefined) {
    let rawJson = rawBodyArg;
    if (rawBodyArg === "-") {
      rawJson = options.readStdin ? await options.readStdin() : await Bun.stdin.text();
    } else if (rawBodyArg.startsWith("@")) {
      const path = rawBodyArg.slice(1);
      try {
        rawJson = readFileSync(path, "utf8");
      } catch (err) {
        throw usageError(
          `Failed to read input file "${path}": ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
    try {
      const parsed = JSON.parse(rawJson);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw usageError("Request body must be a JSON object.");
      }
      body = parsed as Record<string, unknown>;
    } catch (err) {
      if (err instanceof Error && err.name === "CliError") throw err;
      throw usageError(
        "Invalid JSON in --body / --input.",
        "Pass valid JSON, e.g. --body '{\"first_name\":\"Maya\"}', or use -f key=value.",
      );
    }
  }

  // -f key=value (string)
  for (const entry of getStringArrayFlag(flags, "field")) {
    const [key, val] = parseKeyValue(entry);
    body ??= {};
    setNestedPath(body, key, val);
  }

  // -F key=value (typed)
  for (const entry of getStringArrayFlag(flags, "raw-field")) {
    const [key, val] = parseKeyValue(entry);
    body ??= {};
    setNestedPath(body, key, coerceTypedValue(val));
  }

  // Resource-specific named flags
  if (options.namedFields) {
    for (const spec of options.namedFields) {
      const val = flags[spec.flag];
      if (val === undefined) continue;
      body ??= {};
      if (spec.type === "boolean") {
        setNestedPath(body, spec.bodyKey, val === true || val === "true");
      } else if (spec.type === "number") {
        const num = Number(val);
        if (Number.isNaN(num)) {
          throw usageError(`Flag --${spec.flag} must be a number.`);
        }
        setNestedPath(body, spec.bodyKey, num);
      } else if (spec.type === "json") {
        if (typeof val === "string") {
          setNestedPath(body, spec.bodyKey, coerceTypedValue(val));
        } else {
          setNestedPath(body, spec.bodyKey, val);
        }
      } else {
        setNestedPath(body, spec.bodyKey, String(val));
      }
    }
  }

  return body;
}
