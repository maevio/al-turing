// Storage format of a page document, shared with the Rust core (crdt_text.rs reads the same name).

/** Name of the XML fragment that holds the page content. */
export const CONTENT_FRAGMENT = "document-store";

/**
 * The kinds of notice box (ED-09) as a page stores them in the box's `kind`; a box without one is a
 * note. They are the kinds Markdown alerts know, and the core's Markdown export and import
 * (export/markdown.rs, import/markdown.rs) map the same names.
 */
export const CALLOUT_KINDS = ["note", "tip", "important", "warning", "caution"] as const;
export type CalloutKind = (typeof CALLOUT_KINDS)[number];

export const isCalloutKind = (value: unknown): value is CalloutKind =>
  CALLOUT_KINDS.some((kind) => kind === value);
