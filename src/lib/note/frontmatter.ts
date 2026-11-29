/** Bloc contexte visible en tête de note : `> **Contexte** · …` */

const CONTEXT_BLOCK_RE = /^>\s*\*\*Contexte\*\*\s*[·:\-–—]\s*(.+)$/im;

export type YamlFrontmatterBounds = {
  /** Début du corps (offset dans le document d'origine). */
  bodyStart: number;
  /** Lignes YAML entre les délimiteurs (sans les `---`). */
  yamlInner: string;
};

function stripUtf8Bom(content: string): { offset: number; tail: string } {
  if (content.charCodeAt(0) === 0xfeff) {
    return { offset: 1, tail: content.slice(1) };
  }
  return { offset: 0, tail: content };
}

const CLOSING_FENCE_RE = /(?:^|\r\n|\n)---(?:\r\n|\n|$)/;

/** Localise un frontmatter YAML uniquement en tête de document (BOM / CRLF tolérés). */
export function locateYamlFrontmatter(content: string): YamlFrontmatterBounds | null {
  const { offset, tail } = stripUtf8Bom(content);
  if (!tail.startsWith("---")) return null;

  let afterOpen = 3;
  if (tail.startsWith("---\r\n")) afterOpen = 5;
  else if (tail.startsWith("---\n")) afterOpen = 4;
  else if (tail.length <= 3) return null;

  const rest = tail.slice(afterOpen);
  const match = CLOSING_FENCE_RE.exec(rest);
  if (!match) return null;

  const yamlInner = rest.slice(0, match.index);
  let bodyStart = offset + afterOpen + match.index + match[0].length;
  while (bodyStart < content.length) {
    const ch = content[bodyStart];
    if (ch === "\n") {
      bodyStart += 1;
      continue;
    }
    if (ch === "\r" && content[bodyStart + 1] === "\n") {
      bodyStart += 2;
      continue;
    }
    break;
  }

  return { bodyStart, yamlInner };
}

export function parseNoteContext(content: string): string {
  const body = noteBody(content);

  const visible = body.match(CONTEXT_BLOCK_RE);
  if (visible?.[1]) return visible[1].trim();

  const loc = locateYamlFrontmatter(content);
  if (!loc) return "";
  for (const line of loc.yamlInner.split(/\r\n|\n/)) {
    const trimmed = line.trim();
    if (trimmed.startsWith("context:")) {
      return stripYamlValue(trimmed.slice("context:".length));
    }
    if (trimmed.startsWith("objectif:")) {
      return stripYamlValue(trimmed.slice("objectif:".length));
    }
  }
  return "";
}

/** Assure un bloc contexte visible (migration depuis le YAML seul). */
export function ensureVisibleContextBlock(content: string): string {
  const ctx = parseNoteContext(content);
  if (!ctx) return content;
  const body = noteBody(content);
  if (CONTEXT_BLOCK_RE.test(body)) return stripLegacyYamlContext(content);
  return setNoteContext(content, ctx);
}

export function setNoteContext(content: string, context: string): string {
  const trimmedContext = context.trim();
  const { prefix, body } = splitNoteParts(content);
  let nextBody = body.replace(/^>\s*\*\*Contexte\*\*\s*[·:\-–—]\s*.+\n*/im, "");

  if (trimmedContext) {
    nextBody = `> **Contexte** · ${trimmedContext}\n\n${nextBody}`.replace(/^\n+/, "");
  }

  nextBody = nextBody.replace(/^\n+/, "");
  return prefix + nextBody;
}

export function noteBody(content: string): string {
  return noteBodyRange(content).body;
}

/** Offset exact du début du corps (après frontmatter YAML). */
export function noteBodyRange(content: string): { body: string; start: number } {
  const loc = locateYamlFrontmatter(content);
  if (!loc) return { body: content, start: 0 };
  return { body: content.slice(loc.bodyStart), start: loc.bodyStart };
}

function splitNoteParts(content: string): { prefix: string; body: string } {
  const loc = locateYamlFrontmatter(content);
  if (!loc) return { prefix: "", body: content };
  const rawPrefix = content.slice(0, loc.bodyStart).replace(/\s*$/, "");
  return {
    prefix: `${rawPrefix}\n\n`,
    body: content.slice(loc.bodyStart).replace(/^\n+/, ""),
  };
}

