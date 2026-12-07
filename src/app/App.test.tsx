import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { App } from "./App";
import { PRODUCT_NAME } from "./product";

describe("App", () => {
  it("renders the three layout regions in German", () => {
    const html = renderToString(<App language="de" />);
    expect(html).toContain(PRODUCT_NAME);
    expect(html).toContain('aria-label="Seitenleiste"');
    expect(html).toContain('aria-label="Inhalt"');
    expect(html).toMatch(/<footer[^>]*>.*role="status"[^>]*>.*Alle Änderungen gespeichert</);
    expect(html).toContain("Arbeitsbereich wird geladen");
  });

  it("renders English texts when English is chosen", () => {
    const html = renderToString(<App language="en" />);
    expect(html).toContain("Loading workspace");
    expect(html).not.toContain("Arbeitsbereich wird geladen");
  });
});
