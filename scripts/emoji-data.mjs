// Writes src/features/settings/emojiData.json, the emoji one can give a workspace or a profile
// (D-136): every emoji up to version 15.0 without skin tones, with its group and its names and
// search words in German and English. Source: emojibase-data (MIT; names from Unicode CLDR under the
// Unicode license), a development dependency only, so the app ships just this small file.
// Run again after updating emojibase-data: `node scripts/emoji-data.mjs`.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const MAX_VERSION = 15;
// emojibase group numbers; 2 (skin tones) and 10 (regional letters, components) are left out.
const GROUPS = [
  [0, "smileys"],
  [1, "people"],
  [3, "animals"],
  [4, "food"],
  [5, "travel"],
  [6, "activities"],
  [7, "objects"],
  [8, "symbols"],
  [9, "flags"],
];

const root = new URL("..", import.meta.url);
const read = (locale) =>
  JSON.parse(
    readFileSync(new URL(`node_modules/emojibase-data/${locale}/data.json`, root), "utf8"),
  );

const german = new Map(read("de").map((entry) => [entry.hexcode, entry]));
const lower = (text) => text.toLocaleLowerCase();
/** The search words of both languages, each once and none that is already part of a name. */
function searchWords(names, ...entries) {
  const inNames = new Set(names.flatMap((name) => lower(name).split(/\s+/)));
  const found = new Set();
  for (const entry of entries) {
    for (const tag of entry?.tags ?? []) {
      for (const word of lower(tag).split(/\s+/)) if (word && !inNames.has(word)) found.add(word);
    }
  }
  return [...found].join(" ");
}

const groups = GROUPS.map(([, id]) => ({ id, emoji: [] }));
for (const entry of read("en")) {
  const group = GROUPS.findIndex(([number]) => number === entry.group);
  if (group < 0 || entry.version > MAX_VERSION || entry.tone !== undefined) continue;
  const de = german.get(entry.hexcode);
  const names = { de: de?.label ?? entry.label, en: entry.label };
  // Besides its names, words both languages can find it by, in one lowercase string.
  groups[group].emoji.push({
    e: entry.emoji,
    ...names,
    s: searchWords(Object.values(names), de, entry),
  });
}

const target = fileURLToPath(new URL("src/features/settings/emojiData.json", root));
writeFileSync(target, `${JSON.stringify({ version: MAX_VERSION, groups })}\n`);
const count = groups.reduce((sum, group) => sum + group.emoji.length, 0);
console.log(`${count} emoji written to ${target}`);
