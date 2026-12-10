// The band above a page in the archive (NAV-27): it says so, names the archived page it lies there
// with, and brings that page back to the tree with everything below it.
import { Button } from "@mantine/core";
import { Archive, ArchiveRestore } from "lucide-react";
import { useI18n } from "../../i18n/I18nProvider";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import classes from "./archive.module.css";

export function ArchivedBar({ pageId }: { pageId: string }) {
  const { t } = useI18n();
  const workspace = useWorkspace();
  const owner = workspace.archiveOwners.get(pageId);
  if (!owner) return null;
  const title = workspace.pages.get(owner)?.title || t("sidebar.untitled");
  const itself = owner === pageId;
  return (
    <div className={classes.bar}>
      <Archive size={16} aria-hidden className={classes.barIcon} />
      <span className={classes.barText}>
        {itself ? t("archive.barText") : t("archive.barTextWith", { title })}
      </span>
      <Button
        variant="default"
        size="xs"
        leftSection={<ArchiveRestore size={14} />}
        onClick={() => workspace.unarchive(owner)}
      >
        {itself ? t("archive.restore") : t("archive.restoreWith", { title })}
      </Button>
    </div>
  );
}
