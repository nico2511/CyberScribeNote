import { invoke } from "$lib/tauri/api";
import { notify } from "$lib/stores/notifications";
import type { RagHit, RagSourceRef } from "$lib/types";

export type { RagHit, RagStatus } from "$lib/types";

export interface RagFetchResult {
  context: string;
  sources: string[];
  sourceRefs: RagSourceRef[];
}

const EMPTY_RAG: RagFetchResult = { context: "", sources: [], sourceRefs: [] };

/** Erreurs attendues : pas d'index, requête trop courte, aucun extrait utile. */
export function isBenignRagError(message: string): boolean {
  const m = message.toLowerCase();
  if (m.includes("index rag absent")) return true;
  if (m.includes("lancez « indexer le vault »")) return true;
  return false;
}

function summarizeRagError(message: string): string {
  const trimmed = message.trim();
  if (trimmed.length <= 160) return trimmed;
  return `${trimmed.slice(0, 157)}…`;
}

function formatRagContext(hits: RagHit[]): RagFetchResult {
  const lines = hits.map(
    (h, i) => `[${i + 1}] ${h.title} (${h.path})\n${h.text.trim()}`,
  );
  const sourceRefs: RagSourceRef[] = hits.map((h) => ({
    title: (h.title.trim() || h.path).trim(),
    path: h.path,
    excerpt: h.text.trim().slice(0, 160),
  }));
  const sources = [
    ...new Set(sourceRefs.map((r) => r.title).filter(Boolean)),
  ];
  return {
    context:
      "=== CONTEXTE D'AUTRES NOTES ===\n" +
      "Extraits du vault (RAG). Pour « Notes liées », cite uniquement des [[titres]] listés ci-dessous. " +
      "Pour une simple réécriture, ignore ce bloc.\n\n" +
      lines.join("\n\n"),
    sources,
    sourceRefs,
  };
}

export async function fetchRagContext(
  query: string,
  excludePath?: string | null,
): Promise<RagFetchResult> {
  const q = query.trim();
  if (q.length < 12) return EMPTY_RAG;
  try {
    const hits = await invoke<RagHit[]>("rag_query", {
      query: q.slice(0, 2000),
      topK: 5,
      excludePath: excludePath ?? null,
    });
    if (!hits.length) return EMPTY_RAG;
    return formatRagContext(hits);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : typeof err === "string" ? err : String(err);
    if (isBenignRagError(message)) return EMPTY_RAG;
    notify({
      kind: "warning",
      title: "Recherche RAG",
      message: summarizeRagError(message),
      key: "rag-query-error",
    });
    return EMPTY_RAG;
  }
}