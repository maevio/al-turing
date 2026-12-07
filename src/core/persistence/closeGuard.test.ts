import { describe, expect, it, vi } from "vitest";
import { type CloseDecision, handleCloseRequest } from "./closeGuard";

function deps(flush: () => Promise<void>, answers: CloseDecision[] = []) {
  return {
    flush,
    confirmClose: vi.fn(async () => {}),
    askUser: vi.fn(async () => answers.shift() ?? "cancel"),
    timeoutMs: 20,
  };
}

const never = () => new Promise<void>(() => {});

// DS-T14: closing waits for pending writes; it never quits silently while writes are pending.
describe("handleCloseRequest", () => {
  it("quits right after everything is written", async () => {
    const d = deps(async () => {});
    await expect(handleCloseRequest(d)).resolves.toBe("closed");
    expect(d.confirmClose).toHaveBeenCalledOnce();
    expect(d.askUser).not.toHaveBeenCalled();
  });

  it("asks instead of quitting when writing takes too long", async () => {
    const d = deps(never, ["cancel"]);
    await expect(handleCloseRequest(d)).resolves.toBe("cancelled");
    expect(d.confirmClose).not.toHaveBeenCalled();
  });

  it("asks when writing fails", async () => {
    const d = deps(async () => Promise.reject(new Error("disk full")), ["cancel"]);
    await expect(handleCloseRequest(d)).resolves.toBe("cancelled");
    expect(d.confirmClose).not.toHaveBeenCalled();
  });

  it("keeps waiting on request and quits once writing has finished", async () => {
    let finish: () => void = () => {};
    const slow = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const d = deps(() => slow, ["wait"]);
    d.askUser.mockImplementationOnce(async () => {
      finish();
      return "wait";
    });
    await expect(handleCloseRequest(d)).resolves.toBe("closed");
    expect(d.askUser).toHaveBeenCalledOnce();
  });

  it("quits anyway only when the user says so", async () => {
    const d = deps(never, ["wait", "quit-anyway"]);
    await expect(handleCloseRequest(d)).resolves.toBe("closed");
    expect(d.askUser).toHaveBeenCalledTimes(2);
    expect(d.confirmClose).toHaveBeenCalledOnce();
  });
});
