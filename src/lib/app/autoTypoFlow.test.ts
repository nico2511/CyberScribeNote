import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetInvokeImpl, setInvokeImpl } from "$lib/tauri/api";
import * as scanTypos from "$lib/note/scanTypos";
import * as autoTypo from "$lib/ai/autoTypo";
import { aiQueue, resetAiQueue } from "$lib/stores/aiQueue.svelte";
import * as noteSessionStore from "$lib/stores/noteSession.svelte";
import { noteSession } from "$lib/stores/noteSession.svelte";
import {
  canApplyAutoTypoAiCorrection,
  runBatchAutoTypoFix,
  type AutoTypoFlowDeps,
} from "./autoTypoFlow";

function minimalDeps(overrides: Partial<AutoTypoFlowDeps> = {}): AutoTypoFlowDeps {
  return {
    enabled: true,
    activeModel: "test-model",
    ollamaAvailable: true,
    ensureOllamaRunning: vi.fn(async () => true),
    getLastCaret: () => 0,
    setLastCaret: vi.fn(),
    setEditorCursor: vi.fn(),
    scheduleAutoSave: vi.fn(),
    scheduleFullTypoScan: vi.fn(),
    scheduleNoteScan: vi.fn(),
    showNotice: vi.fn(),
    proactiveStatus: { value: "" },
    ...overrides,
  };
}

describe("canApplyAutoTypoAiCorrection", () => {
  beforeEach(() => {
    noteSession.selectedPath = "a.md";
    noteSession.aiEpoch = 3;
    noteSession.content = "frase avec fote";
  });

  it("refuse si la note active a changé", () => {
    expect(canApplyAutoTypoAiCorrection(3, "a.md", 0, 15, "frase avec fote")).toBe(true);
    noteSession.selectedPath = "b.md";
    expect(canApplyAutoTypoAiCorrection(3, "a.md", 0, 15, "frase avec fote")).toBe(false);
  });

  it("refuse si l'epoch IA a changé", () => {
    noteSession.aiEpoch = 4;
    expect(canApplyAutoTypoAiCorrection(3, "a.md", 0, 15, "frase avec fote")).toBe(false);
  });

  it("refuse si la ligne a été modifiée pendant la requête", () => {
    noteSession.content = "frase avec fautes";
    expect(canApplyAutoTypoAiCorrection(3, "a.md", 0, 15, "frase avec fote")).toBe(false);
  });
});

describe("runBatchAutoTypoFix — course asynchrone IA", () => {
  let releaseOllama!: () => void;
  let ollamaCalled: ReturnType<typeof vi.fn<() => void>>;

  beforeEach(() => {
    resetInvokeImpl();
    resetAiQueue();
    noteSession.selectedPath = "a.md";
    noteSession.content = "frase avec fote";
    noteSession.savedContent = noteSession.content;
    noteSession.aiEpoch = 1;
    noteSession.dirty = false;

    vi.spyOn(autoTypo, "autoFixAllTypoLines").mockImplementation((content, caret = 0) => ({
      content,
      count: 0,
      caret,
    }));
    vi.spyOn(autoTypo, "lineNeedsAiTypoFix").mockReturnValue(true);
    vi.spyOn(scanTypos, "scanBodyTypoLines").mockReturnValue([
      { start: 0, end: 15, text: "frase avec fote" },
    ]);
    vi.spyOn(scanTypos, "bodyHasTypoLines").mockReturnValue(false);

    const ollamaPending = new Promise<void>((resolve) => {
      releaseOllama = resolve;
    });
    ollamaCalled = vi.fn<() => void>();

    setInvokeImpl((async (cmd) => {
      if (cmd !== "ollama_transform_note") throw new Error(cmd);
      ollamaCalled();
      await ollamaPending;
      return "phrase avec faute";
    }) as Parameters<typeof setInvokeImpl>[0]);
  });

  afterEach(() => {
    releaseOllama?.();
    vi.restoreAllMocks();
  });

  it("n'écrit pas dans une autre note si l'utilisateur change de note pendant Ollama", async () => {
    const deps = minimalDeps();
    const flow = runBatchAutoTypoFix(deps);

    await vi.waitFor(() => expect(ollamaCalled).toHaveBeenCalled());

    noteSession.selectedPath = "b.md";
    noteSession.content = "contenu de la note B";
    noteSession.aiEpoch = 2;
    releaseOllama();
    await flow;

    expect(noteSession.content).toBe("contenu de la note B");
    expect(aiQueue.aiSuggestions).toHaveLength(0);
  });

  it("n'exécute pas la passe auto tant qu'une suggestion manuelle est en attente", async () => {
    aiQueue.aiSuggestions = [
      {
        id: "manual-1",
        action: "custom",
        label: "Clarifier",
        scope: "note",
        proposedText: "x",
        originalText: "y",
        source: "manual",
      },
    ];
    const deps = minimalDeps();
    await runBatchAutoTypoFix(deps);
    expect(ollamaCalled).not.toHaveBeenCalled();
  });

  it("délègue la correction locale aux patchs éditeur", async () => {
    vi.spyOn(noteSessionStore, "persistNote").mockResolvedValue(undefined);
    vi.spyOn(autoTypo, "lineNeedsAiTypoFix").mockReturnValue(false);
    vi.spyOn(scanTypos, "scanBodyTypoLines").mockReturnValue([]);
    vi.spyOn(autoTypo, "autoFixAllTypoLines").mockImplementation((content, caret = 0) => ({
      content: content.replace("fote", "faute"),
      count: 1,
      caret,
    }));
    const applyTextPatches = vi.fn((patches: { start: number; end: number; insert: string }[]) => {
      expect(patches.length).toBeGreaterThan(0);
      noteSession.content = "frase avec faute";
      return patches.length;
    });
    const deps = minimalDeps({ applyTextPatches });
    await runBatchAutoTypoFix(deps);
    expect(applyTextPatches).toHaveBeenCalledOnce();
    expect(noteSession.content).toBe("frase avec faute");
  });

  it("ne remplace pas la ligne si l'utilisateur l'a modifiée pendant Ollama", async () => {
    const deps = minimalDeps();
    const flow = runBatchAutoTypoFix(deps);

    await vi.waitFor(() => expect(ollamaCalled).toHaveBeenCalled());

    noteSession.content = "frase avec fautes";
    releaseOllama();
    await flow;

    expect(noteSession.content).toBe("frase avec fautes");
    expect(aiQueue.aiSuggestions).toHaveLength(0);
  });
});