import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { resetInvokeImpl } from "$lib/tauri/api";
import { runVaultSearch, searchSession, toggleSearchMode } from "./searchSession.svelte";
import { RECENT_NOTES_STORAGE_KEY } from "./recentNotes";

describe("runVaultSearch", () => {
  beforeEach(() => {
    resetInvokeImpl();
    searchSession.results = [];
    searchSession.loading = false;
    searchSession.query = "";
    searchSession.mode = "text";
    searchSession.semanticReady = true;
    searchSession.semanticHint = "";
    vi.useFakeTimers();
    vi.stubGlobal(
      "localStorage",
      {
        getItem: vi.fn((key: string) => {
          if (key === RECENT_NOTES_STORAGE_KEY) {
            return JSON.stringify([{ path: "recent.md", title: "Recent", openedAt: 1 }]);
          }
          return null;
        }),
        setItem: vi.fn(),
      },
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    resetInvokeImpl();
  });

  it("bascule le mode Texte / Sémantique", () => {
    searchSession.mode = "text";
    toggleSearchMode();
    expect(searchSession.mode).toBe("semantic");
    toggleSearchMode();
    expect(searchSession.mode).toBe("text");
  });

  it("shows recent notes when query is empty", async () => {
    searchSession.loading = true;
    searchSession.results = [{ path: "a.md", title: "A", snippet: "x" }];
    await runVaultSearch("  ");
    expect(searchSession.results).toEqual([
      { path: "recent.md", title: "Recent", snippet: "Note récente" },
    ]);
    expect(searchSession.loading).toBe(false);
  });
});
