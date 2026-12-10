// Block types of the editor (ED-02…ED-13, MED-01, MED-02). Images and files are stored in our
// attachment store (attachments.ts). Video and audio blocks stay out until they get the same
// treatment (M6).
import {
  BlockNoteSchema,
  createHeadingBlockSpec,
  defaultBlockSpecs,
  defaultInlineContentSpecs,
  defaultStyleSpecs,
} from "@blocknote/core";
import { attachmentBlock } from "./AttachmentBlock";
import { calloutBlock } from "./CalloutBlock";
import { codeBlock } from "./CodeBlock";
import { contentButtonBlock } from "./ContentButtonBlock";
import { dateChip } from "./DateChip";
import { imageBlock } from "./ImageBlock";
import { inlineMath, mathBlock } from "./MathBlock";
import { pageRef } from "./PageRef";
import { subscript, superscript } from "./scriptStyles";

export { CONTENT_FRAGMENT } from "../../core/ydoc/pageFormat";

export const schema = BlockNoteSchema.create({
  blockSpecs: {
    paragraph: defaultBlockSpecs.paragraph,
    // Three outline levels (ED-03); they feed the outline navigation later.
    heading: createHeadingBlockSpec({ levels: [1, 2, 3] }),
    bulletListItem: defaultBlockSpecs.bulletListItem,
    numberedListItem: defaultBlockSpecs.numberedListItem,
    checkListItem: defaultBlockSpecs.checkListItem,
    toggleListItem: defaultBlockSpecs.toggleListItem,
    quote: defaultBlockSpecs.quote,
    // A set-off box with a symbol and sub-blocks (ED-09, D-134).
    callout: calloutBlock(),
    // Colored by its language, which a picker changes (ED-12, D-134).
    codeBlock,
    table: defaultBlockSpecs.table,
    divider: defaultBlockSpecs.divider,
    // Before the image block: for a dropped file the last block type that accepts it wins, so
    // images become image blocks and everything else a file block.
    file: attachmentBlock(),
    // Loads lazily, as a preview for large photos (D-66).
    image: imageBlock(),
    // Puts the content of a block template below itself when clicked (TPL-06, D-111).
    contentButton: contentButtonBlock(),
    // A formula from its LaTeX source, drawn once KaTeX is loaded (ED-16, D-135).
    math: mathBlock(),
  },
  // `inlineMath`: a formula within text (ED-16); `date`: a day within text (ED-25).
  inlineContentSpecs: { ...defaultInlineContentSpecs, pageRef, inlineMath, date: dateChip },
  // Raised and lowered text for formulas, footnote marks and units (ED-19).
  styleSpecs: { ...defaultStyleSpecs, superscript, subscript },
});
