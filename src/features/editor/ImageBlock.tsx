// Image blocks (MED-01, BH-BIG-09, D-66): the library's image block format and frame, with an
// image that is only loaded while it is near the visible part of the page and let go again when
// it is far away – memory then does not grow with the number of images on a page. The browser's
// own lazy loading does not help here: it applies only to web addresses.
import { createImageBlockConfig, imageParse } from "@blocknote/core";
import {
  createReactBlockSpec,
  ImageToExternalHTML,
  type ReactCustomBlockRenderProps,
  ResizableFileBlockWrapper,
} from "@blocknote/react";
import { Image as ImageIcon } from "lucide-react";
import { type ComponentProps, type RefObject, useEffect, useRef, useState } from "react";
import { resolveFileUrl } from "./attachments";

type Props = ReactCustomBlockRenderProps<typeof createImageBlockConfig>;

/**
 * The address to show, or none while resolving and for web addresses, which are kept but never
 * loaded (BH-CP-18). The library's own hook treats an empty address as an error.
 */
function useShownUrl(url: string): string | undefined {
  const [shown, setShown] = useState<string | undefined>(undefined);
  useEffect(() => {
    let live = true;
    setShown(undefined);
    resolveFileUrl(url).then(
      (resolved) => live && setShown(resolved || undefined),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [url]);
  return shown;
}

/** How far beyond the visible part of the page images are loaded (and kept). */
const NEAR = "200% 0px";

function scrollArea(element: HTMLElement): HTMLElement | null {
  for (let node = element.parentElement; node; node = node.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(node).overflowY)) return node;
  }
  return null;
}

interface Reach {
  near: boolean;
  /** The size the image had when it was let go: it keeps its place on the page. */
  held: { width: number; height: number } | null;
}

/** Whether the image is within reach of the visible part of its scroll area. */
function useReach(ref: RefObject<HTMLImageElement | null>): Reach {
  const [reach, setReach] = useState<Reach>({ near: false, held: null });
  useEffect(() => {
    const image = ref.current;
    if (!image) return;
    // The page scrolls inside its own area; measured against the window, an image in it would
    // only count once actually visible.
    const observer = new IntersectionObserver(
      (entries) => {
        const near = entries.some((entry) => entry.isIntersecting);
        const loaded = image.complete && image.naturalWidth > 0;
        setReach((current) => ({
          near,
          held: near
            ? null
            : loaded
              ? { width: image.offsetWidth, height: image.offsetHeight }
              : current.held,
        }));
      },
      { root: scrollArea(image), rootMargin: NEAR },
    );
    observer.observe(image);
    return () => observer.disconnect();
  }, [ref]);
  return reach;
}

/** An image of the attachment store, loaded only near the visible part (also in the read view, D-88). */
export function LazyImage({ url, name, width }: { url: string; name: string; width?: number }) {
  const shown = useShownUrl(url);
  const ref = useRef<HTMLImageElement>(null);
  const { near, held } = useReach(ref);
  return (
    <img
      ref={ref}
      className="bn-visual-media"
      src={near ? shown : undefined}
      decoding="async"
      // Measured sizes, not design values: they only stand in for the image while it is away.
      style={held ? { width: held.width, height: held.height } : undefined}
      // alt describes the content; without a name the image counts as decorative (WCAG H86).
      alt={name}
      width={width}
      contentEditable={false}
      draggable={false}
    />
  );
}

// The library types its frame for file blocks only, but uses it for every block with a file (its
// own image block passes the props unchanged as well); image blocks have the same props and more.
type FrameProps = ComponentProps<typeof ResizableFileBlockWrapper>;

function ImageBlockView(props: Props) {
  return (
    <ResizableFileBlockWrapper
      {...(props as unknown as FrameProps)}
      buttonIcon={<ImageIcon size={24} />}
    >
      <LazyImage
        url={props.block.props.url}
        name={props.block.props.name || ""}
        width={props.block.props.previewWidth}
      />
    </ResizableFileBlockWrapper>
  );
}

export const imageBlock = createReactBlockSpec(createImageBlockConfig, (config) => ({
  meta: { fileBlockAccept: ["image/*"] },
  render: ImageBlockView,
  parse: imageParse(config),
  toExternalHTML: ImageToExternalHTML,
  runsBefore: ["file"],
}));
