import { findPlainTextRangesInMarkdown, locatePlainTextInMarkdown } from "$lib/markdown/plainRange";
import { paragraphAtCursor } from "$lib/note/paragraph";

export interface SelectionAnchor {
  start: number;
  end: number;
  text: string;
}

function normalizeParagraphText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** Découpe le corps en blocs séparés par une ligne vide (hors frontmatter brut). */
export function splitMarkdownParagraphs(
  content: string,
): { start: number; end: number; text: string }[] {
  const blocks: { start: number; end: number; text: string }[] = [];
  if (!content) return blocks;

  let cursor = 0;
  while (cursor < content.length) {
    const nextBreak = content.indexOf("\n\n", cursor);
    const end = nextBreak === -1 ? content.length : nextBreak;
    const text = content.slice(cursor, end);
    if (text.trim()) {
      blocks.push({ start: cursor, end, text });
    }
    if (nextBreak === -1) break;
    cursor = nextBreak + 2;
  }
  return blocks;
}

function listNeedleOffsets(paragraphText: string, needle: string): number[] {
  const hits: number[] = [];
  let pos = 0;
  while (pos < paragraphText.length) {
    const idx = paragraphText.indexOf(needle, pos);
    if (idx < 0) break;
    hits.push(idx);
    pos = idx + Math.max(1, needle.length);
  }
  return hits;
}

function locatePlainWithinParagraph(
  content: string,
  paragraph: { start: number; text: string },
  needle: string,
  hintStart?: number,
): { start: number; end: number } | null {
  const locals = listNeedleOffsets(paragraph.text, needle);
  if (!locals.length) {
    const plainRanges = findPlainTextRangesInMarkdown(paragraph.text, needle);
    if (plainRanges.length === 1) {
      return locatePlainTextInMarkdown(
        content,
        needle,
        paragraph.start + plainRanges[0].start,
      );
    }
    return null;
  }

  if (locals.length === 1) {
    const start = paragraph.start + locals[0];
    return { start, end: start + needle.length };
  }

  const hint = hintStart ?? paragraph.start;
  const relativeHint = hint - paragraph.start;
  const tolerant = locals.filter((local) => Math.abs(local - relativeHint) <= 2);
  if (tolerant.length !== 1) {
    return null;
  }

  const start = paragraph.start + tolerant[0];
  return { start, end: start + needle.length };
}

/**
 * Rebase une sélection après éditions hors du paragraphe ciblé.
 * Retourne null si le paragraphe ou le passage est introuvable / ambigu.
 */
export function rebaseSelectionInContent(
  content: string,
  selection: SelectionAnchor,
  paragraphAnchor?: string,
): { start: number; end: number } | null {
  const { text, start: hintStart } = selection;
  if (!text) return null;

  const anchorText =
    paragraphAnchor?.trim() ||
    paragraphAtCursor(content, Math.min(selection.start, content.length))?.text ||
    "";

  if (!anchorText) return null;

  const paragraphs = splitMarkdownParagraphs(content);
  const exact = paragraphs.filter((p) => p.text === anchorText);
  let paragraph: (typeof paragraphs)[number] | null = null;

  if (exact.length === 1) {
    paragraph = exact[0];
  } else {
    const normAnchor = normalizeParagraphText(anchorText);
    const normalized = paragraphs.filter(
      (p) => normalizeParagraphText(p.text) === normAnchor,
    );
    if (normalized.length === 1) {
      paragraph = normalized[0];
    } else {
      return null;
    }
  }

  const exactPassage = locatePlainWithinParagraph(content, paragraph, text, hintStart);
  if (exactPassage && content.slice(exactPassage.start, exactPassage.end) !== text) {
    const plain = locatePlainTextInMarkdown(content, text, exactPassage.start);
    if (plain) return plain;
  }
  if (exactPassage) return exactPassage;

  const ranges = findPlainTextRangesInMarkdown(content, text);
  if (ranges.length === 1) {
    const inParagraph =
      ranges[0].start >= paragraph.start && ranges[0].end <= paragraph.end;
    if (inParagraph) {
      return locatePlainTextInMarkdown(content, text, ranges[0].start);
    }
  }

  return null;
}