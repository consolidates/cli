import { describe, expect, test } from "bun:test";
import { setColorConfig, stripAnsi } from "../src/ui/ansi";
import { renderDetail } from "../src/ui/detail";
import { renderResult } from "../src/ui/output";
import { renderTable } from "../src/ui/table";

function createBuffer() {
  let text = "";
  return {
    stream: {
      write(chunk: string) {
        text += chunk;
      },
    },
    read: () => text,
  };
}

describe("terminal formatters", () => {
  test("renders clean aligned tables and detail cards", () => {
    setColorConfig({ enabled: false, truecolor: false });
    const table = renderTable(
      [
        { number: 1042, status: "confirmed", total_amount: "274.20" },
        { number: 1043, status: "draft", total_amount: "50.00" },
      ],
      {
        columns: [
          { key: "number", header: "#", align: "right" },
          { key: "status", header: "STATUS" },
          { key: "total_amount", header: "TOTAL", align: "right" },
        ],
      },
    );

    const plain = stripAnsi(table);
    expect(plain).toContain("1042");
    expect(plain).toContain("$274.20");
    expect(plain).toContain("confirmed");

    const detail = renderDetail(
      {
        id: "ord_123",
        number: 1042,
        status: "confirmed",
        line_items: [{ description: "Pour-Over Dripper", quantity: 2, line_total: "84.00" }],
      },
      { title: "orders · get" },
    );
    expect(detail).toContain("orders · get");
    expect(detail).toContain("Pour-Over Dripper");
    expect(detail).toContain("$84.00");
  });

  test("supports json, jsonl, quiet, and --fields projection", () => {
    const payload = {
      object: "list",
      data: [
        { id: "ord_1", number: 1001, status: "confirmed", total_amount: "10.00" },
        { id: "ord_2", number: 1002, status: "draft", total_amount: "20.00" },
      ],
      has_more: false,
    };

    const jsonOut = createBuffer();
    renderResult(payload, {
      format: "json",
      fields: ["id", "status"],
      isTTY: false,
      stdout: jsonOut.stream,
      stderr: createBuffer().stream,
    });
    expect(JSON.parse(jsonOut.read())).toEqual({
      object: "list",
      data: [
        { id: "ord_1", status: "confirmed" },
        { id: "ord_2", status: "draft" },
      ],
      has_more: false,
    });

    const jsonlOut = createBuffer();
    renderResult(payload, {
      format: "jsonl",
      fields: ["id"],
      isTTY: false,
      stdout: jsonlOut.stream,
      stderr: createBuffer().stream,
    });
    expect(jsonlOut.read().trim().split("\n")).toEqual(['{"id":"ord_1"}', '{"id":"ord_2"}']);

    const quietOut = createBuffer();
    renderResult(payload, {
      format: "quiet",
      isTTY: false,
      stdout: quietOut.stream,
      stderr: createBuffer().stream,
    });
    expect(quietOut.read().trim().split("\n")).toEqual(["ord_1", "ord_2"]);
  });
});