function stripLegacyYamlContext(content: string): string {
  const loc = locateYamlFrontmatter(content);
  if (!loc) return content;

  const body = content.slice(loc.bodyStart).replace(/^\n+/, "");
  const lines = loc.yamlInner
    .split(/\r\n|\n/)
    .filter((line) => {
      const t = line.trim();
      return !t.startsWith("context:") && !t.startsWith("objectif:");
    })
    .filter(Boolean);

  if (!lines.length) return body;
  return `---\n${lines.join("\n")}\n---\n\n${body}`;
}

function stripYamlValue(raw: string): string {
  const v = raw.trim();
  if (
    (v.startsWith('"') && v.endsWith('"')) ||
    (v.startsWith("'") && v.endsWith("'"))
  ) {
    return v.slice(1, -1);
  }
  return v;
}

export interface NoteFrontmatterMeta {
  title: string;
  tags: string[];
  created: string;
  updated: string;
}

function parseTagsValue(raw: string): string[] {
  const v = raw.trim();
  if (!v) return [];
  if (v.startsWith("[") && v.endsWith("]")) {
    return v
      .slice(1, -1)
      .split(",")
      .map((t) => stripYamlValue(t.trim()))
      .filter(Boolean);
  }
  return [stripYamlValue(v)].filter(Boolean);
}

/** Lit title / tags / dates du YAML (sans dépendre de gray-matter côté hot path). */
export function parseFrontmatterMeta(content: string): NoteFrontmatterMeta {
  const empty: NoteFrontmatterMeta = { title: "", tags: [], created: "", updated: "" };
  const loc = locateYamlFrontmatter(content);
  if (!loc) return empty;

  const meta = { ...empty };
  for (const line of loc.yamlInner.split(/\r\n|\n/)) {
    const trimmed = line.trim();
    if (trimmed.startsWith("title:")) meta.title = stripYamlValue(trimmed.slice(6));
    else if (trimmed.startsWith("tags:")) meta.tags = parseTagsValue(trimmed.slice(5));
    else if (trimmed.startsWith("created:")) meta.created = stripYamlValue(trimmed.slice(8));
    else if (trimmed.startsWith("updated:")) meta.updated = stripYamlValue(trimmed.slice(8));
  }
  return meta;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Met à jour `updated:` (crée le frontmatter si besoin). */
export function touchUpdatedDate(content: string): string {
  const date = todayIso();
  if (!locateYamlFrontmatter(content)) {
    return `---\nupdated: ${date}\n---\n\n${content}`;
  }
  const loc = locateYamlFrontmatter(content)!;
  const body = content.slice(loc.bodyStart);
  const lines = loc.yamlInner.split(/\r\n|\n/).filter((l) => !l.trim().startsWith("updated:"));
  const core = lines.filter((l, i) => !(i === 0 && l.trim() === ""));
  core.push(`updated: ${date}`);
  return `---\n${core.join("\n").replace(/^\n+/, "").replace(/\n+$/, "")}\n---${body.startsWith("\n") ? body : `\n${body}`}`;
}

/** Remplace la liste de tags YAML. */
export function setFrontmatterTags(content: string, tags: string[]): string {
  const cleaned = [...new Set(tags.map((t) => t.trim()).filter(Boolean))];
  const tagsLine = `tags: [${cleaned.join(", ")}]`;
  if (!locateYamlFrontmatter(content)) {
    return `---\n${tagsLine}\nupdated: ${todayIso()}\n---\n\n${content}`;
  }
  const loc = locateYamlFrontmatter(content)!;
  const body = content.slice(loc.bodyStart);
  const lines = loc.yamlInner.split(/\r\n|\n/).filter((l) => !l.trim().startsWith("tags:"));
  const core = lines.filter((l, i) => !(i === 0 && l.trim() === ""));
  core.push(tagsLine);
  return `---\n${core.join("\n").replace(/^\n+/, "").replace(/\n+$/, "")}\n---${body.startsWith("\n") ? body : `\n${body}`}`;
}