import {
  expandPlainRangeInMarkdown,
  findPlainTextRangesInMarkdown,
  locatePlainTextInMarkdown,
  pickUniquePlainRange,
} from "$lib/markdown/plainRange";
import { locateSelectionInContent } from "$lib/note/caret";
import { paragraphAtCursor } from "$lib/note/paragraph";

export interface SelectionAnchor {
  start: number;
  end: number;
  text: string;
}

export interface SelectionOccurrence {
  index: number;
  start: number;
  end: number;
  lineNumber: number;
  previewBefore: string;
  match: string;
  previewAfter: string;
}

export type ResolveSelectionResult =
  | { status: "resolved"; range: { start: number; end: number } }
  | {
      status: "ambiguous";
      occurrences: SelectionOccurrence[];
      recommendedIndex?: number;
    }
  | { status: "not_found" };

export type ResolveSelectionOptions = {
  occurrenceIndex?: number;
  targetRange?: { start: number; end: number };
};

const PREVIEW_CHARS = 28;

function lineNumberAtOffset(content: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset && i < content.length; i++) {
    if (content[i] === "\n") line++;
  }
  return line;
}

function previewSnippet(text: string, fromEnd = false): string {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (cleaned.length <= PREVIEW_CHARS) return cleaned;
  return fromEnd
    ? "…" + cleaned.slice(-PREVIEW_CHARS)
    : cleaned.slice(0, PREVIEW_CHARS) + "…";
}

function collectReplaceRanges(content: string, text: string): { start: number; end: number }[] {
  const plain = findPlainTextRangesInMarkdown(content, text);
  if (plain.length) {
    return plain.map((r) => expandPlainRangeInMarkdown(content, r));
  }
  const raw: { start: number; end: number }[] = [];
  let pos = 0;
  while (pos < content.length) {
    const idx = content.indexOf(text, pos);
    if (idx < 0) break;
    raw.push({ start: idx, end: idx + text.length });
    pos = idx + Math.max(1, text.length);
  }
  return raw;
}

export function buildSelectionOccurrences(
  content: string,
  text: string,
  ranges: { start: number; end: number }[],
): SelectionOccurrence[] {
  return ranges.map((range, index) => {
    const beforeStart = Math.max(0, range.start - PREVIEW_CHARS - 4);
    const afterEnd = Math.min(content.length, range.end + PREVIEW_CHARS + 4);
    return {
      index,
      start: range.start,
      end: range.end,
      lineNumber: lineNumberAtOffset(content, range.start),
      previewBefore: previewSnippet(content.slice(beforeStart, range.start)),
      match: text,
      previewAfter: previewSnippet(content.slice(range.end, afterEnd), true),
    };
  });
}

function filterRangesInParagraph(
  content: string,
  ranges: { start: number; end: number }[],
  paragraphAnchor: string,
): { start: number; end: number }[] {
  const paragraphs = splitMarkdownParagraphs(content);
  const normAnchor = normalizeParagraphText(paragraphAnchor);
  const paragraph = paragraphs.find(
    (p) => p.text === paragraphAnchor || normalizeParagraphText(p.text) === normAnchor,
  );
  if (!paragraph) return [];
  return ranges.filter((r) => r.start >= paragraph.start && r.end <= paragraph.end);
}

function recommendedOccurrenceIndex(
  occurrences: SelectionOccurrence[],
  hintStart: number,
  content: string,
  paragraphAnchor?: string,
): number | undefined {
  if (!occurrences.length) return undefined;
  const ranges = occurrences.map((o) => ({ start: o.start, end: o.end }));
  const picked = pickUniquePlainRange(ranges, hintStart);
  if (picked) {
    return occurrences.find((o) => o.start === picked.start && o.end === picked.end)?.index;
  }
  if (paragraphAnchor?.trim()) {
    const inPara = filterRangesInParagraph(content, ranges, paragraphAnchor);
    if (inPara.length === 1) {
      const only = inPara[0];
      return occurrences.find((o) => o.start === only.start && o.end === only.end)?.index;
    }
  }
  const sorted = [...occurrences].sort(
    (a, b) => Math.abs(a.start - hintStart) - Math.abs(b.start - hintStart),
  );
  if (
    sorted.length >= 2 &&
    Math.abs(sorted[0].start - hintStart) < Math.abs(sorted[1].start - hintStart)
  ) {
    return sorted[0].index;
  }
  return sorted[0]?.index;
}

