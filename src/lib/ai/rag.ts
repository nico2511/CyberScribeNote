import { invoke } from "$lib/tauri/api";
import { notify } from "$lib/stores/notifications";
import type { RagHit } from "$lib/types";

export type { RagHit, RagStatus } from "$lib/types";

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

export async function fetchRagContext(
  query: string,
  excludePath?: string | null,
): Promise<string> {
  const q = query.trim();
  if (q.length < 12) return "";
  try {
    const hits = await invoke<RagHit[]>("rag_query", {
      query: q.slice(0, 2000),
      topK: 5,
      excludePath: excludePath ?? null,
    });
    if (!hits.length) return "";
    const lines = hits.map(
      (h, i) => `[${i + 1}] ${h.title} (${h.path})\n${h.text.trim()}`,
    );
    return (
      "=== CONTEXTE D'AUTRES NOTES ===\n" +
      "Extraits du vault (RAG). Pour « Notes liées », cite uniquement des [[titres]] listés ci-dessous. " +
      "Pour une simple réécriture, ignore ce bloc.\n\n" +
      lines.join("\n\n")
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : typeof err === "string" ? err : String(err);
    if (isBenignRagError(message)) return "";
    notify({
      kind: "warning",
      title: "Recherche RAG",
      message: summarizeRagError(message),
      key: "rag-query-error",
    });
    return "";
  }
}