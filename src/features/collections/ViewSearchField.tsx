// The search field of a view (DB-35). Cmd/Ctrl+F puts the cursor in it, as in a page (KB-04); Escape
// empties it first. What is typed narrows the view and is never saved with it (viewSearch.ts).
import { TextInput } from "@mantine/core";
import { Search } from "lucide-react";
import { type KeyboardEvent, useEffect, useRef } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import { findAction } from "../editor/findKeys";
import classes from "./collections.module.css";

interface Props {
  value: string;
  onChange: (value: string) => void;
  /** Hidden pages stay mounted (BH-UR-06); only the visible one takes Cmd/Ctrl+F. */
  active: boolean;
}

export function ViewSearchField({ value, onChange, active }: Props) {
  const { t } = useI18n();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!active) return;
    const listener = (event: globalThis.KeyboardEvent) => {
      if (findAction(event) !== "open" || event.defaultPrevented) return;
      // A dialog (the record beside the view, the global search) has the keyboard to itself.
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      event.preventDefault();
      input.current?.focus();
      input.current?.select();
    };
    document.addEventListener("keydown", listener);
    return () => document.removeEventListener("keydown", listener);
  }, [active]);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Escape" || value === "") return;
    event.preventDefault();
    event.stopPropagation();
    onChange("");
  };

  return (
    <TextInput
      ref={input}
      type="search"
      size="xs"
      className={classes.viewSearch}
      aria-label={t("collection.search")}
      placeholder={t("collection.searchPlaceholder")}
      leftSection={<Search size={14} aria-hidden />}
      value={value}
      onChange={(event) => onChange(event.currentTarget.value)}
      onKeyDown={onKeyDown}
    />
  );
}
