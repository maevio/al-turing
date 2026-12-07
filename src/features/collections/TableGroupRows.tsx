// The lines of a grouped table or list besides its records (DB-29, DB-20): the head of each group,
// with its name, how many records it holds and a new record of its own, and "load more" below the
// records loaded.
import { ActionIcon, Button, Text } from "@mantine/core";
import { ChevronDown, ChevronRight, Plus } from "lucide-react";
import type { ReactNode } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import classes from "./collections.module.css";
import { groupName, type RecordGroup } from "./groups";
import { OptionChip } from "./OptionPicker";

interface LineProps {
  group: RecordGroup;
  index: number;
  top: number;
  /** In a list the line is an item of it, with the number of all lines; in a table, a row. */
  list?: { size: number };
}

function Line({
  index,
  top,
  list,
  groupKey,
  children,
}: Omit<LineProps, "group"> & { groupKey?: string; children: ReactNode }) {
  if (list) {
    return (
      <li
        aria-posinset={index + 1}
        aria-setsize={list.size}
        data-index={index}
        data-group={groupKey}
        className={classes.groupRow}
        style={{ top }}
      >
        <div className={classes.groupHead}>{children}</div>
      </li>
    );
  }
  return (
    <tr
      aria-rowindex={index + 2}
      data-index={index}
      data-group={groupKey}
      className={classes.groupRow}
      style={{ top }}
    >
      <td className={classes.groupHead}>{children}</td>
    </tr>
  );
}

export function GroupHead({
  group,
  index,
  top,
  list,
  total,
  folded,
  phased,
  onFold,
  onNew,
}: LineProps & {
  total: number;
  folded: boolean;
  /** Grouped by a status: the phase shows in front of the name. */
  phased: boolean;
  onFold: (key: string, folded: boolean) => void;
  onNew: (group: RecordGroup) => void;
}) {
  const { t, language } = useI18n();
  const name = groupName(group, t);
  return (
    <Line index={index} top={top} list={list} groupKey={group.key}>
      <ActionIcon
        variant="subtle"
        size="sm"
        aria-expanded={!folded}
        aria-label={t(folded ? "collection.group.unfold" : "collection.group.fold", { name })}
        onClick={() => onFold(group.key, !folded)}
      >
        {folded ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
      </ActionIcon>
      {group.option ? (
        <OptionChip option={group.option} phased={phased} />
      ) : (
        <Text size="sm" fw={500}>
          {name}
        </Text>
      )}
      <Text size="xs" className={classes.muted} data-count>
        {new Intl.NumberFormat(language).format(total)}
      </Text>
      <ActionIcon
        variant="subtle"
        size="sm"
        aria-label={t("collection.group.newRecord", { name })}
        title={t("collection.group.newRecord", { name })}
        onClick={() => onNew(group)}
      >
        <Plus size={14} />
      </ActionIcon>
    </Line>
  );
}

export function GroupMore({
  group,
  index,
  top,
  list,
  shown,
  total,
  onMore,
}: LineProps & { shown: number; total: number; onMore: (key: string) => void }) {
  const { t, language } = useI18n();
  const count = new Intl.NumberFormat(language);
  const numbers = { shown: count.format(shown), count: count.format(total) };
  return (
    <Line index={index} top={top} list={list}>
      <Button
        size="compact-xs"
        variant="subtle"
        aria-label={t("collection.group.moreIn", { ...numbers, name: groupName(group, t) })}
        onClick={() => onMore(group.key)}
      >
        {t("collection.group.more", numbers)}
      </Button>
    </Line>
  );
}
