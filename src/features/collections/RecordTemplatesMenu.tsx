// The record templates of a collection (TPL-02, D-109, docs/TEMPLATES.md §7): open one to edit it in
// the peek, make a record from it, put it in the trash, make a new one, and choose the template
// "Neuer Datensatz" starts from, and give one a schedule (TPL-04). Making and trashing are steps of
// the collection's history.
import { ActionIcon, Button, Popover, Select, Stack, Text, Tooltip } from "@mantine/core";
import { CalendarClock, CopyPlus, LayoutTemplate, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type * as Y from "yjs";
import {
  createRecordTemplate,
  type RecordRow,
  recordTemplates,
  trashRecords,
} from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import { ScheduleDialog, useScheduleText } from "../templates/ScheduleDialog";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import type { ActionHistory } from "./actionHistory";
import classes from "./collections.module.css";
import {
  defaultTemplate,
  madeWithUndo,
  recordFromTemplate,
  setDefaultTemplate,
} from "./recordTemplates";

const NO_TEMPLATE = "none";
// Inside a popover: the list of a select must stay in it, or a click there would close the popover.
const IN_POPOVER = { withinPortal: false } as const;

const messageOf = (error: unknown) => String((error as { message?: unknown })?.message ?? error);

interface Props {
  doc: Y.Doc;
  collectionId: string;
  history: ActionHistory;
  /** Counts changes made elsewhere (a template renamed in the peek): the list is asked again. */
  changes: number;
  onOpen: (recordId: string) => void;
  onChanged: () => void;
}

export function RecordTemplatesMenu({
  doc,
  collectionId,
  history,
  changes,
  onOpen,
  onChanged,
}: Props) {
  const { t, language } = useI18n();
  const [opened, setOpened] = useState(false);
  const [templates, setTemplates] = useState<RecordRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const { schedules } = useWorkspace();
  const scheduleText = useScheduleText();
  const [scheduling, setScheduling] = useState<{ id: string; name: string } | null>(null);
  const showError = useCallback(
    (failure: unknown) => setError(t("collection.error", { message: messageOf(failure) })),
    [t],
  );

  const reload = useCallback(
    () => recordTemplates(collectionId).then(setTemplates, showError),
    [collectionId, showError],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: `changes` asks again after edits elsewhere.
  useEffect(() => {
    if (opened) void reload();
  }, [opened, reload, changes]);

  const nameOf = (template: RecordRow) => template.title || t("templates.untitled");
  const scheduleOf = (id: string) => {
    const schedule = schedules.find((entry) => entry.templateId === id);
    return schedule ? scheduleText(schedule) : null;
  };

  const open = (id: string) => {
    setOpened(false);
    onOpen(id);
  };

  const make = (create: () => Promise<RecordRow | undefined>) => {
    setError(null);
    void madeWithUndo(history, create).then((made) => {
      onChanged();
      if (made) open(made.id);
    }, showError);
  };

  const trash = (template: RecordRow) => {
    setError(null);
    void history
      .perform(
        () => trashRecords([template.id], true),
        () => ({
          undo: () => trashRecords([template.id], false),
          redo: () => trashRecords([template.id], true),
        }),
      )
      .then(reload, showError);
  };

  const chosen = defaultTemplate(doc, templates);

  return (
    <>
      <Popover
        opened={opened}
        onChange={setOpened}
        position="bottom-end"
        width={340}
        withinPortal
        trapFocus
      >
        <Popover.Target>
          <Button
            size="compact-xs"
            variant="subtle"
            leftSection={<LayoutTemplate size={12} />}
            onClick={() => setOpened((now) => !now)}
          >
            {t("recordTemplates.menu")}
          </Button>
        </Popover.Target>
        <Popover.Dropdown>
          <Stack gap="xs">
            <Text fw={600} size="sm">
              {t("recordTemplates.title")}
            </Text>
            <Text size="xs" c="var(--bw-text-muted)">
              {t("recordTemplates.hint")}
            </Text>
            {templates.length === 0 ? (
              <Text size="sm" c="var(--bw-text-muted)">
                {t("recordTemplates.none")}
              </Text>
            ) : (
              <ul className={classes.templateList} aria-label={t("recordTemplates.list")}>
                {templates.map((template) => (
                  <li key={template.id} className={classes.templateRow}>
                    <Button
                      variant="subtle"
                      size="compact-sm"
                      className={classes.templateName}
                      aria-label={t("templates.edit", { name: nameOf(template) })}
                      onClick={() => open(template.id)}
                    >
                      {nameOf(template)}
                    </Button>
                    <Tooltip label={t("recordTemplates.useNamed", { name: nameOf(template) })}>
                      <ActionIcon
                        variant="subtle"
                        aria-label={t("recordTemplates.useNamed", { name: nameOf(template) })}
                        onClick={() =>
                          make(() => recordFromTemplate(template, new Date(), language))
                        }
                      >
                        <CopyPlus size={14} />
                      </ActionIcon>
                    </Tooltip>
                    <ScheduleButton
                      label={t("schedules.forNamed", { name: nameOf(template) })}
                      text={scheduleOf(template.id)}
                      onClick={() => {
                        setOpened(false);
                        setScheduling({ id: template.id, name: nameOf(template) });
                      }}
                    />
                    <Tooltip label={t("recordTemplates.trash", { name: nameOf(template) })}>
                      <ActionIcon
                        variant="subtle"
                        aria-label={t("recordTemplates.trash", { name: nameOf(template) })}
                        onClick={() => trash(template)}
                      >
                        <Trash2 size={14} />
                      </ActionIcon>
                    </Tooltip>
                  </li>
                ))}
              </ul>
            )}
            {templates.length > 0 && (
              <Select
                size="xs"
                label={t("recordTemplates.default")}
                value={chosen?.id ?? NO_TEMPLATE}
                data={[
                  { value: NO_TEMPLATE, label: t("recordTemplates.defaultNone") },
                  ...templates.map((template) => ({
                    value: template.id,
                    label: nameOf(template),
                  })),
                ]}
                allowDeselect={false}
                comboboxProps={IN_POPOVER}
                onChange={(value) =>
                  setDefaultTemplate(doc, value && value !== NO_TEMPLATE ? value : null)
                }
              />
            )}
            <Button
              size="xs"
              variant="default"
              leftSection={<Plus size={14} />}
              onClick={() => make(() => createRecordTemplate(collectionId, ""))}
            >
              {t("recordTemplates.new")}
            </Button>
            {error && (
              <Text role="alert" size="xs" c="var(--bw-danger)">
                {error}
              </Text>
            )}
          </Stack>
        </Popover.Dropdown>
      </Popover>
      <ScheduleDialog
        opened={scheduling !== null}
        onClose={() => setScheduling(null)}
        templateId={scheduling?.id ?? ""}
        templateName={scheduling?.name ?? ""}
        target={{ kind: "record", collectionId }}
      />
      {error && !opened && (
        <Text role="alert" size="xs" c="var(--bw-danger)">
          {error}
        </Text>
      )}
    </>
  );
}

/** Opens the schedule of a template (TPL-04); filled in while it has one, which the tip names. */
function ScheduleButton({
  label,
  text,
  onClick,
}: {
  label: string;
  text: string | null;
  onClick: () => void;
}) {
  return (
    <Tooltip label={text ? `${label}: ${text}` : label}>
      <ActionIcon variant={text ? "light" : "subtle"} aria-label={label} onClick={onClick}>
        <CalendarClock size={14} />
      </ActionIcon>
    </Tooltip>
  );
}
