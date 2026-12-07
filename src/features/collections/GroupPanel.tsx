// Grouping a table (DB-29): by which property, and whether groups without records show. Kept in the
// view, like its order and filters; folding a group is done at the group itself.
import { Checkbox, Select, Stack, Text } from "@mantine/core";
import type * as Y from "yjs";
import { useI18n } from "../../i18n/I18nProvider";
import classes from "./collections.module.css";
import { forTable } from "./groups";
import type { Property } from "./schema";
import { setGroupBy, setHideEmptyGroups, type ViewState } from "./view";

// Property ids are UUIDs; system fields start with "@" too (view.ts).
const NONE = "@none";
// Inside a popover: the list of a select must stay in it, or a click there would close the popover.
const IN_POPOVER = { withinPortal: false } as const;

interface Props {
  doc: Y.Doc;
  viewId: string;
  view: ViewState;
  columns: Property[];
}

/** The property a view is grouped by, if it exists and can group. */
export function groupProperty(view: ViewState, columns: Property[]): Property | null {
  return columns.find((column) => column.id === view.groupBy && forTable(column)) ?? null;
}

export function GroupPanel({ doc, viewId, view, columns }: Props) {
  const { t } = useI18n();
  const groupable = columns.filter(forTable);
  const current = groupProperty(view, columns);
  return (
    <Stack gap="xs" role="group" aria-label={t("collection.grouping")}>
      <Select
        size="xs"
        label={t("collection.groupBy")}
        value={current?.id ?? NONE}
        allowDeselect={false}
        comboboxProps={IN_POPOVER}
        onChange={(value) => {
          if (value !== null) setGroupBy(doc, value === NONE ? null : value, viewId);
        }}
        data={[
          { value: NONE, label: t("collection.noGrouping") },
          ...groupable.map((property) => ({ value: property.id, label: property.name })),
        ]}
      />
      {groupable.length === 0 && (
        <Text size="xs" className={classes.muted}>
          {t("collection.noGroupable")}
        </Text>
      )}
      <Checkbox
        size="xs"
        label={t("collection.hideEmptyGroups")}
        checked={view.hideEmptyGroups}
        disabled={!current}
        onChange={(event) => setHideEmptyGroups(doc, event.currentTarget.checked, viewId)}
      />
    </Stack>
  );
}
