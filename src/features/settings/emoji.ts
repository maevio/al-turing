// The emoji one can choose as the picture of a workspace or a profile (D-136). Their names and search
// words in German and English come from emojiData.json (written by scripts/emoji-data.mjs), which is
// loaded the first time the selection shows them; the emoji themselves are drawn by the system's font.
import type { Language } from "../../i18n/messages";

export const EMOJI_GROUP_IDS = [
  "smileys",
  "people",
  "animals",
  "food",
  "travel",
  "activities",
  "objects",
  "symbols",
  "flags",
] as const;
export type EmojiGroupId = (typeof EMOJI_GROUP_IDS)[number];

export interface Emoji {
  emoji: string;
  de: string;
  en: string;
  /** Everything it can be found by, lowercase: the emoji, its names and its search words. */
  text: string;
}

export interface EmojiGroup {
  id: EmojiGroupId;
  emoji: Emoji[];
}

interface StoredEmoji {
  e: string;
  de: string;
  en: string;
  s: string;
}

const isGroupId = (id: string): id is EmojiGroupId =>
  (EMOJI_GROUP_IDS as readonly string[]).includes(id);

/** The groups in the stored order, each emoji ready for the search. */
export function emojiGroups(data: {
  groups: { id: string; emoji: StoredEmoji[] }[];
}): EmojiGroup[] {
  return data.groups.flatMap((group) =>
    isGroupId(group.id)
      ? [
          {
            id: group.id,
            emoji: group.emoji.map((entry) => ({
              emoji: entry.e,
              de: entry.de,
              en: entry.en,
              text: `${entry.e} ${entry.de} ${entry.en} ${entry.s}`.toLocaleLowerCase(),
            })),
          },
        ]
      : [],
  );
}

let loading: Promise<EmojiGroup[]> | null = null;

export function loadEmoji(): Promise<EmojiGroup[]> {
  loading ??= import("./emojiData.json").then(
    (module) => emojiGroups(module.default),
    (error: unknown) => {
      // The next opening tries again rather than staying empty for good.
      loading = null;
      throw error;
    },
  );
  return loading;
}

export function emojiName(entry: Emoji, language: Language): string {
  return language === "de" ? entry.de : entry.en;
}

/** The emoji whose names or search words hold every word of the query, in either language. */
export function findEmoji(groups: EmojiGroup[], query: string): EmojiGroup[] {
  const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return groups;
  return groups
    .map((group) => ({
      ...group,
      emoji: group.emoji.filter((entry) => words.every((word) => entry.text.includes(word))),
    }))
    .filter((group) => group.emoji.length > 0);
}
