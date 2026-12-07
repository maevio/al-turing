// A text container shown without an editor: its blocks as simple text, kept up to date.
import { FileText, Square, SquareCheck } from "lucide-react";
import { useEffect, useState } from "react";
import type * as Y from "yjs";
import classes from "./canvas.module.css";
import { previewLines } from "./containerContent";

export function StaticContainer({ fragment }: { fragment: Y.XmlFragment }) {
  const [lines, setLines] = useState(() => previewLines(fragment));
  useEffect(() => {
    const update = () => setLines(previewLines(fragment));
    update();
    fragment.observeDeep(update);
    return () => fragment.unobserveDeep(update);
  }, [fragment]);
  return (
    <div className={classes.staticContainer}>
      {lines.map((line, at) => (
        <p
          // biome-ignore lint/suspicious/noArrayIndexKey: the lines have nothing else to tell them apart
          key={at}
          className={classes.staticLine}
          data-kind={line.kind}
          data-level={line.level}
          style={{ marginInlineStart: `${line.depth * 1.5}em` }}
        >
          {line.kind === "checkListItem" &&
            (line.checked ? (
              <SquareCheck size={14} aria-hidden />
            ) : (
              <Square size={14} aria-hidden />
            ))}
          {line.file && <FileText size={14} aria-hidden />}
          {line.kind === "bulletListItem" && "• "}
          {line.file ?? line.text}
        </p>
      ))}
    </div>
  );
}
