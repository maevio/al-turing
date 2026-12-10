// The content button block (TPL-06, D-111): a button with a label; a click puts the content of the
// chosen block template below it, placeholders filled. Label and template are props of the block,
// so the button travels with the page, its versions, copies and templates. The settings are for
// editing only; a page shown read-only offers the button without effect.
import { createReactBlockSpec, type ReactCustomBlockRenderProps } from "@blocknote/react";
import {
  ActionIcon,
  Button,
  Group,
  Popover,
  Select,
  Stack,
  TextInput,
  Tooltip,
} from "@mantine/core";
import { Settings2, SquarePlus } from "lucide-react";
import { useContext, useEffect, useRef, useState } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import { showNotice } from "../../ui/notice";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import classes from "./ContentButtonBlock.module.css";
import { watchFresh } from "./contentButton";
import { EditorActionsContext } from "./editorActions";
import { useEditable } from "./pageLock";

const config = {
  type: "contentButton",
  propSchema: { label: { default: "" }, templateId: { default: "" } },
  content: "none",
} as const;

type Props = ReactCustomBlockRenderProps<typeof config>;

const messageOf = (error: unknown) => String((error as { message?: unknown })?.message ?? error);

/** Block templates to choose from; canvases have no blocks to put into a page. */
function useBlockTemplates() {
  return useWorkspace().templates.filter((page) => page.kind === "flow");
}

/** What the button says: its label, else the template's title, else that it still needs one. */
function useShownLabel(label: string, templateId: string): string {
  const { t } = useI18n();
  const template = useWorkspace().templates.find((page) => page.id === templateId);
  if (label.trim()) return label;
  if (template) return template.title || t("templates.untitled");
  return t("contentButton.unset");
}

/** The button as the read view of a large page shows it (D-88): a click there starts editing. */
export function ContentButtonFace({ label, templateId }: { label: string; templateId: string }) {
  const shown = useShownLabel(label, templateId);
  return (
    <div className={classes.row} data-read>
      <Button
        component="span"
        size="compact-sm"
        variant="light"
        leftSection={<SquarePlus size={14} />}
      >
        {shown}
      </Button>
    </div>
  );
}

function ContentButtonView({ block, editor }: Props) {
  const { t } = useI18n();
  const actions = useContext(EditorActionsContext);
  const templates = useBlockTemplates();
  const { label, templateId } = block.props;
  const shown = useShownLabel(label, templateId);
  const [opened, setOpened] = useState(false);
  const [draft, setDraft] = useState({ label, templateId });
  // A ref, not state: a disabled button would drop the focus, and Cmd+Z right after the click
  // would then miss the page (its undo listens inside the editor).
  const busy = useRef(false);
  const editable = useEditable(editor) && actions?.insertTemplate != null;

  const open = () => {
    setDraft({ label, templateId });
    setOpened(true);
  };
  // A button just made from the insert menu asks for its template at once (empty props then).
  useEffect(
    () =>
      watchFresh(block.id, () => {
        setDraft({ label: "", templateId: "" });
        setOpened(true);
      }),
    [block.id],
  );

  const close = () => {
    setOpened(false);
    if (draft.label === label && draft.templateId === templateId) return;
    if (editor.getBlock(block.id)) editor.updateBlock(block.id, { props: draft });
  };

  const insert = async () => {
    if (!editable || busy.current || !actions?.insertTemplate) return;
    if (!templateId) {
      open();
      return;
    }
    busy.current = true;
    try {
      const result = await actions.insertTemplate(block.id, templateId);
      if (result === "missing") showNotice(t("contentButton.missing"));
      if (result === "empty") showNotice(t("contentButton.empty"));
    } catch (error) {
      showNotice(t("contentButton.failed", { message: messageOf(error) }));
    } finally {
      busy.current = false;
    }
  };

  return (
    <Popover
      opened={opened}
      onChange={(next) => !next && close()}
      position="bottom-start"
      withinPortal
      trapFocus
    >
      <Popover.Target>
        <Group className={classes.row} gap="xs" wrap="nowrap" contentEditable={false}>
          <Button
            size="compact-sm"
            variant="light"
            leftSection={<SquarePlus size={14} />}
            disabled={!editable}
            onClick={() => void insert()}
          >
            {shown}
          </Button>
          {editable && (
            <Tooltip label={t("contentButton.settings")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                aria-label={t("contentButton.settings")}
                className={classes.settings}
                onClick={() => (opened ? close() : open())}
              >
                <Settings2 size={14} />
              </ActionIcon>
            </Tooltip>
          )}
        </Group>
      </Popover.Target>
      <Popover.Dropdown>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            close();
          }}
        >
          <Stack gap="xs" className={classes.settingsForm}>
            <TextInput
              label={t("contentButton.label")}
              placeholder={t("contentButton.labelPlaceholder")}
              value={draft.label}
              onChange={(event) => {
                const value = event.currentTarget.value;
                setDraft((current) => ({ ...current, label: value }));
              }}
              data-autofocus
            />
            <Select
              label={t("contentButton.template")}
              placeholder={t("contentButton.templatePlaceholder")}
              nothingFoundMessage={t("contentButton.noTemplates")}
              data={templates.map((page) => ({
                value: page.id,
                label: page.title || t("templates.untitled"),
              }))}
              value={draft.templateId || null}
              onChange={(value) => setDraft((current) => ({ ...current, templateId: value ?? "" }))}
              comboboxProps={{ withinPortal: false }}
              searchable
            />
            <Group justify="flex-end">
              <Button type="submit" size="compact-sm">
                {t("contentButton.done")}
              </Button>
            </Group>
          </Stack>
        </form>
      </Popover.Dropdown>
    </Popover>
  );
}

export const contentButtonBlock = createReactBlockSpec(config, {
  render: ContentButtonView,
  // Other programs get the label: a button that adds content means nothing outside the app.
  toExternalHTML: ({ block }) => <p>{block.props.label}</p>,
});