function rangeStillMatches(content: string, range: { start: number; end: number }, text: string): boolean {
  if (range.start < 0 || range.end > content.length) return false;
  return content.slice(range.start, range.end) === text || findPlainTextRangesInMarkdown(content, text).some(
    (r) => {
      const expanded = expandPlainRangeInMarkdown(content, r);
      return expanded.start === range.start && expanded.end === range.end;
    },
  );
}

/**
 * Résout une sélection (exacte, rebase, ou liste d'occurrences en cas d'ambiguïté).
 */
export function resolveSelectionInDocument(
  content: string,
  selection: SelectionAnchor,
  paragraphAnchor?: string,
  options?: ResolveSelectionOptions,
): ResolveSelectionResult {
  const { text, start, end } = selection;
  if (!text) return { status: "not_found" };

  if (options?.targetRange && rangeStillMatches(content, options.targetRange, text)) {
    return { status: "resolved", range: options.targetRange };
  }

  const allRanges = collectReplaceRanges(content, text);

  if (options?.occurrenceIndex != null) {
    const picked = allRanges[options.occurrenceIndex];
    if (picked) return { status: "resolved", range: picked };
    return { status: "not_found" };
  }

  if (start >= 0 && end <= content.length && content.slice(start, end) === text) {
    const containing = allRanges.filter((r) => r.start <= start && r.end >= end);
    if (containing.length === 1) return { status: "resolved", range: containing[0] };
    return { status: "resolved", range: { start, end } };
  }

  const rebaseRange = rebaseSelectionInContent(content, selection, paragraphAnchor);
  if (rebaseRange) return { status: "resolved", range: rebaseRange };

  if (allRanges.length === 0) {
    const located = locateSelectionInContent(content, selection);
    if (located && content.slice(located.start, located.end) === text) {
      return { status: "resolved", range: located };
    }
    return { status: "not_found" };
  }

  if (allRanges.length === 1) {
    return { status: "resolved", range: allRanges[0] };
  }

  if (paragraphAnchor?.trim()) {
    const inParagraph = filterRangesInParagraph(content, allRanges, paragraphAnchor);
    if (inParagraph.length === 1) {
      return { status: "resolved", range: inParagraph[0] };
    }
    if (inParagraph.length > 1) {
      const occurrences = buildSelectionOccurrences(content, text, inParagraph);
      return {
        status: "ambiguous",
        occurrences,
        recommendedIndex: recommendedOccurrenceIndex(occurrences, start, content, paragraphAnchor),
      };
    }
  }

  const occurrences = buildSelectionOccurrences(content, text, allRanges);
  return {
    status: "ambiguous",
    occurrences,
    recommendedIndex: recommendedOccurrenceIndex(occurrences, start, content, paragraphAnchor),
  };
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
    const end = start + needle.length;
    return expandPlainRangeInMarkdown(content, { start, end });
  }

  const hint = hintStart ?? paragraph.start;
  const relativeHint = hint - paragraph.start;
  const tolerant = locals.filter((local) => Math.abs(local - relativeHint) <= 2);
  if (tolerant.length !== 1) {
    return null;
  }

  const start = paragraph.start + tolerant[0];
  const end = start + needle.length;
  return expandPlainRangeInMarkdown(content, { start, end });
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
  if (exactPassage) return expandPlainRangeInMarkdown(content, exactPassage);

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