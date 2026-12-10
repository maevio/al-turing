// What a property can set besides name and type: how numbers and dates are shown and entered
// (DB-05, DB-09), the options of select and status properties (DB-06…DB-08), and the collection a
// relation links to and whether it shows there too (DB-15).
import {
  ActionIcon,
  Button,
  Checkbox,
  Group,
  Popover,
  SegmentedControl,
  Select,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { Plus, RotateCcw, Trash2 } from "lucide-react";
import { useState } from "react";
import type * as Y from "yjs";
import { useI18n } from "../../i18n/I18nProvider";
import type { MessageKey } from "../../i18n/messages";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import classes from "./collections.module.css";
import { optionStyle, PhaseIcon } from "./OptionPicker";
import {
  addOption,
  deleteOption,
  NUMBER_STYLES,
  type NumberStyle,
  OPTION_COLORS,
  PHASES,
  type Phase,
  type Property,
  type PropertyOption,
  RELATION,
  renameOption,
  restoreOption,
  setOptionColor,
  setOptionPhase,
  setPropertyConfig,
} from "./schema";
import { phaseKey } from "./status";
import { reversesOf, showInTarget, useReverseName } from "./twoWay";
import { useDocument } from "./useDocument";

const DECIMALS = ["0", "1", "2", "3", "4"];
const AUTO = "auto";

function NumberSettings({ doc, property }: { doc: Y.Doc; property: Property }) {
  const { t } = useI18n();
  return (
    <Group gap="xs" align="center">
      <Select
        size="xs"
        w={130}
        aria-label={t("collection.numberStyle", { name: property.name })}
        value={property.config.numberStyle}
        allowDeselect={false}
        onChange={(value) =>
          value && setPropertyConfig(doc, property.id, "numberStyle", value as NumberStyle)
        }
        data={NUMBER_STYLES.map((value) => ({
          value,
          label: t(`collection.numberStyle.${value}` as MessageKey),
        }))}
      />
      <Select
        size="xs"
        w={130}
        aria-label={t("collection.decimals", { name: property.name })}
        value={property.config.decimals === null ? AUTO : String(property.config.decimals)}
        allowDeselect={false}
        onChange={(value) =>
          value &&
          setPropertyConfig(doc, property.id, "decimals", value === AUTO ? null : Number(value))
        }
        data={[
          { value: AUTO, label: t("collection.decimalsAuto") },
          ...DECIMALS.map((value) => ({ value, label: value })),
        ]}
      />
      <Checkbox
        size="xs"
        label={t("collection.bar")}
        checked={property.config.bar}
        onChange={(event) =>
          setPropertyConfig(doc, property.id, "bar", event.currentTarget.checked)
        }
      />
    </Group>
  );
}

function DateSettings({ doc, property }: { doc: Y.Doc; property: Property }) {
  const { t } = useI18n();
  return (
    <Group gap="sm">
      <Checkbox
        size="xs"
        label={t("collection.withTime")}
        checked={property.config.withTime}
        onChange={(event) =>
          setPropertyConfig(doc, property.id, "withTime", event.currentTarget.checked)
        }
      />
      <Checkbox
        size="xs"
        label={t("collection.range")}
        checked={property.config.range}
        onChange={(event) =>
          setPropertyConfig(doc, property.id, "range", event.currentTarget.checked)
        }
      />
    </Group>
  );
}

function OptionEditor({
  doc,
  propertyId,
  option,
  phased = false,
  opened,
  onOpenedChange,
}: {
  doc: Y.Doc;
  propertyId: string;
  option: PropertyOption;
  /** An option of a status: it can move to another phase. */
  phased?: boolean;
  /**
   * Whether the editor is open, kept by the caller: an option moved to another phase shows up in
   * another place, and its editor opens there again.
   */
  opened?: boolean;
  onOpenedChange?: (opened: boolean) => void;
}) {
  const { t } = useI18n();
  const [own, setOwn] = useState(false);
  const isOpen = opened ?? own;
  const setOpen = onOpenedChange ?? setOwn;
  return (
    <Popover
      opened={isOpen}
      onChange={setOpen}
      withinPortal
      position="bottom-start"
      shadow="sm"
      trapFocus
    >
      <Popover.Target>
        <button
          type="button"
          className={classes.chipButton}
          style={optionStyle(option.color)}
          aria-label={t("collection.editOption", { name: option.name })}
          aria-expanded={isOpen}
          onClick={() => setOpen(!isOpen)}
        >
          {phased && <PhaseIcon phase={option.phase} />}
          {option.name}
        </button>
      </Popover.Target>
      <Popover.Dropdown>
        <div className={classes.optionEditor}>
          <TextInput
            key={option.name}
            size="xs"
            aria-label={t("collection.optionName")}
            defaultValue={option.name}
            onBlur={(event) => {
              const value = event.currentTarget.value.trim();
              if (value && value !== option.name) renameOption(doc, propertyId, option.id, value);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
            }}
          />
          {phased && (
            <SegmentedControl
              size="xs"
              aria-label={t("collection.optionPhase")}
              value={option.phase}
              onChange={(value) => setOptionPhase(doc, propertyId, option.id, value as Phase)}
              data={PHASES.map((phase) => ({ value: phase, label: t(phaseKey(phase)) }))}
            />
          )}
          <Group gap={4}>
            {OPTION_COLORS.map((color) => (
              <button
                key={color}
                type="button"
                className={classes.swatch}
                style={optionStyle(color)}
                data-current={color === option.color}
                aria-pressed={color === option.color}
                aria-label={t("collection.optionColor", {
                  color: t(`collection.color.${color}` as MessageKey),
                })}
                onClick={() => setOptionColor(doc, propertyId, option.id, color)}
              />
            ))}
          </Group>
          <Button
            size="compact-xs"
            variant="subtle"
            leftSection={<Trash2 size={12} />}
            onClick={() => deleteOption(doc, propertyId, option.id, Date.now())}
          >
            {t("collection.deleteOption")}
          </Button>
        </div>
      </Popover.Dropdown>
    </Popover>
  );
}

function OptionSettings({ doc, property }: { doc: Y.Doc; property: Property }) {
  const { t } = useI18n();
  const active = property.options.filter((option) => option.deletedAt === null);
  const deleted = property.options.filter((option) => option.deletedAt !== null);
  return (
    <Group gap={4} role="group" aria-label={t("collection.options", { name: property.name })}>
      {active.length === 0 && deleted.length === 0 && (
        <Text size="xs" className={classes.muted}>
          {t("collection.noOptions")}
        </Text>
      )}
      {active.map((option) => (
        <OptionEditor key={option.id} doc={doc} propertyId={property.id} option={option} />
      ))}
      {deleted.map((option) => (
        <ActionIcon
          key={option.id}
          variant="subtle"
          size="sm"
          aria-label={t("collection.restoreOption", { name: option.name })}
          title={t("collection.restoreOption", { name: option.name })}
          onClick={() => restoreOption(doc, property.id, option.id)}
        >
          <RotateCcw size={12} />
        </ActionIcon>
      ))}
    </Group>
  );
}

/** A new option for one phase of a status, named in a small field. */
function AddToPhase({ doc, propertyId, phase }: { doc: Y.Doc; propertyId: string; phase: Phase }) {
  const { t } = useI18n();
  const [opened, setOpened] = useState(false);
  const [name, setName] = useState("");
  const label = t("collection.addOptionIn", { phase: t(phaseKey(phase)) });
  const add = () => {
    const trimmed = name.trim();
    if (trimmed) addOption(doc, propertyId, trimmed, phase);
    setName("");
    setOpened(false);
  };
  return (
    <Popover opened={opened} onChange={setOpened} withinPortal position="bottom-start" trapFocus>
      <Popover.Target>
        <ActionIcon
          variant="subtle"
          size="sm"
          aria-label={label}
          title={label}
          onClick={() => setOpened((open) => !open)}
        >
          <Plus size={12} />
        </ActionIcon>
      </Popover.Target>
      <Popover.Dropdown>
        <TextInput
          data-autofocus
          size="xs"
          aria-label={t("collection.newOptionName")}
          placeholder={t("collection.newOptionName")}
          value={name}
          onChange={(event) => setName(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") add();
            if (event.key === "Escape") setOpened(false);
          }}
        />
      </Popover.Dropdown>
    </Popover>
  );
}

/** The options of a status, one line per phase (DB-08). */
function StatusSettings({ doc, property }: { doc: Y.Doc; property: Property }) {
  const { t } = useI18n();
  const [editing, setEditing] = useState<string | null>(null);
  const deleted = property.options.filter((option) => option.deletedAt !== null);
  return (
    <Stack gap={4} role="group" aria-label={t("collection.options", { name: property.name })}>
      {PHASES.map((phase) => (
        <fieldset
          key={phase}
          className={classes.phaseGroup}
          aria-label={t("collection.phaseOptions", { phase: t(phaseKey(phase)) })}
        >
          <span className={classes.phaseLabel}>{t(phaseKey(phase))}</span>
          {property.options
            .filter((option) => option.deletedAt === null && option.phase === phase)
            .map((option) => (
              <OptionEditor
                key={option.id}
                doc={doc}
                propertyId={property.id}
                option={option}
                phased
                opened={editing === option.id}
                onOpenedChange={(open) =>
                  setEditing((current) =>
                    open ? option.id : current === option.id ? null : current,
                  )
                }
              />
            ))}
          <AddToPhase doc={doc} propertyId={property.id} phase={phase} />
        </fieldset>
      ))}
      {deleted.length > 0 && (
        <Group gap={4}>
          {deleted.map((option) => (
            <Button
              key={option.id}
              size="compact-xs"
              variant="subtle"
              leftSection={<RotateCcw size={12} />}
              aria-label={t("collection.restoreOption", { name: option.name })}
              onClick={() => restoreOption(doc, property.id, option.id)}
            >
              {option.name}
            </Button>
          ))}
        </Group>
      )}
    </Stack>
  );
}

const messageOf = (error: unknown) => String((error as { message?: unknown })?.message ?? error);

/**
 * Whether a relation shows in its target too, as a reverse property there (D-145); if not, a way to
 * add one. Read from the target's document, so a reverse property deleted there counts as gone.
 */
function TwoWayState({
  doc,
  collectionId,
  property,
  target,
  title,
}: {
  doc: Y.Doc;
  collectionId: string;
  property: Property;
  target: string;
  title: string;
}) {
  const { t } = useI18n();
  const loaded = useDocument(target);
  const fallback = useReverseName(collectionId, target, property.name);
  const [opened, setOpened] = useState(false);
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (loaded.kind !== "ready") return null;
  const reverse = reversesOf(loaded.doc, collectionId, property.id)[0];
  if (reverse) {
    return (
      <Text size="xs" className={classes.muted}>
        {t("collection.relationShownThere", { title, name: reverse.name })}
      </Text>
    );
  }
  const create = () => {
    if (pending) return;
    setPending(true);
    setError(null);
    showInTarget(doc, collectionId, property.id, name.trim() || fallback)
      .then(() => {
        setOpened(false);
        setName("");
      })
      .catch((cause: unknown) =>
        setError(t("collection.relationTwoWayError", { message: messageOf(cause) })),
      )
      .finally(() => setPending(false));
  };
  return (
    <>
      <Popover opened={opened} onChange={setOpened} withinPortal position="bottom-start" trapFocus>
        <Popover.Target>
          <Button
            size="compact-xs"
            variant="subtle"
            aria-expanded={opened}
            onClick={() => setOpened((open) => !open)}
          >
            {t("collection.relationShowThere")}
          </Button>
        </Popover.Target>
        <Popover.Dropdown>
          <Group gap="xs" align="flex-end">
            <TextInput
              data-autofocus
              size="xs"
              label={t("collection.relationReverseName")}
              placeholder={fallback}
              value={name}
              onChange={(event) => setName(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") create();
                if (event.key === "Escape") setOpened(false);
              }}
            />
            <Button size="xs" variant="default" loading={pending} onClick={create}>
              {t("collection.relationShowThereConfirm")}
            </Button>
          </Group>
        </Popover.Dropdown>
      </Popover>
      {error && (
        <Text role="alert" size="xs" c="var(--bw-danger)">
          {error}
        </Text>
      )}
    </>
  );
}

/**
 * The collection a relation links to: chosen when the relation was added, it stays. A reverse
 * property says which relation it shows from the other side.
 */
function RelationSettings({
  doc,
  collectionId,
  property,
}: {
  doc: Y.Doc;
  collectionId: string;
  property: Property;
}) {
  const { t } = useI18n();
  const { pages, visibleIds } = useWorkspace();
  const target = property.config.target;
  const page = target && visibleIds.has(target) ? pages.get(target) : undefined;
  if (!target || !page) {
    return (
      <Text size="xs" className={classes.muted}>
        {t("collection.relationTargetMissing")}
      </Text>
    );
  }
  const title = page.title || t("sidebar.untitled");
  if (property.config.reverseOf !== null) {
    return (
      <Text size="xs" className={classes.muted}>
        {t("collection.relationReverseOf", { title })}
      </Text>
    );
  }
  return (
    <Group gap="xs" align="center">
      <Text size="xs" className={classes.muted}>
        {t("collection.relationTo", { title })}
      </Text>
      <TwoWayState
        doc={doc}
        collectionId={collectionId}
        property={property}
        target={target}
        title={title}
      />
    </Group>
  );
}

export function PropertyConfigRow({
  doc,
  collectionId,
  property,
}: {
  doc: Y.Doc;
  collectionId: string;
  property: Property;
}) {
  switch (property.type) {
    case RELATION:
      return <RelationSettings doc={doc} collectionId={collectionId} property={property} />;
    case "number":
      return <NumberSettings doc={doc} property={property} />;
    case "date":
      return <DateSettings doc={doc} property={property} />;
    case "select":
    case "multiSelect":
      return <OptionSettings doc={doc} property={property} />;
    case "status":
      return <StatusSettings doc={doc} property={property} />;
    default:
      return null;
  }
}
