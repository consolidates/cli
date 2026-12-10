import { getBoolFlag, getStringFlag, parseArgs } from "./args/parser";
import { findAction, findResource, RESOURCE_CATALOG } from "./catalog/resources";
import { ConsolidateClient, type FetchLike } from "./client/http-client";
import { runApiCommand } from "./commands/api-command";
import {
  runAuthCommand,
  runLoginCommand,
  runLogoutCommand,
  runWhoamiCommand,
} from "./commands/auth-commands";
import { runCompletionCommand } from "./commands/completion-command";
import { runConfigCommand, runProfileCommand } from "./commands/config-commands";
import { runEventsListen } from "./commands/events-listen";
import {
  renderActionHelp,
  renderContextualHelp,
  renderResourceHelp,
  renderRootHelp,
} from "./commands/help-command";
import { executeResourceAction } from "./commands/resource-commands";
import { runSchemaCommand } from "./commands/schema-command";
import { runWebhooksListen } from "./commands/webhooks-listen";
import { loadConfigFile, resolveAuthConfig } from "./config/store";
import { CliError, EXIT_CODE, usageError } from "./exit-codes";
import { startInteractiveRepl } from "./repl/session";
import { detectColorSupport, setColorConfig } from "./ui/ansi";
import { renderError, type OutputFormat, type OutputOptions } from "./ui/output";
import { CLI_VERSION } from "./version";

