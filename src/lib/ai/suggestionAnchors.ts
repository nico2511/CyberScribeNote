import { paragraphAtCursor } from "$lib/note/paragraph";
import type { AiSuggestion } from "$lib/types";

export function paragraphAnchorForSelection(
  content: string,
  selection?: { start: number; end: number; text: string },
): string | undefined {
  if (!selection) return undefined;
  const at = paragraphAtCursor(content, selection.start);
  return at?.text;
}

export function withParagraphAnchor(
  content: string,
  partial: Omit<AiSuggestion, "id">,
): Omit<AiSuggestion, "id"> {
  if (partial.paragraphAnchor || !partial.selection) return partial;
  const anchor = paragraphAnchorForSelection(content, partial.selection);
  if (!anchor) return partial;
  return { ...partial, paragraphAnchor: anchor };
}