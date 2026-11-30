import { diffWords } from "$lib/ai/textDiff";

export interface TextRangePatch {
  start: number;
  end: number;
  insert: string;
}

export interface BuildTypoPatchesOptions {
  caret?: number;
  /** Ignore les remplacements qui chevauchent le mot sous le curseur (frappe en cours). */
  protectCaretWord?: boolean;
}

function rangesOverlap(a0: number, a1: number, b0: number, b1: number): boolean {
  return a0 < b1 && b0 < a1;
}

/** Plages à ne pas modifier (structure Markdown sensible). */
export function collectProtectedRanges(md: string): Array<{ start: number; end: number }> {
  const ranges: Array<{ start: number; end: number }> = [];

  const simple: RegExp[] = [
    /```[\s\S]*?```/g,
    /`[^`\n]+`/g,
    /\[\[[^\]]+\]\]/g,
    /https?:\/\/[^\s<>\])"'`]+/g,
    /!\[[^\]]*\]\([^)]+\)/g,
    /\[[^\]]+\]\([^)]+\)/g,
  ];

  for (const re of simple) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(md))) {
      ranges.push({ start: m.index, end: m.index + m[0].length });
    }
  }

  return ranges;
}

export function wordRangeAt(content: string, caret: number): { start: number; end: number } | null {
  const pos = Math.min(Math.max(0, caret), content.length);
  if (!content.length) return null;

  let start = pos;
  while (start > 0 && /[\p{L}\p{N}'’-]/u.test(content[start - 1] ?? "")) start--;
  let end = pos;
  while (end < content.length && /[\p{L}\p{N}'’-]/u.test(content[end] ?? "")) end++;

  if (start === end) return null;
  return { start, end };
}

function patchOverlapsProtected(patch: TextRangePatch, protectedRanges: Array<{ start: number; end: number }>): boolean {
  return protectedRanges.some((r) => rangesOverlap(patch.start, patch.end, r.start, r.end));
}

function pairDiffToPatches(before: string, after: string): TextRangePatch[] {
  if (before === after) return [];

  const segments = diffWords(before, after);
  const patches: TextRangePatch[] = [];
  let offset = 0;
  let removed = "";
  let removedStart = 0;
  let added = "";

  const flush = () => {
    if (!removed && !added) return;
    patches.push({
      start: removedStart,
      end: removedStart + removed.length,
      insert: added,
    });
    removed = "";
    added = "";
  };

  for (const seg of segments) {
    if (seg.kind === "same") {
      flush();
      offset += seg.text.length;
    } else if (seg.kind === "removed") {
      if (!removed) removedStart = offset;
      removed += seg.text;
      offset += seg.text.length;
    } else {
      added += seg.text;
    }
  }
  flush();
  return patches;
}

/** Déduit des remplacements disjoints et minimaux entre deux versions du même texte. */
export function buildTypoPatches(
  before: string,
  after: string,
  options: BuildTypoPatchesOptions = {},
): TextRangePatch[] {
  if (before === after) return [];

  const raw = pairDiffToPatches(before, after);
  const protectedRanges = collectProtectedRanges(before);
  const caret = options.caret ?? 0;
  const caretWord =
    options.protectCaretWord !== false ? wordRangeAt(before, caret) : null;

  return raw.filter((p) => {
    if (!p.insert && p.start === p.end) return false;
    if (patchOverlapsProtected(p, protectedRanges)) return false;
    if (caretWord && rangesOverlap(p.start, p.end, caretWord.start, caretWord.end)) return false;
    return true;
  });
}

/** Ordre d'application ProseMirror : du plus haut offset vers le bas. */
export function sortPatchesDescending(patches: TextRangePatch[]): TextRangePatch[] {
  return [...patches].sort((a, b) => b.start - a.start || b.end - a.end);
}

export function applyPatchesToContent(content: string, patches: TextRangePatch[]): string {
  const ordered = sortPatchesDescending(patches);
  let next = content;
  for (const p of ordered) {
    const slice = next.slice(p.start, p.end);
    if (p.end < p.start) continue;
    if (p.end > next.length) continue;
    next = next.slice(0, p.start) + p.insert + next.slice(p.end);
    if (slice.length === 0 && !p.insert) continue;
  }
  return next;
}

export function patchesAreNonOverlapping(patches: TextRangePatch[]): boolean {
  const sorted = [...patches].sort((a, b) => a.start - b.start);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].start < sorted[i - 1].end) return false;
  }
  return true;
}