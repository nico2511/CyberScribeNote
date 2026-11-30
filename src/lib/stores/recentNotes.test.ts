import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  RECENT_NOTES_MAX,
  loadRecentNotes,
  parseRecentNotesJson,
  recordRecentNote,
  recentEntriesToSearchResults,
} from "./recentNotes";

function mockStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: vi.fn((key: string) => map.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      map.set(key, value);
    }),
  };
}

describe("recentNotes", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-15T12:00:00Z"));
  });

  it("parseRecentNotesJson returns empty on invalid input", () => {
    expect(parseRecentNotesJson(null)).toEqual([]);
    expect(parseRecentNotesJson("not-json")).toEqual([]);
    expect(parseRecentNotesJson("{}")).toEqual([]);
  });

  it("recordRecentNote prepends and caps list", () => {
    const storage = mockStorage();
    recordRecentNote("a.md", "Alpha", storage);
    recordRecentNote("b.md", "Beta", storage);
    recordRecentNote("a.md", "Alpha bis", storage);
    const list = loadRecentNotes(storage);
    expect(list).toHaveLength(2);
    expect(list[0]?.path).toBe("a.md");
    expect(list[0]?.title).toBe("Alpha bis");
    expect(list[1]?.path).toBe("b.md");
  });

  it("sorts by openedAt descending when loading stale JSON", () => {
    const raw = JSON.stringify([
      { path: "old.md", title: "Old", openedAt: 1 },
      { path: "new.md", title: "New", openedAt: 99 },
    ]);
    const sorted = parseRecentNotesJson(raw);
    expect(sorted[0]?.path).toBe("new.md");
    expect(sorted[1]?.path).toBe("old.md");
  });

  it("respects RECENT_NOTES_MAX", () => {
    const storage = mockStorage();
    for (let i = 0; i < RECENT_NOTES_MAX + 3; i++) {
      recordRecentNote(`n${i}.md`, `N${i}`, storage);
    }
    expect(loadRecentNotes(storage).length).toBe(RECENT_NOTES_MAX);
  });

  it("recentEntriesToSearchResults maps snippets", () => {
    const hits = recentEntriesToSearchResults([{ path: "x.md", title: "X", openedAt: 1 }]);
    expect(hits[0]).toMatchObject({ path: "x.md", title: "X", snippet: "Note récente" });
  });
});