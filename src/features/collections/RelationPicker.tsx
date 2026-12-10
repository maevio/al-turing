// Linking records of another collection in a cell (DB-15, D-145): the linked records as chips that
// open them, and a picker that searches the linked collection by title. The cell sends the records
// it shows; links to records in the trash stay in the core and show again once they are back.
import { ActionIcon, Combobox, useCombobox } from "@mantine/core";
import { Check, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { type CellValue, type LinkedRecord, queryView, type ViewQuery } from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import classes from "./collections.module.css";
import type { Property } from "./schema";
import { FIELD_TITLE } from "./view";
import { FIELD_TEXT } from "./viewSearch";

/** Most records the picker lists at once; typing narrows them down. */
const LIMIT = 50;

const messageOf = (error: unknown) => String((error as { message?: unknown })?.message ?? error);

interface Found {
  records: LinkedRecord[];
  total: number;
}

/** The records of the linked collection whose titles have every word typed, by title. */
function useCandidates(target: string | null, search: string, active: boolean) {
  const { t } = useI18n();
  const [found, setFound] = useState<Found | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!active || target === null) return;
    let current = true;
    const text = search.trim();
    const query: ViewQuery = {
      sorts: [{ field: FIELD_TITLE, descending: false }],
      filters: text ? [{ field: FIELD_TEXT, op: "search", text, fields: [] }] : [],
      trashed: false,
    };
    queryView(target, query, 0, LIMIT).then(
      (page) => {
        if (!current) return;
        setFound({
          records: page.rows.map((row) => ({ id: row.id, title: row.title, icon: row.icon })),
          total: page.total,
        });
        setError(null);
      },
      (failure: unknown) => {
        if (current) setError(t("collection.relationLoadError", { message: messageOf(failure) }));
      },
    );
    return () => {
      current = false;
    };
  }, [active, target, search, t]);
  return { found, error };
}

export function RelationPicker({
  property,
  links,
  label,
  wrap = false,
  onSave,
}: {
  property: Property;
  /** The linked records the row shows, in the order they were linked. */
  links: LinkedRecord[];
  label: string;
  /** Room for more than one line (the record's page); a table row keeps its height. */
  wrap?: boolean;
  onSave: (value: CellValue | null) => Promise<void>;
}) {
  const { t } = useI18n();
  const workspace = useWorkspace();
  const target = property.config.target;
  const available =
    target !== null &&
    workspace.visibleIds.has(target) &&
    workspace.pages.get(target)?.kind === "database";
  const [search, setSearch] = useState("");
  // Clicks can be faster than the answer: each one builds on the one before.
  const [pending, setPending] = useState<LinkedRecord[] | null>(null);
  // Saves still on their way: the row only catches up once the last of them is done.
  const saving = useRef(0);
  // The records linked when the picker opened: they come first, so that each one can be taken out
  // again, and keep their place while clicking.
  const [first, setFirst] = useState<LinkedRecord[]>([]);
  const combobox = useCombobox({
    onDropdownClose: () => {
      combobox.resetSelectedOption();
      setSearch("");
    },
    onDropdownOpen: () => combobox.focusSearchInput(),
  });
  const { found, error } = useCandidates(
    available ? target : null,
    search,
    combobox.dropdownOpened,
  );
  const shown = pending ?? links;
  const untitled = t("sidebar.untitled");
  const isLinked = (id: string) => shown.some((link) => link.id === id);
  const listed =
    search.trim() === ""
      ? [
          ...first,
          ...(found?.records.filter((record) => !first.some((link) => link.id === record.id)) ??
            []),
        ]
      : (found?.records ?? []);

  const toggle = (id: string) => {
    const record = listed.find((candidate) => candidate.id === id);
    if (!isLinked(id) && !record) return;
    const next =
      record && !isLinked(id) ? [...shown, record] : shown.filter((link) => link.id !== id);
    setPending(next);
    const value: CellValue | null =
      next.length > 0 ? { t: "relation", v: next.map((link) => link.id) } : null;
    saving.current += 1;
    void onSave(value).finally(() => {
      saving.current -= 1;
      if (saving.current === 0) setPending(null);
    });
  };

  return (
    <div className={classes.relation} data-wrap={wrap}>
      <span className={classes.relationLinks}>
        {shown.map((link) => {
          const title = link.title || untitled;
          return (
            <button
              key={link.id}
              type="button"
              className={classes.chipButton}
              title={t("collection.openLinked", { title })}
              aria-label={t("collection.openLinked", { title })}
              onClick={() => workspace.select(link.id)}
            >
              {title}
            </button>
          );
        })}
      </span>
      <Combobox
        store={combobox}
        withinPortal
        position="bottom-start"
        width={260}
        onOptionSubmit={toggle}
      >
        <Combobox.Target withAriaAttributes={false}>
          <ActionIcon
            variant="subtle"
            size="sm"
            className={classes.relationAdd}
            aria-label={label}
            title={available ? label : t("collection.relationUnavailable")}
            aria-haspopup="listbox"
            aria-expanded={combobox.dropdownOpened}
            disabled={!available}
            onClick={() => {
              if (!combobox.dropdownOpened) setFirst(shown);
              combobox.toggleDropdown();
            }}
          >
            <Plus size={14} aria-hidden />
          </ActionIcon>
        </Combobox.Target>
        <Combobox.Dropdown>
          <Combobox.Search
            aria-label={t("collection.relationSearch")}
            placeholder={t("collection.relationSearch")}
            data-dirty={search !== ""}
            value={search}
            onChange={(event) => setSearch(event.currentTarget.value)}
          />
          <Combobox.Options mah={260} style={{ overflowY: "auto" }}>
            {listed.map((record) => {
              const linked = isLinked(record.id);
              return (
                <Combobox.Option
                  key={record.id}
                  value={record.id}
                  active={linked}
                  // Mantine marks the option only for its looks; screen readers hear it too.
                  aria-selected={linked}
                >
                  <span className={classes.optionRow}>
                    <span>{record.title || untitled}</span>
                    {linked && <Check size={14} aria-hidden />}
                  </span>
                </Combobox.Option>
              );
            })}
            {found && listed.length === 0 && (
              <Combobox.Empty>{t("collection.relationNone")}</Combobox.Empty>
            )}
            {found && found.total > found.records.length && (
              <Combobox.Empty>{t("collection.relationMore")}</Combobox.Empty>
            )}
            {error && (
              <Combobox.Empty role="alert" className={classes.hint}>
                {error}
              </Combobox.Empty>
            )}
          </Combobox.Options>
        </Combobox.Dropdown>
      </Combobox>
    </div>
  );
}
