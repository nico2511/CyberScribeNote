import { invoke } from "$lib/tauri/api";
import type { SearchResult } from "$lib/types";
import { loadRecentNotes, recentEntriesToSearchResults } from "./recentNotes";

export const searchSession = $state({
  open: false,
  query: "",
  results: [] as SearchResult[],
  loading: false,
});

let searchTimer: ReturnType<typeof setTimeout> | null = null;
let searchSeq = 0;

function refreshRecentResults(): void {
  searchSession.results = recentEntriesToSearchResults(loadRecentNotes());
  searchSession.loading = false;
}

export function openSearchPanel(): void {
  searchSession.open = true;
  searchSession.query = "";
  refreshRecentResults();
}

export function closeSearchPanel(): void {
  searchSession.open = false;
}

export async function runVaultSearch(q: string): Promise<void> {
  searchSession.query = q;
  if (searchTimer) clearTimeout(searchTimer);
  if (!q.trim()) {
    searchSeq += 1;
    refreshRecentResults();
    return;
  }
  const seq = ++searchSeq;
  searchSession.loading = true;
  const query = q.trim();
  searchTimer = setTimeout(async () => {
    try {
      const results = await invoke<SearchResult[]>("search_vault", { query });
      if (seq !== searchSeq) return;
      searchSession.results = results;
    } finally {
      if (seq === searchSeq) {
        searchSession.loading = false;
      }
    }
  }, 200);
}