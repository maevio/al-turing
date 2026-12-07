import { describe, expect, it } from "vitest";
import de from "../../i18n/de.json";
import en from "../../i18n/en.json";
import { EMOJI_GROUP_IDS, emojiName, findEmoji, loadEmoji } from "./emoji";

describe("emoji as pictures (D-136)", () => {
  it("offers a large selection in groups, each emoji once and named in both languages", async () => {
    const groups = await loadEmoji();
    expect(groups.map((group) => group.id)).toEqual([...EMOJI_GROUP_IDS]);
    const all = groups.flatMap((group) => group.emoji);
    expect(all.length).toBeGreaterThan(1500);
    expect(new Set(all.map((entry) => entry.emoji)).size).toBe(all.length);
    for (const entry of all) {
      expect(entry.de, entry.emoji).toBeTruthy();
      expect(entry.en, entry.emoji).toBeTruthy();
    }
    for (const id of EMOJI_GROUP_IDS) {
      const key = `emoji.group.${id}` as const;
      expect(de[key], key).toBeTruthy();
      expect(en[key], key).toBeTruthy();
    }
  });

  it("finds an emoji by its name or a search word, in German or English", async () => {
    const groups = await loadEmoji();
    const found = (query: string) =>
      findEmoji(groups, query).flatMap((group) => group.emoji.map((entry) => entry.emoji));
    expect(found("rakete")).toContain("🚀");
    expect(found("Rocket")).toContain("🚀");
    expect(found("rotes herz")).toContain("❤️");
    expect(found("🌱")).toEqual(["🌱"]);
    expect(found("gibt es sicher nicht")).toEqual([]);
    expect(findEmoji(groups, "  ")).toBe(groups);
  });

  it("names an emoji in the language of the interface", async () => {
    const [first] = (await loadEmoji())[0]?.emoji ?? [];
    if (!first) throw new Error("no emoji");
    expect(emojiName(first, "de")).toBe("grinsendes Gesicht");
    expect(emojiName(first, "en")).toBe("grinning face");
  });
});
