// The filters under the search field (SR-07, D-137): where to search, which kind of page, and when
// it changed or was created. Three quiet selects instead of a query language; after a choice the
// focus goes back to the field, so that typing goes on.
import { Select } from "@mantine/core";
import { useI18n } from "../../i18n/I18nProvider";
import type { MessageKey } from "../../i18n/messages";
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
  onChange: (choice: FilterChoice) => void;
}

export function SearchFilters({ choice, places, onChange }: Props) {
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
    </fieldset>
  );
}
