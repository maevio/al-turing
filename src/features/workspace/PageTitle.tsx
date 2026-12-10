// The editable title above a page – blocks or collection alike. It writes to the page tree, so the
// sidebar and every link follow at once. A long title wraps onto further lines instead of being cut
// off, which is why it is a growing text area that refuses line breaks rather than a one-line field.
import { Textarea } from "@mantine/core";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import classes from "./PageTitle.module.css";
import type { PageRecord } from "./tree";
import { useWorkspace } from "./WorkspaceProvider";

export function PageTitle({
  page,
  onEnter,
  readOnly = false,
}: {
  page: PageRecord;
  onEnter?: () => void;
  /** A protected page (ED-40): the title can be read and copied, not changed. */
  readOnly?: boolean;
}) {
  const { t } = useI18n();
  const workspace = useWorkspace();
  const [draft, setDraft] = useState(page.title);
  const editing = useRef(false);

  // Follow renames from elsewhere (sidebar) unless the user is typing here.
  useEffect(() => {
    if (!editing.current) setDraft(page.title);
  }, [page.title]);

  return (
    <Textarea
      variant="unstyled"
      size="xl"
      flex={1}
      autosize
      minRows={1}
      classNames={{ input: classes.title }}
      aria-label={t("editor.titleLabel")}
      placeholder={t("editor.titlePlaceholder")}
      readOnly={readOnly}
      value={draft}
      onFocus={() => {
        editing.current = true;
      }}
      onBlur={() => {
        editing.current = false;
      }}
      onChange={(event) => {
        // A title is one line: line breaks pasted into it become spaces.
        const title = event.currentTarget.value.replace(/\r?\n/g, " ");
        setDraft(title);
        workspace.rename(page.id, title);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          onEnter?.();
        }
      }}
    />
  );
}
