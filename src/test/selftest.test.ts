// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import * as ipc from "../core/ipc";
import { installFakeBackend, uninstallFakeBackend } from "./fake-backend";
import { runSelftest } from "./selftest";

describe("self-test scenarios", () => {
  afterEach(() => {
    uninstallFakeBackend();
    vi.restoreAllMocks();
  });

  it("ipc-roundtrip passes against the fake backend", async () => {
    installFakeBackend();
    const report = vi.spyOn(ipc, "selftestReport").mockResolvedValue();
    await runSelftest("ipc-roundtrip");
    const json = JSON.parse(report.mock.calls[0]?.[0] ?? "{}");
    expect(json).toMatchObject({
      scenario: "ipc-roundtrip",
      ok: true,
      saved: 50,
      roundTripEqual: true,
    });
  });

  it("attachment-roundtrip and large-page pass against the fake backend", async () => {
    installFakeBackend();
    const report = vi.spyOn(ipc, "selftestReport").mockResolvedValue();
    await runSelftest("attachment-roundtrip");
    await runSelftest("large-page");
    const [attachment, large] = report.mock.calls.map((call) => JSON.parse(call[0] ?? "{}"));
    expect(attachment).toMatchObject({ scenario: "attachment-roundtrip", ok: true });
    expect(large).toMatchObject({ scenario: "large-page", ok: true });
    expect(large.results.map((result: { blocks: number }) => result.blocks)).toEqual([2000, 10000]);
  }, 60_000);

  it("search finds a new page by another umlaut spelling against the fake backend", async () => {
    installFakeBackend();
    const report = vi.spyOn(ipc, "selftestReport").mockResolvedValue();
    await runSelftest("search");
    expect(JSON.parse(report.mock.calls[0]?.[0] ?? "{}")).toMatchObject({
      scenario: "search",
      ok: true,
      marked: ["Kühlschrank"],
    });
  });

  it("versions keeps the state before a restore against the fake backend", async () => {
    installFakeBackend();
    const report = vi.spyOn(ipc, "selftestReport").mockResolvedValue();
    await runSelftest("versions");
    expect(JSON.parse(report.mock.calls[0]?.[0] ?? "{}")).toMatchObject({
      scenario: "versions",
      ok: true,
      kinds: ["pre-restore", "auto", "named"],
    });
  });

  it("backups makes, lists and checks a backup against the fake backend", async () => {
    installFakeBackend();
    const report = vi.spyOn(ipc, "selftestReport").mockResolvedValue();
    await runSelftest("backups");
    expect(JSON.parse(report.mock.calls[0]?.[0] ?? "{}")).toMatchObject({
      scenario: "backups",
      ok: true,
      backups: 1,
    });
  });

  it("startup reports when the workspace was ready", async () => {
    installFakeBackend();
    const report = vi.spyOn(ipc, "selftestReport").mockResolvedValue();
    (await import("../core/startup")).markStartup("workspace-ready");
    await runSelftest("startup");
    const json = JSON.parse(report.mock.calls[0]?.[0] ?? "{}");
    expect(json).toMatchObject({ scenario: "startup", ok: true });
    expect(json.workspaceReadyMs).toEqual(expect.any(Number));
  }, 10_000);

  it("outside-change reports a write announced after it is ready", async () => {
    installFakeBackend();
    const report = vi.spyOn(ipc, "selftestReport").mockResolvedValue();
    vi.spyOn(ipc, "selftestMark").mockImplementation(async () => {
      dispatchEvent(
        new CustomEvent(ipc.FAKE_OUTSIDE_CHANGE_EVENT, {
          detail: { kind: "written", ownCopy: null, message: null },
        }),
      );
    });
    await runSelftest("outside-change");
    expect(JSON.parse(report.mock.calls[0]?.[0] ?? "{}")).toMatchObject({
      scenario: "outside-change",
      ok: true,
      kind: "written",
    });
  });

  it("reports unknown scenarios as failed", async () => {
    installFakeBackend();
    const report = vi.spyOn(ipc, "selftestReport").mockResolvedValue();
    await runSelftest("does-not-exist");
    expect(JSON.parse(report.mock.calls[0]?.[0] ?? "{}")).toMatchObject({ ok: false });
  });
});
