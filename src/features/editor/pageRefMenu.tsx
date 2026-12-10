// Menu for page links (ED-23, KB-14): opened by typing "[[" or from the insert menu. Lists the
// matching pages and offers to create a new page with the typed title.
import type { DefaultReactSuggestionItem } from "@blocknote/react";
import { FilePlus, FileText, Table2 } from "lucide-react";
import type { PageRecord } from "../workspace/tree";

export const PAGE_REF_TRIGGER = "[[";

const normalize = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

/**
 * Pages the tree shows (not in the trash, nor in the archive) whose title contains the query;
 * titles that start with it come first.
 */
export function matchingPages(
  pages: Iterable<PageRecord>,
  treeIds: ReadonlySet<string>,
  query: string,
  limit = 20,
): PageRecord[] {
  const needle = normalize(query.trim());
  const rank = (page: PageRecord) => (normalize(page.title).startsWith(needle) ? 0 : 1);
  return [...pages]
    .filter((page) => treeIds.has(page.id) && normalize(page.title).includes(needle))
    .sort((a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title) || (a.id < b.id ? -1 : 1))
    .slice(0, limit);
}

export interface PageRefMenuContext {
  pages: Iterable<PageRecord>;
  treeIds: ReadonlySet<string>;
  untitled: string;
  group: string;
  createLabel: (title: string) => string;
  insert: (pageId: string) => void;
  create: (title: string) => void;
}

export function pageRefItems(
  query: string,
  context: PageRefMenuContext,
  /** Records with a matching title: they are not in the tree (DB-32). */
  records: { id: string; title: string }[] = [],
): DefaultReactSuggestionItem[] {
  const found = matchingPages(context.pages, context.treeIds, query).map((page) => ({
    title: page.title || context.untitled,
    icon: <FileText size={18} />,
    group: context.group,
    onItemClick: () => context.insert(page.id),
  }));
  const foundRecords = records.map((record) => ({
    title: record.title || context.untitled,
    icon: <Table2 size={18} />,
    group: context.group,
    onItemClick: () => context.insert(record.id),
  }));
  const title = query.trim();
  return [
    ...found,
    ...foundRecords,
    {
      title: context.createLabel(title),
      icon: <FilePlus size={18} />,
      group: context.group,
      onItemClick: () => context.create(title),
    },
  ];
}
