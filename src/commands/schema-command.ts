import { findAction, findResource, RESOURCE_CATALOG } from "../catalog/resources";
import { EXIT_CODE, usageError } from "../exit-codes";
import { renderResult, type OutputOptions } from "../ui/output";
import { CLI_VERSION, DEFAULT_BASE_URL } from "../version";

/**
 * Agent-first machine-readable introspection of the CLI command tree.
 *   consolidate schema
 *   consolidate schema orders
 *   consolidate schema orders create
 */
export function buildCliSchema() {
  return {
    name: "consolidate",
    version: CLI_VERSION,
    default_base_url: DEFAULT_BASE_URL,
    exit_codes: EXIT_CODE,
    global_flags: [
      { flag: "--json", type: "boolean", description: "Output pretty JSON (auto-enabled when piped)" },
      { flag: "--jsonl", type: "boolean", description: "Output newline-delimited JSON" },
      { flag: "--table", type: "boolean", description: "Force human-readable table/detail output" },
      { flag: "--quiet", short: "-q", type: "boolean", description: "Output only record IDs" },
      { flag: "--fields", type: "string", description: "Comma-separated list of fields/columns to include" },
      { flag: "--wide", type: "boolean", description: "Do not truncate IDs or wide columns" },
      { flag: "--all", type: "boolean", description: "Auto-paginate list endpoints" },
      { flag: "--dry-run", type: "boolean", description: "Preview HTTP request without sending it" },
      { flag: "--yes", short: "-y", type: "boolean", description: "Skip interactive confirmation prompts" },
      { flag: "--no-input", type: "boolean", description: "Never prompt interactively" },
      { flag: "--profile", short: "-p", type: "string", description: "Config profile name" },
      { flag: "--api-key", type: "string", description: "Override API key (or CONSOLIDATE_API_KEY)" },
      { flag: "--base-url", type: "string", description: "Override API base URL (or CONSOLIDATE_API_URL)" },
      { flag: "--cart-token", type: "string", description: "Cart-Token header for cart endpoints" },
      { flag: "--body", short: "-d", type: "string", description: "JSON body, @file.json, or - for stdin" },
      { flag: "--field", short: "-f", type: "string[]", description: "String body field (key=value)" },
      { flag: "--raw-field", short: "-F", type: "string[]", description: "Typed body field (key=123|true|JSON|@file)" },
    ],
    top_level_commands: [
      { name: "login", summary: "Authenticate with an API key and save a profile" },
      { name: "logout", summary: "Remove stored credentials for a profile" },
      { name: "whoami", summary: "Display active auth profile and verify connectivity" },
      { name: "auth", summary: "Manage authentication (status, login, logout, switch)" },
      { name: "config", summary: "Get or set CLI configuration values" },
      { name: "profile", summary: "List, switch, or delete saved profiles" },
      { name: "api", summary: "Make raw authenticated requests to any /api/v1 endpoint" },
      { name: "events listen", summary: "Tail the live domain event stream" },
      { name: "webhooks listen", summary: "Forward live domain events to a local HTTP endpoint" },
      { name: "schema", summary: "Emit machine-readable CLI schema for AI agents" },
      { name: "completion", summary: "Generate shell completions (zsh, bash, fish)" },
    ],
    resources: RESOURCE_CATALOG.map((r) => ({
      name: r.name,
      aliases: r.aliases ?? [],
      summary: r.summary,
      actions: r.actions.map((a) => ({
        name: a.name,
        aliases: a.aliases ?? [],
        summary: a.summary,
        method: a.method,
        path: `/api/v1${a.path}`,
        paginated: Boolean(a.paginated),
        requires_cart_token: Boolean(a.requiresCartToken),
        params: a.params ?? [],
        flags: a.flags ?? [],
        examples: a.examples ?? [],
      })),
    })),
  };
}

export function runSchemaCommand(positionals: string[], output: OutputOptions): void {
  const [resourceName, actionName] = positionals;
  const jsonOutput: OutputOptions = { ...output, format: "json" };

  if (!resourceName) {
    renderResult(buildCliSchema(), jsonOutput);
    return;
  }

  const resource = findResource(resourceName);
  if (!resource) {
    throw usageError(
      `Unknown resource "${resourceName}".`,
      `Available resources: ${RESOURCE_CATALOG.map((r) => r.name).join(", ")}`,
    );
  }

  if (!actionName) {
    renderResult(
      {
        name: resource.name,
        aliases: resource.aliases ?? [],
        summary: resource.summary,
        actions: resource.actions.map((a) => ({
          name: a.name,
          aliases: a.aliases ?? [],
          summary: a.summary,
          method: a.method,
          path: `/api/v1${a.path}`,
          paginated: Boolean(a.paginated),
          params: a.params ?? [],
          flags: a.flags ?? [],
          examples: a.examples ?? [],
        })),
      },
      jsonOutput,
    );
    return;
  }

  const action = findAction(resource, actionName);
  if (!action) {
    throw usageError(
      `Unknown action "${actionName}" on "${resource.name}".`,
      `Available: ${resource.actions.map((a) => a.name).join(", ")}`,
    );
  }

  renderResult(
    {
      resource: resource.name,
      action: action.name,
      summary: action.summary,
      method: action.method,
      path: `/api/v1${action.path}`,
      paginated: Boolean(action.paginated),
      requires_cart_token: Boolean(action.requiresCartToken),
      params: action.params ?? [],
      flags: action.flags ?? [],
      examples: action.examples ?? [],
    },
    jsonOutput,
  );
}
