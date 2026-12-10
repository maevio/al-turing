// The pages the tags of a search let through (D-144): those with every tag asked for, in the input
// (`tag:`) or chosen in the filters, and without any tag to leave out (`-tag:`). The core gets them
// as pages, since the tags live in the workspace document (crates/notiz-core/src/search_filter.rs).
import { type TagDef, tagNameKey } from "../workspace/tags";
import type { TagPiece } from "./searchInput";

export interface TaggedPages {
  /** Only these pages; null when no tag is asked for. */
  only: string[] | null;
  /** Not these pages. */
  except: string[];
}

/** The tags a piece names: the one of its name, or while typed, every tag whose name starts so. */
function named(piece: TagPiece, defs: TagDef[]): string[] {
  const key = tagNameKey(piece.name);
  return defs
    .filter((def) =>
      piece.growing ? tagNameKey(def.name).startsWith(key) : tagNameKey(def.name) === key,
    )
    .map((def) => def.id);
}

export function taggedPages(
  pieces: TagPiece[],
  chosen: string | null,
  defs: TagDef[],
  tagsOfPages: Map<string, string[]>,
): TaggedPages {
  const pagesOf = new Map<string, string[]>();
  for (const [pageId, tagIds] of tagsOfPages) {
    for (const tagId of tagIds) {
      const pages = pagesOf.get(tagId);
      if (pages) pages.push(pageId);
      else pagesOf.set(tagId, [pageId]);
    }
  }
  const pagesWith = (tagIds: string[]) => new Set(tagIds.flatMap((id) => pagesOf.get(id) ?? []));
  // Each tag asked for narrows further; a piece typed so far may stand for several tags at once.
  const wanted = pieces.filter((piece) => !piece.excluded).map((piece) => named(piece, defs));
  if (chosen !== null) wanted.unshift([chosen]);
  let only: string[] | null = null;
  for (const tagIds of wanted) {
    const pages = pagesWith(tagIds);
    only = only === null ? [...pages] : only.filter((id) => pages.has(id));
  }
  const except = pagesWith(
    pieces.filter((piece) => piece.excluded).flatMap((piece) => named(piece, defs)),
  );
  return { only, except: [...except] };
}
