// Drawing the outline of the lasso: over the canvas, so that Excalidraw does not take it for its own
// gesture. What it catches is decided when the pointer lifts.
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import classes from "./canvas.module.css";
import type { Point } from "./lasso";

interface Props {
  /** The outline in window coordinates. */
  onDone: (outline: Point[]) => void;
  onCancel: () => void;
}

export function LassoOverlay({ onDone, onCancel }: Props) {
  const { t } = useI18n();
  const [outline, setOutline] = useState<Point[]>([]);
  const area = useRef<SVGSVGElement>(null);
  const drawing = useRef(false);
  const cancel = useRef(onCancel);
  cancel.current = onCancel;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") cancel.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  const relative = (event: React.PointerEvent) => {
    const box = area.current?.getBoundingClientRect();
    return { x: event.clientX - (box?.left ?? 0), y: event.clientY - (box?.top ?? 0) };
  };
  return (
    <svg
      ref={area}
      className={classes.lasso}
      role="img"
      aria-label={t("canvas.lasso")}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        drawing.current = true;
        setOutline([relative(event)]);
      }}
      onPointerMove={(event) => {
        if (drawing.current) {
          const next = relative(event);
          setOutline((points) => [...points, next]);
        }
      }}
      onPointerUp={(event) => {
        drawing.current = false;
        const box = event.currentTarget.getBoundingClientRect();
        onDone(outline.map((point) => ({ x: point.x + box.left, y: point.y + box.top })));
        setOutline([]);
      }}
    >
      <polygon points={outline.map((point) => `${point.x},${point.y}`).join(" ")} />
    </svg>
  );
}
