/** Limite douce avant envoi à Ollama (~ palier ctx 32k, marge pour consignes). */
export const AI_CONTENT_SOFT_LIMIT = 90_000;

export type PackedContent = {
  text: string;
  truncated: boolean;
  originalLength: number;
};

export function packContentForAi(content: string): PackedContent {
  const originalLength = content.length;
  if (originalLength <= AI_CONTENT_SOFT_LIMIT) {
    return { text: content, truncated: false, originalLength };
  }
  return {
    text: content.slice(0, AI_CONTENT_SOFT_LIMIT),
    truncated: true,
    originalLength,
  };
}

export function truncationWarningMessage(packed: PackedContent): string {
  return (
    `Le texte a été tronqué avant envoi à Ollama (${packed.originalLength.toLocaleString("fr-FR")} → ${packed.text.length.toLocaleString("fr-FR")} caractères). ` +
    `La réponse peut être incomplète.`
  );
}