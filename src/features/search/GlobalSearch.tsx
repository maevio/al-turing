// Global search (SR-01, SR-03, KB-03): Shift+Cmd/Ctrl+F, or handed over from the command palette
// with the words typed there. Results come while typing; each shows title, path and an excerpt with
// the hits marked. Choosing one opens the page with the first hit selected. A minus leaves out pages
// with a word, "titel:" looks in titles only (SR-06, searchInput.ts). "#Name" searches the
// paragraphs with that marker (SR-10, M14-7) and opens the page at the paragraph. Filters under the
// field narrow both to a place, a kind or a period (SR-07, SearchFilters.tsx).
import { Button } from "@mantine/core";
import { useHotkeys } from "@mantine/hooks";
import { TextSearch } from "lucide-react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import * as ipc from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import { EmptyState } from "../../ui/EmptyState";
import { PaletteDialog } from "../../ui/PaletteDialog";
import { hotkeys } from "../../ui/shortcutCatalog";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { searchWords, toCharRanges, toUtf16Ranges } from "./charRanges";
import { Marked } from "./Marked";
import { findMarked, parseMarkerQuery } from "./markerSearch";
import classes from "./SearchDialog.module.css";
import { SearchFilters } from "./SearchFilters";
import {
  type FilterChoice,
  NO_FILTER,
  narrows,
  placesAround,
  searchFilterOf,
} from "./searchFilter";

const LIMIT = 50;

/** A hit; one found by a marker query leads to its paragraph. */
type Hit = ipc.SearchHit & { key: string; blockId?: string };
/** Results belong to an input and a choice of filters (see `inputKey`). */
type Results = { key: string; hits: Hit[] } | { key: string; error: string } | null;

const inputKey = (query: string, choice: FilterChoice) =>
  [query, choice.place, choice.kind, choice.period].join("\u0000");

/** Asks the search to open, with words to start from (the command palette hands its input over). */
const OPEN_EVENT = "notiz:open-global-search";
export function openGlobalSearch(query = ""): void {
  window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: query }));
}

