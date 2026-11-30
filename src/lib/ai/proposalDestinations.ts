import { noteStem } from "$lib/vault/wikilinks";
import { vaultItemName } from "$lib/vault/tree";
import type { AiSuggestion, VaultEntry } from "$lib/types";
import { flattenNotes } from "$lib/vault/wikilinks";

export type ApplyDestination = "replace" | "caret" | "append" | "linked-note";

export function defaultApplyDestination(suggestion: AiSuggestion): ApplyDestination {
  if (suggestion.applyMode === "append" || suggestion.action === "summarize") {
    return "append";
  }
  return "replace";
}

function baseLinkedNoteStem(sourcePath: string, suggestion: AiSuggestion): string {
  const sourceTitle = vaultItemName(sourcePath);
  const shortLabel = suggestion.label.length > 48
    ? suggestion.label.slice(0, 45).trimEnd() + "…"
    : suggestion.label.trim();
  const raw = `${sourceTitle} — ${shortLabel}`;
  return raw.replace(/[<>:"/\\|?*]+/g, " ").replace(/\s+/g, " ").trim();
}

function existingStems(entries: VaultEntry[], parentPath: string): Set<string> {
  const stems = new Set<string>();
  const prefix = parentPath ? `${parentPath}/` : "";
  for (const note of flattenNotes(entries)) {
    if (parentPath && !note.path.startsWith(prefix)) continue;
    if (!parentPath && note.path.includes("/")) continue;
    stems.add(noteStem(note.path).toLowerCase());
  }
  return stems;
}

/** Nom de fichier (sans extension) pour une note liée, sans écraser l'existant. */
export function resolveLinkedNoteStem(
  sourcePath: string,
  suggestion: AiSuggestion,
  entries: VaultEntry[],
  parentPath: string,
): string {
  const base = baseLinkedNoteStem(sourcePath, suggestion);
  const taken = existingStems(entries, parentPath);
  if (!taken.has(base.toLowerCase())) return base;

  let n = 2;
  while (taken.has(`${base} (${n})`.toLowerCase())) n += 1;
  return `${base} (${n})`;
}

export function buildLinkedNoteMarkdown(
  sourcePath: string,
  suggestion: AiSuggestion,
  stem: string,
): string {
  const sourceTitle = vaultItemName(sourcePath);
  const body = suggestion.proposedText.trim();
  return `---\ntitle: ${stem}\ncreated: ${new Date().toISOString().slice(0, 10)}\n---\n\n[[${sourceTitle}]]\n\n${body}\n`;
}