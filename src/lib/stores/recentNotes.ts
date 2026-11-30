import type { SearchResult } from "$lib/types";

export const RECENT_NOTES_STORAGE_KEY = "csn-recent-notes";
export const RECENT_NOTES_MAX = 10;

export interface RecentNoteEntry {
  path: string;
  title: string;
  openedAt: number;
}

export function parseRecentNotesJson(raw: string | null | undefined): RecentNoteEntry[] {
  if (!raw?.trim()) return [];
  try {
    const data = JSON.parse(raw) as unknown;
    if (!Array.isArray(data)) return [];
    return data
      .filter(
        (item): item is RecentNoteEntry =>
          !!item &&
          typeof item === "object" &&
          typeof (item as RecentNoteEntry).path === "string" &&
          typeof (item as RecentNoteEntry).title === "string",
      )
      .sort((a, b) => (b.openedAt ?? 0) - (a.openedAt ?? 0))
      .slice(0, RECENT_NOTES_MAX);
  } catch {
    return [];
  }
}

export function loadRecentNotes(storage?: Pick<Storage, "getItem">): RecentNoteEntry[] {
  const store = storage ?? (typeof localStorage !== "undefined" ? localStorage : undefined);
  if (!store) return [];
  return parseRecentNotesJson(store.getItem(RECENT_NOTES_STORAGE_KEY));
}

export function recordRecentNote(
  path: string,
  title: string,
  storage?: Pick<Storage, "getItem" | "setItem">,
): RecentNoteEntry[] {
  const store = storage ?? (typeof localStorage !== "undefined" ? localStorage : undefined);
  if (!store || !path.trim()) return [];
  const now = Date.now();
  const trimmedTitle = title.trim() || path.split("/").pop()?.replace(/\.md$/i, "") || path;
  const existing = loadRecentNotes(store).filter((e) => e.path !== path);
  const next: RecentNoteEntry[] = [{ path, title: trimmedTitle, openedAt: now }, ...existing].slice(
    0,
    RECENT_NOTES_MAX,
  );
  store.setItem(RECENT_NOTES_STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function recentEntriesToSearchResults(entries: RecentNoteEntry[]): SearchResult[] {
  return entries.map((e) => ({
    path: e.path,
    title: e.title,
    snippet: "Note récente",
  }));
}