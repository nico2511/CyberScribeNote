import type { AiSuggestion } from "$lib/types";

/** Nombre maximal de tours d'ajustement par proposition. */
export const MAX_SUGGESTION_REVISIONS = 2;

export function suggestionRevisionCount(suggestion: AiSuggestion): number {
  return suggestion.revisionCount ?? 0;
}

export function canReviseSuggestion(suggestion: AiSuggestion): boolean {
  return suggestionRevisionCount(suggestion) < MAX_SUGGESTION_REVISIONS;
}

export function revisionBadgeLabel(suggestion: AiSuggestion): string | null {
  const count = suggestionRevisionCount(suggestion);
  if (count <= 0) return null;
  return `Ajusté ${count}/${MAX_SUGGESTION_REVISIONS}`;
}

/** Instruction structurée pour une itération — la consigne utilisateur reste en fin de bloc. */
export function buildAdjustmentInstruction(userAdjustment: string): string {
  const consigne = userAdjustment.trim().slice(0, 800);
  return [
    "Ajuste uniquement le texte proposé fourni ci-dessous.",
    "Conserve le format (markdown si présent) et le même sujet que la proposition.",
    "Ne réponds qu'avec le texte ajusté, sans commentaire ni méta-instructions.",
    "",
    "Consigne d'ajustement :",
    consigne,
  ].join("\n");
}