import { buildRequestBody } from "../args/body-builder";
import { getBoolFlag, getStringFlag, type ParsedArgs } from "../args/parser";
import type { ActionSpec, ResourceSpec } from "../catalog/resources";
import type { ConsolidateClient } from "../client/http-client";
import { usageError } from "../exit-codes";
import { renderResult, resolveEffectiveFormat, type OutputOptions } from "../ui/output";
import { promptConfirm } from "../ui/prompt";
import { createSpinner } from "../ui/spinner";

export async function executeResourceAction(
  resource: ResourceSpec,
  action: ActionSpec,
  positionals: string[],
  flags: ParsedArgs["flags"],
  client: ConsolidateClient,
  output: OutputOptions,
  options: {
    stdinIsTTY?: boolean;
    readStdin?: () => Promise<string>;
  } = {},
): Promise<void> {
  // 1. Resolve path parameters
  let path = action.path;
  const params = action.params ?? [];
  for (let i = 0; i < params.length; i++) {
    const param = params[i];
    const value = positionals[i];
    if (!value && param.required) {
      throw usageError(
        `Missing required argument <${param.name}> for \`consolidate ${resource.name} ${action.name}\`.`,
        `Usage: consolidate ${resource.name} ${action.name} ${params.map((p) => `<${p.name}>`).join(" ")}`,
      );
    }
    if (value) {
      path = path.replace(`:${param.name}`, encodeURIComponent(value));
    }
  }

  // 2. Cart-Token check
  const cartToken = getStringFlag(flags, "cart-token");
  if (action.requiresCartToken && !cartToken && !getBoolFlag(flags, "dry-run")) {
    throw usageError(
      `Missing required --cart-token for \`consolidate ${resource.name} ${action.name}\`.`,
      "Pass --cart-token <token> returned when the cart was created.",
    );
  }

  // 3. Confirmation for destructive actions in interactive TTY (never hangs non-TTY)
  const dryRun = getBoolFlag(flags, "dry-run");
  const yes = getBoolFlag(flags, "yes") || getBoolFlag(flags, "no-input");
  const isInteractive = Boolean(options.stdinIsTTY ?? process.stdin.isTTY) && output.isTTY;
  if (action.confirmMessage && !yes && !dryRun && isInteractive) {
    const confirmed = await promptConfirm(action.confirmMessage, { defaultValue: false });
    if (!confirmed) {
      throw usageError("Operation cancelled.");
    }
  }

  // 4. Query parameters
  const query: Record<string, string | number | boolean | undefined> = {};
  for (const spec of action.flags ?? []) {
    if (spec.target !== "query") continue;
    const raw = getStringFlag(flags, spec.flag);
    if (raw !== undefined) {
      query[spec.key] = spec.type === "number" ? Number(raw) : raw;
    }
  }

  // 5. Request body (POST / PATCH)
  let body: Record<string, unknown> | undefined;
  if (action.method === "POST" || action.method === "PATCH") {
    const namedFields = (action.flags ?? [])
      .filter((f) => f.target === "body")
      .map((f) => ({ flag: f.flag, bodyKey: f.key, type: f.type }));

    body = await buildRequestBody(flags, {
      namedFields,
      readStdin: options.readStdin,
    });
  }

  // 6. Execute request with inline spinner (only in human TTY mode)
  const paginateAll = action.paginated && (getBoolFlag(flags, "all") || getBoolFlag(flags, "paginate"));
  const effectiveFormat = resolveEffectiveFormat(output.format, output.isTTY);
  const showSpinner = effectiveFormat === "table" && !dryRun && output.isTTY;

  const spinner = createSpinner(
    paginateAll
      ? `Fetching all ${resource.name}…`
      : `${action.method} ${path}…`,
    { enabled: showSpinner },
  );

  try {
    if (paginateAll && !dryRun) {
      const result = await client.paginateList(path, query, {
        onPage: (count, page) => {
          spinner.update(`Fetching ${resource.name} (${count} loaded, page ${page})…`);
        },
      });
      spinner.stop();
      renderResult(result, output, {
        columns: action.columns,
        emptyMessage: `No ${resource.name} found.`,
      });
      return;
    }

    const res = await client.request({
      method: action.method,
      path,
      query,
      body,
      cartToken,
      dryRun,
    });

    spinner.stop();
    renderResult(res.data, output, {
      columns: action.columns,
      title: `${resource.name} · ${action.name}`,
      emptyMessage: `No ${resource.name} found.`,
    });
  } catch (err) {
    spinner.stop();
    throw err;
  }
}
