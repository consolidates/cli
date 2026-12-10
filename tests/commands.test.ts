import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCli, type RunCliDeps } from "../src/app";
import { EXIT_CODE } from "../src/exit-codes";

function makeHarness(overrides: Partial<RunCliDeps> = {}) {
  let stdoutText = "";
  let stderrText = "";
  const deps: RunCliDeps = {
    stdout: {
      write(chunk: string) {
        stdoutText += chunk;
      },
    },
    stderr: {
      write(chunk: string) {
        stderrText += chunk;
      },
    },
    isTTY: false,
    stdinIsTTY: false,
    ...overrides,
  };
  return {
    deps,
    stdout: () => stdoutText,
    stderr: () => stderrText,
  };
}

describe("CLI end-to-end commands", () => {
  let configDir: string;

  beforeEach(() => {
    configDir = mkdtempSync(join(tmpdir(), "consolidate-cli-e2e-"));
  });

  afterEach(() => {
    rmSync(configDir, { recursive: true, force: true });
  });

  test("schema command emits machine-readable schema for agents", async () => {
    const h = makeHarness({ env: { CONSOLIDATE_CONFIG_DIR: configDir } });
    const code = await runCli(["schema"], h.deps);
    expect(code).toBe(EXIT_CODE.OK);
    const parsed = JSON.parse(h.stdout());
    expect(parsed.name).toBe("consolidate");
    expect(parsed.resources.length).toBeGreaterThanOrEqual(14);
    expect(parsed.exit_codes.AUTH).toBe(3);
  });

  test("login, whoami, profile, and logout lifecycle", async () => {
    const env = { CONSOLIDATE_CONFIG_DIR: configDir };
    const fetchImpl = async (url: string | URL | Request) => {
      expect(String(url)).toContain("/api/v1/checkout/config");
      return new Response(JSON.stringify({ stripe_publishable_key: "pk_test_123" }), {
        status: 200,
      });
    };

    const loginH = makeHarness({ env, fetchImpl });
    const loginCode = await runCli(
      ["login", "--api-key", "sk_test_1234567890abcd", "--base-url", "https://staging.consolidate.sh"],
      loginH.deps,
    );
    expect(loginCode).toBe(EXIT_CODE.OK);
    expect(JSON.parse(loginH.stdout()).verified).toBe(true);

    const whoamiH = makeHarness({ env, fetchImpl });
    const whoamiCode = await runCli(["whoami"], whoamiH.deps);
    expect(whoamiCode).toBe(EXIT_CODE.OK);
    const whoami = JSON.parse(whoamiH.stdout());
    expect(whoami.api_reachable).toBe(true);
    expect(whoami.stripe_connected).toBe(true);

    const logoutH = makeHarness({ env });
    const logoutCode = await runCli(["logout"], logoutH.deps);
    expect(logoutCode).toBe(EXIT_CODE.OK);
    expect(JSON.parse(logoutH.stdout()).logged_out).toBe(true);
  });

  test("resource commands send expected REST requests and format responses", async () => {
    const calls: Array<{ method: string; url: string; body?: unknown }> = [];
    const h = makeHarness({
      env: {
        CONSOLIDATE_CONFIG_DIR: configDir,
        CONSOLIDATE_API_KEY: "sk_test_abcdef123456",
        CONSOLIDATE_API_URL: "https://api.example.test",
      },
      fetchImpl: async (input, init) => {
        calls.push({
          method: init?.method ?? "GET",
          url: String(input),
          body: init?.body ? JSON.parse(String(init.body)) : undefined,
        });
        return new Response(
          JSON.stringify({
            id: "cus_1",
            number: 101,
            first_name: "Maya",
            email: "maya@studio.co",
          }),
          { status: 200 },
        );
      },
    });

    const code = await runCli(
      ["customers", "create", "--first-name", "Maya", "--email", "maya@studio.co", "--json"],
      h.deps,
    );
    expect(code).toBe(EXIT_CODE.OK);
    expect(calls[0]).toEqual({
      method: "POST",
      url: "https://api.example.test/api/v1/customers",
      body: { first_name: "Maya", email: "maya@studio.co" },
    });
    expect(JSON.parse(h.stdout()).id).toBe("cus_1");
  });

  test("webhooks listen forwards signed events to localhost", async () => {
    const forwarded: Array<{ url: string; signature: string | null; body: unknown }> = [];
    const h = makeHarness({
      env: {
        CONSOLIDATE_CONFIG_DIR: configDir,
        CONSOLIDATE_API_KEY: "sk_test_abcdef123456",
        CONSOLIDATE_API_URL: "https://api.example.test",
      },
      sleep: async () => {},
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            object: "list",
            data: [
              {
                id: "evt_01J9TEST",
                type: "order.paid",
                created_at: "2026-12-10T12:00:00.000Z",
                subject_type: "order",
                subject_id: "ord_1",
                data: { number: 1042, total_amount: "99.00" },
              },
            ],
            has_more: false,
          }),
        ),
      forwardFetch: async (input, init) => {
        const headers = new Headers(init?.headers);
        forwarded.push({
          url: String(input),
          signature: headers.get("Consolidate-Signature"),
          body: JSON.parse(String(init?.body)),
        });
        return new Response("ok", { status: 200 });
      },
    });

    const code = await runCli(
      [
        "webhooks",
        "listen",
        "--forward-to",
        "http://localhost:3000/webhooks",
        "--secret",
        "whsec_local_test",
        "--from-beginning",
        "--max-events",
        "1",
        "--jsonl",
      ],
      h.deps,
    );

    expect(code).toBe(EXIT_CODE.OK);
    expect(forwarded).toHaveLength(1);
    expect(forwarded[0].url).toBe("http://localhost:3000/webhooks");
    expect(forwarded[0].signature).toMatch(/^t=\d+,v1=[a-f0-9]{64}$/);
    const line = JSON.parse(h.stdout().trim());
    expect(line.status).toBe(200);
    expect(line.event_id).toBe("evt_01J9TEST");
  });

  test("completion command generates zsh, bash, and fish scripts", async () => {
    for (const shell of ["zsh", "bash", "fish"]) {
      const h = makeHarness({ env: { CONSOLIDATE_CONFIG_DIR: configDir } });
      const code = await runCli(["completion", shell], h.deps);
      expect(code).toBe(EXIT_CODE.OK);
      expect(h.stdout()).toContain("consolidate");
      expect(h.stdout()).toContain("orders");
    }
  });
});
