const OPEN_DELIMS = ["**", "__", "*", "_", "`", "[[", "<strong>", "<em>", "<code>"];
const CLOSE_DELIMS = ["**", "__", "*", "_", "`", "]]", "</strong>", "</em>", "</code>"];

function tryDelim(content: string, pos: number, delims: string[]): number {
  for (const d of delims) {
    if (content.startsWith(d, pos)) return pos + d.length;
  }
  return pos;
}

function skipOpenDelims(content: string, pos: number): number {
  let p = pos;
  for (;;) {
    const next = tryDelim(content, p, OPEN_DELIMS);
    if (next === p) break;
    p = next;
  }
  return p;
}

function consumeCloseDelims(content: string, pos: number): number {
  let p = pos;
  for (;;) {
    const next = tryDelim(content, p, CLOSE_DELIMS);
    if (next === p) break;
    p = next;
  }
  return p;
}

/**
 * Repère dans le markdown les plages dont le texte visible correspond à `plain`
 * (tolère **gras**, *italique*, `code`, [[wikilien]], etc.).
 */
export function findPlainTextRangesInMarkdown(
  content: string,
  plain: string,
): { start: number; end: number }[] {
  if (!plain) return [];

  const ranges: { start: number; end: number }[] = [];
  const maxStart = content.length;

  for (let start = 0; start < maxStart; start++) {
    let pos = skipOpenDelims(content, start);
    let pi = 0;
    let matchedFrom = start;

    while (pos < content.length && pi < plain.length) {
      pos = skipOpenDelims(content, pos);
      if (pos >= content.length) break;

      const ch = content[pos];
      if (ch === plain[pi]) {
        pi++;
        pos++;
        if (pi === plain.length) {
          const end = consumeCloseDelims(content, pos);
          ranges.push({ start: matchedFrom, end });
          break;
        }
      } else if (ch === "\n" && plain[pi] === "\n") {
        pi++;
        pos++;
      } else if (/\s/.test(ch) && /\s/.test(plain[pi] ?? "")) {
        pi++;
        pos++;
      } else {
        break;
      }
    }
  }

  return dedupePlainRanges(ranges);
}

function dedupePlainRanges(
  ranges: { start: number; end: number }[],
): { start: number; end: number }[] {
  const sorted = [...ranges].sort((a, b) => a.start - b.start || b.end - a.end);
  const kept: { start: number; end: number }[] = [];
  for (const r of sorted) {
    if (kept.some((k) => k.start <= r.start && k.end >= r.end)) continue;
    const wider = kept.findIndex((k) => r.start <= k.start && r.end >= k.end);
    if (wider >= 0) {
      kept[wider] = r;
      continue;
    }
    kept.push(r);
  }
  return kept;
}

/** Choisit une plage unique, ou la seule la plus proche de `near`, sinon null si ambigu. */
export function pickUniquePlainRange(
  ranges: { start: number; end: number }[],
  near?: number,
): { start: number; end: number } | null {
  if (ranges.length === 0) return null;
  if (ranges.length === 1) return ranges[0];

  if (near != null) {
    const scored = ranges
      .map((r) => ({ r, dist: Math.abs(r.start - near) }))
      .sort((a, b) => a.dist - b.dist);
    const best = scored[0];
    const tied = scored.filter((s) => s.dist === best.dist);
    if (tied.length === 1) return best.r;
  }

  return null;
}

function expandRangeWithInlineDelimiters(
  content: string,
  range: { start: number; end: number },
): { start: number; end: number } {
  let start = range.start;
  for (const d of OPEN_DELIMS) {
    if (start >= d.length && content.slice(start - d.length, start) === d) {
      start -= d.length;
      break;
    }
  }
  const end = consumeCloseDelims(content, range.end);
  return { start, end };
}

export function locatePlainTextInMarkdown(
  content: string,
  plain: string,
  _near?: number,
): { start: number; end: number } | null {
  const ranges = findPlainTextRangesInMarkdown(content, plain);
  if (ranges.length !== 1) return null;
  return expandRangeWithInlineDelimiters(content, ranges[0]);
}