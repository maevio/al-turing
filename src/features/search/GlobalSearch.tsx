// Global search (SR-01, SR-03, KB-03): Shift+Cmd/Ctrl+F, or handed over from the command palette
// with the words typed there. Results come while typing; each shows title, path and an excerpt with
// the hits marked. Choosing one opens the page with the first hit selected. A minus leaves out pages
// with a word, "titel:" looks in titles only (SR-06, searchInput.ts). "#Name" searches the
// paragraphs with that marker (SR-10, M14-7) and opens the page at the paragraph. Filters under the
// field narrow both to a place, a kind, a period or a tag (SR-07, SearchFilters.tsx); "tag:Name"
// narrows to the pages with that tag and, typed alone, lists them (D-144, tagQuery.ts). A search can
// be saved under a name with its filters; the empty dialog lists the saved ones (SR-12, D-148).
import { ActionIcon, Button, Tooltip } from "@mantine/core";
import { BookmarkCheck, BookmarkPlus, Search, TextSearch } from "lucide-react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import * as ipc from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import { EmptyState } from "../../ui/EmptyState";
import { PaletteDialog } from "../../ui/PaletteDialog";
import { hotkeys } from "../../ui/shortcutBindings";
import { useWindowShortcuts } from "../../ui/useWindowShortcuts";
import { choiceToRun, type SavedSearch, savedSearchOf } from "../workspace/savedSearches";
import type { PageRecord } from "../workspace/tree";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import { searchWords, toCharRanges, toUtf16Ranges } from "./charRanges";
import { Marked } from "./Marked";
import { findMarked, parseMarkerQuery } from "./markerSearch";
import { SaveSearchForm } from "./SaveSearchForm";
import classes from "./SearchDialog.module.css";
import { SearchFilters } from "./SearchFilters";
import {
  archivedLeftOut,
  type FilterChoice,
  NO_FILTER,
  narrows,
  placesAround,
  placesWithChoice,
  searchFilterOf,
} from "./searchFilter";
import { splitTags } from "./searchInput";
import { taggedPages } from "./tagQuery";

const LIMIT = 50;

/** A hit; one found by a marker query leads to its paragraph. */
type Hit = ipc.SearchHit & { key: string; blockId?: string };
/** Results belong to an input and a choice of filters (see `inputKey`). */
type Results = { key: string; hits: Hit[] } | { key: string; error: string } | null;

const inputKey = (query: string, choice: FilterChoice) =>
  [query, choice.place, choice.kind, choice.period, choice.tag, choice.archived].join("\u0000");

/** Asks the search to open, with words to start from (the command palette hands its input over). */
const OPEN_EVENT = "notiz:open-global-search";
type OpenRequest = { query: string; choice: FilterChoice };
export function openGlobalSearch(query = "", choice: FilterChoice = NO_FILTER): void {
  window.dispatchEvent(new CustomEvent<OpenRequest>(OPEN_EVENT, { detail: { query, choice } }));
}

/** Opens the search with a saved one's input and filters (D-148); a place that is gone counts as all. */
export function runSavedSearch(search: SavedSearch, pages: ReadonlyMap<string, PageRecord>): void {
  openGlobalSearch(search.query, choiceToRun(search.choice, pages));
}

