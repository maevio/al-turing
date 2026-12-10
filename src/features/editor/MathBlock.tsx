// Formulas (ED-16, D-135): a formula block centered on a line of its own, and a formula within text.
// Both store only their LaTeX source (`source`); the core's Markdown export and import write them as
// `$$…$$` and `$…$` (crates/notiz-core export/markdown.rs, import/markdown.rs), and the search finds
// their source (crdt_text.rs). A click on a formula opens its source.
import { createReactBlockSpec, createReactInlineContentSpec } from "@blocknote/react";
import { useEffect, useState } from "react";
import { useOptionalI18n } from "../../i18n/I18nProvider";
import { watchFresh } from "./contentButton";
import { Formula, FormulaEditor, type FormulaTexts } from "./Formula";
import classes from "./Formula.module.css";
import { useEditable } from "./pageLock";

type Translate = NonNullable<ReturnType<typeof useOptionalI18n>>["t"];

export function formulaTexts(t: Translate): FormulaTexts {
  return {
    empty: t("formula.empty"),
    error: (message) => t("formula.error", { message }),
    source: t("formula.source"),
    hint: t("formula.hint"),
  };
}

const blockConfig = {
  type: "math",
  propSchema: { source: { default: "" } },
  content: "none",
} as const;

const inlineConfig = {
  type: "inlineMath",
  propSchema: { source: { default: "" } },
  content: "none",
} as const;

// A formula within text made just now from the insert menu opens its source once; it has no id of
// its own, so the next empty one that shows up takes the mark – right away, or never: one that
// appears later (pasted, brought back by undo) stays closed.
const FRESH_MS = 1000;
let freshInlineAt = Number.NEGATIVE_INFINITY;

export function markFreshInlineFormula(): void {
  freshInlineAt = Date.now();
}

export const mathBlock = createReactBlockSpec(blockConfig, {
  render: function MathBlockView({ block, editor }) {
    const i18n = useOptionalI18n();
    const [opened, setOpened] = useState(false);
    const editable = useEditable(editor) && i18n !== null;
    useEffect(
      () => (editable ? watchFresh(block.id, () => setOpened(true)) : undefined),
      [editable, block.id],
    );
    const source = block.props.source;
    const texts = i18n ? formulaTexts(i18n.t) : null;
    const formula = <Formula source={source} display texts={texts} />;
    if (!editable || !texts) return <div className={classes.block}>{formula}</div>;
    const close = () => {
      setOpened(false);
      editor.focus();
    };
    return (
      <div className={classes.block}>
        <FormulaEditor
          source={source}
          texts={texts}
          opened={opened}
          onOpen={() => setOpened(true)}
          onClose={close}
          onChange={(next) => {
            if (editor.getBlock(block.id))
              editor.updateBlock(block.id, { props: { source: next } });
          }}
        >
          {formula}
        </FormulaEditor>
      </div>
    );
  },
  // Other programs know no formula block; the source between $$ is how most of them write one.
  toExternalHTML: ({ block }) => <p>{`$$${block.props.source}$$`}</p>,
});

export const inlineMath = createReactInlineContentSpec(inlineConfig, {
  render: function InlineMathView({ inlineContent, updateInlineContent, editor }) {
    const i18n = useOptionalI18n();
    const source = inlineContent.props.source;
    const editable = useEditable(editor) && i18n !== null;
    const [opened, setOpened] = useState(() => {
      if (!editable || source !== "" || Date.now() - freshInlineAt > FRESH_MS) return false;
      freshInlineAt = Number.NEGATIVE_INFINITY;
      return true;
    });
    const texts = i18n ? formulaTexts(i18n.t) : null;
    const formula = <Formula source={source} display={false} texts={texts} />;
    if (!editable || !texts) return <span className={classes.inline}>{formula}</span>;
    const close = () => {
      setOpened(false);
      editor.focus();
    };
    return (
      <span className={classes.inline}>
        <FormulaEditor
          source={source}
          texts={texts}
          opened={opened}
          onOpen={() => setOpened(true)}
          onClose={close}
          onChange={(next) => updateInlineContent({ type: "inlineMath", props: { source: next } })}
        >
          {formula}
        </FormulaEditor>
      </span>
    );
  },
  toExternalHTML: ({ inlineContent }) => <span>{`$${inlineContent.props.source}$`}</span>,
});
