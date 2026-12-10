import { describe, expect, test } from "bun:test";
import { buildRequestBody, coerceTypedValue } from "../src/args/body-builder";
import {
  getBoolFlag,
  getStringArrayFlag,
  getStringFlag,
  parseArgs,
  tokenizeCommandLine,
} from "../src/args/parser";
import { computeSuggestions } from "../src/repl/session";

describe("parseArgs", () => {
  test("parses positionals, boolean flags, key=value flags, and short flags", () => {
    const parsed = parseArgs([
      "orders",
      "list",
      "--status",
      "confirmed",
      "--limit=25",
      "--json",
      "-q",
      "-f",
      "a=1",
      "-f",
      "b=2",
    ]);

    expect(parsed.positionals).toEqual(["orders", "list"]);
    expect(getStringFlag(parsed.flags, "status")).toBe("confirmed");
    expect(getStringFlag(parsed.flags, "limit")).toBe("25");
    expect(getBoolFlag(parsed.flags, "json")).toBe(true);
    expect(getBoolFlag(parsed.flags, "quiet")).toBe(true);
    expect(getStringArrayFlag(parsed.flags, "field")).toEqual(["a=1", "b=2"]);
  });

  test("handles --no-* boolean negation and -- separator", () => {
    const parsed = parseArgs(["--no-json", "--", "--not-a-flag"]);
    expect(getBoolFlag(parsed.flags, "json")).toBe(false);
    expect(parsed.positionals).toEqual(["--not-a-flag"]);
  });

  test("tokenizes quoted shell command lines", () => {
    expect(
      tokenizeCommandLine(`customers create --first-name "Maya Lin" -f notes='VIP client'`),
    ).toEqual(["customers", "create", "--first-name", "Maya Lin", "-f", "notes=VIP client"]);
  });
});

describe("buildRequestBody", () => {
  test("merges --body JSON, -f strings, -F typed fields, and nested dot paths", async () => {
    const parsed = parseArgs([
      "--body",
      '{"existing":true}',
      "-f",
      "first_name=Maya",
      "-f",
      "contact.email=maya@studio.co",
      "-F",
      "quantity=3",
      "-F",
      "active=true",
      "-F",
      'tags=["vip","wholesale"]',
    ]);

    const body = await buildRequestBody(parsed.flags);
    expect(body).toEqual({
      existing: true,
      first_name: "Maya",
      contact: { email: "maya@studio.co" },
      quantity: 3,
      active: true,
      tags: ["vip", "wholesale"],
    });
  });

  test("reads JSON body from stdin when --body - is passed", async () => {
    const parsed = parseArgs(["--body", "-"]);
    const body = await buildRequestBody(parsed.flags, {
      readStdin: async () => '{"title":"Ceramic Mug"}',
    });
    expect(body).toEqual({ title: "Ceramic Mug" });
  });

  test("coerces typed values accurately", () => {
    expect(coerceTypedValue("42")).toBe(42);
    expect(coerceTypedValue("3.14")).toBe(3.14);
    expect(coerceTypedValue("true")).toBe(true);
    expect(coerceTypedValue("false")).toBe(false);
    expect(coerceTypedValue("null")).toBe(null);
    expect(coerceTypedValue('{"a":1}')).toEqual({ a: 1 });
    expect(coerceTypedValue("hello")).toBe("hello");
  });
});

describe("REPL computeSuggestions", () => {
  test("suggests slash commands and resource actions", () => {
    const slash = computeSuggestions("/ord");
    expect(slash.some((s) => s.label === "/orders")).toBe(true);

    const resource = computeSuggestions("cust");
    expect(resource.some((s) => s.label === "customers")).toBe(true);

    const actions = computeSuggestions("orders ");
    expect(actions.some((s) => s.label === "orders list")).toBe(true);
    expect(actions.some((s) => s.label === "orders confirm")).toBe(true);
  });
});
