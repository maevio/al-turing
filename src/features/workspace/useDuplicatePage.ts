// Duplicating a page from its menu or the command palette (NAV-14, D-133): the copy is titled in
// the interface's language, and a failure shows as a notice.
import { useI18n } from "../../i18n/I18nProvider";
import { showNotice } from "../../ui/notice";
import type { PageRecord } from "./tree";
import { useWorkspace } from "./WorkspaceProvider";

export function useDuplicatePage(): (page: PageRecord, withSubpages: boolean) => void {
  const { t } = useI18n();
  const workspace = useWorkspace();
  return (page, withSubpages) => {
    const title = t("duplicate.title", { title: page.title || t("sidebar.untitled") });
    workspace
      .duplicatePage(page.id, { withSubpages, title })
      .catch((error: unknown) => showNotice(t("duplicate.failed", { message: String(error) })));
  };
}
