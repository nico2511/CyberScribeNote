import { contentSoftLimitFromNumCtx } from "$lib/ai/aiStatus";
import { noteBody } from "$lib/note/frontmatter";
import type { RagSourceRef } from "$lib/types";

export const VAULT_ASK_MAX_NOTES = 15;

export type VaultAskCandidate = {
  path: string;
  title: string;
  snippet: string;
};

export type VaultAskPack = {
  /** Texte injecté dans `<note>` pour Ollama. */
  contextText: string;
  sources: string[];
  sourceRefs: RagSourceRef[];
  truncated: boolean;
};

function uniqueCandidates(candidates: VaultAskCandidate[]): VaultAskCandidate[] {
  const seen = new Set<string>();
  const out: VaultAskCandidate[] = [];
  for (const c of candidates) {
    if (!c.path.trim() || seen.has(c.path)) continue;
    seen.add(c.path);
    out.push(c);
    if (out.length >= VAULT_ASK_MAX_NOTES) break;
  }
  return out;
}

function shrinkBodies(bodies: string[], maxChars: number): { text: string; truncated: boolean } {
  const joined = bodies.join("\n\n---\n\n");
  if (joined.length <= maxChars) {
    return { text: joined, truncated: false };
  }
  const sepLen = "\n\n---\n\n".length;
  const budget = Math.max(256, maxChars - sepLen * Math.max(0, bodies.length - 1));
  const per = Math.max(64, Math.floor(budget / bodies.length));
  let truncated = false;
  const parts = bodies.map((b) => {
    if (b.length <= per) return b;
    truncated = true;
    return `${b.slice(0, per).trimEnd()}…`;
  });
  return { text: parts.join("\n\n---\n\n"), truncated: true };
}

/**
 * Assemble le contexte multi-notes pour une question vault, borné au budget `num_ctx`.
 */
export function buildVaultAskPack(
  candidates: VaultAskCandidate[],
  contentsByPath: Map<string, string>,
  effectiveNumCtx?: number | null,
): VaultAskPack {
  const picked = uniqueCandidates(candidates);
  if (!picked.length) {
    return { contextText: "", sources: [], sourceRefs: [], truncated: false };
  }

  const sourceRefs: RagSourceRef[] = picked.map((c) => {
    const title = c.title?.trim() || c.path;
    const raw = contentsByPath.get(c.path) ?? c.snippet ?? "";
    const body = noteBody(raw).trim() || c.snippet.trim() || title;
    return {
      title,
      path: c.path,
      excerpt: body.slice(0, 160),
    };
  });
  const sources = [...new Set(sourceRefs.map((r) => r.title).filter(Boolean))];

  const blocks = picked.map((c, i) => {
    const title = sourceRefs[i]?.title ?? c.title;
    const raw = contentsByPath.get(c.path) ?? c.snippet ?? "";
    const body = (noteBody(raw).trim() || c.snippet.trim() || "(vide)").trim();
    return `[${i + 1}] ${title} (${c.path})\n${body}`;
  });

  const preamble =
    "Extraits de notes issues de la recherche Ctrl+T. Réponds en t'appuyant sur ces passages ; cite [[titres]] listés ci-dessous.\n\n";
  const limit = contentSoftLimitFromNumCtx(effectiveNumCtx);
  const bodyBudget = Math.max(512, limit - preamble.length);
  const packed = shrinkBodies(blocks, bodyBudget);

  return {
    contextText: preamble + packed.text,
    sources,
    sourceRefs,
    truncated: packed.truncated,
  };
}

export const VAULT_ASK_INSTRUCTION_LEAD =
  "Synthèse vault : réponds uniquement à partir des extraits fournis. Cite les titres pertinents en [[wikilien]].\n\nQuestion : ";