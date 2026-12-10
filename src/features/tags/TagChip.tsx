// One tag as a small chip in its color, like an option of a select property (NAV-22, D-144). A click
// on the name opens the tag overview at this tag; the cross takes it off the page.
import { X } from "lucide-react";
import type { MouseEvent } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import type { TagDef } from "../workspace/tags";
import classes from "./tags.module.css";

interface TagChipProps {
  tag: Pick<TagDef, "name" | "color">;
  onOpen?: () => void;
  onRemove?: () => void;
  /** Shown after the name, e.g. the number of pages. */
  count?: number;
  /** For a chip that chooses: whether it is the chosen one. */
  pressed?: boolean;
}

export function TagChip({ tag, onOpen, onRemove, count, pressed }: TagChipProps) {
  const { t } = useI18n();
  const name = (
    <>
      <span className={classes.name}>{tag.name}</span>
      {count !== undefined && <span className={classes.count}>{count}</span>}
    </>
  );
  return (
    <span
      className={classes.chip}
      style={{ background: `var(--bw-option-${tag.color})` }}
      data-pressed={pressed || undefined}
    >
      {onOpen ? (
        <button
          type="button"
          className={classes.open}
          aria-pressed={pressed}
          aria-label={pressed === undefined ? t("tags.open", { name: tag.name }) : undefined}
          onClick={onOpen}
        >
          {name}
        </button>
      ) : (
        name
      )}
      {onRemove && (
        <button
          type="button"
          className={classes.remove}
          aria-label={t("tags.remove", { name: tag.name })}
          // Inside the field of the tag picker the input must keep the focus.
          onMouseDown={(event: MouseEvent) => event.preventDefault()}
          onClick={onRemove}
        >
          <X size={12} aria-hidden />
        </button>
      )}
    </span>
  );
}
