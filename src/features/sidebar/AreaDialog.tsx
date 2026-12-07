// Creating or changing an area (M20-1): its name, a color and a symbol. Plain radio buttons, so the
// choice works with the keyboard and a screen reader names it.
import { Button, Group, Modal, Stack, Text, TextInput } from "@mantine/core";
import { type FormEvent, useEffect, useState } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import {
  AREA_COLORS,
  AREA_SYMBOLS,
  type Area,
  type AreaColor,
  type AreaSymbol,
} from "../workspace/areas";
import { AreaTile, areaTint, SYMBOL_ICONS } from "./AreaTile";
import classes from "./Sidebar.module.css";

interface Props {
  /** What is edited: a new area (`id` null) or an existing page; null while closed. */
  editing: { id: string | null; name: string; area: Area } | null;
  onClose: () => void;
  onSave: (id: string | null, name: string, area: Area) => void;
}

export function AreaDialog({ editing, onClose, onSave }: Props) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [color, setColor] = useState<AreaColor>("green");
  const [symbol, setSymbol] = useState<AreaSymbol>("home");

  useEffect(() => {
    if (!editing) return;
    setName(editing.name);
    setColor(editing.area.color);
    setSymbol(editing.area.symbol);
  }, [editing]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!editing || !name.trim()) return;
    onSave(editing.id, name.trim(), { color, symbol });
  };

  return (
    <Modal
      opened={editing !== null}
      onClose={onClose}
      title={editing?.id ? t("area.editTitle") : t("area.newTitle")}
      size="md"
    >
      <form onSubmit={submit}>
        <Stack gap="md">
          <Group gap="sm" wrap="nowrap" align="flex-end">
            <AreaTile color={color} symbol={symbol} />
            <TextInput
              data-autofocus
              style={{ flex: 1 }}
              label={t("area.name")}
              placeholder={t("area.placeholder")}
              value={name}
              onChange={(event) => setName(event.currentTarget.value)}
              required
            />
          </Group>
          <fieldset className={classes.areaChoices}>
            <legend>
              <Text size="sm" fw={500}>
                {t("area.color")}
              </Text>
            </legend>
            {AREA_COLORS.map((one) => (
              <label key={one} className={classes.areaSwatch} style={areaTint(one)}>
                <input
                  type="radio"
                  name="area-color"
                  value={one}
                  checked={color === one}
                  onChange={() => setColor(one)}
                  aria-label={t(`area.colors.${one}`)}
                />
              </label>
            ))}
          </fieldset>
          <fieldset className={classes.areaChoices}>
            <legend>
              <Text size="sm" fw={500}>
                {t("area.symbol")}
              </Text>
            </legend>
            {AREA_SYMBOLS.map((one) => {
              const Icon = SYMBOL_ICONS[one];
              return (
                <label key={one} className={classes.areaSymbol}>
                  <input
                    type="radio"
                    name="area-symbol"
                    value={one}
                    checked={symbol === one}
                    onChange={() => setSymbol(one)}
                    aria-label={t(`area.symbols.${one}`)}
                  />
                  <Icon size={16} aria-hidden />
                </label>
              );
            })}
          </fieldset>
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose}>
              {t("area.cancel")}
            </Button>
            <Button type="submit" disabled={!name.trim()}>
              {editing?.id ? t("area.save") : t("area.create")}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
