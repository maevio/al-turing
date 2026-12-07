// Read-only view of a page version (OFF-03): the page's own editor and blocks, bound to a copy of
// the version's state, so nothing here can reach the page. It wears the editor's look, so a version
// reads like the page (D-134).
import { CollaborationExtension } from "@blocknote/core/yjs";
import { BlockNoteView } from "@blocknote/mantine";
import { useCreateBlockNote } from "@blocknote/react";
import { useComputedColorScheme } from "@mantine/core";
import { useMemo } from "react";
import * as Y from "yjs";
import { useI18n } from "../../i18n/I18nProvider";
import { palette } from "../../ui/tokens";
import { resolveFileUrl } from "./attachments";
import classes from "./BlockEditor.module.css";
import { CONTENT_FRAGMENT, schema } from "./schema";
import { editorDictionary } from "./slashMenu";
import { editorThemes } from "./theme";

export function VersionPreview({ state }: { state: Uint8Array }) {
  const { t, language } = useI18n();
  const scheme = useComputedColorScheme("light");
  const doc = useMemo(() => {
    const copy = new Y.Doc();
    Y.applyUpdate(copy, state);
    return copy;
  }, [state]);
  const editor = useCreateBlockNote(
    {
      schema,
      dictionary: editorDictionary(language),
      resolveFileUrl,
      extensions: [
        CollaborationExtension({
          fragment: doc.getXmlFragment(CONTENT_FRAGMENT),
          user: { name: t("editor.localUser"), color: palette.light.accent },
        }),
      ],
    },
    [doc, language],
  );
  return (
    <BlockNoteView
      editor={editor}
      editable={false}
      className={classes.editor}
      theme={editorThemes[scheme]}
      sideMenu={false}
      slashMenu={false}
      formattingToolbar={false}
      filePanel={false}
      linkToolbar={false}
      tableHandles={false}
    />
  );
}
