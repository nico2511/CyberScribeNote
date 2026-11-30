import { describe, expect, it } from "vitest";
import type { AiSuggestion, VaultEntry } from "$lib/types";
import {
  buildLinkedNoteMarkdown,
  resolveLinkedNoteStem,
} from "./proposalDestinations";
import {
  MAX_SUGGESTION_REVISIONS,
  buildAdjustmentInstruction,
  canReviseSuggestion,
  revisionBadgeLabel,
} from "./proposalIteration";

function mockSuggestion(partial: Partial<AiSuggestion> = {}): AiSuggestion {
  return {
    id: "x",
    action: "reformulate",
    label: "Résumé",
    scope: "note",
    proposedText: "Texte proposé",
    originalText: "Texte source",
    ...partial,
  };
}

const entries: VaultEntry[] = [
  {
    name: "Projet",
    path: "Projet",
    isDir: true,
    children: [
      { name: "Ma note.md", path: "Projet/Ma note.md", isDir: false },
      { name: "Ma note — Résumé.md", path: "Projet/Ma note — Résumé.md", isDir: false },
    ],
  },
];

describe("proposalIteration", () => {
  it("autorise au plus deux ajustements", () => {
    expect(canReviseSuggestion(mockSuggestion({ revisionCount: 0 }))).toBe(true);
    expect(canReviseSuggestion(mockSuggestion({ revisionCount: 1 }))).toBe(true);
    expect(canReviseSuggestion(mockSuggestion({ revisionCount: 2 }))).toBe(false);
    expect(MAX_SUGGESTION_REVISIONS).toBe(2);
  });

  it("affiche un badge discret après ajustement", () => {
    expect(revisionBadgeLabel(mockSuggestion())).toBeNull();
    expect(revisionBadgeLabel(mockSuggestion({ revisionCount: 1 }))).toBe("Ajusté 1/2");
    expect(revisionBadgeLabel(mockSuggestion({ revisionCount: 2 }))).toBe("Ajusté 2/2");
  });

  it("structure l'instruction sans balise ouverte", () => {
    const text = buildAdjustmentInstruction("plus court");
    expect(text).toContain("Consigne d'ajustement");
    expect(text).toContain("plus court");
    expect(text).not.toMatch(/<\/?note>/i);
  });
});

describe("linked note destination", () => {
  it("dérive un nom propre et gère les collisions", () => {
    const stem = resolveLinkedNoteStem(
      "Projet/Ma note.md",
      mockSuggestion({ label: "Résumé" }),
      entries,
      "Projet",
    );
    expect(stem).toBe("Ma note — Résumé (2)");
  });

  it("inclut un wikilien retour vers la note source", () => {
    const md = buildLinkedNoteMarkdown(
      "Projet/Ma note.md",
      mockSuggestion({ proposedText: "Contenu généré." }),
      "Ma note — Résumé",
    );
    expect(md).toContain("[[Ma note]]");
    expect(md).toContain("Contenu généré.");
    expect(md).toContain("title: Ma note — Résumé");
  });
});