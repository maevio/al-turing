// The surface of a canvas page. With CanvasPreview the only files that touch Excalidraw's component
// (docs/DEVELOPMENT.md). What it offers beyond the canvas itself is switched off: saving to files and sharing
// would go past our storage or online.
import {
  CaptureUpdateAction,
  Excalidraw,
  reconcileElements,
  restoreElements,
} from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import type {
  AppState,
  ExcalidrawImperativeAPI,
  NormalizedZoomValue,
} from "@excalidraw/excalidraw/types";
import { ActionIcon, Button, Tooltip, useComputedColorScheme } from "@mantine/core";
import { Maximize, Type } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type * as Y from "yjs";
import { useI18n } from "../../i18n/I18nProvider";
import { uploadFile } from "../editor/attachments";
import { isOpenableUrl } from "../editor/links";
import { OpenLinkDialog } from "../editor/OpenLinkDialog";
import { BackgroundMenu } from "./BackgroundMenu";
import { CanvasBinding, type Scene } from "./CanvasBinding";
import classes from "./canvas.module.css";
import { isContainerLink } from "./containerLink";
import { UI_OPTIONS } from "./excalidrawOptions";
import { LassoOverlay } from "./LassoOverlay";
import { PenPalette } from "./PenPalette";
import { loadPens, type Pen, savePens } from "./pens";
import {
  adoptCopies,
  keepFromEraser,
  leaveContainer,
  removeIfEmpty,
  selectByOutline,
  setHeight,
  showFiles,
} from "./sceneActions";
import { TextContainer } from "./TextContainer";
import { useCanvasBackground } from "./useCanvasBackground";
import { useCanvasInput } from "./useCanvasInput";
import { keepingCenter } from "./zoom";

type SceneElements = ReturnType<ExcalidrawImperativeAPI["getSceneElementsIncludingDeleted"]>;
type SceneElement = SceneElements[number];

const gestureRunning = (state: AppState) =>
  state.cursorButton === "down" || state.newElement !== null || state.multiElement !== null;

const sceneOf = (api: ExcalidrawImperativeAPI): Scene<SceneElement> => ({
  elements: () => api.getSceneElementsIncludingDeleted(),
  replace: (elements) => {
    showFiles(api, elements);
    api.updateScene({
      // With nothing to compare against, this only puts them in order and repairs indices.
      elements: reconcileElements([], elements as never, api.getAppState()),
      captureUpdate: CaptureUpdateAction.NEVER,
    });
  },
});

interface Props {
  doc: Y.Doc;
  pageId: string;
  active: boolean;
  /** A protected page (ED-40): it can be looked at and moved around in, nothing on it changes. */
  locked: boolean;
}

