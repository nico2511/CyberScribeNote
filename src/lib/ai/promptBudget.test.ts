import { describe, expect, it } from "vitest";
import { contentSoftLimitFromNumCtx } from "./aiStatus";
import { packContentForAi, truncationWarningMessage } from "./promptBudget";

describe("packContentForAi", () => {
  it("passes through short content", () => {
    const out = packContentForAi("hello");
    expect(out.truncated).toBe(false);
    expect(out.text).toBe("hello");
  });

  it("truncates beyond soft limit derived from num_ctx", () => {
    const limit = contentSoftLimitFromNumCtx(8192);
    const long = "x".repeat(limit + 500);
    const out = packContentForAi(long, 8192);
    expect(out.truncated).toBe(true);
    expect(out.text.length).toBe(limit);
    expect(truncationWarningMessage(out)).toMatch(/tronqué/i);
  });

  it("respecte un ctx large", () => {
    const limit32 = contentSoftLimitFromNumCtx(32768);
    const under = "y".repeat(limit32 - 1);
    expect(packContentForAi(under, 32768).truncated).toBe(false);
  });
});