import { beforeEach, describe, expect, it, vi } from "vitest";
import { noteSession } from "$lib/stores/noteSession.svelte";
import { processVoiceTranscript, type VoiceTranscriptDeps } from "./voiceTranscriptHandler";

function baseDeps(overrides: Partial<VoiceTranscriptDeps> = {}): VoiceTranscriptDeps {
  return {
    setStatus: vi.fn(),
    silenceAiHelpers: vi.fn(),
    openSearch: vi.fn(),
    runSearch: vi.fn(),
    openNoteByQuery: vi.fn(),
    ensureOllamaRunning: vi.fn().mockResolvedValue(true),
    openSettings: vi.fn(),
    ollamaAvailable: true,
    customPromptFocused: false,
    companionOpen: false,
    appendTranscript: vi.fn(),
    handleAiAction: vi.fn(),
    handleSkill: vi.fn(),
    handleSkillPlan: vi.fn(),
    getEditorSelection: () => null,
    ...overrides,
  };
}

describe("processVoiceTranscript — sélection Scribe", () => {
  beforeEach(() => {
    noteSession.selectedPath = "note.md";
    noteSession.content = "---\n---\n\nTexte de test long.";
  });

  it("transmet la sélection courante aux commandes IA", async () => {
    const handleAiAction = vi.fn().mockResolvedValue(undefined);
    const selection = { start: 10, end: 15, text: "test" };
    await processVoiceTranscript(
      baseDeps({
        handleAiAction,
        getEditorSelection: () => selection,
      }),
      "Scribe, reformule",
    );
    expect(handleAiAction).toHaveBeenCalledWith({
      action: "reformulate",
      translateTo: undefined,
      selection,
    });
  });
});