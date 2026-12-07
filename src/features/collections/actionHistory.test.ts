import { describe, expect, it } from "vitest";
import { ActionHistory } from "./actionHistory";

describe("the undo history of a collection (BH-UR)", () => {
  function counter() {
    const history = new ActionHistory();
    let value = 0;
    const add = (amount: number) =>
      history.perform(
        async () => {
          value += amount;
        },
        () => ({
          undo: () => {
            value -= amount;
          },
          redo: () => {
            value += amount;
          },
        }),
      );
    return { history, add, value: () => value };
  }

  it("undoes and redoes step by step", async () => {
    const { history, add, value } = counter();
    await add(1);
    await add(10);
    expect(await history.undo()).toBe(true);
    expect(value()).toBe(1);
    expect(await history.undo()).toBe(true);
    expect(value()).toBe(0);
    expect(await history.undo()).toBe(false);
    expect(await history.redo()).toBe(true);
    expect(await history.redo()).toBe(true);
    expect(await history.redo()).toBe(false);
    expect(value()).toBe(11);
  });

  it("a new change ends what could be redone (BH-UR-05)", async () => {
    const { history, add, value } = counter();
    await add(1);
    await history.undo();
    await add(5);
    expect(await history.redo()).toBe(false);
    expect(value()).toBe(5);
  });

  it("an undo waits for the change still running", async () => {
    const history = new ActionHistory();
    const events: string[] = [];
    let finish = () => {};
    const running = history.perform(
      () =>
        new Promise<void>((resolve) => {
          finish = () => {
            events.push("saved");
            resolve();
          };
        }),
      () => ({
        undo: () => events.push("undone"),
        redo: () => undefined,
      }),
    );
    const undo = history.undo();
    await Promise.resolve();
    finish();
    await running;
    expect(await undo).toBe(true);
    expect(events).toEqual(["saved", "undone"]);
  });

  it("a change that failed cannot be undone; a failed undo can be tried again", async () => {
    const history = new ActionHistory();
    await expect(
      history.perform(
        () => Promise.reject(new Error("disk full")),
        () => ({ undo: () => undefined, redo: () => undefined }),
      ),
    ).rejects.toThrow("disk full");
    expect(await history.undo()).toBe(false);

    let broken = true;
    let undone = 0;
    history.add({
      undo: () => {
        if (broken) throw new Error("disk full");
        undone++;
      },
      redo: () => undefined,
    });
    await expect(history.undo()).rejects.toThrow("disk full");
    broken = false;
    expect(await history.undo()).toBe(true);
    expect(undone).toBe(1);
  });

  it("the view showing the page follows, also if another view made the change", async () => {
    const history = new ActionHistory();
    const events: string[] = [];
    await history.perform(
      async () => undefined,
      () => ({
        undo: () => events.push("undone"),
        redo: () => undefined,
        reveal: () => events.push("shown"),
      }),
    );
    const leave = history.subscribe(async () => events.push("old view"));
    leave();
    history.subscribe(async () => events.push("new view"));
    await history.undo();
    expect(events).toEqual(["undone", "new view", "shown"]);
  });
});
