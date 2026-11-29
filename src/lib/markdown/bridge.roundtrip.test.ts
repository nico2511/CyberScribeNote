import { describe, expect, it } from "vitest";
import { htmlToMarkdown, markdownToHtml } from "./bridge";

const notePath = "notes/demo.md";
const vaultPath = "/vault";

function roundTrip(md: string): string {
  const html = markdownToHtml(md, notePath, vaultPath);
  return htmlToMarkdown(html);
}

function normalizeTable(md: string): string {
  return md
    .split("\n")
    .map((l) => l.trimEnd())
    .join("\n")
    .trim();
}

describe("golden roundtrip: GFM tables", () => {
  const gfmTable = `| Gauche | Centre | Droite |
| :--- | :---: | ---: |
| a | b | c |
| | vide | d |`;

  it("preserves a GFM table through md → html → md", () => {
    const back = roundTrip(gfmTable);
    expect(back).toContain("| Gauche |");
    expect(back).toContain("| a |");
    expect(back).not.toMatch(/^a\s+b\s+c/m);
    expect(normalizeTable(back)).toContain("Gauche");
  });

  it("is idempotent on double roundtrip", () => {
    const once = roundTrip(gfmTable);
    const html = markdownToHtml(once, notePath, vaultPath);
    const twice = htmlToMarkdown(html);
    expect(normalizeTable(twice)).toBe(normalizeTable(once));
  });
});

describe("golden roundtrip: text alignment", () => {
  it("preserves centered paragraph html embedded in markdown", () => {
    const md = `<p style="text-align:center">Centré</p>\n`;
    const html = markdownToHtml(md, notePath, vaultPath);
    expect(html).not.toContain("&lt;p");
    expect(html).toMatch(/text-align:\s*center/i);
    const back = htmlToMarkdown(html);
    expect(back).toMatch(/text-align:\s*center/i);
    expect(back).toContain("Centré");
  });

  it("preserves right-aligned heading", () => {
    const md = `<h2 style="text-align:right">Titre</h2>\n`;
    const html = markdownToHtml(md, notePath, vaultPath);
    expect(html).not.toContain("&lt;h2");
    const back = htmlToMarkdown(html);
    expect(back).toMatch(/text-align:\s*right/i);
    expect(back).toContain("Titre");
  });
});

describe("golden roundtrip: nested task lists", () => {
  it("preserves nested checkboxes", () => {
    const md = `- [ ] Parent
  - [x] Enfant
  - [ ] Autre enfant
`;
    const back = roundTrip(md);
    expect(back).toMatch(/- \[ \] Parent/);
    expect(back).toMatch(/- \[x\] Enfant/);
  });
});

describe("golden roundtrip: fenced code", () => {
  it("preserves closed fenced blocks", () => {
    const md = "```js\nconst x = 1;\n```\n";
    const back = roundTrip(md);
    expect(back).toContain("```");
    expect(back).toContain("const x = 1;");
  });
});

describe("golden roundtrip: links and wikilinks", () => {
  it("preserves markdown links", () => {
    const md = "[label](https://example.com)\n";
    const back = roundTrip(md);
    expect(back).toContain("[label](https://example.com)");
  });

  it("preserves wikilinks", () => {
    const md = "Voir [[Autre note]]\n";
    const back = roundTrip(md);
    expect(back).toContain("[[Autre note]]");
  });
});

describe("golden roundtrip: images", () => {
  it("preserves image syntax", () => {
    const md = "![alt](media/pic.png)\n";
    const html = markdownToHtml(md, notePath, "");
    const back = htmlToMarkdown(html);
    expect(back).toMatch(/!\[.*\]\(media\/pic\.png\)/);
  });
});

describe("golden roundtrip: dangerous raw HTML stays neutralized", () => {
  it("does not emit executable img on roundtrip from escaped markdown", () => {
    const md = '<img onerror="alert(1)" src=x>\n';
    const html = markdownToHtml(md, notePath, vaultPath);
    expect(html).not.toMatch(/<img[^>]*onerror/i);
    expect(html).toContain("&lt;img");
  });
});

describe("golden roundtrip: escape stability", () => {
  it("does not over-escape underscores in plain text", () => {
    const md = "foo_bar et *italique*\n";
    const back = roundTrip(md);
    expect(back).toContain("foo_bar");
    expect(back).toContain("*italique*");
  });
});