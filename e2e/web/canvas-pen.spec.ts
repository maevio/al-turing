import { expect, type Page, test } from "@playwright/test";

// The pen on a canvas (M8-6: INK-01, INK-03, INK-05, INK-07; D-82).

interface Placed {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  strokeColor: string;
  strokeWidth: number;
  points?: number[][];
  pressures?: number[];
  simulatePressure?: boolean;
}

const surface = (page: Page) => page.getByRole("region", { name: "Leinwand" });
const tree = (page: Page) => page.getByRole("tree", { name: "Seitenbaum" });
const tools = (page: Page) => page.getByRole("group", { name: "Stifte und Werkzeuge" });
const saved = (page: Page) =>
  expect(page.getByRole("contentinfo").getByRole("status")).toHaveText(
    "Alle Änderungen gespeichert",
  );
const stored = async (page: Page) =>
  (await page.evaluate(
    () => window.notizFake?.canvasElements("Skizze") ?? [],
  )) as unknown as Placed[];

async function middle(page: Page) {
  const box = await surface(page).boundingBox();
  if (!box) throw new Error("no canvas on screen");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function drag(page: Page, from: [number, number], to: [number, number], steps = 10) {
  await page.mouse.move(...from);
  await page.mouse.down();
  for (let step = 1; step <= steps; step++) {
    const part = step / steps;
    await page.mouse.move(from[0] + (to[0] - from[0]) * part, from[1] + (to[1] - from[1]) * part);
    await page.waitForTimeout(20);
  }
  await page.mouse.up();
}

/** Goes around the given box with the pointer. */
async function around(
  page: Page,
  box: { left: number; top: number; right: number; bottom: number },
) {
  await page.mouse.move(box.left, box.top);
  await page.mouse.down();
  for (const [x, y] of [
    [box.right, box.top],
    [box.right, box.bottom],
    [box.left, box.bottom],
    [box.left, box.top],
  ] as const) {
    await page.mouse.move(x, y, { steps: 4 });
    await page.waitForTimeout(20);
  }
  await page.mouse.up();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("ui.language", "de"));
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Leinwand" })
    .click();
  const field = tree(page).getByRole("textbox");
  await field.fill("Skizze");
  await field.press("Enter");
  await expect(tools(page)).toBeVisible();
});