const isOpenRequest = (detail: unknown): detail is OpenRequest =>
  typeof detail === "object" &&
  detail !== null &&
  typeof (detail as OpenRequest).query === "string" &&
  typeof (detail as OpenRequest).choice === "object";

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
  // The form that names the search to save, open or not.
  const [saving, setSaving] = useState(false);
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

  /** Starts a search over: these words and filters, no results yet. */
  const start = (words: string, filters: FilterChoice) => {
    setQuery(words);
    setChoice(filters);
    setResults(null);
    setActive(0);
    setEnterPending(false);
    setSaving(false);
  };
  const open = (words = "", filters = NO_FILTER) => {
    start(words, filters);
    setReturnFocus(true);
    setOpened(true);
  };
  /** A saved search chosen in the dialog: its input and filters, the focus back in the field. */
  const runSaved = (search: SavedSearch) => {
    start(search.query, choiceToRun(search.choice, workspace.pages));
    field.current?.focus();
  };
  // Works everywhere, also while typing in the editor (like KB-01).
  useWindowShortcuts(hotkeys("search", () => open()));
  // biome-ignore lint/correctness/useExhaustiveDependencies: `open` only sets state; listening once is enough.
  useEffect(() => {
    const listener = (event: Event) => {
      const detail = event instanceof CustomEvent ? event.detail : null;
      if (isOpenRequest(detail)) open(detail.query, { ...NO_FILTER, ...detail.choice });
      else open();
    };
    window.addEventListener(OPEN_EVENT, listener);
    return () => window.removeEventListener(OPEN_EVENT, listener);
  }, []);

  const markers = [
    { id: ipc.CHECKLIST, name: t("markers.overview.tasks") },
    ...workspace.markerDefs,
  ];
  const titleOf = (id: string) => workspace.pages.get(id)?.title || t("editor.titlePlaceholder");
  // The tags asked for (D-144): `tag:` in the input goes to the filter, the rest is searched for.
  const { text, tags: tagPieces } = splitTags(query);
  const chosenTag = workspace.tagDefs.some((def) => def.id === choice.tag) ? choice.tag : null;
  // A tag chosen in the filters is a question of its own: its pages are listed.
  const asked = query.trim() !== "" || chosenTag !== null;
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
    if (!opened || !asked) return;
    // Answers can overtake each other; only the one for the newest input counts.
    const request = ++latest.current;
    const key = inputKey(query, choice);
    const tagged = taggedPages(tagPieces, chosenTag, workspace.tagDefs, workspace.pageTags);
    // Only tags to leave out and nothing to search for: every page of the tree is listed but those.
    if (tagged.only === null && !text.trim() && tagPieces.some((piece) => piece.excluded)) {
      tagged.only = [...workspace.visibleIds];
    }
    const leftOut = archivedLeftOut(choice, workspace.archiveOwners);
    const filter = searchFilterOf(choice, new Date(), tagged, leftOut);
    const marked = parseMarkerQuery(text, markers);
    const found = marked
      ? markedHits(marked, filter)
      : ipc
          .search(text, LIMIT, filter)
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
  // Before anything is asked, the list offers the saved searches instead of hits.
  const saved = asked ? [] : workspace.savedSearches;
  const count = asked ? shown.length : saved.length;
  const savedAs = asked ? savedSearchOf(workspace.savedSearches, query, choice) : null;

  const choose = (hit: Hit | undefined) => {
    if (!hit) return;
    setReturnFocus(false);
    setOpened(false);
    workspace.select(hit.pageId);
    workspace.requestEditorFocus(
      hit.pageId,
      hit.blockId ? { blockId: hit.blockId } : { find: searchWords(text) },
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
      setActive((index) => (count ? (index + step + count) % count : 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const search = saved[active];
      if (!asked && search) runSaved(search);
      else if (current) choose(current[active]);
      else if (asked) setEnterPending(true);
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
          aria-activedescendant={count ? optionId(active) : undefined}
          onChange={(event) => {
            setQuery(event.currentTarget.value);
            setActive(0);
            if (!event.currentTarget.value.trim()) setResults(null);
          }}
          onKeyDown={onKeyDown}
        />
        {asked && (
          <Tooltip
            label={
              savedAs ? t("savedSearches.savedAs", { name: savedAs.name }) : t("savedSearches.save")
            }
          >
            <ActionIcon
              variant="subtle"
              color={savedAs ? undefined : "gray"}
              aria-label={
                savedAs
                  ? t("savedSearches.savedAs", { name: savedAs.name })
                  : t("savedSearches.save")
              }
              aria-expanded={saving}
              onClick={() => setSaving(!saving)}
            >
              {savedAs ? <BookmarkCheck size={16} /> : <BookmarkPlus size={16} />}
            </ActionIcon>
          </Tooltip>
        )}
      </div>
      {saving && asked && (
        <SaveSearchForm
          query={query}
          choice={choice}
          suggested={savedAs?.name ?? null}
          tagName={workspace.tagDefs.find((def) => def.id === chosenTag)?.name ?? null}
          onDone={() => {
            setSaving(false);
            field.current?.focus();
          }}
        />
      )}
      <SearchFilters
        choice={choice}
        places={placesWithChoice(
          placesAround(workspace.pages, recordCollection ?? selectedId),
          choice,
          workspace.pages,
        )}
        tags={workspace.tagDefs}
        hasArchive={workspace.archived.length > 0}
        onChange={changeFilters}
      />
      <div
        className={classes.results}
        role="listbox"
        id="search-list"
        aria-label={t("globalSearch.results")}
      >
        {!asked && <p className={classes.none}>{t("globalSearch.hint")}</p>}
        {saved.length > 0 && (
          // biome-ignore lint/a11y/useSemanticElements: groups of a listbox are ARIA groups; a fieldset is for form fields.
          <div role="group" aria-label={t("savedSearches.title")}>
            <div className={classes.heading} aria-hidden>
              {t("savedSearches.title")}
            </div>
            {saved.map((search, index) => (
              <div
                key={search.id}
                id={optionId(index)}
                role="option"
                tabIndex={-1}
                aria-selected={index === active}
                className={classes.option}
                onMouseMove={() => setActive(index)}
                onClick={() => runSaved(search)}
                onKeyDown={onKeyDown}
              >
                <Search size={16} aria-hidden />
                <span className={classes.optionTitle}>{search.name}</span>
                {search.query.trim() && search.query.trim() !== search.name && (
                  <span className={classes.path}>{search.query.trim()}</span>
                )}
              </div>
            ))}
          </div>
        )}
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
