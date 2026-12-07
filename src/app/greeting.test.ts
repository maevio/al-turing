import { describe, expect, it } from "vitest";
import { greetingFor } from "./greeting";

describe("greeting (M18-3)", () => {
  it("greets by the time of day", () => {
    expect([4, 5, 10, 11, 17, 18, 22, 23, 0].map(greetingFor)).toEqual([
      "home.night",
      "home.morning",
      "home.morning",
      "home.day",
      "home.day",
      "home.evening",
      "home.evening",
      "home.night",
      "home.night",
    ]);
  });
});
