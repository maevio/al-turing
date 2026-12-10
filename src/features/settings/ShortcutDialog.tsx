// Changing one keyboard shortcut (SET-08, D-149): the field records the next key combination and says
// what it would mean – not allowed, taken by a fixed shortcut, or taken from a changeable one, which
// then loses it. Escape closes the dialog, Tab moves on; every other press is recorded.
import { Button, Group, Modal, Stack, Text, TextInput } from "@mantine/core";
import { type KeyboardEvent, useState } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import { showNotice } from "../../ui/notice";
import {
  assignShortcut,
  conflictOf,
  removeShortcut,
  resetShortcut,
  shortcutKeys,
  useShortcutBindings,
} from "../../ui/shortcutBindings";
import { defaultKeys, type ShortcutId } from "../../ui/shortcutCatalog";
import { type Recorded, recordShortcut } from "../../ui/shortcutRules";
import { isMac } from "../../ui/shortcuts";
import { useShortcutText } from "../../ui/useShortcutText";
import classes from "./settings.module.css";

interface Props {
  id: ShortcutId;
  onClose: () => void;
}

export function ShortcutDialog({ id, onClose }: Props) {
  const { t } = useI18n();
  const keyText = useShortcutText();
  const bindings = useShortcutBindings();
  const [recorded, setRecorded] = useState<Recorded>(null);
  const action = t(`shortcut.${id}`);
  const current = shortcutKeys(id).map(keyText);
  const shortcut = recorded && "shortcut" in recorded ? recorded.shortcut : null;
  const conflict = shortcut ? conflictOf(id, shortcut) : null;

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const modified = event.metaKey || event.ctrlKey || event.altKey;
    if (!modified && (event.key === "Escape" || event.key === "Tab")) return;
    // Recorded here only: the window's keys (⌘W, ⌘N …) must not run meanwhile.
    event.preventDefault();
    event.stopPropagation();
    const next = recordShortcut(event.nativeEvent, isMac, defaultKeys(id));
    if (next) setRecorded(next);
  };

  const lost = (losers: ShortcutId[]) => {
    for (const loser of losers) showNotice(t("shortcuts.lost", { action: t(`shortcut.${loser}`) }));
  };

  const message = (() => {
    if (recorded && "problem" in recorded) {
      return t(`shortcuts.problem.${recorded.problem}`, {
        keys: t(isMac ? "shortcuts.modifiersMac" : "shortcuts.modifiers"),
      });
    }
    if (conflict?.fixed) return t("shortcuts.fixed", { action: t(`shortcut.${conflict.id}`) });
    if (conflict) return t("shortcuts.takeOver", { action: t(`shortcut.${conflict.id}`) });
    return "";
  })();

  return (
    <Modal opened onClose={onClose} title={t("shortcuts.dialogTitle", { action })}>
      <Stack gap="md">
        {/* What applies at once sits next to the current key; what is recorded waits for Apply. */}
        <Group justify="space-between" gap="xs">
          <Text size="sm" className={classes.muted}>
            {t("shortcuts.current", { keys: current.join(" · ") || t("shortcuts.noKey") })}
          </Text>
          <Group gap={0}>
            <Button
              variant="subtle"
              size="xs"
              disabled={bindings[id] === undefined}
              onClick={() => {
                lost(resetShortcut(id));
                onClose();
              }}
            >
              {t("shortcuts.default")}
            </Button>
            <Button
              variant="subtle"
              size="xs"
              disabled={current.length === 0}
              onClick={() => {
                removeShortcut(id);
                onClose();
              }}
            >
              {t("shortcuts.remove")}
            </Button>
          </Group>
        </Group>
        <TextInput
          data-autofocus
          readOnly
          label={t("shortcuts.newKey")}
          placeholder={t("shortcuts.press")}
          value={shortcut ? keyText(shortcut) : ""}
          onKeyDown={onKeyDown}
          classNames={{ input: classes.recorder }}
        />
        <p
          className={classes.shortcutMessage}
          role="status"
          aria-live="polite"
          data-problem={(conflict && !conflict.fixed) || !message ? undefined : true}
        >
          {message}
        </p>
        <Group justify="flex-end" gap="xs">
          <Button variant="default" onClick={onClose}>
            {t("shortcuts.cancel")}
          </Button>
          <Button
            disabled={!shortcut || conflict?.fixed === true}
            onClick={() => {
              if (!shortcut) return;
              const loser = assignShortcut(id, shortcut);
              if (loser) lost([loser]);
              onClose();
            }}
          >
            {t("shortcuts.apply")}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
