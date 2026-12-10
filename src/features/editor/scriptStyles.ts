// Superscript and subscript (ED-19, D-144): text styles for formulas, footnote marks and units.
// They read the HTML elements of the same meaning and the vertical alignment word processors and
// web pages write as CSS, so pasted and imported text keeps them.
import { createStyleSpec } from "@blocknote/core";

function script(tag: "sup" | "sub", alignment: "super" | "sub") {
  return {
    render: () => {
      const dom = document.createElement(tag);
      return { dom, contentDOM: dom };
    },
    parse: (element: HTMLElement) =>
      element.localName === tag || element.style?.verticalAlign === alignment
        ? (true as const)
        : undefined,
  };
}

export const superscript = createStyleSpec(
  { type: "superscript", propSchema: "boolean" },
  script("sup", "super"),
);

export const subscript = createStyleSpec(
  { type: "subscript", propSchema: "boolean" },
  script("sub", "sub"),
);
