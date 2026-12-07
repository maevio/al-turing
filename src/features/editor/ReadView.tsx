// The read view of a very large page (D-88): looks like the editor (same HTML structure and styles,
// from the editor library) but builds only the blocks on screen, so even 10,000 blocks are there at
// once. It never writes. A click into the text hands over to the editor at that place.
import { BlockNoteEditor, nodeToBlock } from "@blocknote/core";
import { applyBlockNoteCSSVariablesFromTheme } from "@blocknote/mantine";
import { Button, Group, Text, useComputedColorScheme } from "@mantine/core";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  type MouseEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import type * as Y from "yjs";
import { useI18n } from "../../i18n/I18nProvider";
import { AttachmentCard } from "./AttachmentBlock";
import { ContentButtonFace } from "./ContentButtonBlock";
import { DateChipView } from "./DateChip";
import { Formula } from "./Formula";
import formulaClasses from "./Formula.module.css";
import { findAction } from "./findKeys";
import { LazyImage } from "./ImageBlock";
import { isOpenableUrl } from "./links";
import { formulaTexts } from "./MathBlock";
import { OpenLinkDialog } from "./OpenLinkDialog";
import { REVEAL_ROOT_EVENT } from "./outline";
import { PageRefView } from "./PageRef";
import classes from "./ReadView.module.css";
import {
  offsetIn,
  type Placeholder,
  type PmJson,
  placeholderHosts,
  readModel,
  withPlaceholders,
} from "./readModel";
import { CONTENT_FRAGMENT, schema } from "./schema";
import { editorThemes } from "./theme";
import type { StartAt } from "./useViewState";

/** What the read view asks of the page: the editor, at a place or with the find bar open. */
export interface EditRequest {
  target?: StartAt;
  find?: boolean;
}

/** A guess for blocks not yet on screen; each is measured once it is. */
const ESTIMATED_ROW_PX = 30;
const OVERSCAN_ROWS = 8;
/** Changes from elsewhere (another window, an import) are taken over after this pause. */
const REFRESH_DELAY_MS = 150;

interface Rendered {
  html: string;
  placeholders: Placeholder[];
}

/** Turns blocks into the editor's HTML with an editor that is never shown; remembers each result. */
class RowRenderer {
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

/** The page's blocks, read again shortly after anything changed them. */
function useReadModel(doc: Y.Doc) {
  const fragment = doc.getXmlFragment(CONTENT_FRAGMENT);
  const [model, setModel] = useState(() => readModel(fragment));
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const changed = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setModel(readModel(fragment)), REFRESH_DELAY_MS);
    };
    fragment.observeDeep(changed);
    return () => {
      clearTimeout(timer);
      fragment.unobserveDeep(changed);
    };
  }, [fragment]);
  return model;
}

function caretAt(x: number, y: number): { node: Node; offset: number } | null {
  const position = document.caretPositionFromPoint?.(x, y);
  if (position) return { node: position.offsetNode, offset: position.offset };
  const range = document.caretRangeFromPoint?.(x, y);
  return range ? { node: range.startContainer, offset: range.startOffset } : null;
}

function Slot({ placeholder }: { placeholder: Placeholder }) {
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
        <LazyImage url={url} name={name} width={width} />
      </div>
      {caption && <p className="bn-file-caption">{caption}</p>}
    </div>
  );
}

interface RowProps {
  json: PmJson;
  number: number | null;
  index: number;
  offset: number;
  renderer: RowRenderer;
  /** Measures the row; must stay the same function, or every render would measure again. */
  measure: (node: HTMLDivElement | null) => void;
}

