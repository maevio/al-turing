// A stored state of a canvas, to look at only.
import { Excalidraw, restoreElements } from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useComputedColorScheme } from "@mantine/core";
import { useEffect, useMemo, useRef } from "react";
import * as Y from "yjs";
import { useI18n } from "../../i18n/I18nProvider";
import classes from "./canvas.module.css";
import { elementsOfState } from "./canvasDoc";
import { containerFragment } from "./containerContent";
import { isContainerLink } from "./containerLink";
import { UI_OPTIONS } from "./excalidrawOptions";
import { StaticContainer } from "./StaticContainer";
import { showFiles } from "./sceneActions";
import { useCanvasBackground } from "./useCanvasBackground";

export function CanvasPreview({ state }: { state: Uint8Array }) {
  const { language } = useI18n();
  const scheme = useComputedColorScheme("light");
  const version = useMemo(() => {
    const doc = new Y.Doc();
    Y.applyUpdate(doc, state);
    return doc;
  }, [state]);
  useEffect(() => () => version.destroy(), [version]);
  const api = useRef<ExcalidrawImperativeAPI | null>(null);
  const page = useRef<HTMLDivElement>(null);
  const { noticeView } = useCanvasBackground(version, page);
  const initial = useMemo(
    () => ({
      elements: restoreElements(
        elementsOfState(state) as unknown as Parameters<typeof restoreElements>[0],
        null,
      ),
      appState: { viewBackgroundColor: "transparent" },
      scrollToContent: true,
    }),
    [state],
  );
  return (
    <div ref={page} className={classes.input}>
      <Excalidraw
        viewModeEnabled
        zenModeEnabled
        UIOptions={UI_OPTIONS}
        initialData={initial}
        excalidrawAPI={(handle) => {
          api.current = handle;
        }}
        onChange={(elements, appState) => {
          if (api.current) showFiles(api.current, elements);
          noticeView(appState.scrollX, appState.scrollY, appState.zoom.value);
        }}
        onScrollChange={(scrollX, scrollY, zoom) => noticeView(scrollX, scrollY, zoom.value)}
        validateEmbeddable={isContainerLink}
        onLinkOpen={(_element, event) => event.preventDefault()}
        renderEmbeddable={(element) => (
          <StaticContainer fragment={containerFragment(version, element.id)} />
        )}
        langCode={language === "de" ? "de-DE" : "en"}
        theme={scheme}
      />
    </div>
  );
}
