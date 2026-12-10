import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  detectKeyType,
  loadConfigFile,
  maskApiKey,
  normalizeBaseUrl,
  resolveAuthConfig,
  saveConfigFile,
} from "../src/config/store";

describe("config store", () => {
  let configDir: string;

  beforeEach(() => {
    configDir = mkdtempSync(join(tmpdir(), "consolidate-cli-test-"));
  });

  afterEach(() => {
    rmSync(configDir, { recursive: true, force: true });
  });

  test("saves and loads multi-profile configuration with precedence", () => {
    const env = { CONSOLIDATE_CONFIG_DIR: configDir };
    saveConfigFile(
      {
        activeProfile: "staging",
        profiles: {
          default: { apiKey: "sk_live_default123456", baseUrl: "https://consolidate.sh" },
          staging: { apiKey: "sk_test_staging999999", baseUrl: "https://staging.consolidate.sh" },
        },
      },
      env,
    );

    const loaded = loadConfigFile(env);
    expect(loaded.activeProfile).toBe("staging");

    const fromProfile = resolveAuthConfig({}, env);
    expect(fromProfile.profileName).toBe("staging");
    expect(fromProfile.apiKey).toBe("sk_test_staging999999");
    expect(fromProfile.keySource).toBe("profile");
    expect(fromProfile.baseUrl).toBe("https://staging.consolidate.sh");

    const fromEnv = resolveAuthConfig(
      {},
      { ...env, CONSOLIDATE_API_KEY: "pk_live_envkey123456", CONSOLIDATE_API_URL: "http://localhost:5173/" },
    );
    expect(fromEnv.apiKey).toBe("pk_live_envkey123456");
    expect(fromEnv.keyType).toBe("public");
    expect(fromEnv.keySource).toBe("env");
    expect(fromEnv.baseUrl).toBe("http://localhost:5173");

    const fromFlag = resolveAuthConfig(
      { apiKey: "sk_flag_override123", baseUrl: "https://custom.example.com/api/v1" },
      env,
    );
    expect(fromFlag.keySource).toBe("flag");
    expect(fromFlag.baseUrl).toBe("https://custom.example.com");
  });

  test("helpers normalize URLs, detect key types, and mask secrets", () => {
    expect(normalizeBaseUrl("https://consolidate.sh/api/v1/")).toBe("https://consolidate.sh");
    expect(detectKeyType("sk_abc")).toBe("secret");
    expect(detectKeyType("pk_abc")).toBe("public");
    expect(detectKeyType(undefined)).toBe("unknown");
    expect(maskApiKey("sk_live_1234567890abcdef")).toBe("sk_live…cdef");
  });
});
