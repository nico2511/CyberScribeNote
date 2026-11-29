import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applySuggestion, type ApplySuggestionDeps } from "$lib/app/applySuggestion";
import { aiQueue, resetAiQueue } from "$lib/stores/aiQueue.svelte";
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