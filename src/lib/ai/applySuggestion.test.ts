import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applySuggestion,
  applyPlanSuggestions,
  planSuggestionsForNote,
  resolveSelectionRange,
  resolveSelectionRangeWithRebase,
  resolveSelectionWithStatus,
  simulateVirtualApply,
  type ApplySuggestionDeps,
} from "$lib/app/applySuggestion";
import * as notifications from "$lib/stores/notifications";
import { aiQueue, ambiguousSelectionFor, resetAiQueue } from "$lib/stores/aiQueue.svelte";
import { noteSession } from "$lib/stores/noteSession.svelte";
import type { AiSuggestion } from "$lib/types";

function minimalDeps(overrides: Partial<ApplySuggestionDeps> = {}): ApplySuggestionDeps {
  return {
    onContentChange: (next) => {
      noteSession.content = next;
    },
    setEditorCursor: vi.fn(),
    silenceAiHelpers: vi.fn(),
    setStatus: vi.fn(),
    buddyEnabled: false,
    onBuddyApplied: vi.fn(),
    refreshBuddyTip: vi.fn(),
    ...overrides,
  };
}

function pushMockSuggestion(partial: Partial<AiSuggestion> & Pick<AiSuggestion, "id">) {
  const { id, ...rest } = partial;
  const base: AiSuggestion = {
    action: "correct",
    label: "Test",
    scope: "sélection",
    proposedText: "",
    originalText: "",
    ...rest,
    id,
  };
  aiQueue.aiSuggestions = [base];
  return base;
}

