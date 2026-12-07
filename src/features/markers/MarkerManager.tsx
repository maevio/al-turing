// Managing paragraph markers (M14-6, NAV-20): rename (works everywhere), choose a symbol, checkable
// or not, add one's own, delete and restore. Deleting only leaves a note: the assignments stay with
// the paragraphs and come back with the marker.
import {
  ActionIcon,
  Button,
  Group,
  Menu,
  Modal,
  Stack,
  Switch,
  Text,
  TextInput,
} from "@mantine/core";
import { RotateCcw, Trash2 } from "lucide-react";
import { useState } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { MarkerIcon } from "./MarkerIcon";
import {
  addMarker,
  deleteMarker,
  MARKER_SYMBOLS,
  type MarkerSymbol,
  restoreMarker,
  updateMarker,
} from "./markers";
import classes from "./markers.module.css";

function SymbolPicker({
  value,
  label,
  onChange,
}: {
  value: MarkerSymbol;
  label: string;
  onChange: (symbol: MarkerSymbol) => void;
}) {
  const { t } = useI18n();
  return (
    <Menu position="bottom-start" withinPortal>
      <Menu.Target>
        <ActionIcon variant="default" aria-label={label}>
          <MarkerIcon symbol={value} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        <div className={classes.symbolGrid}>
          {MARKER_SYMBOLS.map((symbol) => (
            <Menu.Item
              key={symbol}
              className={classes.symbolItem}
              aria-label={t(`markers.symbol.${symbol}`)}
              data-chosen={symbol === value || undefined}
              onClick={() => onChange(symbol)}
            >
              <MarkerIcon symbol={symbol} />
            </Menu.Item>
          ))}
        </div>
      </Menu.Dropdown>
    </Menu>
  );
}

export function MarkerManager({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const workspace = useWorkspace();
  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState<MarkerSymbol>("flag");
  const [checkable, setCheckable] = useState(false);
  const deleted = workspace.deletedMarkerDefs;
  const change = workspace.changeMarkers;
  const add = () => {
    if (!name.trim()) return;
    const id = crypto.randomUUID();
    change((doc) => addMarker(doc, { id, name: name.trim(), symbol, checkable }));
    setName("");
  };

  return (
    <Modal opened={opened} onClose={onClose} title={t("markers.managerTitle")} size="md">
      <Stack gap="xs">
        {workspace.markerDefs.map((def) => (
          <Group key={def.id} gap="xs" wrap="nowrap">
            <SymbolPicker
              value={def.symbol}
              label={t("markers.symbolOf", { name: def.name })}
              onChange={(next) => change((doc) => updateMarker(doc, def.id, { symbol: next }))}
            />
            <TextInput
              style={{ flex: 1 }}
              aria-label={t("markers.name", { name: def.name })}
              defaultValue={def.name}
              key={`${def.id}-${def.name}`}
              onBlur={(event) => {
                const next = event.currentTarget.value.trim();
                if (next && next !== def.name)
                  change((doc) => updateMarker(doc, def.id, { name: next }));
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
              }}
            />
            <Switch
              size="xs"
              className={classes.fixed}
              label={t("markers.checkable")}
              aria-label={t("markers.checkableOf", { name: def.name })}
              checked={def.checkable}
              onChange={(event) => {
                const next = event.currentTarget.checked;
                change((doc) => updateMarker(doc, def.id, { checkable: next }));
              }}
            />
            <ActionIcon
              variant="subtle"
              aria-label={t("markers.delete", { name: def.name })}
              onClick={() => change((doc) => deleteMarker(doc, def.id, Date.now()))}
            >
              <Trash2 size={14} />
            </ActionIcon>
          </Group>
        ))}
        <Group gap="xs" wrap="nowrap" className={classes.newRow}>
          <SymbolPicker value={symbol} label={t("markers.newSymbol")} onChange={setSymbol} />
          <TextInput
            style={{ flex: 1 }}
            aria-label={t("markers.newName")}
            placeholder={t("markers.newName")}
            value={name}
            onChange={(event) => setName(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") add();
            }}
          />
          <Switch
            size="xs"
            className={classes.fixed}
            label={t("markers.checkable")}
            aria-label={t("markers.newCheckable")}
            checked={checkable}
            onChange={(event) => setCheckable(event.currentTarget.checked)}
          />
          <Button size="xs" className={classes.fixed} onClick={add} disabled={!name.trim()}>
            {t("markers.add")}
          </Button>
        </Group>
        {deleted.length > 0 && (
          <Stack gap={4}>
            <Text size="sm" fw={600}>
              {t("markers.deleted")}
            </Text>
            <Text size="xs" c="var(--bw-text-muted)">
              {t("markers.deleteHint")}
            </Text>
            {deleted.map((def) => (
              <Group key={def.id} gap="xs">
                <MarkerIcon symbol={def.symbol} checkable={def.checkable} />
                <Text size="sm" style={{ flex: 1 }}>
                  {def.name}
                </Text>
                <ActionIcon
                  variant="subtle"
                  aria-label={t("markers.restore", { name: def.name })}
                  onClick={() => change((doc) => restoreMarker(doc, def.id))}
                >
                  <RotateCcw size={14} />
                </ActionIcon>
              </Group>
            ))}
          </Stack>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            {t("markers.close")}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
