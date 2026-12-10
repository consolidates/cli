import { buildRequestBody } from "../args/body-builder";
import { getBoolFlag, getStringArrayFlag, getStringFlag, type ParsedArgs } from "../args/parser";
import type { ConsolidateClient } from "../client/http-client";
import { usageError } from "../exit-codes";
import { style } from "../ui/ansi";
import { renderResult, resolveEffectiveFormat, type OutputOptions } from "../ui/output";
import { createSpinner } from "../ui/spinner";

const HTTP_METHODS = new Set(["GET", "POST", "PATCH", "DELETE"]);

/**
 * Raw API escape hatch (like `gh api`).
 *   consolidate api /orders
 *   consolidate api POST /customers -f first_name=Maya -f email=maya@studio.co
 *   consolidate api GET /events --paginate --jsonl
 */
export async function runApiCommand(
  positionals: string[],
  flags: ParsedArgs["flags"],
  client: ConsolidateClient,
  output: OutputOptions,
  options: { readStdin?: () => Promise<string> } = {},
): Promise<void> {
  if (positionals.length === 0) {
    throw usageError(
      "Missing API path.",
      "Usage: consolidate api [GET|POST|PATCH|DELETE] <path> [-f key=val] [-F key=typed] [--body '{...}']",
    );
  }

  let method = getStringFlag(flags, "method")?.toUpperCase();
  let rawPath: string;

  if (HTTP_METHODS.has(positionals[0].toUpperCase()) && positionals.length >= 2) {
    method = positionals[0].toUpperCase();
    rawPath = positionals[1];
  } else {
    rawPath = positionals[0];
  }

  const body = await buildRequestBody(flags, { readStdin: options.readStdin });
  if (!method) {
    method = body !== undefined ? "POST" : "GET";
  }

  if (!HTTP_METHODS.has(method)) {
    throw usageError(`Unsupported HTTP method "${method}".`, "Use GET, POST, PATCH, or DELETE.");
  }

  // Parse custom headers (-H "Key: Value")
  const headers: Record<string, string> = {};
  for (const h of getStringArrayFlag(flags, "header")) {
    const idx = h.indexOf(":");
    if (idx <= 0) {
      throw usageError(`Invalid header "${h}". Expected "Name: Value".`);
    }
    headers[h.slice(0, idx).trim()] = h.slice(idx + 1).trim();
  }

  // Split query string if provided inline in rawPath
  const [pathOnly, qs] = rawPath.split("?");
  const query: Record<string, string | number | boolean | undefined> = {};
  if (qs) {
    const params = new URLSearchParams(qs);
    params.forEach((v, k) => {
      query[k] = v;
    });
  }

  const dryRun = getBoolFlag(flags, "dry-run");
  const paginate = getBoolFlag(flags, "all") || getBoolFlag(flags, "paginate");
  const includeHeaders = getBoolFlag(flags, "include");
  const cartToken = getStringFlag(flags, "cart-token");
  const effectiveFormat = resolveEffectiveFormat(output.format, output.isTTY);
  const spinner = createSpinner(`${method} ${pathOnly}…`, {
    enabled: effectiveFormat === "table" && !dryRun && output.isTTY,
  });

  try {
    if (paginate && method === "GET" && !dryRun) {
      const result = await client.paginateList(pathOnly, query, {
        onPage: (count, page) => spinner.update(`GET ${pathOnly} (${count} loaded, page ${page})…`),
      });
      spinner.stop();
      renderResult(result, output);
      return;
    }

    const res = await client.request({
      method: method as "GET" | "POST" | "PATCH" | "DELETE",
      path: pathOnly,
      query,
      body,
      headers,
      cartToken,
      dryRun,
    });
    spinner.stop();

    if (includeHeaders && !dryRun) {
      if (effectiveFormat === "json") {
        renderResult(
          { status: res.status, duration_ms: res.durationMs, headers: res.headers, data: res.data },
          output,
        );
        return;
      }
      output.stderr.write(
        `${style.muted(`HTTP ${res.status}`)} ${style.subtle(`(${res.durationMs}ms)`)}\n`,
      );
      for (const [k, v] of Object.entries(res.headers)) {
        output.stderr.write(`  ${style.muted(k)}: ${v}\n`);
      }
      output.stderr.write("\n");
    }

    renderResult(res.data, output, { title: `${method} ${pathOnly}` });
  } catch (err) {
    spinner.stop();
    throw err;
  }
}
