import { describe, expect, it } from "vitest";
import { buildVaultAskPack, VAULT_ASK_MAX_NOTES } from "./vaultAskContext";
import { contentSoftLimitFromNumCtx } from "$lib/ai/aiStatus";

describe("buildVaultAskPack", () => {
  it("retourne des sources cliquables et un contexte borné", () => {
    const candidates = [
      { path: "a.md", title: "Alpha", snippet: "extrait A" },
      { path: "b.md", title: "Beta", snippet: "extrait B" },
    ];
    const contents = new Map([
      ["a.md", "---\ntitle: Alpha\n---\n\nCorps note alpha avec assez de matière."],
      ["b.md", "---\ntitle: Beta\n---\n\nCorps note beta."],
    ]);
    const pack = buildVaultAskPack(candidates, contents, 8192);
    expect(pack.sources).toEqual(["Alpha", "Beta"]);
    expect(pack.sourceRefs).toHaveLength(2);
    expect(pack.sourceRefs[0]?.title).toBe("Alpha");
    expect(pack.contextText).toContain("[1] Alpha");
    expect(pack.contextText).toContain("Corps note alpha");
    expect(pack.contextText.length).toBeLessThanOrEqual(
      contentSoftLimitFromNumCtx(8192) + 8,
    );
  });

  it("tronque quand le budget est serré", () => {
    const body = "mot ".repeat(2_000);
    const pack = buildVaultAskPack(
      [{ path: "long.md", title: "Long", snippet: "x" }],
      new Map([["long.md", `# Long\n\n${body}`]]),
      4096,
    );
    expect(pack.truncated).toBe(true);
    expect(pack.contextText.length).toBeLessThan(body.length);
  });

  it("dédoublonne et plafonne le nombre de notes", () => {
    const many = Array.from({ length: VAULT_ASK_MAX_NOTES + 5 }, (_, i) => ({
      path: `n${i}.md`,
      title: `N${i}`,
      snippet: `s${i}`,
    }));
  many.push({ path: "n0.md", title: "N0", snippet: "dup" });
    const pack = buildVaultAskPack(many, new Map(), 8192);
    expect(pack.sourceRefs.length).toBe(VAULT_ASK_MAX_NOTES);
  });
});