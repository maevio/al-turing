// Choosing options in a cell (DB-06…DB-08): search, pick, and create a new option by typing its
// name. Single and multiple selection differ only in what a click does to the selection; a status
// lists its options by phase.
import { Combobox, UnstyledButton, useCombobox } from "@mantine/core";
import { Check, Circle, CircleCheck, CircleDot } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import classes from "./collections.module.css";
import { type OptionColor, PHASES, type Phase, type PropertyOption } from "./schema";
import { phaseKey } from "./status";

const CREATE = "\u0000create";

/** The background of an option: one color token per color (src/ui/tokens.ts). */
export const optionStyle = (color: OptionColor) => ({ background: `var(--bw-option-${color})` });

const PHASE_ICONS = { todo: Circle, doing: CircleDot, done: CircleCheck } as const;

/** The mark of a phase: the color of an option is free, so the phase shows as a shape too. */
export function PhaseIcon({ phase }: { phase: Phase }) {
  const Icon = PHASE_ICONS[phase];
  return <Icon size={12} className={classes.phaseIcon} aria-hidden />;
}

export function OptionChip({
  option,
  phased = false,
}: {
  option: PropertyOption | undefined;
  /** An option of a status: its phase shows in front of the name. */
  phased?: boolean;
}) {
  const { t } = useI18n();
  if (!option || option.deletedAt !== null) {
    return (
      <span className={classes.chip} data-deleted="true">
        {t("collection.deletedOption")}
        {option ? ` (${option.name})` : ""}
      </span>
    );
  }
  return (
    <span
      className={classes.chip}
      style={optionStyle(option.color)}
      title={phased ? t(phaseKey(option.phase)) : undefined}
    >
      {phased && <PhaseIcon phase={option.phase} />}
      {option.name}
    </span>
  );
}

interface Props {
  label: string;
  options: PropertyOption[];
  selected: string[];
  multiple: boolean;
  /** The options of a status: grouped by phase, each with its mark. */
  phased?: boolean;
  onChange: (selected: string[]) => void;
  /** Creates an option with this name and returns its id. */
  onCreate: (name: string) => string;
}

export function OptionPicker({
  label,
  options,
  selected,
  multiple,
  phased = false,
  onChange,
  onCreate,
}: Props) {
  const { t } = useI18n();
  const [search, setSearch] = useState("");
  const combobox = useCombobox({
    onDropdownClose: () => {
      combobox.resetSelectedOption();
      setSearch("");
    },
    onDropdownOpen: () => combobox.focusSearchInput(),
  });
  const wanted = search.trim();
  const active = options.filter((option) => option.deletedAt === null);
  const shown = active.filter((option) => option.name.toLowerCase().includes(wanted.toLowerCase()));
  const exact = active.some((option) => option.name.toLowerCase() === wanted.toLowerCase());

  const item = (option: PropertyOption): ReactNode => (
    <Combobox.Option key={option.id} value={option.id} active={selected.includes(option.id)}>
      <span className={classes.optionRow}>
        <OptionChip option={option} phased={phased} />
        {selected.includes(option.id) && <Check size={14} aria-hidden />}
      </span>
    </Combobox.Option>
  );

  const toggle = (id: string) => {
    if (multiple) {
      onChange(selected.includes(id) ? selected.filter((item) => item !== id) : [...selected, id]);
    } else {
      onChange(selected.includes(id) ? [] : [id]);
      combobox.closeDropdown();
    }
    setSearch("");
  };

  return (
    <Combobox
      store={combobox}
      withinPortal
      position="bottom-start"
      width={240}
      onOptionSubmit={(value) => {
        toggle(value === CREATE ? onCreate(wanted) : value);
      }}
    >
      <Combobox.Target withAriaAttributes={false}>
        <UnstyledButton
          className={classes.picker}
          aria-label={label}
          aria-haspopup="listbox"
          aria-expanded={combobox.dropdownOpened}
          onClick={() => combobox.toggleDropdown()}
        >
          {/* In the order of the schema, whatever order the options were picked in. */}
          {options
            .filter((option) => selected.includes(option.id))
            .map((option) => (
              <OptionChip key={option.id} option={option} phased={phased} />
            ))}
          {selected
            .filter((id) => !options.some((option) => option.id === id))
            .map((id) => (
              <OptionChip key={id} option={undefined} />
            ))}
        </UnstyledButton>
      </Combobox.Target>
      <Combobox.Dropdown>
        <Combobox.Search
          aria-label={t("collection.optionSearch")}
          placeholder={t("collection.optionSearch")}
          data-dirty={search !== ""}
          value={search}
          onChange={(event) => setSearch(event.currentTarget.value)}
        />
        <Combobox.Options mah={240} style={{ overflowY: "auto" }}>
          {phased
            ? PHASES.map((phase) => {
                const inPhase = shown.filter((option) => option.phase === phase);
                return (
                  inPhase.length > 0 && (
                    <Combobox.Group key={phase} label={t(phaseKey(phase))}>
                      {inPhase.map(item)}
                    </Combobox.Group>
                  )
                );
              })
            : shown.map(item)}
          {wanted && !exact && (
            <Combobox.Option value={CREATE}>
              {t("collection.optionCreate", { name: wanted })}
            </Combobox.Option>
          )}
          {!wanted && active.length === 0 && (
            <Combobox.Empty>{t("collection.optionNone")}</Combobox.Empty>
          )}
        </Combobox.Options>
      </Combobox.Dropdown>
    </Combobox>
  );
}
