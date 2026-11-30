import { invoke } from "$lib/tauri/api";
import type { RagHit, SearchResult } from "$lib/types";
import { loadRecentNotes, recentEntriesToSearchResults } from "./recentNotes";

export type SearchMode = "text" | "semantic";

const SEARCH_MODE_KEY = "csn-search-mode";

export function loadSearchMode(): SearchMode {
  if (typeof localStorage === "undefined") return "text";
  return localStorage.getItem(SEARCH_MODE_KEY) === "semantic" ? "semantic" : "text";
}

export function saveSearchMode(mode: SearchMode) {
  localStorage.setItem(SEARCH_MODE_KEY, mode);
}

export function toggleSearchModeValue(mode: SearchMode): SearchMode {
  return mode === "text" ? "semantic" : "text";
}

export const searchSession = $state({
  open: false,
  query: "",
  results: [] as SearchResult[],
  loading: false,
  mode: loadSearchMode() as SearchMode,
  semanticReady: true,
  semanticHint: "",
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
  searchSession.mode = loadSearchMode();
  refreshRecentResults();
}

export function toggleSearchMode(): void {
  searchSession.mode = toggleSearchModeValue(searchSession.mode);
  saveSearchMode(searchSession.mode);
  void runVaultSearch(searchSession.query);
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
      if (searchSession.mode === "semantic") {
        try {
          const hits = await invoke<RagHit[]>("rag_query", {
            query: query.slice(0, 500),
            topK: 15,
            excludePath: null,
          });
          if (seq !== searchSeq) return;
          searchSession.semanticReady = true;
          searchSession.semanticHint = hits.length ? "" : "Aucun extrait proche — indexe le vault dans Réglages → RAG.";
          searchSession.results = hits.map((h) => ({
            path: h.path,
            title: h.title?.trim() || h.path,
            snippet: h.text.trim().slice(0, 140) || "Extrait sémantique",
          }));
        } catch (err) {
          if (seq !== searchSeq) return;
          const message = err instanceof Error ? err.message : String(err);
          searchSession.semanticReady = false;
          searchSession.semanticHint =
            message.toLowerCase().includes("index rag absent") || message.includes("indexer le vault")
              ? "Index RAG absent — lance « Indexer le vault » dans Réglages → RAG."
              : "Recherche sémantique indisponible.";
          searchSession.results = [];
        }
      } else {
        const results = await invoke<SearchResult[]>("search_vault", { query });
        if (seq !== searchSeq) return;
        searchSession.semanticReady = true;
        searchSession.semanticHint = "";
        searchSession.results = results;
      }
    } finally {
      if (seq === searchSeq) {
        searchSession.loading = false;
      }
    }
  }, 200);
}