import { getStringFlag, type ParsedArgs } from "../args/parser";
import {
  getConfigPath,
  loadConfigFile,
  maskApiKey,
  normalizeBaseUrl,
  saveConfigFile,
} from "../config/store";
import { usageError } from "../exit-codes";
import { renderResult, type OutputOptions } from "../ui/output";

export function runConfigCommand(
  subcommand: string | undefined,
  positionals: string[],
  flags: ParsedArgs["flags"],
  output: OutputOptions,
  env: Record<string, string | undefined>,
): void {
  const config = loadConfigFile(env);
  const profileName = getStringFlag(flags, "profile") ?? config.activeProfile ?? "default";

  switch (subcommand) {
    case undefined:
    case "list": {
      const profiles = Object.entries(config.profiles).map(([name, p]) => ({
        profile: name,
        active: name === config.activeProfile,
        base_url: p.baseUrl ?? "https://consolidate.sh",
        api_key: p.apiKey ? maskApiKey(p.apiKey) : null,
      }));
      renderResult(
        {
          config_path: getConfigPath(env),
          active_profile: config.activeProfile,
          profiles,
          defaults: config.defaults ?? {},
        },
        output,
        { title: "CLI Configuration" },
      );
      return;
    }

    case "get": {
      const key = positionals[0];
      if (!key) throw usageError("Missing config key.", "Example: consolidate config get base_url");
      const profile = config.profiles[profileName] ?? {};
      let value: unknown;
      if (key === "base_url" || key === "baseUrl") value = profile.baseUrl ?? "https://consolidate.sh";
      else if (key === "api_key" || key === "apiKey") value = profile.apiKey ? maskApiKey(profile.apiKey) : null;
      else if (key === "active_profile" || key === "profile") value = config.activeProfile;
      else if (key === "format") value = config.defaults?.format ?? "auto";
      else throw usageError(`Unknown config key "${key}".`, "Valid keys: base_url, api_key, active_profile, format");

      renderResult({ key, value, profile: profileName }, output, { title: "Config Value" });
      return;
    }

    case "set": {
      const [key, value] = positionals;
      if (!key || value === undefined) {
        throw usageError("Missing key or value.", "Usage: consolidate config set <key> <value>");
      }
      config.profiles[profileName] ??= {};
      if (key === "base_url" || key === "baseUrl") {
        config.profiles[profileName].baseUrl = normalizeBaseUrl(value);
      } else if (key === "api_key" || key === "apiKey") {
        if (!value.startsWith("sk_") && !value.startsWith("pk_")) {
          throw usageError("API key must start with sk_ or pk_.");
        }
        config.profiles[profileName].apiKey = value;
      } else if (key === "active_profile" || key === "profile") {
        config.activeProfile = value;
      } else if (key === "format") {
        if (!["auto", "table", "json", "jsonl"].includes(value)) {
          throw usageError('format must be one of: auto, table, json, jsonl');
        }
        config.defaults = { ...config.defaults, format: value as "auto" | "table" | "json" | "jsonl" };
      } else {
        throw usageError(`Unknown config key "${key}".`, "Valid keys: base_url, api_key, active_profile, format");
      }

      saveConfigFile(config, env);
      renderResult(
        {
          updated: true,
          profile: profileName,
          key,
          value: key.includes("key") ? maskApiKey(value) : value,
        },
        output,
        { title: "Config Updated" },
      );
      return;
    }

    case "unset": {
      const key = positionals[0];
      if (!key) throw usageError("Missing key.", "Usage: consolidate config unset <key>");
      const profile = config.profiles[profileName];
      if (profile) {
        if (key === "base_url" || key === "baseUrl") delete profile.baseUrl;
        else if (key === "api_key" || key === "apiKey") delete profile.apiKey;
      }
      if (key === "format" && config.defaults) delete config.defaults.format;
      saveConfigFile(config, env);
      renderResult({ unset: true, profile: profileName, key }, output, { title: "Config Updated" });
      return;
    }

    default:
      throw usageError(
        `Unknown config subcommand "${subcommand}".`,
        "Available: consolidate config list | get <key> | set <key> <value> | unset <key>",
      );
  }
}

export function runProfileCommand(
  subcommand: string | undefined,
  positionals: string[],
  output: OutputOptions,
  env: Record<string, string | undefined>,
): void {
  const config = loadConfigFile(env);

  switch (subcommand) {
    case undefined:
    case "list":
    case "ls": {
      const rows = Object.entries(config.profiles).map(([name, p]) => ({
        profile: name,
        active: name === config.activeProfile,
        base_url: p.baseUrl ?? "https://consolidate.sh",
        api_key: p.apiKey ? maskApiKey(p.apiKey) : null,
      }));
      renderResult(rows, output, {
        columns: [
          { key: "profile", header: "PROFILE" },
          { key: "active", header: "ACTIVE" },
          { key: "base_url", header: "BASE URL" },
          { key: "api_key", header: "API KEY" },
        ],
        emptyMessage: "No profiles configured. Run `consolidate login` to create one.",
      });
      return;
    }

    case "use":
    case "switch": {
      const target = positionals[0];
      if (!target) throw usageError("Missing profile name.", "Usage: consolidate profile use <name>");
      if (!config.profiles[target]) {
        throw usageError(
          `Profile "${target}" not found.`,
          `Available: ${Object.keys(config.profiles).join(", ") || "(none)"}`,
        );
      }
      config.activeProfile = target;
      saveConfigFile(config, env);
      renderResult({ active_profile: target }, output, { title: "Active Profile" });
      return;
    }

    case "delete":
    case "rm": {
      const target = positionals[0];
      if (!target) throw usageError("Missing profile name.", "Usage: consolidate profile delete <name>");
      if (!config.profiles[target]) {
        throw usageError(`Profile "${target}" not found.`);
      }
      delete config.profiles[target];
      if (config.activeProfile === target) {
        config.activeProfile = Object.keys(config.profiles)[0] ?? "default";
      }
      saveConfigFile(config, env);
      renderResult(
        { deleted: true, profile: target, active_profile: config.activeProfile },
        output,
        { title: "Profile Deleted" },
      );
      return;
    }

    default:
      throw usageError(
        `Unknown profile subcommand "${subcommand}".`,
        "Available: consolidate profile list | use <name> | delete <name>",
      );
  }
}
