/** Détection d'une saisie `[[` en cours (autocomplétion). */
export interface WikilinkTrigger {
  openBracketPos: number;
  filter: string;
}

const OPEN_BRACKET_TRIGGER_RE = /\[\[([^\]\n]*)$/;

export function detectWikilinkTrigger(markdown: string, cursor: number): WikilinkTrigger | null {
  if (cursor < 0 || cursor > markdown.length) return null;
  const before = markdown.slice(0, cursor);
  const m = before.match(OPEN_BRACKET_TRIGGER_RE);
  if (!m) return null;
  const openBracketPos = before.lastIndexOf("[[");
  if (openBracketPos < 0) return null;
  return { openBracketPos, filter: m[1] ?? "" };
}

export function filterNoteTitlesForWikilink(
  titles: string[],
  filter: string,
  limit = 12,
): string[] {
  const q = filter.trim().toLowerCase();
  const scored: { title: string; score: number }[] = [];
  for (const title of titles) {
    const t = title.trim();
    if (!t) continue;
    const tl = t.toLowerCase();
    if (!q) {
      scored.push({ title: t, score: 50 });
      continue;
    }
    if (tl === q) scored.push({ title: t, score: 100 });
    else if (tl.startsWith(q)) scored.push({ title: t, score: 80 });
    else if (tl.includes(q)) scored.push({ title: t, score: 60 });
  }
  return scored
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, "fr"))
    .slice(0, limit)
    .map((x) => x.title);
}

export function insertWikilinkCompletion(
  markdown: string,
  openBracketPos: number,
  cursor: number,
  title: string,
): { next: string; cursor: number } {
  const safeTitle = title.replace(/\[\[/g, "").replace(/\]\]/g, "").trim();
  const before = markdown.slice(0, openBracketPos);
  const after = markdown.slice(cursor);
  const link = `[[${safeTitle}]]`;
  const next = `${before}${link}${after}`;
  return { next, cursor: openBracketPos + link.length };
}

export interface WikilinkAtCursor {
  title: string;
  raw: string;
  start: number;
  end: number;
}

/** Wikilien complet sous le curseur (pas une saisie `[[` ouverte). */
export function wikilinkAtCursor(markdown: string, cursor: number): WikilinkAtCursor | null {
  const re = /\[\[([^\]|#]+)(?:\|[^\]]*)?(?:#[^\]]*)?\]\]/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(markdown)) !== null) {
    const start = match.index;
    const end = start + match[0].length;
    if (cursor >= start && cursor <= end) {
      return {
        title: match[1].trim(),
        raw: match[0],
        start,
        end,
      };
    }
  }
  return null;
}

export function normalizeWikilinkTitle(title: string): string {
  return title.trim().toLowerCase();
}

export function wikilinkTargetExists(title: string, noteTitles: string[]): boolean {
  const q = normalizeWikilinkTitle(title);
  return noteTitles.some((t) => normalizeWikilinkTitle(t) === q);
}

export function suggestNoteFilename(title: string): string {
  const stem = title.trim().replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim();
  return stem ? `${stem}.md` : "Nouvelle note.md";
}