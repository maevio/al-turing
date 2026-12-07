import { describe, expect, it } from "vitest";
import { typeLabel } from "./AttachmentBlock";

describe("file type label (MED-02)", () => {
  it("names the type by the file's ending", () => {
    expect(typeLabel("Rechnung März.pdf")).toBe("PDF");
    expect(typeLabel("Tabelle.xlsx ")).toBe("XLSX");
    expect(typeLabel("archiv.tar.gz")).toBe("GZ");
  });

  it("has no label without a sensible ending", () => {
    expect(typeLabel("README")).toBeNull();
    expect(typeLabel("Ordner.")).toBeNull();
    expect(typeLabel("komisch.endung-mit-strich")).toBeNull();
  });
});
