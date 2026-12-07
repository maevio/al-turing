// The lasso (INK-07, BH-SEL-09): what lies inside a drawn outline. Strokes count when most of their
// points are inside, everything else when it is inside completely.

export interface Point {
  x: number;
  y: number;
}

/** What is asked of an element; Excalidraw's elements have all of this. */
export interface Selectable {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  isDeleted: boolean;
  locked: boolean;
  containerId?: string | null;
  points?: readonly (readonly number[])[];
}

/** The share of a stroke's points that has to be inside. */
const MOST_OF_A_STROKE = 0.6;

/** Whether a point lies inside an outline, closed from its last point to its first. */
export function isInside(point: Point, outline: readonly Point[]): boolean {
  let inside = false;
  for (let at = 0, before = outline.length - 1; at < outline.length; before = at++) {
    const [a, b] = [outline[at], outline[before]];
    if (!a || !b) continue;
    const crosses =
      a.y > point.y !== b.y > point.y &&
      point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x;
    if (crosses) inside = !inside;
  }
  return inside;
}

function turned(point: Point, around: Point, angle: number): Point {
  if (angle === 0) return point;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const [dx, dy] = [point.x - around.x, point.y - around.y];
  return { x: around.x + dx * cos - dy * sin, y: around.y + dx * sin + dy * cos };
}

function isSelected(element: Selectable, outline: readonly Point[]): boolean {
  const center = { x: element.x + element.width / 2, y: element.y + element.height / 2 };
  if (element.type === "freedraw" && element.points?.length) {
    const inside = element.points.filter((point) =>
      isInside(
        turned(
          { x: element.x + (point[0] ?? 0), y: element.y + (point[1] ?? 0) },
          center,
          element.angle,
        ),
        outline,
      ),
    ).length;
    return inside / element.points.length >= MOST_OF_A_STROKE;
  }
  return [
    { x: element.x, y: element.y },
    { x: element.x + element.width, y: element.y },
    { x: element.x + element.width, y: element.y + element.height },
    { x: element.x, y: element.y + element.height },
  ].every((corner) => isInside(turned(corner, center, element.angle), outline));
}

/** The ids of what a lasso caught. Locked elements stay out (BH-CV-15); text on a shape goes with it. */
export function lassoSelection(
  elements: readonly Selectable[],
  outline: readonly Point[],
): string[] {
  if (outline.length < 3) return [];
  return elements
    .filter((element) => !element.isDeleted && !element.locked && !element.containerId)
    .filter((element) => isSelected(element, outline))
    .map((element) => element.id);
}
