import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { validateWorkflow } from "./validate-workflows.mjs";

describe("validateWorkflow", () => {
  it("accepts the project's CI workflow", () => {
    const text = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
    expect(validateWorkflow(text)).toEqual([]);
  });

  it("rejects a workflow without jobs", () => {
    expect(validateWorkflow("name: x\non: push\n").length).toBeGreaterThan(0);
  });

  it("rejects actions that are not pinned to a version", () => {
    const text = [
      "on: push",
      "jobs:",
      "  a:",
      "    runs-on: ubuntu-latest",
      "    steps:",
      "      - uses: actions/checkout@main",
    ].join("\n");
    expect(validateWorkflow(text)).toContain(
      "action not pinned to a version: actions/checkout@main",
    );
  });

  it("reports YAML syntax errors", () => {
    expect(validateWorkflow("on: [push\n")[0]).toMatch(/^YAML error/);
  });
});
