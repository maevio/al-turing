// Naming a search to keep it (SR-12, D-148): a row under the search field with a name, suggested from
// the input or the tag. A name already in use replaces that saved search, and the button says so
// before. Escape closes the row and leaves the search open.
import { Button, TextInput } from "@mantine/core";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import { showNotice } from "../../ui/notice";
import {
  cleanSearchName,
  namedSearch,
  SEARCH_NAME_MAX,
  saveSearch,
  suggestedName,
} from "../workspace/savedSearches";
import type { FilterChoice } from "../workspace/searchChoice";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import classes from "./SearchDialog.module.css";

interface Props {
  query: string;
  choice: FilterChoice;
  /** The name to start from: that of the saved search shown, if it is one. */
  suggested: string | null;
  /** The tag chosen in the filters, for a name when nothing is typed. */
  tagName: string | null;
  onDone: () => void;
}

export function SaveSearchForm({ query, choice, suggested, tagName, onDone }: Props) {
  const { t } = useI18n();
  const workspace = useWorkspace();
  const [name, setName] = useState(() => suggested ?? suggestedName(query, tagName));
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  const clean = cleanSearchName(name);
  const existing = clean ? namedSearch(workspace.savedSearches, clean) : null;
  const save = () => {
    if (!clean) return;
    workspace.changeSavedSearches((doc) => saveSearch(doc, clean, query, choice, Date.now()));
    showNotice(t("savedSearches.saved", { name: clean }));
    onDone();
  };
  return (
    <form
      className={classes.saveRow}
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <TextInput
        ref={input}
        size="xs"
        className={classes.saveName}
        aria-label={t("savedSearches.name")}
        placeholder={t("savedSearches.name")}
        value={name}
        maxLength={SEARCH_NAME_MAX}
        description={existing ? t("savedSearches.replaceHint", { name: existing.name }) : undefined}
        // Escape closes this row, not the search (Mantine's dialogs honour the attribute).
        data-mantine-stop-propagation
        onChange={(event) => setName(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          onDone();
        }}
      />
      <Button size="xs" type="submit" disabled={!clean}>
        {existing ? t("savedSearches.replace") : t("savedSearches.confirmSave")}
      </Button>
      <Button size="xs" variant="default" onClick={onDone}>
        {t("savedSearches.cancel")}
      </Button>
    </form>
  );
}
