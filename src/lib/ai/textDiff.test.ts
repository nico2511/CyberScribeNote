import { describe, expect, it } from "vitest";
import { diffWords, hasMeaningfulDiff } from "./textDiff";

describe("hasMeaningfulDiff", () => {
  it("détecte un changement d'accent seul", () => {
    expect(hasMeaningfulDiff("j'ai passé l'ete ici", "j'ai passé l'été ici")).toBe(true);
  });

  it("détecte un changement de casse", () => {
    expect(hasMeaningfulDiff("il habite à paris", "il habite à Paris")).toBe(true);
  });

  it("retourne faux pour un texte identique", () => {
    expect(hasMeaningfulDiff("Ligne stable.", "Ligne stable.")).toBe(false);
  });
});

describe("diffWords", () => {
  it("marque les tokens accentués comme modifiés", () => {
    const segments = diffWords("l'ete", "l'été");
    expect(segments.some((s) => s.kind === "removed")).toBe(true);
    expect(segments.some((s) => s.kind === "added")).toBe(true);
    expect(segments.some((s) => s.kind !== "same")).toBe(true);
  });

  it("marque un changement de casse comme modification", () => {
    const segments = diffWords("ville de paris", "ville de Paris");
    expect(segments.some((s) => s.kind === "removed" && /paris/i.test(s.text))).toBe(true);
    expect(segments.some((s) => s.kind === "added" && s.text.includes("Paris"))).toBe(true);
  });

  it("reste entièrement « same » pour un texte identique", () => {
    const text = "Même contenu mot pour mot.";
    const segments = diffWords(text, text);
    expect(segments.every((s) => s.kind === "same")).toBe(true);
  });
});

describe("diffWords performance", () => {
  it("calcule un diff long en moins de 500 ms", () => {
    const word = "mot";
    const base = Array.from({ length: 3_000 }, (_, i) => `${word}${i}`).join(" ");
    const changed = base.replace(/mot1500\b/, "mot1500modifié");
    const start = performance.now();
    const segments = diffWords(base, changed);
    const elapsed = performance.now() - start;
    expect(segments.some((s) => s.kind !== "same")).toBe(true);
    expect(elapsed).toBeLessThan(500);
  });
});