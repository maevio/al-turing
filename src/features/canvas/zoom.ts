// Zoom without Excalidraw's own action, which only its menu can call.

export interface View {
  width: number;
  height: number;
  scrollX: number;
  scrollY: number;
  zoom: { value: number };
}

/** The view at another zoom with the point in the middle staying where it is. */
export function keepingCenter(view: View, zoom: number) {
  const moved = (size: number, scroll: number) =>
    size / 2 / zoom - (size / 2 / view.zoom.value - scroll);
  return {
    zoom,
    scrollX: moved(view.width, view.scrollX),
    scrollY: moved(view.height, view.scrollY),
  };
}
