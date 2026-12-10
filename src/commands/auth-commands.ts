import { getBoolFlag, getStringFlag, type ParsedArgs } from "../args/parser";
import { ConsolidateClient, type FetchLike } from "../client/http-client";
import {
  detectKeyType,
  getConfigPath,
  loadConfigFile,
  maskApiKey,
  normalizeBaseUrl,
  resolveAuthConfig,
  saveConfigFile,
} from "../config/store";
import { authError, usageError } from "../exit-codes";
import { style } from "../ui/ansi";
import { renderResult, resolveEffectiveFormat, type OutputOptions } from "../ui/output";
import { promptText } from "../ui/prompt";
import { createSpinner } from "../ui/spinner";
import { DEFAULT_BASE_URL } from "../version";

export interface AuthCommandContext {
  flags: ParsedArgs["flags"];
  output: OutputOptions;
  env: Record<string, string | undefined>;
  fetchImpl?: FetchLike;
  stdinIsTTY?: boolean;
}

export async function runLoginCommand(ctx: AuthCommandContext): Promise<void> {
  const { flags, output, env } = ctx;
  const profileName = getStringFlag(flags, "profile") ?? "default";
  const isInteractive = Boolean(ctx.stdinIsTTY ?? process.stdin.isTTY) && output.isTTY && !getBoolFlag(flags, "no-input");

  let apiKey = getStringFlag(flags, "api-key") ?? getStringFlag(flags, "key");
  let baseUrl = getStringFlag(flags, "base-url");

  if (!apiKey) {
    if (!isInteractive) {
      throw usageError(
        "API key is required in non-interactive mode.",
        "Pass --api-key sk_... or set CONSOLIDATE_API_KEY.",
      );
    }

    output.stdout.write(
      `\n${style.brand("◆")} ${style.bold("Consolidate CLI Login")}\n` +
        `  ${style.muted("Create a key at")} ${style.accent("https://consolidate.sh/dashboard/settings/api-keys")}\n\n`,
    );

    apiKey = await promptText("API key (sk_... or pk_...)", {
      mask: true,
      validate: (v) => {
        if (!v) return "API key cannot be empty";
        if (!v.startsWith("sk_") && !v.startsWith("pk_")) {
          return "Key must start with sk_ or pk_";
        }
        return undefined;
      },
    });

    if (!baseUrl) {
      const enteredUrl = await promptText("API URL", {
        defaultValue: DEFAULT_BASE_URL,
        placeholder: DEFAULT_BASE_URL,
      });
      baseUrl = enteredUrl || DEFAULT_BASE_URL;
    }
  }

  if (!apiKey.startsWith("sk_") && !apiKey.startsWith("pk_")) {
    throw usageError(
      "Invalid API key format. Keys must start with `sk_` or `pk_`.",
      "Copy a valid key from Consolidate Dashboard → Settings → API Keys.",
    );
  }

  const normalizedUrl = normalizeBaseUrl(baseUrl ?? DEFAULT_BASE_URL);
  const keyType = detectKeyType(apiKey);
  const skipVerify = getBoolFlag(flags, "no-verify");

  let verified = false;
  if (!skipVerify) {
    const spinner = createSpinner(`Verifying ${keyType} key against ${normalizedUrl}…`, {
      enabled: resolveEffectiveFormat(output.format, output.isTTY) === "table" && output.isTTY,
    });
    const client = new ConsolidateClient(
      {
        profileName,
        apiKey,
        keySource: "flag",
        keyType,
        baseUrl: normalizedUrl,
        baseUrlSource: "flag",
      },
      { fetchImpl: ctx.fetchImpl, maxRetries: 0 },
    );

    try {
      // GET /checkout/config works with both pk_ and sk_ keys!
      await client.request({ method: "GET", path: "/checkout/config" });
      verified = true;
      spinner.succeed(`Verified ${keyType} key against ${normalizedUrl}`);
    } catch (err) {
      spinner.fail("Verification failed");
      throw err;
    }
  }

  const config = loadConfigFile(env);
  config.activeProfile = profileName;
  config.profiles[profileName] = {
    apiKey,
    baseUrl: normalizedUrl,
  };
  const savedPath = saveConfigFile(config, env);

  renderResult(
    {
      authenticated: true,
      profile: profileName,
      key_type: keyType,
      api_key: maskApiKey(apiKey),
      base_url: normalizedUrl,
      verified,
      config_path: savedPath,
    },
    output,
    { title: "Authenticated" },
  );
}

