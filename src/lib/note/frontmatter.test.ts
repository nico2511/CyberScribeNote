import { describe, expect, it } from "vitest";
import {
  locateYamlFrontmatter,
  noteBody,
  noteBodyRange,
  parseFrontmatterMeta,
  setFrontmatterTags,
  touchUpdatedDate,
} from "./frontmatter";

describe("frontmatter meta", () => {
  it("parses tags and dates", () => {
    const md = `---
title: Hello
tags: [a, b]
created: 2026-01-01
updated: 2026-02-01
---

# Hello
`;
    expect(parseFrontmatterMeta(md)).toEqual({
      title: "Hello",
      tags: ["a", "b"],
      created: "2026-01-01",
      updated: "2026-02-01",
    });
  });

  it("sets tags and touches updated", () => {
    const withTags = setFrontmatterTags("# Note\n", ["recette", "pain"]);
    expect(withTags).toContain("tags: [recette, pain]");
    const touched = touchUpdatedDate(withTags);
    expect(touched).toMatch(/updated: \d{4}-\d{2}-\d{2}/);
  });

  it("parses CRLF frontmatter and body", () => {
    const md = "---\r\ntitle: CRLF\r\n---\r\n\r\n# Corps\r\n";
    expect(locateYamlFrontmatter(md)).not.toBeNull();
    expect(parseFrontmatterMeta(md).title).toBe("CRLF");
    expect(noteBody(md)).toBe("# Corps\r\n");
  });

  it("parses BOM-prefixed frontmatter", () => {
    const md = `\uFEFF---\ntitle: BOM\n---\n\nTexte`;
    expect(parseFrontmatterMeta(md).title).toBe("BOM");
    expect(noteBodyRange(md).start).toBeGreaterThan(0);
  });

  it("does not treat horizontal rule in body as frontmatter", () => {
    const md = `---
title: T
---

# Hi

---
`;
    const range = noteBodyRange(md);
    expect(range.body).toContain("# Hi");
    expect(range.body).toContain("---");
    expect(parseFrontmatterMeta(md).title).toBe("T");
  });
});