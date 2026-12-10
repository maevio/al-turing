// The overview of the keyboard shortcuts (SET-08, D-134, D-149): every key of the app by area, with a
// filter for an action or a key. The list itself is src/ui/shortcutCatalog.ts. The window's own keys
// and the commands can be changed here (a pencil opens ShortcutDialog); the changes belong to this
// device and travel to another one as a file.
import { ActionIcon, Button, Group, Modal, Stack, Text, TextInput } from "@mantine/core";
import { Pencil, Search } from "lucide-react";
import { Fragment, useMemo, useState } from "react";
import { openShortcutsFile, saveShortcutsFile } from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import { showNotice } from "../../ui/notice";
import {
  readShortcutsFile,
  replaceShortcuts,
  resetAllShortcuts,
  shortcutKeys,
  shortcutsFile,
  useShortcutBindings,
} from "../../ui/shortcutBindings";
import {
  isChangeable,
  SHORTCUT_GROUPS,
  SHORTCUT_IDS,
  SHORTCUTS,
  type ShortcutId,
} from "../../ui/shortcutCatalog";
import { useShortcutText } from "../../ui/useShortcutText";
import { fold } from "../search/fold";
import { ShortcutDialog } from "./ShortcutDialog";
import classes from "./settings.module.css";

export function ShortcutsSection() {
  const { t } = useI18n();
  const keyText = useShortcutText();
  const bindings = useShortcutBindings();
  const [query, setQuery] = useState("");
  const [changing, setChanging] = useState<ShortcutId | null>(null);
  const [resetting, setResetting] = useState(false);
  const rows = useMemo(
    () =>
      SHORTCUT_IDS.map((id) => ({
        id,
        group: SHORTCUTS[id].group,
        label: t(`shortcut.${id}`),
        keys: shortcutKeys(id).map(keyText),
        changeable: isChangeable(id),
        changed: bindings[id] !== undefined,
      })),
    [t, keyText, bindings],
  );
  // Found by a word of the action or by the keys as written here ("strg+f", "⌘K").
  const wanted = fold(query.trim());
  const shown = wanted
    ? rows.filter(
        (row) =>
          fold(row.label).includes(wanted) || row.keys.some((keys) => fold(keys).includes(wanted)),
      )
    : rows;

  const fileFailed = (error: unknown) => {
    const message = String((error as { message?: unknown } | null)?.message ?? error);
    showNotice(t("shortcuts.fileFailed", { message }));
  };
  const exportFile = () =>
    saveShortcutsFile(shortcutsFile()).then((path) => {
      if (path) showNotice(t("shortcuts.exported", { path }));
    }, fileFailed);
  const importFile = () =>
    openShortcutsFile().then((text) => {
      if (text === null) return;
      const read = readShortcutsFile(text);
      if ("problem" in read) {
        showNotice(
          t(read.problem === "newer" ? "shortcuts.importNewer" : "shortcuts.importFormat"),
        );
        return;
      }
      replaceShortcuts(read.bindings);
      showNotice(t("shortcuts.imported", { taken: read.taken, skipped: read.skipped }));
    }, fileFailed);

  return (
    <Stack gap="lg">
      <Text size="sm" className={classes.muted}>
        {t("shortcuts.hint")}
      </Text>
      <div className={classes.fileActions}>
        <Button variant="default" size="xs" onClick={exportFile}>
          {t("shortcuts.export")}
        </Button>
        <Button variant="default" size="xs" onClick={importFile}>
          {t("shortcuts.import")}
        </Button>
        <Button
          variant="subtle"
          size="xs"
          disabled={Object.keys(bindings).length === 0}
          onClick={() => setResetting(true)}
        >
          {t("shortcuts.resetAll")}
        </Button>
      </div>
      <TextInput
        type="search"
        aria-label={t("shortcuts.filter")}
        placeholder={t("shortcuts.filterPlaceholder")}
        leftSection={<Search size={14} aria-hidden />}
        value={query}
        onChange={(event) => setQuery(event.currentTarget.value)}
      />
      {shown.length === 0 && (
        <Text size="sm" className={classes.muted}>
          {t("shortcuts.none")}
        </Text>
      )}
      {SHORTCUT_GROUPS.map((group) => {
        const inGroup = shown.filter((row) => row.group === group);
        if (inGroup.length === 0) return null;
        return (
          <section key={group} aria-labelledby={`shortcuts-${group}`}>
            <Text fw={600} component="h3" id={`shortcuts-${group}`} className={classes.groupTitle}>
              {t(`shortcuts.group.${group}`)}
            </Text>
            <ul className={classes.shortcutList}>
              {inGroup.map((row) => (
                <li key={row.id} className={classes.shortcutRow}>
                  <span>
                    <span>{row.label}</span>
                    {row.changed && (
                      <span className={classes.muted}> · {t("shortcuts.changed")}</span>
                    )}
                  </span>
                  <span className={classes.shortcutChange}>
                    <span className={classes.shortcutKeys}>
                      {row.keys.length === 0 && (
                        <span className={classes.muted}>{t("shortcuts.noKey")}</span>
                      )}
                      {row.keys.map((keys, index) => (
                        <Fragment key={keys}>
                          {index > 0 && <span className={classes.muted}>{t("shortcuts.or")}</span>}
                          <kbd className={classes.kbd}>{keys}</kbd>
                        </Fragment>
                      ))}
                    </span>
                    <span className={classes.shortcutEdit}>
                      {row.changeable && (
                        <ActionIcon
                          variant="subtle"
                          color="gray"
                          size="sm"
                          aria-label={t("shortcuts.change", { action: row.label })}
                          onClick={() => setChanging(row.id)}
                        >
                          <Pencil size={14} aria-hidden />
                        </ActionIcon>
                      )}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {changing && <ShortcutDialog id={changing} onClose={() => setChanging(null)} />}
      <Modal
        opened={resetting}
        onClose={() => setResetting(false)}
        title={t("shortcuts.resetAllTitle")}
      >
        <Stack gap="md">
          <Text size="sm">{t("shortcuts.resetAllText")}</Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setResetting(false)}>
              {t("shortcuts.cancel")}
            </Button>
            <Button
              onClick={() => {
                resetAllShortcuts();
                setResetting(false);
              }}
            >
              {t("shortcuts.resetAllConfirm")}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
  );
}
