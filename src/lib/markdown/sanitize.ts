import DOMPurify from "isomorphic-dompurify";

/** Allowlist alignée sur les extensions TipTap (StarterKit + images, liens, tâches, wikilinks). */
const ALLOWED_TAGS = [
  "p",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "ul",
  "ol",
  "li",
  "strong",
  "em",
  "b",
  "i",
  "u",
  "s",
  "del",
  "mark",
  "code",
  "pre",
  "blockquote",
  "a",
  "img",
  "span",
  "br",
  "hr",
  "input",
  "table",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "th",
  "td",
];

const ALLOWED_ATTR = [
  "href",
  "src",
  "alt",
  "width",
  "style",
  "class",
  "data-wikilink",
  "data-md-src",
  "data-type",
  "data-checked",
  "type",
  "checked",
  "disabled",
  "colspan",
  "rowspan",
  "colwidth",
  "align",
];

export function sanitizeTipTapHtml(html: string): string {
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
    FORBID_TAGS: ["script", "svg", "iframe", "object", "embed", "form", "style"],
    FORBID_ATTR: ["onerror", "onload", "onclick", "onmouseover"],
  });
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const SAFE_ALIGN_BLOCK =
  /^<(p|h[1-6])\s+style="text-align:\s*(center|right|justify)\s*">\s*([\s\S]*?)\s*<\/\1>\s*$/i;

/** Blocs d'alignement TipTap/Turndown : seul style text-align sur p ou h1–h6. */
export function isSafeAlignmentHtml(html: string): boolean {
  const trimmed = html.trim();
  if (!SAFE_ALIGN_BLOCK.test(trimmed)) return false;
  return !/[<>]/.test(trimmed.replace(/<\/?(?:p|h[1-6])\b[^>]*>/gi, ""));
}

const SAFE_IMG_RE =
  /^<img\s[^>]*\bsrc="[^"]*"[^>]*\bdata-md-src="[^"]*"[^>]*\/?>$/i;

/** Images issues du pont Markdown (data-md-src + pas de gestionnaire d'événement). */
export function isSafeEditorImageHtml(html: string): boolean {
  const trimmed = html.trim();
  if (!SAFE_IMG_RE.test(trimmed)) return false;
  return !/\bon\w+\s*=/i.test(trimmed);
}
