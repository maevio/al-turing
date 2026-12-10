// What a tab or the path above a page calls the thing that is open: a page by its title, a view of
// the app by its name, a record of a collection by the title the core knows (records are not in the
// page tree).
import { useEffect, useState } from "react";
import { recordInfo, recordWrites } from "../core/ipc";
import {
  CALCULATOR_VIEW,
  CALENDAR_VIEW,
  ENIGMA_VIEW,
  HOME_VIEW,
  MAIL_VIEW,
  MARKERS_VIEW,
  TAGS_VIEW,
  TEMPLATES_VIEW,
} from "../features/workspace/views";
import { useWorkspace } from "../features/workspace/WorkspaceProvider";
import { useI18n } from "../i18n/I18nProvider";

/** Titles of records (they are asked from the core, and again whenever a record changes). */
function useRecordTitles(ids: string[]): Map<string, string> {
  const [titles, setTitles] = useState(new Map<string, string>());
  const [asked, setAsked] = useState(0);
  const key = ids.join(",");
  useEffect(() => {
    const again = () => setAsked((count) => count + 1);
    recordWrites.addEventListener("changed", again);
    return () => recordWrites.removeEventListener("changed", again);
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for the ids; `asked` asks again after a change.
  useEffect(() => {
    let live = true;
    Promise.all(ids.map((id) => recordInfo(id).catch(() => null))).then((rows) => {
      if (!live) return;
      setTitles(new Map(rows.flatMap((row) => (row ? [[row.id, row.title]] : []))));
    });
    return () => {
      live = false;
    };
  }, [key, asked]);
  return titles;
}

/** Returns the name of whatever has this id; `ids` are the ones that will be asked for. */
export function useViewName(ids: (string | null)[]): (id: string | null) => string {
  const { t } = useI18n();
  const workspace = useWorkspace();
  const recordIds = ids.flatMap((id) =>
    id && !workspace.pages.has(id) && !id.startsWith("view:") ? [id] : [],
  );
  const recordTitles = useRecordTitles(recordIds);
  return (id) => {
    if (id === null || id === HOME_VIEW) return t("home.label");
    if (id === CALENDAR_VIEW) return t("calendar.title");
    if (id === MARKERS_VIEW) return t("markers.overview.title");
    if (id === TAGS_VIEW) return t("tags.title");
    if (id === ENIGMA_VIEW) return t("enigma.title");
    if (id === TEMPLATES_VIEW) return t("templates.title");
    if (id === CALCULATOR_VIEW) return t("calculator.title");
    if (id === MAIL_VIEW) return t("mail.title");
    const title = workspace.pages.get(id)?.title ?? recordTitles.get(id);
    return title || t("editor.titlePlaceholder");
  };
}