export function CanvasSurface({ doc, pageId, active, locked }: Props) {
  const { t, language } = useI18n();
  const surface = useRef<HTMLDivElement>(null);
  const [placing, setPlacing] = useState(false);
  const inContainer = useRef<string | null>(null);
  const elementCount = useRef(-1);
  const selection = useRef<AppState["selectedElementIds"] | null>(null);
  const onlyContainers = useRef(false);
  const eraserSince = useRef<number | null>(null);
  const [tool, setTool] = useState<AppState["activeTool"]["type"]>("selection");
  const [lassoing, setLassoing] = useState(false);
  const [linkToOpen, setLinkToOpen] = useState<string | null>(null);
  const [pens, setPens] = useState(loadPens);
  const [penId, setPenId] = useState(() => pens[0]?.id ?? "");
  const scheme = useComputedColorScheme("light");
  const api = useRef<ExcalidrawImperativeAPI | null>(null);
  const attached = useRef(false);
  const binding = useRef<CanvasBinding<SceneElement> | null>(null);
  binding.current ??= new CanvasBinding<SceneElement>(doc);
  // Read once: it is only what Excalidraw starts with.
  const initial = useMemo(
    () => ({
      elements: restoreElements(
        binding.current?.initialElements() as unknown as SceneElements,
        null,
        { repairBindings: true },
      ),
      // The page and its pattern lie behind the scene (D-110).
      appState: { viewBackgroundColor: "transparent" },
      scrollToContent: true,
    }),
    [],
  );

  const { background, noticeView } = useCanvasBackground(doc, surface);

  // Closing the page in an empty container leaves it as if one had left it (BH-CV-03). Parents clean
  // up before their children: Excalidraw still answers here.
  useEffect(
    () => () => {
      if (inContainer.current && api.current) {
        removeIfEmpty(api.current, doc, inContainer.current);
        binding.current?.sceneChanged(api.current.getSceneElementsIncludingDeleted(), false);
      }
      binding.current?.stop();
    },
    [doc],
  );

  useCanvasInput({
    surface,
    api,
    doc,
    locked,
    placing,
    setPlacing,
    startPlacing: () => startPlacing(),
    onError: (error) =>
      api.current?.setToast({
        message: t("canvas.insertFailed", {
          message: String((error as { message?: unknown } | null)?.message ?? error),
        }),
      }),
  });

  // The protection coming on ends what was about to add something (ED-40).
  useEffect(() => {
    if (!locked) return;
    setPlacing(false);
    setLassoing(false);
  }, [locked]);

  // A hidden page has no size; back on screen Excalidraw measures where it is again.
  useEffect(() => {
    if (active) api.current?.refresh();
  }, [active]);

  const fitAll = () => {
    const elements = api.current?.getSceneElements() ?? [];
    if (elements.length > 0) {
      api.current?.scrollToContent(elements, { fitToContent: true, animate: false });
    }
  };

  const actualSize = () => {
    const state = api.current?.getAppState();
    if (!state) return;
    const { zoom, scrollX, scrollY } = keepingCenter(state, 1);
    api.current?.updateScene({
      appState: { zoom: { value: zoom as NormalizedZoomValue }, scrollX, scrollY },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
  };

  // Excalidraw's panel for lines and colors means nothing while drawing with a pen of the palette, or
  // to a text container.
  const noticeSelection = (elements: readonly SceneElement[], state: AppState) => {
    if (state.selectedElementIds !== selection.current) {
      selection.current = state.selectedElementIds;
      const selected = elements.filter((element) => state.selectedElementIds[element.id]);
      onlyContainers.current =
        selected.length > 0 && selected.every((element) => element.type === "embeddable");
    }
    const hide = onlyContainers.current || state.activeTool.type === "freedraw";
    surface.current?.setAttribute("data-style-panel", hide ? "hidden" : "shown");
  };

  const noticeEraser = (state: AppState) => {
    const erasing = state.activeTool.type === "eraser" && state.cursorButton === "down";
    if (erasing && eraserSince.current === null) {
      eraserSince.current = Date.now();
    } else if (!erasing && eraserSince.current !== null) {
      const since = eraserSince.current;
      eraserSince.current = null;
      if (api.current) keepFromEraser(api.current, since);
    }
  };

  const startPlacing = () => {
    setLassoing(false);
    setPlacing(true);
    api.current?.setActiveTool({ type: "selection" });
  };

  const choosePen = (pen: Pen) => {
    setPenId(pen.id);
    setLassoing(false);
    setPlacing(false);
    api.current?.setActiveTool({ type: "freedraw" });
    api.current?.updateScene({
      appState: { currentItemStrokeColor: pen.color, currentItemStrokeWidth: pen.width },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
  };

  const changePen = (pen: Pen) => {
    const next = pens.map((one) => (one.id === pen.id ? pen : one));
    setPens(next);
    savePens(next);
    choosePen(pen);
  };

  const noticeWorkingIn = (state: AppState) => {
    const now =
      state.activeEmbeddable?.state === "active" ? state.activeEmbeddable.element.id : null;
    const left = inContainer.current;
    inContainer.current = now;
    if (left && left !== now && api.current) removeIfEmpty(api.current, doc, left);
  };

  return (
    <div ref={surface} className={classes.input}>
      <Excalidraw
        UIOptions={UI_OPTIONS}
        initialData={initial}
        excalidrawAPI={(handle) => {
          api.current = handle;
        }}
        langCode={language === "de" ? "de-DE" : "en"}
        viewModeEnabled={locked}
        theme={scheme}
        generateIdForFile={(file) => uploadFile(file)}
        validateEmbeddable={isContainerLink}
        onLinkOpen={(element, event) => {
          // Excalidraw would open it in the webview itself; a link leaves the app only after asking.
          event.preventDefault();
          if (element.link && isOpenableUrl(element.link)) setLinkToOpen(element.link);
        }}
        renderEmbeddable={(element, state) => (
          <TextContainer
            doc={doc}
            pageId={pageId}
            elementId={element.id}
            width={element.width}
            height={element.height}
            pageActive={active}
            active={
              !locked &&
              state.activeEmbeddable?.state === "active" &&
              state.activeEmbeddable.element.id === element.id
            }
            onHeight={(height) => {
              if (api.current) setHeight(api.current, element.id, height);
            }}
            onLeave={() => {
              if (api.current) leaveContainer(api.current, surface.current);
            }}
          />
        )}
        onScrollChange={(scrollX, scrollY, zoom) => noticeView(scrollX, scrollY, zoom.value)}
        renderTopRightUI={() => (
          <div className={classes.zoomActions}>
            {background && !locked && <BackgroundMenu doc={doc} background={background} />}
            {!locked && (
              <Tooltip label={t("canvas.addContainer")}>
                <ActionIcon
                  variant={placing ? "filled" : "default"}
                  aria-label={t("canvas.addContainer")}
                  aria-pressed={placing}
                  onClick={() => (placing ? setPlacing(false) : startPlacing())}
                >
                  <Type size={16} />
                </ActionIcon>
              </Tooltip>
            )}
            <Tooltip label={t("canvas.fitAll")}>
              <ActionIcon variant="default" aria-label={t("canvas.fitAll")} onClick={fitAll}>
                <Maximize size={16} />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("canvas.actualSizeHint")}>
              <Button variant="default" size="compact-sm" onClick={actualSize}>
                {t("canvas.actualSize")}
              </Button>
            </Tooltip>
          </div>
        )}
        onChange={(elements, state) => {
          if (!binding.current || !api.current) return;
          // The first call comes when the scene has what it started with: nothing of that is new.
          if (!attached.current) {
            attached.current = true;
            binding.current.attach(sceneOf(api.current), elements);
            noticeView(state.scrollX, state.scrollY, state.zoom.value);
            showFiles(api.current, elements);
            elementCount.current = elements.length;
            return;
          }
          // Only a copy adds elements without us knowing: the common calls do not look at all of them.
          if (elements.length !== elementCount.current) {
            elementCount.current = elements.length;
            adoptCopies(doc, elements);
          }
          noticeWorkingIn(state);
          noticeSelection(elements, state);
          noticeEraser(state);
          setTool(state.activeTool.type);
          binding.current.sceneChanged(elements, gestureRunning(state));
        }}
      />
      {lassoing && !locked && (
        <LassoOverlay
          onDone={(outline) => {
            setLassoing(false);
            if (api.current) selectByOutline(api.current, outline);
          }}
          onCancel={() => setLassoing(false)}
        />
      )}
      {!locked && (
        <PenPalette
          pens={pens}
          penId={penId}
          penInUse={tool === "freedraw" && !lassoing}
          erasing={tool === "eraser" && !lassoing}
          lassoing={lassoing}
          onPen={choosePen}
          onPenChange={changePen}
          onEraser={() => {
            setLassoing(false);
            setPlacing(false);
            api.current?.setActiveTool({ type: "eraser" });
          }}
          onLasso={() => {
            setPlacing(false);
            setLassoing(!lassoing);
          }}
        />
      )}
      <OpenLinkDialog url={linkToOpen} onClose={() => setLinkToOpen(null)} />
    </div>
  );
}