/** One top-level block (with its nested blocks), as plain HTML plus the app's components in it. */
function Row({ json, number, index, offset, renderer, measure }: RowProps) {
  const element = useRef<HTMLDivElement | null>(null);
  const setElement = useCallback(
    (node: HTMLDivElement | null) => {
      element.current = node;
      measure(node);
    },
    [measure],
  );
  const { html, placeholders } = renderer.render(json);
  // In the markup from the start: the row is measured the moment it is attached.
  const shown = useMemo(() => readOnlyMarkup(html, number), [html, number]);
  const [slots, setSlots] = useState<{ host: HTMLElement; placeholder: Placeholder }[]>([]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: new markup replaces the hosts of the old.
  useLayoutEffect(() => {
    const row = element.current;
    setSlots(row && placeholders.length ? placeholderHosts(row, placeholders) : []);
  }, [shown, placeholders]);
  return (
    <>
      <div
        ref={setElement}
        data-index={index}
        className={classes.row}
        style={{ transform: `translateY(${offset}px)` }}
        // Markup made by the editor library from the page's own blocks, the same it shows when editing.
        // biome-ignore lint/security/noDangerouslySetInnerHtml: see above; no text from outside the page.
        dangerouslySetInnerHTML={{ __html: shown }}
      />
      {slots.map(({ host, placeholder }, at) =>
        createPortal(<Slot placeholder={placeholder} />, host, String(at)),
      )}
    </>
  );
}

/**
 * The row's markup as the page shows it: a top-level numbered list item gets its number, and
 * checkboxes look as in the editor without taking clicks or the focus (the styles let clicks through
 * to the row, which starts editing).
 */
function readOnlyMarkup(html: string, number: number | null): string {
  const boxes = html.replace(/(<input type="checkbox"[^>]*?) disabled=""/g, '$1 tabindex="-1"');
  if (number === null) return boxes;
  return boxes.replace(
    /(data-content-type="numberedListItem"[^>]*?data-index=")\d+"/,
    `$1${number}"`,
  );
}

interface Props {
  doc: Y.Doc;
  active: boolean;
  /** Blocks of the page, nested ones included. */
  count: number;
  /** True between the request to edit and the editor taking over. */
  preparing: boolean;
  onEdit: (request: EditRequest) => void;
}

export function ReadView({ doc, active, count, preparing, onEdit }: Props) {
  const { t } = useI18n();
  const scheme = useComputedColorScheme("light");
  const { blocks, numbers } = useReadModel(doc);
  const renderer = useMemo(() => new RowRenderer(), []);
  const region = useRef<HTMLElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const rows = useRef<HTMLDivElement>(null);
  const [scroller, setScroller] = useState<HTMLElement | null>(null);
  const [margin, setMargin] = useState(0);
  const [linkToOpen, setLinkToOpen] = useState<string | null>(null);
  const onEditRef = useRef(onEdit);
  onEditRef.current = onEdit;

  useLayoutEffect(() => {
    if (container.current)
      applyBlockNoteCSSVariablesFromTheme(editorThemes[scheme], container.current);
  }, [scheme]);

  // The rows scroll with the page, below its title: where they start within the scroll area. Asked
  // again when the area changes size (lines above may wrap differently) and when the notice changes.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the notice's text changes its height.
  useLayoutEffect(() => {
    const area = rows.current?.closest<HTMLElement>("[data-scroll-container]") ?? null;
    setScroller(area);
    if (!area) return;
    const measure = () => {
      if (!rows.current) return;
      const top =
        rows.current.getBoundingClientRect().top -
        area.getBoundingClientRect().top +
        area.scrollTop;
      setMargin((current) => (Math.abs(top - current) > 1 ? top : current));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    return () => observer.disconnect();
  }, [preparing, count]);

  const virtualizer = useVirtualizer({
    count: blocks.length,
    getScrollElement: () => scroller,
    estimateSize: () => ESTIMATED_ROW_PX,
    overscan: OVERSCAN_ROWS,
    scrollMargin: margin,
    getItemKey: (index) => String(blocks[index]?.attrs?.id ?? index),
  });

  // The outline jumps to a heading whose block is not built yet (NAV-17): it is built and shown first.
  useEffect(() => {
    const element = region.current;
    if (!element) return;
    const reveal = (event: Event) => {
      const place = event instanceof CustomEvent ? event.detail : null;
      if (typeof place === "number" && place >= 0 && place < blocks.length)
        virtualizer.scrollToIndex(place, { align: "start" });
    };
    element.addEventListener(REVEAL_ROOT_EVENT, reveal);
    return () => element.removeEventListener(REVEAL_ROOT_EVENT, reveal);
  }, [virtualizer, blocks.length]);

  // Searching (Cmd/Ctrl+F, also Cmd/Ctrl+G and F3) covers the whole page and needs the editor (BH-BIG-04).
  useEffect(() => {
    if (!active) return;
    const listener = (event: KeyboardEvent) => {
      if (!findAction(event)) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      event.preventDefault();
      onEditRef.current({ find: true });
    };
    document.addEventListener("keydown", listener);
    return () => document.removeEventListener("keydown", listener);
  }, [active]);

  const startAtFirstVisible = (): StartAt | undefined => {
    const top = scroller?.getBoundingClientRect().top ?? 0;
    for (const outer of rows.current?.querySelectorAll<HTMLElement>(
      ":scope > div > .bn-block-group > .bn-block-outer[data-id]",
    ) ?? []) {
      const box = outer.getBoundingClientRect();
      if (box.bottom > top) return { blockId: outer.dataset.id ?? "", offset: 0, top: box.top };
    }
    return undefined;
  };

  const onClick = (event: MouseEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || preparing) return;
    const target = event.target as Element;
    const anchor = target.closest("a[href]");
    if (anchor) {
      // Like in the editor: a link leaves the app only after asking (never in the webview).
      event.preventDefault();
      const href = anchor.getAttribute("href");
      if (href && isOpenableUrl(href)) setLinkToOpen(href);
      return;
    }
    // Buttons of a file or page link do their own thing; selected text is meant to be copied.
    if (target.closest("button, input") || !window.getSelection()?.isCollapsed) return;
    const outer = target.closest<HTMLElement>(".bn-block-outer[data-id]");
    if (!outer) return;
    const inline = outer.querySelector(":scope > .bn-block > .bn-block-content .bn-inline-content");
    const caret = caretAt(event.clientX, event.clientY);
    const offset =
      inline && caret && inline.contains(caret.node)
        ? offsetIn(inline, caret.node, caret.offset)
        : 0;
    onEdit({
      target: { blockId: outer.dataset.id ?? "", offset, top: outer.getBoundingClientRect().top },
    });
  };

  return (
    <section ref={region} aria-label={t("editor.contentLabel")} data-read-view>
      <Group className={classes.notice} justify="space-between" wrap="nowrap" gap="md">
        <Text size="sm" role={preparing ? "status" : undefined}>
          {preparing ? t("readView.preparing") : t("readView.notice", { count })}
        </Text>
        {!preparing && (
          <Button
            className={classes.edit}
            size="compact-sm"
            variant="default"
            onClick={() => onEdit({ target: startAtFirstVisible() })}
          >
            {t("readView.edit")}
          </Button>
        )}
      </Group>
      <div
        ref={container}
        className={`bn-root bn-container ${scheme} bn-mantine`}
        data-color-scheme={scheme}
        data-mantine-color-scheme={scheme}
      >
        {/* biome-ignore lint/a11y/useKeyWithClickEvents: the keyboard way in is the "Edit" button above. */}
        {/* biome-ignore lint/a11y/noStaticElementInteractions: a click into the text starts editing there. */}
        <div
          ref={rows}
          className={`ProseMirror bn-editor bn-default-styles ${classes.rows}`}
          style={{ height: virtualizer.getTotalSize() }}
          onClick={onClick}
        >
          {virtualizer.getVirtualItems().map((item) => {
            const json = blocks[item.index];
            if (!json) return null;
            return (
              <Row
                key={item.key}
                measure={virtualizer.measureElement}
                index={item.index}
                offset={item.start - margin}
                json={json}
                number={numbers[item.index] ?? null}
                renderer={renderer}
              />
            );
          })}
        </div>
      </div>
      <OpenLinkDialog url={linkToOpen} onClose={() => setLinkToOpen(null)} />
    </section>
  );
}
