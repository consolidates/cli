import {
  findAction,
  findResource,
  RESOURCE_CATALOG,
  type ActionSpec,
  type ResourceSpec,
} from "../catalog/resources";
import { padEndVisible, style } from "../ui/ansi";
import { resolveEffectiveFormat, type OutputOptions } from "../ui/output";
import { CLI_VERSION } from "../version";
import { buildCliSchema, runSchemaCommand } from "./schema-command";

export function renderRootHelp(output: OutputOptions): void {
  if (resolveEffectiveFormat(output.format, output.isTTY) === "json") {
    output.stdout.write(JSON.stringify(buildCliSchema(), null, 2) + "\n");
    return;
  }

  const lines: string[] = [
    "",
    `${style.brand("◆")} ${style.bold("consolidate")} ${style.muted(`v${CLI_VERSION}`)}  ${style.muted("— terminal-native CLI for Consolidate")}`,
    "",
    `${style.muted("USAGE")}`,
    `  ${style.bold("consolidate")}                        ${style.muted("Start interactive inline session")}`,
    `  ${style.bold("consolidate")} <resource> <action>    ${style.muted("Run a resource command")}`,
    `  ${style.bold("consolidate")} api [METHOD] <path>    ${style.muted("Call any /api/v1 endpoint directly")}`,
    "",
    `${style.muted("CORE COMMANDS")}`,
    formatRow("login", "Authenticate with an API key and save a profile"),
    formatRow("whoami", "Show active profile, key type, and API status"),
    formatRow("config", "View or edit CLI configuration"),
    formatRow("profile", "List, switch, or delete saved profiles"),
    formatRow("api", "Make raw authenticated requests to /api/v1"),
    formatRow("events listen", "Stream live business events inline"),
    formatRow("webhooks listen", "Forward live events to localhost with HMAC signatures"),
    formatRow("schema", "Print machine-readable CLI schema (for AI agents)"),
    formatRow("completion", "Generate shell completions (zsh, bash, fish)"),
    "",
    `${style.muted("RESOURCES")}`,
    ...RESOURCE_CATALOG.map((r) => formatRow(r.name, r.summary)),
    "",
    `${style.muted("GLOBAL FLAGS")}`,
    formatRow("--json · --jsonl · -q", "Machine-readable output (auto-JSON when piped)"),
    formatRow("--table · --wide", "Force human table output / disable truncation"),
    formatRow("--fields <a,b>", "Select specific columns or JSON fields"),
    formatRow("--all · --paginate", "Fetch all pages automatically"),
    formatRow("--dry-run", "Preview HTTP request without sending"),
    formatRow("-f k=v · -F k=typed", "Set string or typed JSON body fields"),
    formatRow("--body <json|@file|->", "Provide raw JSON body or read from stdin"),
    formatRow("--profile · --api-key", "Override profile or API key (CONSOLIDATE_API_KEY)"),
    formatRow("--base-url <url>", "Override API host (CONSOLIDATE_API_URL)"),
    "",
    `${style.muted("EXAMPLES")}`,
    `  ${style.accent("consolidate orders list --status confirmed")}`,
    `  ${style.accent("consolidate customers create --first-name Maya --email maya@studio.co")}`,
    `  ${style.accent("consolidate webhooks listen --forward-to http://localhost:3000/webhooks")}`,
    `  ${style.accent("consolidate orders list --all --jsonl | jq .total_amount")}`,
    "",
    `${style.muted("Run")} ${style.bold("consolidate <resource> --help")} ${style.muted("for action details.")}`,
    "",
  ];

  output.stdout.write(lines.join("\n"));
}

export function renderResourceHelp(resource: ResourceSpec, output: OutputOptions): void {
  if (resolveEffectiveFormat(output.format, output.isTTY) === "json") {
    runSchemaCommand([resource.name], output);
    return;
  }

  const extraActions: Array<{ name: string; summary: string }> = [];
  if (resource.name === "events") {
    extraActions.push({ name: "listen", summary: "Stream live domain events inline (polls /events)" });
  }
  if (resource.name === "webhooks") {
    extraActions.push({
      name: "listen",
      summary: "Forward live domain events to a local URL (--forward-to)",
    });
  }

  const aliasText =
    resource.aliases && resource.aliases.length > 0
      ? ` ${style.muted(`(aliases: ${resource.aliases.join(", ")})`)}`
      : "";

  const lines: string[] = [
    "",
    `${style.brand("◆")} ${style.bold(`consolidate ${resource.name}`)}${aliasText}`,
    `  ${style.muted(resource.summary)}`,
    "",
    `${style.muted("ACTIONS")}`,
    ...resource.actions.map((a) => formatRow(a.name, `${a.summary}  ${style.subtle(`${a.method} ${a.path}`)}`)),
    ...extraActions.map((a) => formatRow(a.name, a.summary)),
    "",
    `${style.muted("Run")} ${style.bold(`consolidate ${resource.name} <action> --help`)} ${style.muted("for flags and examples.")}`,
    "",
  ];

  output.stdout.write(lines.join("\n"));
}

export function renderActionHelp(
  resource: ResourceSpec,
  action: ActionSpec,
  output: OutputOptions,
): void {
  if (resolveEffectiveFormat(output.format, output.isTTY) === "json") {
    runSchemaCommand([resource.name, action.name], output);
    return;
  }

  const paramUsage = (action.params ?? []).map((p) => `<${p.name}>`).join(" ");
  const lines: string[] = [
    "",
    `${style.brand("◆")} ${style.bold(`consolidate ${resource.name} ${action.name}`)} ${style.muted(`${action.method} /api/v1${action.path}`)}`,
    `  ${style.muted(action.summary)}`,
    "",
    `${style.muted("USAGE")}`,
    `  ${style.bold(`consolidate ${resource.name} ${action.name}`)}${paramUsage ? ` ${paramUsage}` : ""} [flags]`,
  ];

  if (action.params && action.params.length > 0) {
    lines.push("", `${style.muted("ARGUMENTS")}`);
    for (const p of action.params) {
      lines.push(formatRow(`<${p.name}>`, p.description));
    }
  }

  if (action.flags && action.flags.length > 0) {
    lines.push("", `${style.muted("FLAGS")}`);
    for (const f of action.flags) {
      const req = f.required ? style.warning(" (required)") : "";
      lines.push(formatRow(`--${f.flag}`, `${f.description}${req}`));
    }
  }

  if (action.requiresCartToken) {
    lines.push("", formatRow("--cart-token", `Cart-Token header ${style.warning("(required)")}`));
  }

  if (action.examples && action.examples.length > 0) {
    lines.push("", `${style.muted("EXAMPLES")}`);
    for (const ex of action.examples) {
      lines.push(`  ${style.accent(ex)}`);
    }
  }

  lines.push("");
  output.stdout.write(lines.join("\n"));
}

export function renderContextualHelp(positionals: string[], output: OutputOptions): void {
  const [first, second] = positionals;
  if (!first) {
    renderRootHelp(output);
    return;
  }
  const resource = findResource(first);
  if (resource) {
    if (second) {
      const action = findAction(resource, second);
      if (action) {
        renderActionHelp(resource, action, output);
        return;
      }
    }
    renderResourceHelp(resource, output);
    return;
  }
  renderRootHelp(output);
}

function formatRow(left: string, right: string): string {
  return `  ${padEndVisible(style.bold(left), 24)} ${right}`;
}