export interface RunCliDeps {
  stdout?: { write: (chunk: string) => unknown };
  stderr?: { write: (chunk: string) => unknown };
  isTTY?: boolean;
  stdinIsTTY?: boolean;
  env?: Record<string, string | undefined>;
  fetchImpl?: FetchLike;
  forwardFetch?: FetchLike;
  readStdin?: () => Promise<string>;
  signal?: AbortSignal;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

function resolveOutputFormat(
  flags: Record<string, string | boolean | string[]>,
  defaultFormat: OutputFormat | undefined,
): OutputFormat {
  if (getBoolFlag(flags, "jsonl") || getBoolFlag(flags, "ndjson")) return "jsonl";
  if (getBoolFlag(flags, "json")) return "json";
  if (getBoolFlag(flags, "quiet")) return "quiet";
  if (getBoolFlag(flags, "table") || getBoolFlag(flags, "pretty")) return "table";
  return defaultFormat ?? "auto";
}

export async function runCli(argv: string[], deps: RunCliDeps = {}): Promise<number> {
  const env = deps.env ?? process.env;
  const stdout = deps.stdout ?? process.stdout;
  const stderr = deps.stderr ?? process.stderr;
  const isTTY = deps.isTTY ?? Boolean(process.stdout.isTTY);
  const stdinIsTTY = deps.stdinIsTTY ?? Boolean(process.stdin.isTTY);

  const parsed = parseArgs(argv);
  const { positionals, flags } = parsed;

  if (getBoolFlag(flags, "no-color")) {
    setColorConfig({ enabled: false, truecolor: false });
  } else {
    setColorConfig(detectColorSupport(isTTY, env));
  }

  const configFile = loadConfigFile(env);
  const fieldsRaw = getStringFlag(flags, "fields");
  const fields = fieldsRaw
    ? fieldsRaw
        .split(",")
        .map((f) => f.trim())
        .filter(Boolean)
    : undefined;

  const output: OutputOptions = {
    format: resolveOutputFormat(flags, configFile.defaults?.format),
    fields,
    wide: getBoolFlag(flags, "wide"),
    isTTY,
    stdout,
    stderr,
  };

  try {
    // --version / -v
    if (getBoolFlag(flags, "version") && positionals.length === 0) {
      if (output.format === "json" || (!isTTY && output.format === "auto")) {
        stdout.write(JSON.stringify({ name: "consolidate", version: CLI_VERSION }) + "\n");
      } else {
        stdout.write(`consolidate ${CLI_VERSION}\n`);
      }
      return EXIT_CODE.OK;
    }

    // --help / -h
    if (getBoolFlag(flags, "help")) {
      renderContextualHelp(positionals, output);
      return EXIT_CODE.OK;
    }

    // Bare `consolidate` with no args:
    // - Interactive TTY → launch Claude Code-style inline REPL!
    // - Non-TTY (script/agent) → print help cleanly without hanging!
    if (positionals.length === 0) {
      if (isTTY && stdinIsTTY && !getBoolFlag(flags, "no-input")) {
        await startInteractiveRepl({
          env,
          profileOverride: getStringFlag(flags, "profile"),
          baseUrlOverride: getStringFlag(flags, "base-url"),
          apiKeyOverride: getStringFlag(flags, "api-key"),
          executeCommand: (nextArgv) =>
            runCli(nextArgv, {
              ...deps,
              isTTY: true,
              stdinIsTTY: true,
            }),
        });
        return EXIT_CODE.OK;
      }
      renderRootHelp(output);
      return EXIT_CODE.OK;
    }

    const [cmd, sub, ...rest] = positionals;

    // Built-in top-level commands
    if (cmd === "help") {
      renderContextualHelp(positionals.slice(1), output);
      return EXIT_CODE.OK;
    }

    if (cmd === "version") {
      stdout.write(`${CLI_VERSION}\n`);
      return EXIT_CODE.OK;
    }

    if (cmd === "schema") {
      runSchemaCommand(positionals.slice(1), output);
      return EXIT_CODE.OK;
    }

    if (cmd === "completion") {
      runCompletionCommand(sub, output);
      return EXIT_CODE.OK;
    }

    const authCtx = {
      flags,
      output,
      env,
      fetchImpl: deps.fetchImpl,
      stdinIsTTY,
    };

    if (cmd === "login") {
      await runLoginCommand(authCtx);
      return EXIT_CODE.OK;
    }

    if (cmd === "logout") {
      await runLogoutCommand(authCtx);
      return EXIT_CODE.OK;
    }

    if (cmd === "whoami") {
      await runWhoamiCommand(authCtx);
      return EXIT_CODE.OK;
    }

    if (cmd === "auth") {
      await runAuthCommand(sub, rest, authCtx);
      return EXIT_CODE.OK;
    }

    if (cmd === "config") {
      runConfigCommand(sub, rest, flags, output, env);
      return EXIT_CODE.OK;
    }

    if (cmd === "profile" || cmd === "profiles") {
      runProfileCommand(sub, rest, output, env);
      return EXIT_CODE.OK;
    }

    // Build authenticated API client for all API-backed commands
    const authConfig = resolveAuthConfig(
      {
        profile: getStringFlag(flags, "profile"),
        apiKey: getStringFlag(flags, "api-key"),
        baseUrl: getStringFlag(flags, "base-url"),
      },
      env,
    );
    const maxRetries = getStringFlag(flags, "max-retries")
      ? Number(getStringFlag(flags, "max-retries"))
      : undefined;
    const client = new ConsolidateClient(authConfig, {
      fetchImpl: deps.fetchImpl,
      maxRetries,
    });

    if (cmd === "api") {
      await runApiCommand(positionals.slice(1), flags, client, output, {
        readStdin: deps.readStdin,
      });
      return EXIT_CODE.OK;
    }

    // Resource commands
    const resource = findResource(cmd);
    if (!resource) {
      throw usageError(
        `Unknown command "${cmd}".`,
        `Available resources: ${RESOURCE_CATALOG.map((r) => r.name).join(", ")}. Run \`consolidate --help\`.`,
      );
    }

    if (!sub) {
      renderResourceHelp(resource, output);
      return EXIT_CODE.OK;
    }

    // Special streaming subcommands
    if (resource.name === "events" && sub === "listen") {
      await runEventsListen(flags, client, output, {
        signal: deps.signal,
        sleep: deps.sleep,
      });
      return EXIT_CODE.OK;
    }

    if (resource.name === "webhooks" && sub === "listen") {
      await runWebhooksListen(flags, client, output, {
        signal: deps.signal,
        sleep: deps.sleep,
        forwardFetch: deps.forwardFetch,
      });
      return EXIT_CODE.OK;
    }

    const action = findAction(resource, sub);
    if (!action) {
      const available = [
        ...resource.actions.map((a) => a.name),
        ...(resource.name === "events" || resource.name === "webhooks" ? ["listen"] : []),
      ];
      throw usageError(
        `Unknown action "${sub}" for \`consolidate ${resource.name}\`.`,
        `Available actions: ${available.join(", ")}`,
      );
    }

    if (getBoolFlag(flags, "help")) {
      renderActionHelp(resource, action, output);
      return EXIT_CODE.OK;
    }

    await executeResourceAction(resource, action, rest, flags, client, output, {
      stdinIsTTY,
      readStdin: deps.readStdin,
    });
    return EXIT_CODE.OK;
  } catch (err) {
    renderError(err, output);
    return err instanceof CliError ? err.exitCode : EXIT_CODE.ERROR;
  }
}
