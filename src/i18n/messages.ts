import de from "./de.json";
import en from "./en.json";

export const LANGUAGES = ["de", "en"] as const;
export type Language = (typeof LANGUAGES)[number];

/** German is the source language; every other language must provide the same keys (checked by tests). */
export type MessageKey = keyof typeof de;

const dictionaries: Record<Language, Record<MessageKey, string>> = { de, en };

/** Returns the text for a key, replacing placeholders like {name}; falls back to German, then to the key. */
export function translate(
  language: Language,
  key: MessageKey,
  params: Record<string, string | number> = {},
): string {
  const text = dictionaries[language][key] ?? dictionaries.de[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    name in params ? String(params[name]) : placeholder,
  );
}

/** Picks the first supported language from the system's preference list; German otherwise. */
export function detectLanguage(preferred: readonly string[]): Language {
  for (const tag of preferred) {
    const base = tag.toLowerCase().split("-")[0];
    const match = LANGUAGES.find((language) => language === base);
    if (match) return match;
  }
  return "de";
}

export function isLanguage(value: unknown): value is Language {
  return LANGUAGES.some((language) => language === value);
}

export const messagesForTests = dictionaries;
