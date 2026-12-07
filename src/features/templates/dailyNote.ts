// The daily note (TPL-05, KB-29, docs/TEMPLATES.md §6): one page per day, marked with `dailyNote`.
// "Heutige Notiz" opens today's or makes it from the template for daily notes, as the first subpage
// of the journal; without a journal, a new area "Journal" is made at the top of the tree.
import { useCallback, useRef } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import { showNotice } from "../../ui/notice";
import type { DailySetup, PageRecord } from "../workspace/tree";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { fillPlaceholders } from "./placeholders";
import { pageFromTemplate } from "./templateActions";

/** A day in local time as the field stores it: "YYYY-MM-DD". */
export function dayKey(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * The daily note of a day: a page in the tree marked with it. Two of them (made on two devices
 * before they synced) are both kept; the one with the smaller id counts, on every device alike.
 */
export function findDailyNote(
  pages: Iterable<PageRecord>,
  visibleIds: ReadonlySet<string>,
  day: string,
): PageRecord | null {
  let found: PageRecord | null = null;
  for (const page of pages) {
    if (page.dailyNote !== day || !visibleIds.has(page.id)) continue;
    if (!found || page.id < found.id) found = page;
  }
  return found;
}

/** The journal page if it is still in the tree (not trashed, not gone). */
export function journalPage(setup: DailySetup, visibleIds: ReadonlySet<string>): string | null {
  return setup.journalPage && visibleIds.has(setup.journalPage) ? setup.journalPage : null;
}

/** The template for daily notes if it is still one (not trashed, not gone). */
export function dailyTemplate(setup: DailySetup, templates: PageRecord[]): PageRecord | null {
  return templates.find((template) => template.id === setup.dailyTemplate) ?? null;
}

/** The note that was opened and the page it lies below (to show it in the tree). */
export interface OpenedNote {
  id: string;
  parentId: string | null;
}

// One "Heutige Notiz" at a time, wherever it was asked for: pressing the shortcut twice in a row
// must not make two notes.
let running: Promise<OpenedNote | null> | null = null;

/** Opens today's note, making it first if needed; null if that failed (a notice says why). */
export function useTodayNote(): () => Promise<OpenedNote | null> {
  const { t, language } = useI18n();
  const workspace = useWorkspace();
  // The steps below span several renders; each reads the newest state of the workspace.
  const latest = useRef(workspace);
  latest.current = workspace;

  return useCallback(() => {
    if (running) return running;
    const open = async (): Promise<OpenedNote> => {
      const now = new Date();
      const day = dayKey(now);
      const existing = findDailyNote(latest.current.pages.values(), latest.current.visibleIds, day);
      if (existing) {
        latest.current.select(existing.id);
        return { id: existing.id, parentId: existing.parentId };
      }
      let journal = journalPage(latest.current.dailySetup, latest.current.visibleIds);
      if (!journal) {
        journal = await latest.current.createPage(null, {
          title: t("daily.journal"),
          area: { color: "blue", symbol: "book" },
          index: 0,
          open: false,
        });
        latest.current.setDailySetup({ journalPage: journal });
      }
      const change = fillPlaceholders(now, language);
      const template = dailyTemplate(latest.current.dailySetup, latest.current.templates);
      // The newest note comes first under the journal.
      const id = template
        ? await pageFromTemplate(latest.current, template, {
            parentId: journal,
            index: 0,
            change,
            dailyNote: day,
          })
        : await latest.current.createPage(journal, {
            title: change(t("daily.defaultTitle")),
            index: 0,
            dailyNote: day,
          });
      return { id, parentId: journal };
    };
    running = open()
      .catch((error: unknown) => {
        showNotice(t("daily.failed", { message: String(error) }));
        return null;
      })
      .finally(() => {
        running = null;
      });
    return running;
  }, [t, language]);
}
