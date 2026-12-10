// Archives a page with its subpages (NAV-27) and says where it went: it leaves the tree at once.
import { useI18n } from "../../i18n/I18nProvider";
import { showNotice } from "../../ui/notice";
import type { PageRecord } from "../workspace/tree";
import { useWorkspace } from "../workspace/WorkspaceProvider";

export function useArchivePage(): (page: PageRecord) => void {
  const { t } = useI18n();
  const workspace = useWorkspace();
  return (page) => {
    workspace.archive(page.id);
    showNotice(t("archive.done", { title: page.title || t("sidebar.untitled") }));
  };
}
