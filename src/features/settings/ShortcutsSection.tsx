// The overview of the keyboard shortcuts (SET-08 in part, D-134): every key of the app by area, with
// a filter for an action or a key. The list itself is src/ui/shortcutCatalog.ts; changing the keys is
// left for later (SET-08).
import { Stack, Text, TextInput } from "@mantine/core";
import { Search } from "lucide-react";
import { Fragment, useMemo, useState } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import { SHORTCUT_GROUPS, SHORTCUT_IDS, SHORTCUTS, shortcutKeys } from "../../ui/shortcutCatalog";
import { useShortcutText } from "../../ui/useShortcutText";
import { fold } from "../search/fold";
import classes from "./settings.module.css";

export function ShortcutsSection() {
  const { t } = useI18n();
  const keyText = useShortcutText();
  const [query, setQuery] = useState("");
  const rows = useMemo(
    () =>
      SHORTCUT_IDS.map((id) => ({
        id,
        group: SHORTCUTS[id].group,
        label: t(`shortcut.${id}`),
        keys: shortcutKeys(id).map(keyText),
      })),
    [t, keyText],
  );
  // Found by a word of the action or by the keys as written here ("strg+f", "⌘K").
  const wanted = fold(query.trim());
  const shown = wanted
    ? rows.filter(
        (row) =>
          fold(row.label).includes(wanted) || row.keys.some((keys) => fold(keys).includes(wanted)),
      )
    : rows;

  return (
    <Stack gap="lg">
      <Text size="sm" className={classes.muted}>
        {t("shortcuts.hint")}
      </Text>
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
                  <span>{row.label}</span>
                  <span className={classes.shortcutKeys}>
                    {row.keys.map((keys, index) => (
                      <Fragment key={keys}>
                        {index > 0 && <span className={classes.muted}>{t("shortcuts.or")}</span>}
                        <kbd className={classes.kbd}>{keys}</kbd>
                      </Fragment>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </Stack>
  );
}
