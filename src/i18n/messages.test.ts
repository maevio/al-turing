import { describe, expect, it } from "vitest";
import { detectLanguage, LANGUAGES, messagesForTests, translate } from "./messages";

describe("messages", () => {
  it("every language has exactly the German keys", () => {
    const germanKeys = Object.keys(messagesForTests.de).sort();
    for (const language of LANGUAGES) {
      expect(Object.keys(messagesForTests[language]).sort()).toEqual(germanKeys);
    }
  });

  it("has no empty texts", () => {
    for (const language of LANGUAGES) {
      for (const [key, text] of Object.entries(messagesForTests[language])) {
        expect(text.trim(), `${language}:${key}`).not.toBe("");
      }
    }
  });

  it("translates per language", () => {
    expect(translate("en", "sidebar.pages")).toBe("Pages");
    expect(translate("de", "sidebar.pages")).toBe("Seiten");
  });

  it("detects the language from system preferences", () => {
    expect(detectLanguage(["en-US", "de-DE"])).toBe("en");
    expect(detectLanguage(["fr-FR", "de-AT"])).toBe("de");
    expect(detectLanguage(["fr-FR"])).toBe("de");
    expect(detectLanguage([])).toBe("de");
  });
});
