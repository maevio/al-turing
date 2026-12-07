// "Seite aus Vorlage" (TPL-01): picks a template and makes a page from it, at the top or below a
// page. Without templates it says how to make one and leads to the overview.
import { Button, Group, Modal, Stack, Text, UnstyledButton } from "@mantine/core";
import { useState } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import { TEMPLATES_VIEW } from "../workspace/views";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { KindIcon } from "./KindIcon";
import classes from "./templates.module.css";
import { useNewPageFromTemplate } from "./useNewPageFromTemplate";

interface Props {
  /** Where the new page goes; null: the picker is closed. */
  target: { parentId: string | null } | null;
  onClose: () => void;
  /** After the page was made (and opened). */
  onCreated?: (id: string, parentId: string | null) => void;
}

export function TemplatePicker({ target, onClose, onCreated }: Props) {
  const { t } = useI18n();
  const workspace = useWorkspace();
  const newPageFrom = useNewPageFromTemplate();
  const [busy, setBusy] = useState(false);

  const choose = async (templateId: string) => {
    const template = workspace.templates.find((page) => page.id === templateId);
    if (!target || !template || busy) return;
    setBusy(true);
    const id = await newPageFrom(template, target.parentId);
    setBusy(false);
    if (id === null) return;
    onClose();
    onCreated?.(id, target.parentId);
  };

  return (
    <Modal opened={target !== null} onClose={onClose} title={t("templates.pickTitle")}>
      <Stack gap="xs">
        {workspace.templates.length === 0 && (
          <Text size="sm" c="var(--bw-text-muted)">
            {t("templates.pickEmpty")}
          </Text>
        )}
        {workspace.templates.length > 0 && (
          <ul className={classes.pickList} aria-label={t("templates.title")}>
            {workspace.templates.map((template) => (
              <li key={template.id}>
                <UnstyledButton
                  className={classes.pickRow}
                  disabled={busy}
                  onClick={() => void choose(template.id)}
                >
                  <KindIcon kind={template.kind} />
                  <span className={classes.name}>{template.title || t("templates.untitled")}</span>
                </UnstyledButton>
              </li>
            ))}
          </ul>
        )}
        <Group justify="flex-end">
          <Button
            variant="subtle"
            size="xs"
            onClick={() => {
              onClose();
              workspace.select(TEMPLATES_VIEW);
            }}
          >
            {t("templates.showAll")}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