describe("applySuggestion — sélection", () => {
  beforeEach(() => {
    resetAiQueue();
    noteSession.selectedPath = "note.md";
    noteSession.content = "Bonjour le monde";
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("remplace quand les offsets correspondent au texte", () => {
    pushMockSuggestion({
      id: "s1",
      proposedText: "Bonsoir le monde",
      originalText: "Bonjour le monde",
      selection: { start: 0, end: 16, text: "Bonjour le monde" },
    });
    const ok = applySuggestion(minimalDeps(), "s1");
    expect(ok).toBe(true);
    expect(noteSession.content).toBe("Bonsoir le monde");
    expect(aiQueue.aiSuggestions).toHaveLength(0);
  });

  it("relocalise quand du texte a été inséré avant la sélection", () => {
    noteSession.content = "Intro\nBonjour le monde";
    const start = "Intro\n".length;
    pushMockSuggestion({
      id: "s2",
      proposedText: "Bonsoir le monde",
      originalText: "Bonjour le monde",
      selection: { start, end: start + 16, text: "Bonjour le monde" },
    });
    const ok = applySuggestion(minimalDeps(), "s2");
    expect(ok).toBe(true);
    expect(noteSession.content).toBe("Intro\nBonsoir le monde");
  });

  it("rebase par paragraphe quand un autre bloc a été ajouté avant", () => {
    const anchor = "Alpha beta gamma";
    noteSession.content = `Entête.\n\n${anchor}`;
    pushMockSuggestion({
      id: "s4",
      proposedText: "BETA",
      originalText: "beta",
      selection: { start: 6, end: 10, text: "beta" },
      paragraphAnchor: anchor,
    });
    const ok = applySuggestion(minimalDeps(), "s4");
    expect(ok).toBe(true);
    expect(noteSession.content).toContain("BETA");
  });

  it("refuse sans modifier la note si le passage a été édité", () => {
    pushMockSuggestion({
      id: "s3",
      proposedText: "Bonsoir",
      originalText: "Bonjour le monde",
      selection: { start: 0, end: 16, text: "Bonjour le monde" },
    });
    noteSession.content = "Bonjour le monda";
    const ok = applySuggestion(minimalDeps(), "s3");
    expect(ok).toBe(false);
    expect(noteSession.content).toBe("Bonjour le monda");
    expect(aiQueue.aiSuggestions).toHaveLength(1);
  });
});

describe("applySuggestion — note entière", () => {
  beforeEach(() => {
    resetAiQueue();
    noteSession.selectedPath = "note.md";
    noteSession.content = "Texte initial";
  });

  it("applique quand le corps n'a pas changé", () => {
    pushMockSuggestion({
      id: "n1",
      action: "reformulate",
      proposedText: "Texte reformulé",
      originalText: "Texte initial",
    });
    const ok = applySuggestion(minimalDeps(), "n1");
    expect(ok).toBe(true);
    expect(noteSession.content).toContain("Texte reformulé");
    expect(aiQueue.aiSuggestions).toHaveLength(0);
  });

  it("refuse quand la note a été modifiée entre-temps", () => {
    pushMockSuggestion({
      id: "n2",
      action: "translate",
      proposedText: "Rewritten text",
      originalText: "Texte initial",
    });
    noteSession.content = "Texte modifié";
    const before = noteSession.content;
    const ok = applySuggestion(minimalDeps(), "n2");
    expect(ok).toBe(false);
    expect(noteSession.content).toBe(before);
    expect(aiQueue.aiSuggestions).toHaveLength(1);
  });
});

describe("applySuggestion — cas limites", () => {
  beforeEach(() => {
    resetAiQueue();
    noteSession.selectedPath = "note.md";
    noteSession.content = "foo bar foo";
  });

  it("expose les occurrences quand le texte dupliqué a glissé", () => {
    noteSession.content = "Préfixe ajouté. alpha beta alpha";
    pushMockSuggestion({
      id: "amb",
      proposedText: "ALPHA beta alpha",
      originalText: "alpha",
      selection: { start: 0, end: 5, text: "alpha" },
    });
    const ok = applySuggestion(minimalDeps(), "amb");
    expect(ok).toBe(false);
    expect(noteSession.content).toBe("Préfixe ajouté. alpha beta alpha");
    const pick = ambiguousSelectionFor("amb");
    expect(pick?.occurrences).toHaveLength(2);
    expect(pick?.occurrences[0].lineNumber).toBe(1);
    expect(typeof pick?.recommendedIndex).toBe("number");
  });

  it("applique uniquement l'occurrence choisie", () => {
    noteSession.content = "Préfixe ajouté. alpha beta alpha";
    pushMockSuggestion({
      id: "amb2",
      proposedText: "ALPHA",
      originalText: "alpha",
      selection: { start: 0, end: 5, text: "alpha" },
    });
    const ok = applySuggestion(minimalDeps(), "amb2", undefined, { occurrenceIndex: 1 });
    expect(ok).toBe(true);
    expect(noteSession.content).toBe("Préfixe ajouté. alpha beta ALPHA");
  });

  it("ignore une suggestion d'une autre note et la retire", () => {
    pushMockSuggestion({
      id: "other",
      notePath: "autre.md",
      proposedText: "x",
      originalText: "foo bar foo",
    });
    const ok = applySuggestion(minimalDeps(), "other");
    expect(ok).toBe(false);
    expect(aiQueue.aiSuggestions).toHaveLength(0);
  });

  it("applique les tags quand le corps n'a pas changé", () => {
    noteSession.content = "---\ntitle: x\n---\n\nCorps";
    pushMockSuggestion({
      id: "tags",
      applyMode: "tags",
      skillId: "tags",
      proposedText: "tags: alpha, beta",
      originalText: noteSession.content,
    });
    const ok = applySuggestion(minimalDeps(), "tags");
    expect(ok).toBe(true);
    expect(noteSession.content).toContain("tags:");
    expect(noteSession.content).toContain("alpha");
  });

  it("refuse les tags si la note a changé", () => {
    noteSession.content = "---\n---\n\nAvant";
    pushMockSuggestion({
      id: "tags2",
      applyMode: "tags",
      proposedText: "tags: a, b",
      originalText: "Avant",
    });
    noteSession.content = "---\n---\n\nAprès";
    const ok = applySuggestion(minimalDeps(), "tags2");
    expect(ok).toBe(false);
  });

  it("append summarize en fin de note", () => {
    noteSession.content = "# Doc\n\nCorps initial";
    pushMockSuggestion({
      id: "sum",
      action: "summarize",
      applyMode: "append",
      proposedText: "Phrase de résumé.",
      originalText: "",
      label: "Résumé",
    });
    const ok = applySuggestion(minimalDeps(), "sum");
    expect(ok).toBe(true);
    expect(noteSession.content).toContain("Phrase de résumé");
    expect(noteSession.content.indexOf("Corps initial")).toBeLessThan(
      noteSession.content.indexOf("Phrase de résumé"),
    );
  });

  it("append mode ajoute un bloc structuré", () => {
    noteSession.content = "# Note\n\nDébut";
    pushMockSuggestion({
      id: "app",
      action: "custom",
      applyMode: "append",
      proposedText: "## Sources\n\n- https://example.test",
      originalText: "",
    });
    const ok = applySuggestion(minimalDeps(), "app");
    expect(ok).toBe(true);
    expect(noteSession.content).toContain("## Sources");
    expect(noteSession.content).toContain("Début");
  });
});

describe("resolveSelectionRange — markdown inline", () => {
  it("retrouve une sélection en gras", () => {
    const content = "Début **gras** fin";
    const range = resolveSelectionRange(content, {
      start: 6,
      end: 10,
      text: "gras",
    });
    expect(range).toEqual({ start: 6, end: 14 });
  });

  it("retrouve une sélection en italique", () => {
    const content = "Avant *italique* après";
    const range = resolveSelectionRange(content, {
      start: 6,
      end: 14,
      text: "italique",
    });
    expect(range).toEqual({ start: 6, end: 16 });
  });

  it("retrouve un wikilien", () => {
    const content = "Voir [[MaNote]] ici";
    const range = resolveSelectionRange(content, {
      start: 5,
      end: 14,
      text: "[[MaNote]]",
    });
    expect(range).not.toBeNull();
    expect(content.slice(range!.start, range!.end)).toBe("[[MaNote]]");
  });

  it("applique sans friction quand l'offset exact pointe encore vers le bon passage", () => {
    const content = "**mot** et encore **mot**";
    const range = resolveSelectionRange(content, { start: 2, end: 5, text: "mot" });
    expect(range).not.toBeNull();
    expect(content.slice(range!.start, range!.end)).toContain("mot");
  });

  it("retourne les occurrences quand le texte dupliqué ne correspond plus à l'offset", () => {
    const content = "Préfixe. alpha beta alpha";
    const status = resolveSelectionWithStatus(content, {
      start: 0,
      end: 5,
      text: "alpha",
    });
    expect(status.status).toBe("ambiguous");
    if (status.status === "ambiguous") {
      expect(status.occurrences).toHaveLength(2);
      expect(status.recommendedIndex).toBeDefined();
    }
  });
});

describe("simulateVirtualApply — plan", () => {
  it("enchaîne replace puis append", () => {
    const base = "# Note\n\nAvant";
    const step1: AiSuggestion = {
      id: "p1",
      action: "custom",
      label: "Clarifier",
      scope: "note",
      proposedText: "# Note\n\nAprès clarifié",
      originalText: base,
      applyMode: "replace",
    };
    const mid = simulateVirtualApply(base, step1);
    expect(mid).toContain("Après clarifié");
    const step2: AiSuggestion = {
      id: "p2",
      action: "custom",
      label: "Brief",
      scope: "append",
      proposedText: "## Brief\n\n- un point",
      originalText: mid!,
      applyMode: "append",
    };
    const end = simulateVirtualApply(mid!, step2);
    expect(end).toContain("Après clarifié");
    expect(end).toContain("Brief");
  });
});

describe("applyPlanSuggestions", () => {
  beforeEach(() => {
    resetAiQueue();
    noteSession.selectedPath = "note.md";
    noteSession.content = "# Doc\n\nCorps";
  });

  it("applique les étapes dans l'ordre et propose un seul toast", () => {
    const notifySpy = vi.spyOn(notifications, "notify");
    const planId = "plan-test";
    aiQueue.aiSuggestions = [
      {
        id: "a1",
        action: "custom",
        label: "Étape 1",
        scope: "note",
        proposedText: "# Doc\n\nCorps remplacé",
        originalText: "# Doc\n\nCorps",
        applyMode: "replace",
        planId,
        planStepIndex: 1,
        planStepCount: 2,
      },
      {
        id: "a2",
        action: "custom",
        label: "Brief",
        scope: "append",
        proposedText: "## Brief\n\n- ligne",
        originalText: "# Doc\n\nCorps remplacé",
        applyMode: "append",
        planId,
        planStepIndex: 2,
        planStepCount: 2,
      },
    ];
    const ok = applyPlanSuggestions(minimalDeps(), planId);
    expect(ok).toEqual({ ok: true, appliedCount: 2 });
    expect(noteSession.content).toContain("Corps remplacé");
    expect(noteSession.content).toContain("Brief");
    expect(aiQueue.aiSuggestions).toHaveLength(0);
    expect(notifySpy).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Plan appliqué", key: "plan-applied-undo" }),
    );
    notifySpy.mockRestore();
  });

  it("restaure la note si une étape ultérieure échoue", () => {
    const planId = "plan-conflict";
    aiQueue.aiSuggestions = [
      {
        id: "b1",
        action: "custom",
        label: "1",
        scope: "note",
        proposedText: "# Doc\n\nOK",
        originalText: "# Doc\n\nCorps",
        applyMode: "replace",
        planId,
        planStepIndex: 1,
        planStepCount: 2,
      },
      {
        id: "b2",
        action: "custom",
        label: "2",
        scope: "note",
        proposedText: "Autre",
        originalText: "inexistant",
        applyMode: "replace",
        planId,
        planStepIndex: 2,
        planStepCount: 2,
      },
    ];
    const before = noteSession.content;
    const result = applyPlanSuggestions(minimalDeps(), planId);
    expect(result.ok).toBe(false);
    expect(noteSession.content).toBe(before);
  });

  it("laisse l'étape 2 applicable après application de l'étape 1", () => {
    const planId = "plan-step";
    aiQueue.aiSuggestions = [
      {
        id: "c1",
        action: "custom",
        label: "1",
        scope: "note",
        applyMode: "replace",
        proposedText: "# Doc\n\nÉtape 1 appliquée",
        originalText: "# Doc\n\nCorps",
        planId,
        planStepIndex: 1,
        planStepCount: 2,
      },
      {
        id: "c2",
        action: "custom",
        label: "2",
        scope: "append",
        applyMode: "append",
        proposedText: "## Suite\n\nfin",
        originalText: "# Doc\n\nÉtape 1 appliquée",
        planId,
        planStepIndex: 2,
        planStepCount: 2,
      },
    ];
    const ok1 = applySuggestion(minimalDeps(), "c1");
    expect(ok1).toBe(true);
    const ok2 = applySuggestion(minimalDeps(), "c2");
    expect(ok2).toBe(true);
    expect(noteSession.content).toContain("Étape 1 appliquée");
    expect(noteSession.content).toContain("Suite");
  });
});

describe("applySuggestion — toast annuler", () => {
  beforeEach(() => {
    resetAiQueue();
    noteSession.selectedPath = "note.md";
    noteSession.content = "Texte de base";
  });

  it("propose un toast Annuler après application réussie", () => {
    const notifySpy = vi.spyOn(notifications, "notify");
    pushMockSuggestion({
      id: "undo1",
      proposedText: "Texte remplacé",
      originalText: "Texte de base",
      action: "reformulate",
    });
    const ok = applySuggestion(minimalDeps(), "undo1");
    expect(ok).toBe(true);
    expect(notifySpy).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Suggestion appliquée",
        actions: expect.arrayContaining([expect.objectContaining({ label: "Annuler" })]),
      }),
    );
    notifySpy.mockRestore();
  });
});