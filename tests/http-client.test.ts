import { describe, expect, test } from "bun:test";
import { ConsolidateClient } from "../src/client/http-client";
import { signWebhookPayload } from "../src/client/signature";
import { CliError, EXIT_CODE, type ExitCode } from "../src/exit-codes";

const BASE_AUTH = {
  profileName: "test",
  apiKey: "sk_test_1234567890abcdef",
  keySource: "flag" as const,
  keyType: "secret" as const,
  baseUrl: "https://api.test.local",
  baseUrlSource: "flag" as const,
};

describe("ConsolidateClient", () => {
  test("dry-run returns redacted request preview without calling fetch", async () => {
    let called = false;
    const client = new ConsolidateClient(BASE_AUTH, {
      fetchImpl: async () => {
        called = true;
        return new Response("{}");
      },
    });

    const res = await client.request<Record<string, unknown>>({
      method: "POST",
      path: "/customers",
      body: { first_name: "Maya" },
      dryRun: true,
    });

    expect(called).toBe(false);
    expect(res.dryRun).toBe(true);
    expect(res.data.method).toBe("POST");
    expect(res.data.url).toBe("https://api.test.local/api/v1/customers");
    expect((res.data.headers as Record<string, string>).Authorization).toBe("Bearer sk_test…cdef");
  });

  test("maps HTTP errors to deterministic exit codes", async () => {
    const cases: Array<[number, ExitCode]> = [
      [401, EXIT_CODE.AUTH],
      [403, EXIT_CODE.AUTH],
      [404, EXIT_CODE.NOT_FOUND],
      [400, EXIT_CODE.USAGE],
      [429, EXIT_CODE.NETWORK],
      [500, EXIT_CODE.ERROR],
    ];

    for (const [status, expectedExit] of cases) {
      const client = new ConsolidateClient(BASE_AUTH, {
        maxRetries: 0,
        fetchImpl: async () =>
          new Response(JSON.stringify({ error: { code: "test_err", message: "boom" } }), {
            status,
          }),
      });

      try {
        await client.request({ method: "GET", path: "/orders" });
        throw new Error("expected failure");
      } catch (err) {
        expect(err).toBeInstanceOf(CliError);
        expect((err as CliError).exitCode).toBe(expectedExit);
      }
    }
  });

  test("auto-paginates Stripe-style list responses", async () => {
    let pageCalls = 0;
    const client = new ConsolidateClient(BASE_AUTH, {
      fetchImpl: async (input) => {
        pageCalls++;
        const url = new URL(String(input));
        const cursor = url.searchParams.get("starting_after");
        if (!cursor) {
          return new Response(
            JSON.stringify({
              object: "list",
              data: [{ id: "ord_1" }, { id: "ord_2" }],
              has_more: true,
            }),
          );
        }
        return new Response(
          JSON.stringify({
            object: "list",
            data: [{ id: "ord_3" }],
            has_more: false,
          }),
        );
      },
    });

    const result = await client.paginateList("/orders");
    expect(pageCalls).toBe(2);
    expect(result.data.map((r) => r.id)).toEqual(["ord_1", "ord_2", "ord_3"]);
    expect(result.has_more).toBe(false);
  });

  test("signs webhook payloads with HMAC-SHA256 t=...,v1=...", async () => {
    const sig = await signWebhookPayload("whsec_test_secret", '{"id":"evt_1"}', 1700000000);
    expect(sig).toMatch(/^t=1700000000,v1=[a-f0-9]{64}$/);
  });
});
