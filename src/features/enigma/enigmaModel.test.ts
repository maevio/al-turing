import { describe, expect, it } from "vitest";
import type { VaultEntry } from "../../core/ipc";
import {
  countEntries,
  errorKey,
  formatCountdown,
  groupCode,
  needsCheck,
  openableUrl,
  tagsOf,
  visibleEntries,
} from "./enigmaModel";

const NOW = Date.UTC(2026, 10, 12);
const DAY = 24 * 60 * 60 * 1000;

function entry(id: string, changes: Partial<VaultEntry> = {}): VaultEntry {
  return {
    id,
    title: id,
    username: "ada",
    url: "",
    tags: [],
    favorite: false,
    modifiedAt: NOW,
    passwordChangedAt: NOW,
    deletedAt: null,
    hasTotp: false,
    hasNotes: false,
    strength: 4,
    reused: false,
    ...changes,
  };
}

const entries = [
  entry("Bank", { tags: ["Geld"], url: "https://bank.example" }),
  entry("Zoo", { favorite: true }),
  entry("alt", { passwordChangedAt: NOW - 400 * DAY }),
  entry("Schwach", { strength: 1, tags: ["Geld", "Privat"] }),
  entry("Doppelt", { reused: true }),
  entry("Ohne Passwort", { strength: null, passwordChangedAt: NOW - 900 * DAY }),
  entry("Weg", { deletedAt: NOW, strength: 0, tags: ["Alt"] }),
];

describe("visibleEntries", () => {
  const titles = (filter: string, query = "") =>
    visibleEntries(entries, filter, query, NOW, "de").map((one) => one.title);

  it("shows favorites first, then by title, and never the trash", () => {
    expect(titles("all")).toEqual(["Zoo", "alt", "Bank", "Doppelt", "Ohne Passwort", "Schwach"]);
  });

  it("filters by favorites, tags, trash and passwords worth a look", () => {
    expect(titles("favorites")).toEqual(["Zoo"]);
    expect(titles("tag:Geld")).toEqual(["Bank", "Schwach"]);
    expect(titles("trash")).toEqual(["Weg"]);
    expect(titles("check")).toEqual(["alt", "Doppelt", "Schwach"]);
  });

  it("searches title, user name, address and tags; every word must match", () => {
    expect(titles("all", "bank")).toEqual(["Bank"]);
    expect(titles("all", "EXAMPLE geld")).toEqual(["Bank"]);
    expect(titles("all", "ada privat")).toEqual(["Schwach"]);
    expect(titles("all", "gibtsnicht")).toEqual([]);
  });
});

describe("counts and tags", () => {
  it("counts per filter", () => {
    expect(countEntries(entries, NOW)).toEqual({ all: 6, favorites: 1, check: 3, trash: 1 });
  });

  it("lists the tags outside the trash", () => {
    expect(tagsOf(entries, "de")).toEqual(["Geld", "Privat"]);
  });

  it("an entry without a password or in the trash needs no check", () => {
    expect(needsCheck(entry("Ohne", { strength: null, passwordChangedAt: 0 }), NOW)).toBe(false);
    expect(needsCheck(entry("Weg", { deletedAt: NOW, strength: 0 }), NOW)).toBe(false);
  });
});

describe("small texts", () => {
  it("formats the countdown and groups codes", () => {
    expect(formatCountdown(125)).toBe("2:05");
    expect(formatCountdown(-3)).toBe("0:00");
    expect(groupCode("123456")).toBe("123 456");
    expect(groupCode("12345678")).toBe("1234 5678");
  });

  it("opens only web addresses", () => {
    expect(openableUrl("https://bank.example/login")).toBe("https://bank.example/login");
    expect(openableUrl("bank.example")).toBe("https://bank.example/");
    expect(openableUrl("javascript:alert(1)")).toBeNull();
    expect(openableUrl("file:///etc/passwd")).toBeNull();
    expect(openableUrl("  ")).toBeNull();
  });

  it("names errors by their kind", () => {
    expect(errorKey({ kind: "wrongPassword", message: "" })).toBe("enigma.error.wrongPassword");
    expect(errorKey({ kind: "other", message: "vault: the master password is too short" })).toBe(
      "enigma.error.tooShort",
    );
    expect(errorKey(new Error("x"))).toBe("enigma.error.other");
  });
});
