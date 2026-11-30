import { describe, expect, it } from "vitest";
import {
  clampSearchHighlight,
  defaultSearchHighlight,
  moveSearchHighlight,
} from "./searchListNav";

describe("searchListNav", () => {
  it("defaultSearchHighlight picks first row when list non-empty", () => {
    expect(defaultSearchHighlight(0)).toBe(-1);
    expect(defaultSearchHighlight(3)).toBe(0);
  });

  it("moveSearchHighlight wraps at ends", () => {
    expect(moveSearchHighlight(0, -1, 3)).toBe(2);
    expect(moveSearchHighlight(2, 1, 3)).toBe(0);
    expect(moveSearchHighlight(-1, 1, 3)).toBe(0);
  });

  it("clampSearchHighlight keeps index in range", () => {
    expect(clampSearchHighlight(-1, 5)).toBe(0);
    expect(clampSearchHighlight(9, 5)).toBe(4);
    expect(clampSearchHighlight(2, 5)).toBe(2);
    expect(clampSearchHighlight(0, 0)).toBe(-1);
  });
});