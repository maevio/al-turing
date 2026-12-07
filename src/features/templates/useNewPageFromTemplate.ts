// Makes a page from a template with its placeholders filled (TPL-03) at this moment and in the
// interface's language; a failure shows as a notice and gives null.
import { useI18n } from "../../i18n/I18nProvider";
import { showNotice } from "../../ui/notice";
import type { PageRecord } from "../workspace/tree";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { fillPlaceholders } from "./placeholders";
import { pageFromTemplate } from "./templateActions";

export function useNewPageFromTemplate() {
  const { t, language } = useI18n();
  const workspace = useWorkspace();
  return (template: PageRecord, parentId: string | null): Promise<string | null> =>
    pageFromTemplate(workspace, template, {
      parentId,
      change: fillPlaceholders(new Date(), language),
    }).catch((error: unknown) => {
      showNotice(t("templates.useFailed", { message: String(error) }));
      return null;
    });
}
