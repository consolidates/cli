import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { DEFAULT_BASE_URL } from "../version";

export interface ProfileConfig {
  apiKey?: string;
  baseUrl?: string;
}

export interface CliConfigFile {
  activeProfile: string;
  profiles: Record<string, ProfileConfig>;
  defaults?: {
    format?: "auto" | "table" | "json" | "jsonl";
    limit?: number;
  };
}

export interface ResolvedAuthConfig {
  profileName: string;
  apiKey?: string;
  keySource: "flag" | "env" | "profile" | "none";
  keyType: "secret" | "public" | "unknown";
  baseUrl: string;
  baseUrlSource: "flag" | "env" | "profile" | "default";
}

export function getConfigDir(env: Record<string, string | undefined> = process.env): string {
  if (env.CONSOLIDATE_CONFIG_DIR) return env.CONSOLIDATE_CONFIG_DIR;
  if (env.XDG_CONFIG_HOME) return join(env.XDG_CONFIG_HOME, "consolidate");
  return join(homedir(), ".config", "consolidate");
}

export function getConfigPath(env: Record<string, string | undefined> = process.env): string {
  return join(getConfigDir(env), "config.json");
}

export function getHistoryPath(env: Record<string, string | undefined> = process.env): string {
  return join(getConfigDir(env), "history");
}

export function defaultConfigFile(): CliConfigFile {
  return {
    activeProfile: "default",
    profiles: {},
  };
}

export function loadConfigFile(env: Record<string, string | undefined> = process.env): CliConfigFile {
  const path = getConfigPath(env);
  if (!existsSync(path)) return defaultConfigFile();
  try {
    const raw = readFileSync(path, "utf8");
    const parsed = JSON.parse(raw) as Partial<CliConfigFile>;
    return {
      activeProfile: typeof parsed.activeProfile === "string" ? parsed.activeProfile : "default",
      profiles:
        parsed.profiles && typeof parsed.profiles === "object"
          ? (parsed.profiles as Record<string, ProfileConfig>)
          : {},
      defaults: parsed.defaults,
    };
  } catch {
    return defaultConfigFile();
  }
}

export function saveConfigFile(
  config: CliConfigFile,
  env: Record<string, string | undefined> = process.env,
): string {
  const path = getConfigPath(env);
  const dir = dirname(path);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileSync(path, JSON.stringify(config, null, 2) + "\n", { mode: 0o600 });
  try {
    chmodSync(path, 0o600);
  } catch {
    // Ignore on filesystems that don't support POSIX modes
  }
  return path;
}

export function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, "").replace(/\/api\/v1$/, "");
}

export function detectKeyType(apiKey: string | undefined): "secret" | "public" | "unknown" {
  if (!apiKey) return "unknown";
  if (apiKey.startsWith("sk_")) return "secret";
  if (apiKey.startsWith("pk_")) return "public";
  return "unknown";
}

export function maskApiKey(apiKey: string): string {
  if (apiKey.length <= 10) return "••••••••";
  return `${apiKey.slice(0, 7)}…${apiKey.slice(-4)}`;
}

export function resolveAuthConfig(
  overrides: {
    profile?: string;
    apiKey?: string;
    baseUrl?: string;
  } = {},
  env: Record<string, string | undefined> = process.env,
): ResolvedAuthConfig {
  const file = loadConfigFile(env);
  const profileName = overrides.profile ?? env.CONSOLIDATE_PROFILE ?? file.activeProfile ?? "default";
  const profile = file.profiles[profileName] ?? {};

  let apiKey: string | undefined;
  let keySource: ResolvedAuthConfig["keySource"] = "none";
  if (overrides.apiKey) {
    apiKey = overrides.apiKey;
    keySource = "flag";
  } else if (env.CONSOLIDATE_API_KEY) {
    apiKey = env.CONSOLIDATE_API_KEY;
    keySource = "env";
  } else if (profile.apiKey) {
    apiKey = profile.apiKey;
    keySource = "profile";
  }

  let baseUrl = DEFAULT_BASE_URL;
  let baseUrlSource: ResolvedAuthConfig["baseUrlSource"] = "default";
  if (overrides.baseUrl) {
    baseUrl = normalizeBaseUrl(overrides.baseUrl);
    baseUrlSource = "flag";
  } else if (env.CONSOLIDATE_API_URL) {
    baseUrl = normalizeBaseUrl(env.CONSOLIDATE_API_URL);
    baseUrlSource = "env";
  } else if (profile.baseUrl) {
    baseUrl = normalizeBaseUrl(profile.baseUrl);
    baseUrlSource = "profile";
  }

  return {
    profileName,
    apiKey,
    keySource,
    keyType: detectKeyType(apiKey),
    baseUrl,
    baseUrlSource,
  };
}
