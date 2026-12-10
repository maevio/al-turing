// What a view can set (DB-25, DB-26, DB-28, DB-29): its filters, its order in several steps, which
// columns it shows, for a table or a list its grouping, and for a gallery the size of its cards and
// whether they show pictures (DB-22). All of it is kept in the view and can be undone.
// A filter or sort on a deleted property stays and says so; it works again when the property comes
// back (CONCEPTS 3.6).
import {
  ActionIcon,
  Button,
  Checkbox,
  Group,
  MultiSelect,
  Popover,
  SegmentedControl,
  Select,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { ArrowDown, ArrowUp, Filter, ListCollapse, ListOrdered, Rows3, X } from "lucide-react";
import type * as Y from "yjs";
import { useI18n } from "../../i18n/I18nProvider";
import type { MessageKey } from "../../i18n/messages";
import { editableNumber, parseNumber } from "./cellValues";
import classes from "./collections.module.css";
import { GroupPanel, groupProperty } from "./GroupPanel";
import { isPhase, PHASES, type Property, RELATION } from "./schema";
import { phaseKey } from "./status";
import {
  type CardSize,
  FIELD_CHANGED,
  FIELD_CREATED,
  FIELD_TITLE,
  orderedFields,
  setCardPicture,
  setCardSize,
  setColumnOrder,
  setHiddenColumns,
  setPinTitle,
  setViewFilters,
  setViewSorts,
  type ViewLayout,
  type ViewSort,
  type ViewState,
} from "./view";
import {
  coreFilters,
  type FilterOp,
  fieldInUse,
  newFilter,
  operatorsFor,
  type StoredFilter,
} from "./viewFilters";

interface Props {
  doc: Y.Doc;
  viewId: string;
  layout: ViewLayout;
  view: ViewState;
  columns: Property[];
}

// Inside a popover: the list of a select must stay in it, or a click there would close the popover.
const IN_POPOVER = { withinPortal: false } as const;

/** What the fields a view shows are called: the columns of a table, the values of a card or line. */
const FIELDS_LABEL: Record<ViewLayout, MessageKey> = {
  table: "collection.columns",
  board: "collection.cardFields",
  calendar: "collection.columns",
  list: "collection.listFields",
  gallery: "collection.cardFields",
};

const CARD_SIZES: { value: CardSize; label: MessageKey }[] = [
  { value: "small", label: "collection.cardSize.small" },
  { value: "medium", label: "collection.cardSize.medium" },
  { value: "large", label: "collection.cardSize.large" },
];

function useFieldNames(columns: Property[]) {
  const { t } = useI18n();
  const system: Record<string, string> = {
    [FIELD_TITLE]: t("collection.title"),
    [FIELD_CREATED]: t("collection.created"),
    [FIELD_CHANGED]: t("collection.changed"),
  };
  return (field: string) =>
    system[field] ??
    columns.find((column) => column.id === field)?.name ??
    t("collection.fieldGone");
}

/** One more place or one less in a list. */
function moved<T>(list: T[], at: number, by: -1 | 1): T[] {
  const copy = [...list];
  const [item] = copy.splice(at, 1);
  if (item !== undefined) copy.splice(at + by, 0, item);
  return copy;
}

function FilterOperand({
  filter,
  property,
  onChange,
}: {
  filter: StoredFilter;
  property: Property | undefined;
  onChange: (changes: Partial<StoredFilter>) => void;
}) {
  const { t, language } = useI18n();
  const label = t("collection.filterValue");
  switch (filter.op) {
    case "contains":
    case "notContains":
    case "textIs":
    case "textIsNot":
      return (
        <TextInput
          key={filter.id}
          size="xs"
          className={classes.filterOperand}
          aria-label={label}
          defaultValue={filter.text ?? ""}
          onBlur={(event) => {
            if (event.currentTarget.value !== (filter.text ?? "")) {
              onChange({ text: event.currentTarget.value });
            }
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
        />
      );
    case "equals":
    case "notEquals":
    case "less":
    case "lessOrEqual":
    case "greater":
    case "greaterOrEqual":
      return (
        <TextInput
          key={filter.id}
          size="xs"
          className={classes.filterOperand}
          inputMode="decimal"
          aria-label={label}
          defaultValue={filter.number === undefined ? "" : editableNumber(filter.number, language)}
          onBlur={(event) => {
            const text = event.currentTarget.value;
            const number = parseNumber(text);
            // Emptied, the filter waits again; what is no number changes nothing.
            if (text.trim() === "") onChange({ number: undefined });
            else if (number !== null && number !== filter.number) onChange({ number });
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
        />
      );
    case "anyOption":
    case "noOption":
      return (
        <MultiSelect
          size="xs"
          className={classes.filterOperand}
          aria-label={label}
          comboboxProps={IN_POPOVER}
          value={filter.ids ?? []}
          onChange={(ids) => onChange({ ids })}
          data={(property?.options ?? [])
            .filter((option) => option.deletedAt === null)
            .map((option) => ({ value: option.id, label: option.name }))}
        />
      );
    case "phaseIs":
    case "phaseIsNot":
      return (
        <MultiSelect
          size="xs"
          className={classes.filterOperand}
          aria-label={label}
          comboboxProps={IN_POPOVER}
          value={filter.phases ?? []}
          onChange={(phases) => onChange({ phases: phases.filter(isPhase) })}
          data={PHASES.map((phase) => ({ value: phase, label: t(phaseKey(phase)) }))}
        />
      );
    case "dateOn":
    case "dateBefore":
    case "dateAfter":
      return (
        <TextInput
          key={filter.id}
          size="xs"
          className={classes.filterOperand}
          type="date"
          aria-label={label}
          defaultValue={filter.day ?? ""}
          onBlur={(event) => {
            if (event.currentTarget.value !== (filter.day ?? "")) {
              onChange({ day: event.currentTarget.value });
            }
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
        />
      );
    default:
      return null;
  }
}

function FilterPanel({ doc, viewId, view, columns, fieldOptions }: PanelProps) {
  const { t } = useI18n();
  const nameOf = useFieldNames(columns);
  const save = (filters: StoredFilter[]) => setViewFilters(doc, filters, viewId);
  const change = (id: string, changes: Partial<StoredFilter>) =>
    save(view.filters.map((filter) => (filter.id === id ? { ...filter, ...changes } : filter)));
  return (
    <Stack gap="xs" role="group" aria-label={t("collection.filters")}>
      {view.filters.length === 0 && (
        <Text size="xs" className={classes.muted}>
          {t("collection.noFilters")}
        </Text>
      )}
      {view.filters.map((filter) => {
        const inUse = fieldInUse(filter.field, columns);
        return (
          <Group key={filter.id} gap={4} wrap="nowrap" align="flex-start">
            {inUse ? (
              <>
                <Select
                  size="xs"
                  w={140}
                  aria-label={t("collection.filterField")}
                  comboboxProps={IN_POPOVER}
                  value={filter.field}
                  allowDeselect={false}
                  onChange={(field) => {
                    if (!field) return;
                    const fresh = newFilter(field, columns);
                    change(filter.id, { field, op: fresh.op });
                  }}
                  data={fieldOptions}
                />
                <Select
                  size="xs"
                  w={150}
                  aria-label={t("collection.filterOp")}
                  comboboxProps={IN_POPOVER}
                  value={filter.op}
                  allowDeselect={false}
                  onChange={(op) => op && change(filter.id, { op: op as FilterOp })}
                  data={operatorsFor(filter.field, columns).map((op) => ({
                    value: op,
                    label: t(`collection.op.${op}` as MessageKey),
                  }))}
                />
                <FilterOperand
                  filter={filter}
                  property={columns.find((column) => column.id === filter.field)}
                  onChange={(changes) => change(filter.id, changes)}
                />
              </>
            ) : (
              <Text size="xs" className={classes.muted}>
                {t("collection.filterOff", { name: nameOf(filter.field) })}
              </Text>
            )}
            <ActionIcon
              variant="subtle"
              size="sm"
              aria-label={t("collection.filterRemove")}
              onClick={() => save(view.filters.filter((other) => other.id !== filter.id))}
            >
              <X size={14} />
            </ActionIcon>
          </Group>
        );
      })}
      <Button
        size="compact-xs"
        variant="subtle"
        onClick={() => save([...view.filters, newFilter(FIELD_TITLE, columns)])}
      >
        {t("collection.filterAdd")}
      </Button>
    </Stack>
  );
}

function SortPanel({ doc, viewId, view, columns, fieldOptions: all, layout }: PanelProps) {
  const { t } = useI18n();
  const nameOf = useFieldNames(columns);
  const save = (sorts: ViewSort[]) => setViewSorts(doc, sorts, viewId);
  // Linked records give no order (D-145).
  const fieldOptions = all.filter(
    (option) => columns.find((column) => column.id === option.value)?.type !== RELATION,
  );
  const unused = fieldOptions.find(
    (option) => !view.sorts.some((sort) => sort.field === option.value),
  );
  return (
    <Stack gap="xs" role="group" aria-label={t("collection.sorts")}>
      {view.sorts.length === 0 && (
        <Text size="xs" className={classes.muted}>
          {t(layout === "board" ? "collection.noSortsBoard" : "collection.noSorts")}
        </Text>
      )}
      {view.sorts.map((sort, at) => (
        <Group key={sort.field} gap={4} wrap="nowrap">
          {fieldInUse(sort.field, columns) ? (
            <Select
              size="xs"
              w={160}
              aria-label={t("collection.sortField")}
              comboboxProps={IN_POPOVER}
              value={sort.field}
              allowDeselect={false}
              onChange={(field) =>
                field &&
                save(view.sorts.map((other, index) => (index === at ? { ...other, field } : other)))
              }
              data={fieldOptions.filter(
                (option) =>
                  option.value === sort.field ||
                  !view.sorts.some((other) => other.field === option.value),
              )}
            />
          ) : (
            <Text size="xs" className={classes.muted}>
              {t("collection.filterOff", { name: nameOf(sort.field) })}
            </Text>
          )}
          <Button
            size="compact-xs"
            variant="default"
            onClick={() =>
              save(
                view.sorts.map((other, index) =>
                  index === at ? { ...other, descending: !other.descending } : other,
                ),
              )
            }
          >
            {t(sort.descending ? "collection.sortDown" : "collection.sortUp")}
          </Button>
          <ActionIcon
            variant="subtle"
            size="sm"
            disabled={at === 0}
            aria-label={t("collection.moveUp", { name: nameOf(sort.field) })}
            onClick={() => save(moved(view.sorts, at, -1))}
          >
            <ArrowUp size={14} />
          </ActionIcon>
          <ActionIcon
            variant="subtle"
            size="sm"
            aria-label={t("collection.sortRemove", { name: nameOf(sort.field) })}
            onClick={() => save(view.sorts.filter((_, index) => index !== at))}
          >
            <X size={14} />
          </ActionIcon>
        </Group>
      ))}
      {unused && (
        <Button
          size="compact-xs"
          variant="subtle"
          onClick={() => save([...view.sorts, { field: unused.value, descending: false }])}
        >
          {t("collection.sortAdd")}
        </Button>
      )}
    </Stack>
  );
}

function ColumnsPanel({ doc, viewId, view, columns, layout }: PanelProps) {
  const { t } = useI18n();
  const nameOf = useFieldNames(columns);
  // Cards show the values of properties; when a record was made or changed is for tables and lists.
  const cards = layout === "board" || layout === "gallery";
  const fields = orderedFields(view, columns).filter(
    (field) => !cards || (field !== FIELD_CREATED && field !== FIELD_CHANGED),
  );
  return (
    <Stack gap={4} role="group" aria-label={t(FIELDS_LABEL[layout])}>
      {layout === "gallery" && (
        <>
          <Text size="xs" className={classes.muted}>
            {t("collection.cardSize")}
          </Text>
          <SegmentedControl
            size="xs"
            fullWidth
            aria-label={t("collection.cardSize")}
            value={view.cardSize}
            onChange={(value) => {
              const size = CARD_SIZES.find((option) => option.value === value);
              if (size) setCardSize(doc, size.value, viewId);
            }}
            data={CARD_SIZES.map((option) => ({ value: option.value, label: t(option.label) }))}
          />
          <Checkbox
            size="xs"
            my={4}
            label={t("collection.cardPicture")}
            checked={view.cardPicture}
            onChange={(event) => setCardPicture(doc, event.currentTarget.checked, viewId)}
          />
        </>
      )}
      {layout === "table" && (
        <Checkbox
          size="xs"
          mb={4}
          label={t("collection.pinTitle")}
          checked={view.pinTitle}
          onChange={(event) => setPinTitle(doc, event.currentTarget.checked, viewId)}
        />
      )}
      {fields.map((field, at) => (
        <Group key={field} gap={4} justify="space-between" wrap="nowrap">
          <Checkbox
            size="xs"
            label={nameOf(field)}
            checked={!view.hidden.includes(field)}
            onChange={(event) =>
              setHiddenColumns(
                doc,
                event.currentTarget.checked
                  ? view.hidden.filter((other) => other !== field)
                  : [...view.hidden, field],
                viewId,
              )
            }
          />
          <Group gap={2} wrap="nowrap">
            <ActionIcon
              variant="subtle"
              size="sm"
              disabled={at === 0}
              aria-label={t("collection.moveUp", { name: nameOf(field) })}
              onClick={() => setColumnOrder(doc, moved(fields, at, -1), viewId)}
            >
              <ArrowUp size={14} />
            </ActionIcon>
            <ActionIcon
              variant="subtle"
              size="sm"
              disabled={at === fields.length - 1}
              aria-label={t("collection.moveDown", { name: nameOf(field) })}
              onClick={() => setColumnOrder(doc, moved(fields, at, 1), viewId)}
            >
              <ArrowDown size={14} />
            </ActionIcon>
          </Group>
        </Group>
      ))}
    </Stack>
  );
}

type PanelProps = Props & { fieldOptions: { value: string; label: string }[] };

export function ViewToolbar(props: Props) {
  const { t } = useI18n();
  const { view, columns, layout } = props;
  const nameOf = useFieldNames(columns);
  const fieldOptions = [
    FIELD_TITLE,
    ...columns.map((column) => column.id),
    FIELD_CREATED,
    FIELD_CHANGED,
  ].map((field) => ({ value: field, label: nameOf(field) }));
  const panel = { ...props, fieldOptions };
  const applied = coreFilters(view.filters, columns).length;
  const grouping = groupProperty(view, columns);
  return (
    <Group gap={4}>
      <Popover withinPortal position="bottom-start" shadow="sm" width={580}>
        <Popover.Target>
          <Button
            size="compact-xs"
            variant={applied > 0 ? "light" : "subtle"}
            leftSection={<Filter size={12} />}
          >
            {t("collection.filterButton", { count: applied })}
          </Button>
        </Popover.Target>
        <Popover.Dropdown>
          <FilterPanel {...panel} />
        </Popover.Dropdown>
      </Popover>
      {/* A calendar orders by date and shows titles only: sorting and columns do not apply. */}
      {layout !== "calendar" && (
        <Popover withinPortal position="bottom-start" shadow="sm" width={340}>
          <Popover.Target>
            <Button
              size="compact-xs"
              variant={view.sorts.length > 0 ? "light" : "subtle"}
              leftSection={<ListOrdered size={12} />}
            >
              {t("collection.sortButton", { count: view.sorts.length })}
            </Button>
          </Popover.Target>
          <Popover.Dropdown>
            <SortPanel {...panel} />
          </Popover.Dropdown>
        </Popover>
      )}
      {(layout === "table" || layout === "list") && (
        <Popover withinPortal position="bottom-start" shadow="sm" width={280}>
          <Popover.Target>
            <Button
              size="compact-xs"
              variant={grouping ? "light" : "subtle"}
              leftSection={<ListCollapse size={12} />}
            >
              {grouping
                ? t("collection.groupedBy", { name: grouping.name })
                : t("collection.groupButton")}
            </Button>
          </Popover.Target>
          <Popover.Dropdown>
            <GroupPanel {...panel} />
          </Popover.Dropdown>
        </Popover>
      )}
      {layout !== "calendar" && (
        <Popover withinPortal position="bottom-start" shadow="sm" width={280}>
          <Popover.Target>
            <Button size="compact-xs" variant="subtle" leftSection={<Rows3 size={12} />}>
              {t(FIELDS_LABEL[layout])}
            </Button>
          </Popover.Target>
          <Popover.Dropdown>
            <ColumnsPanel {...panel} />
          </Popover.Dropdown>
        </Popover>
      )}
    </Group>
  );
}
