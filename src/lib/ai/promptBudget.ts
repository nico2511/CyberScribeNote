import { contentSoftLimitFromNumCtx } from "./aiStatus";

export type PackedContent = {
  text: string;
  truncated: boolean;
  originalLength: number;
};

export function packContentForAi(
  content: string,
  effectiveNumCtx?: number | null,
): PackedContent {
  const limit = contentSoftLimitFromNumCtx(effectiveNumCtx);
  const originalLength = content.length;
  if (originalLength <= limit) {
    return { text: content, truncated: false, originalLength };
  }
  return {
    text: content.slice(0, limit),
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