export async function runLogoutCommand(ctx: AuthCommandContext): Promise<void> {
  const { flags, output, env } = ctx;
  const config = loadConfigFile(env);
  const profileName = getStringFlag(flags, "profile") ?? config.activeProfile ?? "default";

  if (!config.profiles[profileName]) {
    renderResult(
      { logged_out: false, profile: profileName, message: `Profile "${profileName}" is not configured.` },
      output,
      { title: "Logout" },
    );
    return;
  }

  delete config.profiles[profileName];
  if (config.activeProfile === profileName) {
    const remaining = Object.keys(config.profiles);
    config.activeProfile = remaining[0] ?? "default";
  }
  saveConfigFile(config, env);

  renderResult(
    { logged_out: true, profile: profileName, active_profile: config.activeProfile },
    output,
    { title: "Logged out" },
  );
}

export async function runWhoamiCommand(ctx: AuthCommandContext): Promise<void> {
  const { flags, output, env } = ctx;
  const resolved = resolveAuthConfig(
    {
      profile: getStringFlag(flags, "profile"),
      apiKey: getStringFlag(flags, "api-key"),
      baseUrl: getStringFlag(flags, "base-url"),
    },
    env,
  );

  if (!resolved.apiKey) {
    throw authError("Not logged in.");
  }

  let reachable = false;
  let stripeConnected: boolean | null = null;
  if (!getBoolFlag(flags, "offline")) {
    const client = new ConsolidateClient(resolved, { fetchImpl: ctx.fetchImpl, maxRetries: 0 });
    try {
      const res = await client.request<{ stripe_publishable_key?: string | null }>({
        method: "GET",
        path: "/checkout/config",
      });
      reachable = true;
      stripeConnected = Boolean(res.data?.stripe_publishable_key);
    } catch {
      reachable = false;
    }
  }

  renderResult(
    {
      profile: resolved.profileName,
      key_type: resolved.keyType,
      api_key: maskApiKey(resolved.apiKey),
      key_source: resolved.keySource,
      base_url: resolved.baseUrl,
      base_url_source: resolved.baseUrlSource,
      api_reachable: reachable,
      ...(stripeConnected !== null ? { stripe_connected: stripeConnected } : {}),
      config_path: getConfigPath(env),
    },
    output,
    { title: "Auth Status" },
  );
}

export async function runAuthCommand(
  subcommand: string | undefined,
  positionals: string[],
  ctx: AuthCommandContext,
): Promise<void> {
  switch (subcommand) {
    case undefined:
    case "status":
      return runWhoamiCommand(ctx);
    case "login":
      return runLoginCommand(ctx);
    case "logout":
      return runLogoutCommand(ctx);
    case "switch":
    case "use": {
      const target = positionals[0];
      if (!target) {
        throw usageError("Missing profile name.", "Usage: consolidate auth switch <profile>");
      }
      const config = loadConfigFile(ctx.env);
      if (!config.profiles[target]) {
        throw usageError(
          `Profile "${target}" does not exist.`,
          `Available profiles: ${Object.keys(config.profiles).join(", ") || "(none)"}`,
        );
      }
      config.activeProfile = target;
      saveConfigFile(config, ctx.env);
      renderResult({ active_profile: target }, ctx.output, { title: "Switched Profile" });
      return;
    }
    default:
      throw usageError(
        `Unknown auth subcommand "${subcommand}".`,
        "Available: consolidate auth status | login | logout | switch <profile>",
      );
  }
}