export function GlobalSearch() {
  const { t } = useI18n();
  const workspace = useWorkspace();
  const [opened, setOpened] = useState(false);
  const [query, setQuery] = useState("");
  const [choice, setChoice] = useState<FilterChoice>(NO_FILTER);
  const [results, setResults] = useState<Results>(null);
  const [active, setActive] = useState(0);
  // Escape returns the focus to where it was (BH-FOC-10); choosing a page moves it into the page.
  const [returnFocus, setReturnFocus] = useState(true);
  // Enter pressed before the results for the current input arrived: open the first one then.
  const [enterPending, setEnterPending] = useState(false);
  const latest = useRef(0);
  const field = useRef<HTMLInputElement>(null);
  // A record is no page of the tree: its collection is where the places to search in start.
  const [recordCollection, setRecordCollection] = useState<string | null>(null);
  const selectedId = workspace.selectedId;
  const selectsPage = selectedId === null || workspace.pages.has(selectedId);
  useEffect(() => {
    setRecordCollection(null);
    if (!opened || selectsPage || selectedId === null) return;
    let stale = false;
    ipc.recordInfo(selectedId).then(
      (row) => !stale && row && !row.template && setRecordCollection(row.collectionId),
      // Without its collection the place simply stays "everywhere".
      () => undefined,
    );
    return () => {
      stale = true;
    };
  }, [opened, selectedId, selectsPage]);

  const open = (words = "") => {
    setQuery(words);
    setChoice(NO_FILTER);
    setResults(null);
    setActive(0);
    setEnterPending(false);
    setReturnFocus(true);
    setOpened(true);
  };
  // Works everywhere, also while typing in the editor (like KB-01).
  useHotkeys(
    hotkeys("search", () => open()),
    [],
    true,
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: `open` only sets state; listening once is enough.
  useEffect(() => {
    const listener = (event: Event) =>
      open(event instanceof CustomEvent && typeof event.detail === "string" ? event.detail : "");
    window.addEventListener(OPEN_EVENT, listener);
    return () => window.removeEventListener(OPEN_EVENT, listener);
  }, []);

  const markers = [
    { id: ipc.CHECKLIST, name: t("markers.overview.tasks") },
    ...workspace.markerDefs,
  ];
  const titleOf = (id: string) => workspace.pages.get(id)?.title || t("editor.titlePlaceholder");
  /** The hits of a marker query: paragraphs, not pages. */
  const markedHits = async (
    marked: NonNullable<ReturnType<typeof parseMarkerQuery>>,
    filter: ipc.SearchFilter | undefined,
  ) => {
    const overview = await ipc.markerPlaces(undefined, filter);
    return findMarked(overview.places, marked, titleOf)
      .slice(0, LIMIT)
      .map(
        ({ place, text, marks }): Hit => ({
          key: `${place.pageId}\u0000${place.blockId}`,
          blockId: place.blockId,
          pageId: place.pageId,
          title: place.title,
          titleHighlights: [],
          path: place.path,
          excerpt: text,
          excerptHighlights: toCharRanges(text, marks),
        }),
      );
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: the input and the filters are the moment to search.
  useEffect(() => {
    if (!opened || !query.trim()) return;
    // Answers can overtake each other; only the one for the newest input counts.
    const request = ++latest.current;
    const key = inputKey(query, choice);
    const filter = searchFilterOf(choice, new Date());
    const marked = parseMarkerQuery(query, markers);
    const found = marked
      ? markedHits(marked, filter)
      : ipc
          .search(query, LIMIT, filter)
          .then((hits) => hits.map((hit): Hit => ({ ...hit, key: hit.pageId })));
    found.then(
      (hits) => request === latest.current && setResults({ key, hits }),
      (error: unknown) =>
        request === latest.current &&
        setResults({ key, error: error instanceof Error ? error.message : String(error) }),
    );
  }, [opened, query, choice]);

  const current =
    results && results.key === inputKey(query, choice) && "hits" in results ? results.hits : null;
  const shown = results && "hits" in results ? results.hits : [];

  const choose = (hit: Hit | undefined) => {
    if (!hit) return;
    setReturnFocus(false);
    setOpened(false);
    workspace.select(hit.pageId);
    workspace.requestEditorFocus(
      hit.pageId,
      hit.blockId ? { blockId: hit.blockId } : { find: searchWords(query) },
    );
  };

  useEffect(() => {
    if (!enterPending || !current) return;
    setEnterPending(false);
    choose(current[0]);
  });

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((index) => (shown.length ? (index + step + shown.length) % shown.length : 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (current) choose(current[active]);
      else if (query.trim()) setEnterPending(true);
    }
  };

  // After a choice the focus goes back to the field, so that typing goes on.
  const changeFilters = (next: FilterChoice) => {
    setChoice(next);
    setActive(0);
    field.current?.focus();
  };

  const optionId = (index: number) => `search-option-${index}`;
  return (
    <PaletteDialog
      opened={opened}
      onClose={() => setOpened(false)}
      label={t("globalSearch.title")}
      width={680}
      returnFocus={returnFocus}
    >
      <div className={classes.field}>
        <TextSearch size={18} aria-hidden />
        <input
          ref={field}
          data-autofocus
          className={classes.input}
          aria-label={t("globalSearch.title")}
          placeholder={t("globalSearch.placeholder")}
          value={query}
          role="combobox"
          aria-expanded
          aria-controls="search-list"
          aria-activedescendant={shown.length ? optionId(active) : undefined}
          onChange={(event) => {
            setQuery(event.currentTarget.value);
            setActive(0);
            if (!event.currentTarget.value.trim()) setResults(null);
          }}
          onKeyDown={onKeyDown}
        />
      </div>
      <SearchFilters
        choice={choice}
        places={placesAround(workspace.pages, recordCollection ?? selectedId)}
        onChange={changeFilters}
      />
      <div
        className={classes.results}
        role="listbox"
        id="search-list"
        aria-label={t("globalSearch.results")}
      >
        {!query.trim() && <p className={classes.none}>{t("globalSearch.hint")}</p>}
        {results && "error" in results && (
          <p className={classes.error} role="alert">
            {t("globalSearch.error", { message: results.error })}
          </p>
        )}
        {shown.map((hit, index) => (
          <div
            key={hit.key}
            id={optionId(index)}
            role="option"
            tabIndex={-1}
            aria-selected={index === active}
            className={classes.hit}
            onMouseMove={() => setActive(index)}
            onClick={() => choose(hit)}
            onKeyDown={onKeyDown}
          >
            <span className={classes.hitHead}>
              <span className={classes.optionTitle}>
                {hit.title ? (
                  <Marked text={hit.title} marks={toUtf16Ranges(hit.title, hit.titleHighlights)} />
                ) : (
                  t("editor.titlePlaceholder")
                )}
              </span>
              {hit.path.length > 0 && <span className={classes.path}>{hit.path.join(" › ")}</span>}
            </span>
            {hit.excerpt && (
              <span className={classes.excerpt}>
                <Marked
                  text={hit.excerpt}
                  marks={toUtf16Ranges(hit.excerpt, hit.excerptHighlights)}
                />
              </span>
            )}
          </div>
        ))}
        {current && current.length === 0 && !narrows(choice) && (
          <EmptyState>{t("globalSearch.empty")}</EmptyState>
        )}
      </div>
      {/* Outside the list: a button is no hit. */}
      {current && current.length === 0 && narrows(choice) && (
        <div className={classes.filteredEmpty}>
          <EmptyState>{t("globalSearch.emptyFiltered")}</EmptyState>
          <Button variant="subtle" size="xs" onClick={() => changeFilters(NO_FILTER)}>
            {t("globalSearch.resetFilters")}
          </Button>
        </div>
      )}
    </PaletteDialog>
  );
}
