// The sheet a page is printed from (IO-14, D-144): its title and blocks as the editor shows them
// (the read view's renderer, D-88), dark on white and without controls. It reads the page once and
// lets the document go again; it says when everything in it, pictures and formulas too, is drawn.
import "@blocknote/mantine/blocknoteStyles.css";
import { applyBlockNoteCSSVariablesFromTheme } from "@blocknote/mantine";
import {
  type CSSVariablesResolver,
  defaultCssVariablesResolver,
  useMantineTheme,
} from "@mantine/core";
import { type CSSProperties, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { documents } from "../../../core/ydoc";
import { useI18n } from "../../../i18n/I18nProvider";
import { cssVariablesResolver } from "../../../ui/theme";
import { useWorkspace } from "../../workspace/WorkspaceProvider";
import { resolveFileUrl } from "../attachments";
import readClasses from "../ReadView.module.css";
import {
  type Placeholder,
  type PmJson,
  placeholderHosts,
  type ReadModel,
  readModel,
} from "../readModel";
import { CONTENT_FRAGMENT } from "../schema";
import { RowRenderer, readOnlyMarkup, Slot } from "../staticBlocks";
import { editorThemes } from "../theme";
import classes from "./PrintSheet.module.css";

/** How long printing waits for pictures before it goes ahead without the missing ones. */
const PICTURE_WAIT_MS = 10_000;
const PICTURE_POLL_MS = 50;

const messageOf = (error: unknown) => String((error as { message?: unknown })?.message ?? error);

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The light colors of the library and of the app as variables: the sheet sets them on itself. */
function lightVariables(theme: Parameters<CSSVariablesResolver>[0]): CSSProperties {
  return {
    ...defaultCssVariablesResolver(theme).light,
    ...cssVariablesResolver(theme).light,
  } as CSSProperties;
}

/**
 * An image block's picture, loaded at once: the sheet is never on screen, so the read view's way of
 * loading pictures near the visible part would never load it. Marked while it is still coming.
 */
function PrintImage({ url, name, width }: { url: string; name: string; width?: number }) {
  const [state, setState] = useState<{ src: string | undefined; done: boolean }>({
    src: undefined,
    done: false,
  });
  useEffect(() => {
    let live = true;
    resolveFileUrl(url).then(
      (resolved) => live && setState({ src: resolved || undefined, done: !resolved }),
      () => live && setState({ src: undefined, done: true }),
    );
    return () => {
      live = false;
    };
  }, [url]);
  const done = () => setState((current) => ({ ...current, done: true }));
  return (
    <img
      className="bn-visual-media"
      src={state.src}
      alt={name}
      width={width}
      data-print-pending={state.done ? undefined : ""}
      onLoad={done}
      onError={done}
    />
  );
}

/** One top-level block (with its nested blocks), as in the read view but all of them, in order. */
function PrintRow(props: { json: PmJson; number: number | null; renderer: RowRenderer }) {
  const { json, number, renderer } = props;
  const element = useRef<HTMLDivElement>(null);
  const { html, placeholders } = renderer.render(json);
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
        ref={element}
        // Markup made by the editor library from the page's own blocks, the same it shows when editing.
        // biome-ignore lint/security/noDangerouslySetInnerHtml: see above; no text from outside the page.
        dangerouslySetInnerHTML={{ __html: shown }}
      />
      {slots.map(({ host, placeholder }, at) =>
        createPortal(<Slot placeholder={placeholder} image={PrintImage} />, host, String(at)),
      )}
    </>
  );
}

/** Waits until the sheet's pictures have come (or failed), at most {@link PICTURE_WAIT_MS}. */
async function settled(sheet: HTMLElement, live: () => boolean): Promise<void> {
  // The rows put in their pictures and formulas in the commits after the first one.
  await nextFrame();
  await nextFrame();
  await document.fonts?.ready;
  const deadline = Date.now() + PICTURE_WAIT_MS;
  while (live() && sheet.querySelector("[data-print-pending]") && Date.now() < deadline) {
    await pause(PICTURE_POLL_MS);
  }
}

interface Props {
  pageId: string;
  /** Everything is drawn: the print dialog may open. */
  onReady: () => void;
  onFailed: (message: string) => void;
}

export function PrintSheet({ pageId, onReady, onFailed }: Props) {
  const { t } = useI18n();
  const theme = useMantineTheme();
  const { pages } = useWorkspace();
  const [model, setModel] = useState<ReadModel | null>(null);
  const renderer = useMemo(() => new RowRenderer(), []);
  const sheet = useRef<HTMLDivElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const callbacks = useRef({ onReady, onFailed });
  callbacks.current = { onReady, onFailed };

  useEffect(() => {
    let live = true;
    documents.acquire(pageId).then(
      (doc) => {
        try {
          if (live) setModel(readModel(doc.getXmlFragment(CONTENT_FRAGMENT)));
        } finally {
          void documents.release(pageId);
        }
      },
      (error: unknown) => {
        if (live) callbacks.current.onFailed(messageOf(error));
      },
    );
    return () => {
      live = false;
    };
  }, [pageId]);

  useLayoutEffect(() => {
    if (container.current)
      applyBlockNoteCSSVariablesFromTheme(editorThemes.light, container.current);
  }, []);

  useEffect(() => {
    const element = sheet.current;
    if (!model || !element) return;
    let live = true;
    settled(element, () => live).then(() => {
      if (live) callbacks.current.onReady();
    });
    return () => {
      live = false;
    };
  }, [model]);

  const title = pages.get(pageId)?.title || t("editor.titlePlaceholder");
  const style = useMemo(() => lightVariables(theme), [theme]);
  return (
    <div
      ref={sheet}
      className={classes.sheet}
      data-print-sheet
      data-mantine-color-scheme="light"
      style={style}
    >
      <h1 className={classes.title}>{title}</h1>
      <div
        ref={container}
        className="bn-root bn-container light bn-mantine"
        data-color-scheme="light"
        data-mantine-color-scheme="light"
      >
        <div
          className={`ProseMirror bn-editor bn-default-styles ${readClasses.rows} ${classes.blocks}`}
        >
          {model?.blocks.map((json, index) => (
            <PrintRow
              key={String(json.attrs?.id ?? index)}
              json={json}
              number={model.numbers[index] ?? null}
              renderer={renderer}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
