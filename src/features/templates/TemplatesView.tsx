// The template overview (TPL-01, docs/TEMPLATES.md §3): every template with opening (to edit it), a
// new page from it and the trash; new empty templates. Templates themselves are made from a page's
// menu in the tree ("Als Vorlage speichern"), here, or from a starter template (TPL-07). Below, the
// template for daily notes (TPL-05) and the placeholders with today's values. A template can get a
// schedule (TPL-04); the list shows it.
import { ActionIcon, Button, Group, Menu, Select, Tooltip, UnstyledButton } from "@mantine/core";
import {
  CalendarClock,
  CopyPlus,
  Ellipsis,
  FileText,
  PenLine,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import { useDateFormats } from "../../ui/dateFormat";
import { EmptyState } from "../../ui/EmptyState";
import { showNotice } from "../../ui/notice";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { dailyTemplate } from "./dailyNote";
import { KindIcon } from "./KindIcon";
import { PLACEHOLDERS, placeholderValue } from "./placeholders";
import { ScheduleDialog, useScheduleText } from "./ScheduleDialog";
import { STARTERS, type Starter, starterContent, writeBlocks } from "./starters";
import { emptyTemplate, type TemplateKind } from "./templateActions";
import classes from "./templates.module.css";
import { useNewPageFromTemplate } from "./useNewPageFromTemplate";

// The choice "no template" in the list; never a page id.
const NO_TEMPLATE = "none";

export function TemplatesView() {
  const { t, language } = useI18n();
  const formats = useDateFormats();
  const workspace = useWorkspace();
  const newPageFrom = useNewPageFromTemplate();
  const scheduleText = useScheduleText();
  const [scheduling, setScheduling] = useState<{ id: string; name: string } | null>(null);

  const createEmpty = (kind: TemplateKind) =>
    emptyTemplate(workspace, kind, "").catch((error: unknown) =>
      showNotice(t("templates.saveFailed", { message: String(error) })),
    );

  // A starter becomes an ordinary template in the language of the interface; its placeholders stay.
  const addStarter = (starter: Starter) => {
    const { title, blocks } = starterContent(starter, (key) => t(key));
    workspace
      .createTemplate({ title, icon: null, kind: "flow", fill: (doc) => writeBlocks(doc, blocks) })
      .then(
        () => showNotice(t("starters.added", { name: title })),
        (error: unknown) => showNotice(t("templates.saveFailed", { message: String(error) })),
      );
  };

  return (
    <section className={classes.view} aria-label={t("templates.title")}>
      <header className={classes.head}>
        <h1 className={classes.title}>{t("templates.title")}</h1>
        <p className={classes.hint}>{t("templates.hint")}</p>
        <Group gap="xs">
          <Menu position="bottom-start">
            <Menu.Target>
              <Button variant="default" size="xs" leftSection={<Plus size={14} />}>
                {t("templates.new")}
              </Button>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item
                leftSection={<FileText size={14} />}
                onClick={() => void createEmpty("flow")}
              >
                {t("templates.kindPage")}
              </Menu.Item>
              <Menu.Item
                leftSection={<PenLine size={14} />}
                onClick={() => void createEmpty("canvas")}
              >
                {t("templates.kindCanvas")}
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
          <Menu position="bottom-start">
            <Menu.Target>
              <Button variant="subtle" size="xs" leftSection={<Sparkles size={14} />}>
                {t("starters.add")}
              </Button>
            </Menu.Target>
            <Menu.Dropdown>
              {STARTERS.map((starter) => (
                <Menu.Item key={starter.id} onClick={() => addStarter(starter)}>
                  {t(starter.name)}
                </Menu.Item>
              ))}
            </Menu.Dropdown>
          </Menu>
        </Group>
      </header>
      {workspace.templates.length === 0 && <EmptyState>{t("templates.none")}</EmptyState>}
      {workspace.templates.length > 0 && (
        <ul className={classes.list} aria-label={t("templates.list")}>
          {workspace.templates.map((template) => {
            const name = template.title || t("templates.untitled");
            const schedule = workspace.schedules.find((entry) => entry.templateId === template.id);
            return (
              <li key={template.id} className={classes.row}>
                <UnstyledButton
                  className={classes.open}
                  onClick={() => workspace.select(template.id)}
                  aria-label={t("templates.edit", { name })}
                >
                  <KindIcon kind={template.kind} />
                  <span className={classes.name}>{name}</span>
                </UnstyledButton>
                {schedule && (
                  <span className={classes.schedule}>
                    <CalendarClock size={12} aria-hidden />
                    {t("schedules.badge", { text: scheduleText(schedule) })}
                  </span>
                )}
                <Tooltip label={t("templates.use")}>
                  <ActionIcon
                    variant="subtle"
                    size="sm"
                    aria-label={t("templates.useNamed", { name })}
                    onClick={() => void newPageFrom(template, null)}
                  >
                    <CopyPlus size={14} />
                  </ActionIcon>
                </Tooltip>
                <Menu position="bottom-end">
                  <Menu.Target>
                    <ActionIcon
                      variant="subtle"
                      size="sm"
                      aria-label={t("templates.actions", { name })}
                    >
                      <Ellipsis size={14} />
                    </ActionIcon>
                  </Menu.Target>
                  <Menu.Dropdown>
                    <Menu.Item
                      leftSection={<CalendarClock size={14} />}
                      onClick={() => setScheduling({ id: template.id, name })}
                    >
                      {t("schedules.menu")}
                    </Menu.Item>
                    <Menu.Item
                      leftSection={<Trash2 size={14} />}
                      onClick={() => workspace.moveToTrash(template.id)}
                    >
                      {t("templates.toTrash")}
                    </Menu.Item>
                  </Menu.Dropdown>
                </Menu>
              </li>
            );
          })}
        </ul>
      )}
      {workspace.templates.length > 0 && (
        <Select
          label={t("templates.dailyTemplate")}
          description={t("templates.dailyHint")}
          allowDeselect={false}
          value={dailyTemplate(workspace.dailySetup, workspace.templates)?.id ?? NO_TEMPLATE}
          data={[
            { value: NO_TEMPLATE, label: t("templates.dailyNone") },
            ...workspace.templates.map((template) => ({
              value: template.id,
              label: template.title || t("templates.untitled"),
            })),
          ]}
          onChange={(value) =>
            workspace.setDailySetup({
              dailyTemplate: value && value !== NO_TEMPLATE ? value : null,
            })
          }
          w={320}
        />
      )}
      <ScheduleDialog
        opened={scheduling !== null}
        onClose={() => setScheduling(null)}
        templateId={scheduling?.id ?? ""}
        templateName={scheduling?.name ?? ""}
        target={{ kind: "page" }}
      />
      <section className={classes.placeholders} aria-label={t("templates.placeholders")}>
        <h2 className={classes.subtitle}>{t("templates.placeholders")}</h2>
        <p className={classes.hint}>{t("templates.placeholdersHint")}</p>
        <dl className={classes.placeholderList}>
          {PLACEHOLDERS.map((placeholder) => {
            const [first, second] =
              language === "de"
                ? [placeholder.de, placeholder.en]
                : [placeholder.en, placeholder.de];
            return (
              <div key={placeholder.part} className={classes.placeholderRow}>
                <dt>
                  <code>{`{{${first}}}`}</code> <code>{`{{${second}}}`}</code>
                </dt>
                <dd>{placeholderValue(placeholder.part, new Date(), language, formats)}</dd>
              </div>
            );
          })}
        </dl>
      </section>
    </section>
  );
}