test("INK-03 pens differ in color and width, and one switches between them with one click", async ({
  page,
}) => {
  const { x, y } = await middle(page);
  await tools(page).getByRole("button", { name: "Stift 2" }).click();
  await expect(tools(page).getByRole("button", { name: "Stift 2" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await drag(page, [x - 100, y - 60], [x + 100, y - 60]);
  await tools(page).getByRole("button", { name: "Stift 5" }).click();
  await expect(tools(page).getByRole("button", { name: "Stift 2" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await drag(page, [x - 100, y + 60], [x + 100, y + 60]);
  await saved(page);
  const [first, second] = await stored(page);
  expect(first?.type).toBe("freedraw");
  expect(first?.strokeColor).not.toBe(second?.strokeColor);
  expect(second?.strokeWidth).toBeGreaterThan(first?.strokeWidth ?? 0);
});

test("INK-03 a pen can be set up, and stays so after a restart", async ({ page }) => {
  const { x, y } = await middle(page);
  await tools(page).getByRole("button", { name: "Stift 1" }).click();
  await tools(page).getByRole("button", { name: "Stift einstellen" }).click();
  await page.getByRole("button", { name: "#6b4fa0" }).click();
  const slider = page.getByRole("slider", { name: "Breite" });
  await slider.focus();
  await page.keyboard.press("End");
  await page.keyboard.press("Escape");
  await drag(page, [x - 100, y], [x + 100, y]);
  await saved(page);
  const [stroke] = await stored(page);
  expect(stroke?.strokeColor).toBe("#6b4fa0");
  expect(stroke?.strokeWidth).toBe(8);

  await page.reload();
  await expect(tools(page)).toHaveCount(0);
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Leinwand" })
    .click();
  await tree(page).getByRole("textbox").press("Enter");
  await expect(tools(page)).toBeVisible();
  await expect(
    tools(page).getByRole("button", { name: "Stift 1" }).locator('span[style*="background"]'),
  ).toHaveCSS("background-color", "rgb(107, 79, 160)");
});

test("INK-01 BH-INK-02 a pen's pressure is stored with its points; a stroke is its own object", async ({
  page,
}) => {
  const { x, y } = await middle(page);
  await tools(page).getByRole("button", { name: "Stift 1" }).click();
  await page.evaluate(
    async ({ x, y }) => {
      const canvas = document.querySelector<HTMLCanvasElement>("canvas.interactive");
      if (!canvas) throw new Error("no canvas");
      // No hardware pen here: its events by hand, with nothing real to capture.
      canvas.setPointerCapture = () => undefined;
      const at = (step: number) => ({
        clientX: x + step * 8,
        clientY: y,
        pointerId: 7,
        pointerType: "pen",
        pressure: 0.1 + step * 0.07,
        button: 0,
        buttons: 1,
        bubbles: true,
      });
      canvas.dispatchEvent(new PointerEvent("pointerdown", at(0)));
      for (let step = 1; step <= 10; step++) {
        canvas.dispatchEvent(new PointerEvent("pointermove", at(step)));
        await new Promise((resolve) => setTimeout(resolve, 30));
      }
      canvas.dispatchEvent(new PointerEvent("pointerup", { ...at(10), buttons: 0 }));
    },
    { x, y },
  );
  await saved(page);
  const [stroke] = await stored(page);
  expect(stroke?.simulatePressure).toBe(false);
  expect(stroke?.pressures?.length).toBeGreaterThan(3);
  const pressures = stroke?.pressures ?? [];
  expect(Math.max(...pressures)).toBeGreaterThan(Math.min(...pressures) + 0.2);

  // Drawn with the mouse: an even line, and its own object next to the first.
  await drag(page, [x - 100, y + 80], [x + 100, y + 80]);
  await saved(page);
  expect(await stored(page)).toHaveLength(2);
});

test("INK-05 BH-UR-10 the eraser takes whole strokes, as one step, and leaves containers alone", async ({
  page,
}) => {
  const { x, y } = await middle(page);
  // A container first, while the selection tool is active.
  await page.mouse.click(x - 150, y - 120);
  await page.keyboard.type("Bleibt");
  await page.keyboard.press("Escape");
  await saved(page);

  await tools(page).getByRole("button", { name: "Stift 1" }).click();
  await drag(page, [x - 150, y], [x + 150, y]);
  await drag(page, [x - 150, y + 60], [x + 150, y + 60]);
  await drag(page, [x - 150, y + 120], [x + 150, y + 120]);
  await saved(page);
  expect(await stored(page)).toHaveLength(4);

  await tools(page).getByRole("button", { name: "Radierer: entfernt ganze Striche" }).click();
  // One gesture over two strokes and over the edge of the container.
  await drag(page, [x, y - 150], [x, y + 80], 20);
  await expect.poll(async () => (await stored(page)).length).toBe(2);
  await saved(page);
  const left = await stored(page);
  expect(left.map((one) => one.type).sort()).toEqual(["embeddable", "freedraw"]);
  expect(left.find((one) => one.type === "freedraw")?.points?.length).toBeGreaterThan(3);

  // One gesture, one step.
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(async () => (await stored(page)).length).toBe(4);
});

test("INK-07 BH-SEL-09 the lasso takes what it goes around; moving and deleting act on all of it", async ({
  page,
}) => {
  const { x, y } = await middle(page);
  await tools(page).getByRole("button", { name: "Stift 1" }).click();
  await drag(page, [x - 150, y - 60], [x - 50, y - 60]);
  await drag(page, [x - 150, y], [x - 50, y]);
  await drag(page, [x + 100, y], [x + 200, y]);
  await saved(page);
  const before = await stored(page);
  expect(before).toHaveLength(3);

  await tools(page).getByRole("button", { name: /Lasso/ }).click();
  await around(page, { left: x - 180, top: y - 90, right: x - 20, bottom: y + 30 });
  await expect(tools(page).getByRole("button", { name: /Lasso/ })).toHaveAttribute(
    "aria-pressed",
    "false",
  );

  // Dragged from inside the selection: the two strokes go, keeping their relative place.
  await drag(page, [x - 100, y - 30], [x - 100, y + 70]);
  await saved(page);
  await expect
    .poll(async () => {
      const moved = await stored(page);
      return before.filter((one) => moved.find((two) => two.id === one.id)?.y !== one.y).length;
    })
    .toBe(2);
  const moved = await stored(page);
  const distance = (list: Placed[]) => {
    const [a, b] = [list[0], list[1]];
    return Math.abs((a?.y ?? 0) - (b?.y ?? 0));
  };
  expect(distance(moved)).toBeCloseTo(distance(before), 0);
  expect(moved[2]?.y).toBe(before[2]?.y);

  // One step, and deleting takes both.
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(async () => (await stored(page))[0]?.y).toBe(before[0]?.y);
  await page.keyboard.press("Delete");
  await expect.poll(async () => (await stored(page)).map((one) => one.id)).toEqual([before[2]?.id]);
});
