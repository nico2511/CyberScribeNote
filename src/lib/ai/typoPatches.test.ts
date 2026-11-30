import { describe, expect, it } from "vitest";
import { loadAutoTypoFixEnabled } from "$lib/stores/companion";
import {
  applyPatchesToContent,
  buildTypoPatches,
  collectProtectedRanges,
  patchesAreNonOverlapping,
  sortPatchesDescending,
  wordRangeAt,
} from "./typoPatches";

describe("buildTypoPatches", () => {
  it("extrait un remplacement minimal sur un paragraphe", () => {
    const before = "Le chat mang";
    const after = "Le chat mange";
    const patches = buildTypoPatches(before, after);
    expect(patches).toHaveLength(1);
    expect(before.slice(patches[0].start, patches[0].end)).toBe("mang");
    expect(patches[0].insert).toBe("mange");
    expect(applyPatchesToContent(before, patches)).toBe(after);
  });

  it("extrait plusieurs remplacements non chevauchants", () => {
    const before = "Premier motx ici.\n\nDeuxieme moty.";
    const after = "Premier mot ici.\n\nDeuxieme mot.";
    const patches = buildTypoPatches(before, after);
    expect(patches.length).toBeGreaterThanOrEqual(2);
    expect(patchesAreNonOverlapping(patches)).toBe(true);
    expect(applyPatchesToContent(before, patches)).toBe(after);
  });

  it("s'ordonne du plus haut offset vers le bas", () => {
    const before = "Alpha motx.\n\nBeta moty.";
    const after = "Alpha mot.\n\nBeta mot.";
    const patches = buildTypoPatches(before, after);
    const sorted = sortPatchesDescending(patches);
    for (let i = 1; i < sorted.length; i++) {
      expect(sorted[i].start).toBeLessThanOrEqual(sorted[i - 1].start);
    }
  });

  it("ignore le mot sous le curseur", () => {
    const before = "Voici un motf mal orthographié.";
    const after = "Voici un mot mal orthographié.";
    const caret = before.indexOf("motf") + 3;
    expect(wordRangeAt(before, caret)?.start).toBeLessThan(caret);
    const patches = buildTypoPatches(before, after, { caret });
    expect(patches).toHaveLength(0);
  });

  it("ne modifie pas un bloc de code", () => {
    const before = "```\nconst typo = 1;\n```\n\nTexte avecc fote.";
    const after = "```\nconst typo = 1;\n```\n\nTexte avec faute.";
    const patches = buildTypoPatches(before, after);
    const prot = collectProtectedRanges(before);
    for (const p of patches) {
      const hitsCode = prot.some(
        (r) => r.start <= p.start && p.end <= r.end && before.slice(r.start, r.start + 3) === "```",
      );
      expect(hitsCode).toBe(false);
    }
    expect(applyPatchesToContent(before, patches)).toBe(after);
  });

  it("ne modifie pas un wikilien", () => {
    const before = "Voir [[MaNote]] et un motf.";
    const after = "Voir [[MaNote]] et un mot.";
    const patches = buildTypoPatches(before, after);
    for (const p of patches) {
      expect(before.slice(p.start, p.end)).not.toContain("[[");
    }
    expect(applyPatchesToContent(before, patches)).toBe(after);
  });
});

describe("correction auto — garde-fous persistants", () => {
  it("reste désactivée par défaut", () => {
    expect(loadAutoTypoFixEnabled()).toBe(false);
  });
});