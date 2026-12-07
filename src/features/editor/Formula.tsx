// A formula as it shows on a page (ED-16, D-135), in a block or within text: drawn by KaTeX once it is
// loaded, its source until then. A formula KaTeX cannot read shows its source and why, so nothing a
// page holds ever disappears from view; an empty one shows a hint.
import { Popover, Text, Textarea } from "@mantine/core";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import classes from "./Formula.module.css";
import { drawFormula, loadedKatex, loadKatex } from "./mathRender";

/** The texts a formula shows; outside the app (the read view, D-88) there are none. */
export interface FormulaTexts {
  empty: string;
  error: (message: string) => string;
  source: string;
  hint: string;
}

function useKatex() {
  const [katex, setKatex] = useState(loadedKatex);
  useEffect(() => {
    if (katex) return;
    let current = true;
    loadKatex().then(
      (loaded) => {
        if (current) setKatex(() => loaded);
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [katex]);
  return katex;
}

export function Formula(props: { source: string; display: boolean; texts: FormulaTexts | null }) {
  const { source, display, texts } = props;
  const katex = useKatex();
  const drawn = useMemo(
    () => (katex && source.trim() ? drawFormula(katex, source, display) : null),
    [katex, source, display],
  );
  if (!source.trim()) {
    return <span className={classes.empty}>{texts?.empty ?? ""}</span>;
  }
  if (!drawn) return <code className={classes.source}>{source}</code>;
  if ("error" in drawn) {
    const message = texts ? texts.error(drawn.error) : drawn.error;
    return (
      <span className={classes.failed} data-display={display || undefined} title={message}>
        <code className={classes.source}>{source}</code>
        {display && <span className={classes.message}>{message}</span>}
      </span>
    );
  }
  return (
    <span
      className={classes.drawn}
      // KaTeX writes its own markup and escapes the source; with `trust` off it adds no links or HTML.
      // biome-ignore lint/security/noDangerouslySetInnerHtml: drawn by KaTeX from text, see above.
      dangerouslySetInnerHTML={{ __html: drawn.html }}
    />
  );
}

/**
 * The formula with a field for its source, which opens on a click and changes the formula as one
 * types. Escape or a click elsewhere closes it and hands the keyboard back to the page.
 */
export function FormulaEditor(props: {
  source: string;
  texts: FormulaTexts;
  opened: boolean;
  onOpen: () => void;
  onClose: () => void;
  onChange: (source: string) => void;
  children: ReactNode;
}) {
  const { source, texts, opened, onOpen, onClose, onChange, children } = props;
  return (
    <Popover
      opened={opened}
      onChange={(open) => (open ? onOpen() : onClose())}
      onClose={onClose}
      position="bottom-start"
      withinPortal
      trapFocus
      returnFocus={false}
      closeOnEscape
    >
      <Popover.Target>
        <button
          type="button"
          className={classes.target}
          // Keeps the caret where it is until the field takes the keyboard.
          onMouseDown={(event) => event.preventDefault()}
          onClick={opened ? onClose : onOpen}
          aria-label={texts.source}
          aria-expanded={opened}
        >
          {children}
        </button>
      </Popover.Target>
      <Popover.Dropdown className={classes.dropdown}>
        <Textarea
          label={texts.source}
          value={source}
          autosize
          minRows={2}
          maxRows={10}
          spellCheck={false}
          classNames={{ input: classes.input }}
          data-autofocus
          onChange={(event) => onChange(event.currentTarget.value)}
          onKeyDown={(event) => {
            // Cmd/Ctrl+Enter is done, as in other fields of the app; Enter alone makes a new line.
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              onClose();
            }
          }}
        />
        <Text size="xs" className={classes.hint}>
          {texts.hint}
        </Text>
      </Popover.Dropdown>
    </Popover>
  );
}
