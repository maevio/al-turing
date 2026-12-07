// @vitest-environment happy-dom
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeAttachments, installFakeBackend, uninstallFakeBackend } from "../../test/fake-backend";
import { attachmentHash, attachmentUrl, resolveFileUrl, uploadFile } from "./attachments";

const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 250, 251, 252]);
const sha256 = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");

describe("editor attachments", () => {
  afterEach(() => {
    uninstallFakeBackend();
    vi.restoreAllMocks();
  });

  it("stores an inserted file unchanged and addresses it by its hash", async () => {
    installFakeBackend();
    const url = await uploadFile(new File([bytes], "Foto.png", { type: "image/png" }));
    expect(url).toBe(attachmentUrl(sha256(bytes)));
    expect(attachmentHash(url)).toBe(sha256(bytes));
    const stored = fakeAttachments.get(sha256(bytes));
    expect(stored?.mime).toBe("image/png");
    expect(Array.from(stored?.bytes ?? [])).toEqual(Array.from(bytes));
  });

  it("sends a large file in pieces and stores it unchanged (D-68)", async () => {
    installFakeBackend();
    const large = new Uint8Array(20 * 1024 * 1024 + 5).map((_, index) => (index * 7) % 256);
    const url = await uploadFile(new File([large], "Film.mp4", { type: "video/mp4" }));
    expect(attachmentHash(url)).toBe(sha256(large));
    expect(localStorage.getItem("fake.lastUploadPieces")).toBe("3");
    const stored = fakeAttachments.get(sha256(large));
    expect(stored?.bytes.length).toBe(large.length);
    expect(stored?.name).toBe("Film.mp4");
  });

  it("loads each attachment once and keeps other addresses as they are", async () => {
    installFakeBackend();
    const created = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:shown");
    const url = await uploadFile(new File([bytes], "a.png", { type: "image/png" }));

    await expect(resolveFileUrl(url)).resolves.toBe("blob:shown");
    await expect(resolveFileUrl(url)).resolves.toBe("blob:shown");
    expect(created).toHaveBeenCalledTimes(1);
    const blob = created.mock.calls[0]?.[0] as Blob;
    expect(blob.type).toBe("image/png");
    expect(Array.from(new Uint8Array(await blob.arrayBuffer()))).toEqual(Array.from(bytes));

    // Web addresses are never loaded (BH-CP-18).
    await expect(resolveFileUrl("https://example.org/x.png")).resolves.toBe("");
    expect(attachmentHash("https://example.org/x.png")).toBeNull();
  });

  it("tries again after a failed load", async () => {
    installFakeBackend();
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:later");
    const missing = attachmentUrl("0".repeat(64));
    await expect(resolveFileUrl(missing)).rejects.toBeDefined();

    // The file appears later (for example after a restore): the next request must load it.
    const url = await uploadFile(new File([bytes], "b.png", { type: "image/png" }));
    const hash = attachmentHash(url) ?? "";
    const stored = fakeAttachments.get(hash);
    if (!stored) throw new Error("upload failed");
    fakeAttachments.set("0".repeat(64), stored);
    await expect(resolveFileUrl(missing)).resolves.toBe("blob:later");
  });
});
