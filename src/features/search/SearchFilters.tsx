// The filters under the search field (SR-07, D-137): where to search, which kind of page, when it
// changed or was created, once there are tags, which tag it carries (D-144), and once there is an
// archive, whether it counts (NAV-27). Quiet selects instead of a query language; after a choice the
// focus goes back to the field, so that typing goes on.
import { Checkbox, Select } from "@mantine/core";
import { useI18n } from "../../i18n/I18nProvider";
import type { MessageKey } from "../../i18n/messages";
import type { TagDef } from "../workspace/tags";
import type { PageRecord } from "../workspace/tree";
import classes from "./SearchDialog.module.css";
import {
  type FilterChoice,
  KINDS,
  type KindChoice,
  PERIODS,
  type PeriodChoice,
} from "./searchFilter";

interface Props {
  choice: FilterChoice;
  /** The pages to offer as places: the open page and the pages above it. */
  places: PageRecord[];
  /** The tags to offer, sorted by name. */
  tags: TagDef[];
  /** Whether there are archived pages to include. */
  hasArchive: boolean;
  onChange: (choice: FilterChoice) => void;
}

export function SearchFilters({ choice, places, tags, hasArchive, onChange }: Props) {
  const { t } = useI18n();
  const placeOptions = [
    { value: "all", label: t("globalSearch.place.all") },
    ...places.map((page) => ({
      value: page.id,
      label: t("globalSearch.place.in", { title: page.title || t("sidebar.untitled") }),
    })),
  ];
  const kindOptions = KINDS.map((kind) => ({
    value: kind,
    label: t(`globalSearch.kind.${kind}` as MessageKey),
  }));
  const periodOptions = PERIODS.map((period) => ({
    value: period,
    label: t(`globalSearch.period.${period.replace(":", ".")}` as MessageKey),
  }));
  const tagOptions = [
    { value: "all", label: t("globalSearch.tag.all") },
    ...tags.map((tag) => ({ value: tag.id, label: tag.name })),
  ];
  // A tag deleted meanwhile is no choice any more.
  const tagChoice = tags.some((tag) => tag.id === choice.tag) ? choice.tag : "all";
  // A filter that narrows stands out, so that missing hits never puzzle.
  const marked = (narrowing: boolean) =>
    narrowing ? `${classes.filter} ${classes.filterActive}` : classes.filter;
  return (
    <fieldset className={classes.filters} aria-label={t("globalSearch.filters")}>
      <Select
        size="xs"
        className={marked(choice.place !== "all")}
        aria-label={t("globalSearch.place")}
        value={choice.place}
        allowDeselect={false}
        data={placeOptions}
        onChange={(place) => place && onChange({ ...choice, place })}
      />
      <Select
        size="xs"
        className={marked(choice.kind !== "all")}
        aria-label={t("globalSearch.kind")}
        value={choice.kind}
        allowDeselect={false}
        data={kindOptions}
        onChange={(kind) => kind && onChange({ ...choice, kind: kind as KindChoice })}
      />
      <Select
        size="xs"
        className={marked(choice.period !== "any")}
        aria-label={t("globalSearch.period")}
        value={choice.period}
        allowDeselect={false}
        data={periodOptions}
        maxDropdownHeight={320}
        onChange={(period) => period && onChange({ ...choice, period: period as PeriodChoice })}
      />
      {tags.length > 0 && (
        <Select
          size="xs"
          className={marked(tagChoice !== "all")}
          aria-label={t("globalSearch.tag")}
          value={tagChoice}
          allowDeselect={false}
          searchable
          data={tagOptions}
          maxDropdownHeight={320}
          onChange={(tag) => tag && onChange({ ...choice, tag })}
        />
      )}
      {hasArchive && (
        <Checkbox
          size="xs"
          className={classes.archiveFilter}
          label={t("globalSearch.archived")}
          checked={choice.archived}
          onChange={(event) => onChange({ ...choice, archived: event.currentTarget.checked })}
        />
      )}
    </fieldset>
  );
}
