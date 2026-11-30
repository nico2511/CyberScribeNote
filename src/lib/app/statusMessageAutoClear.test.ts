import { describe, expect, it, vi } from "vitest";
import {
  createAutoClearStatusSetter,
  statusMessageIsPersistent,
} from "./statusMessageAutoClear";

describe("statusMessageAutoClear", () => {
  it("flags Ollama offline as persistent", () => {
    expect(statusMessageIsPersistent("Ollama hors ligne — test")).toBe(true);
  });

  it("clears transient messages after delay", () => {
    vi.useFakeTimers();
    let value = "";
    const set = createAutoClearStatusSetter(
      () => value,
      (msg) => {
        value = msg;
      },
      6000,
    );
    set("Résumé prêt.");
    expect(value).toBe("Résumé prêt.");
    vi.advanceTimersByTime(5999);
    expect(value).toBe("Résumé prêt.");
    vi.advanceTimersByTime(1);
    expect(value).toBe("");
    vi.useRealTimers();
  });
});