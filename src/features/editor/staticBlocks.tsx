// A page's blocks as the editor shows them, without an editor on screen: the editor library's HTML
// for each block, with the app's own components where only the app can draw something. The read
// view of very large pages (D-88) and the print sheet (IO-14) show pages this way.
import { BlockNoteEditor, nodeToBlock } from "@blocknote/core";
import type { ComponentType } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import { AttachmentCard } from "./AttachmentBlock";
import { ContentButtonFace } from "./ContentButtonBlock";
import { DateChipView } from "./DateChip";
import { Formula } from "./Formula";
import formulaClasses from "./Formula.module.css";
import { LazyImage } from "./ImageBlock";
import { formulaTexts } from "./MathBlock";
import { PageRefView } from "./PageRef";
import { type Placeholder, type PmJson, withPlaceholders } from "./readModel";
import { schema } from "./schema";

export interface Rendered {
  html: string;
  placeholders: Placeholder[];
}

/** Turns blocks into the editor's HTML with an editor that is never shown; remembers each result. */
export class RowRenderer {
  private readonly editor = BlockNoteEditor.create({ schema });
  private readonly cache = new WeakMap<PmJson, Rendered>();

  render(json: PmJson): Rendered {
    const cached = this.cache.get(json);
    if (cached) return cached;
    const node = this.editor.pmSchema.nodeFromJSON(json);
    const block = nodeToBlock<
      typeof schema.blockSchema,
      typeof schema.inlineContentSchema,
      typeof schema.styleSchema
    >(node, this.editor.prosemirrorState.doc);
    const { block: shown, placeholders } = withPlaceholders(block);
    const rendered = { html: this.editor.blocksToFullHTML([shown]), placeholders };
    this.cache.set(json, rendered);
    return rendered;
  }
}

/** How an image block's picture is drawn: loaded near the visible part, or at once for printing. */
export type ImageView = ComponentType<{ url: string; name: string; width?: number }>;

/** The app's component for one stand-in of the markup. */
export function Slot({
  placeholder,
  image: Image = LazyImage,
}: {
  placeholder: Placeholder;
  image?: ImageView;
}) {
  const { t } = useI18n();
  if (placeholder.kind === "pageRef") return <PageRefView pageId={placeholder.pageId} />;
  if (placeholder.kind === "inlineMath") {
    return <Formula source={placeholder.source} display={false} texts={formulaTexts(t)} />;
  }
  if (placeholder.kind === "date") return <DateChipView day={placeholder.day} />;
  const props = placeholder.props;
  if (placeholder.kind === "math") {
    return (
      <div className={formulaClasses.block}>
        <Formula source={String(props.source ?? "")} display texts={formulaTexts(t)} />
      </div>
    );
  }
  if (placeholder.kind === "contentButton") {
    return (
      <ContentButtonFace
        label={String(props.label ?? "")}
        templateId={String(props.templateId ?? "")}
      />
    );
  }
  const url = String(props.url ?? "");
  const name = String(props.name ?? "");
  if (placeholder.kind === "file") return <AttachmentCard url={url} name={name} />;
  const caption = String(props.caption ?? "");
  const width = typeof props.previewWidth === "number" ? props.previewWidth : undefined;
  return (
    <div className="bn-file-block-content-wrapper">
      <div className="bn-visual-media-wrapper">
        <Image url={url} name={name} width={width} />
      </div>
      {caption && <p className="bn-file-caption">{caption}</p>}
    </div>
  );
}

/**
 * The row's markup as the page shows it: a top-level numbered list item gets its number, and
 * checkboxes look as in the editor without taking clicks or the focus (the styles let clicks through
 * to the row, which starts editing).
 */
export function readOnlyMarkup(html: string, number: number | null): string {
  const boxes = html.replace(/(<input type="checkbox"[^>]*?) disabled=""/g, '$1 tabindex="-1"');
  if (number === null) return boxes;
  return boxes.replace(
    /(data-content-type="numberedListItem"[^>]*?data-index=")\d+"/,
    `$1${number}"`,
  );
}
