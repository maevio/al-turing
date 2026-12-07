// The search by marker (M14-7, SR-10): "#wichtig angebot" finds the paragraphs marked "Wichtig" whose
// text contains "angebot". A "#word" names every marker whose name starts with it (case, accents and
// spaces aside); a "#word" that names none stays part of the text search (it may be a real hashtag).
import { LINK_MARK, type MarkerPlace } from "../../core/ipc";
import { fold, foldWithPositions } from "./fold";

export interface MarkerQuery {
  markerIds: Set<string>;
  /** The words besides the markers, folded. */
  words: string[];
}

/** A name as it is compared after "#": folded (accents and case aside), spaces as "-". */
export function tagOf(name: string): string {
  return fold(name.trim()).replace(/\s+/g, "-");
}

/**
 * The markers a query names, or null if it names none (then it is an ordinary text search).
 * `markers`: id and shown name of every marker, check list items included.
 */
export function parseMarkerQuery(
  query: string,
  markers: { id: string; name: string }[],
): MarkerQuery | null {
  const markerIds = new Set<string>();
  const words: string[] = [];
  for (const part of query.split(/\s+/).filter(Boolean)) {
    const tag = part.startsWith("#") ? tagOf(part.slice(1)) : "";
    const named = tag ? markers.filter((marker) => tagOf(marker.name).startsWith(tag)) : [];
    if (named.length > 0) for (const marker of named) markerIds.add(marker.id);
    else words.push(fold(part));
  }
  return markerIds.size > 0 ? { markerIds, words } : null;
}

/** A place found by a marker query, ready to show: the text with page titles, the words marked. */
export interface MarkerHit {
  place: MarkerPlace;
  text: string;
  marks: [number, number][];
}

/** The places of the named markers whose text holds all words; open ones first (as given). */
export function findMarked(
  places: MarkerPlace[],
  query: MarkerQuery,
  titleOf: (pageId: string) => string,
): MarkerHit[] {
  const seen = new Set<string>();
  const hits: MarkerHit[] = [];
  for (const place of places) {
    if (!query.markerIds.has(place.markerId)) continue;
    // A paragraph with two named markers is one hit.
    const key = `${place.pageId}\u0000${place.blockId}`;
    if (seen.has(key)) continue;
    const text = place.context
      .split(LINK_MARK)
      .map((part, index) => (index % 2 === 0 ? part : titleOf(part)))
      .join("");
    const folded = foldWithPositions(text);
    const marks: [number, number][] = [];
    let all = true;
    for (const word of query.words) {
      const at = folded.text.indexOf(word);
      if (at < 0) {
        all = false;
        break;
      }
      const start = folded.positions[at] ?? 0;
      const last = folded.positions[at + word.length - 1] ?? start;
      marks.push([start, last + ((text.codePointAt(last) ?? 0) > 0xffff ? 2 : 1)]);
    }
    if (!all) continue;
    seen.add(key);
    hits.push({ place, text, marks: merged(marks) });
  }
  return hits;
}

/** Sorted ranges without overlaps (two words can share letters). */
function merged(ranges: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const [start, end] of [...ranges].sort((a, b) => a[0] - b[0])) {
    const last = out.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else out.push([start, end]);
  }
  return out;
}
