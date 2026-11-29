import { describe, expect, it } from "vitest";
import {
  AI_CONTENT_SOFT_LIMIT,
  packContentForAi,
  truncationWarningMessage,
} from "./promptBudget";

describe("packContentForAi", () => {
  it("passes through short content", () => {
    const out = packContentForAi("hello");
    expect(out.truncated).toBe(false);
    expect(out.text).toBe("hello");
  });

  it("truncates beyond soft limit", () => {
    const long = "x".repeat(AI_CONTENT_SOFT_LIMIT + 500);
    const out = packContentForAi(long);
    expect(out.truncated).toBe(true);
    expect(out.text.length).toBe(AI_CONTENT_SOFT_LIMIT);
    expect(truncationWarningMessage(out)).toMatch(/tronqué/i);
  });
});