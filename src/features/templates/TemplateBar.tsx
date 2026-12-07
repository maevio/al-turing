// The band above an opened template (docs/TEMPLATES.md §3): it says that edits only reach new pages,
// and makes a page from the template or leads back to the overview.
import { Button } from "@mantine/core";
import { CopyPlus, LayoutTemplate } from "lucide-react";
import { useState } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import type { PageRecord } from "../workspace/tree";
import { TEMPLATES_VIEW } from "../workspace/views";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import classes from "./templates.module.css";
import { useNewPageFromTemplate } from "./useNewPageFromTemplate";

export function TemplateBar({ page }: { page: PageRecord }) {
  const { t } = useI18n();
  const workspace = useWorkspace();
  const newPageFrom = useNewPageFromTemplate();
  const [busy, setBusy] = useState(false);

  const newPage = () => {
    setBusy(true);
    void newPageFrom(page, null).finally(() => setBusy(false));
  };

  return (
    <div className={classes.bar}>
      <LayoutTemplate size={16} aria-hidden className={classes.barIcon} />
      <span className={classes.barText}>{t("templates.barText")}</span>
      <Button
        variant="default"
        size="xs"
        leftSection={<CopyPlus size={14} />}
        loading={busy}
        onClick={newPage}
      >
        {t("templates.use")}
      </Button>
      <Button variant="subtle" size="xs" onClick={() => workspace.select(TEMPLATES_VIEW)}>
        {t("templates.showAll")}
      </Button>
    </div>
  );
}
