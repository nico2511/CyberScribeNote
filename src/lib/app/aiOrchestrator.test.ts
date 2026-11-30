import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("$lib/tauri/api", () => ({
  invoke: vi.fn(),
}));

vi.mock("$lib/stores/notifications", () => ({
  notify: vi.fn(),
}));

vi.mock("$lib/ai/rag", () => ({
  fetchRagContext: vi.fn(),
}));

import { invoke } from "$lib/tauri/api";
import { notify } from "$lib/stores/notifications";
import { fetchRagContext } from "$lib/ai/rag";
import { contentSoftLimitFromNumCtx } from "$lib/ai/aiStatus";
import { askScribeOnVault, runAiAction, runSkill, type AiOrchestratorDeps } from "./aiOrchestrator";
import { aiQueue, resetAiQueue } from "$lib/stores/aiQueue.svelte";
import { noteSession } from "$lib/stores/noteSession.svelte";

function baseDeps(overrides: Partial<AiOrchestratorDeps> = {}): AiOrchestratorDeps {
  return {
    content: "# Titre\n\nTexte à transformer.",
    selectedPath: "notes/test.md",
    noteContext: "",
    editorSelection: null,
    ollamaAvailable: true,
    activeModel: "llama3.2",
    entries: [],
    ensureOllamaRunning: vi.fn().mockResolvedValue(true),
    openSettings: vi.fn(),
    setStatus: vi.fn(),
    onContentChange: vi.fn(),
    setEditorCursor: vi.fn(),
    setLastCaretOffset: vi.fn(),
    silenceAiHelpers: vi.fn(),
    ...overrides,
  };
}

describe("runAiAction", () => {
  beforeEach(() => {
    resetAiQueue();
    noteSession.selectedPath = "notes/test.md";
    noteSession.aiEpoch = 1;
    vi.mocked(invoke).mockReset();
    vi.mocked(fetchRagContext).mockReset();
    vi.mocked(notify).mockReset();
  });

  it("pushes suggestion for reformulation without writing content directly", async () => {
    vi.mocked(invoke).mockResolvedValue("Texte reformulé plus clair.");
    const onContentChange = vi.fn();
    await runAiAction(baseDeps({ onContentChange }), { action: "reformulate" });
    expect(onContentChange).not.toHaveBeenCalled();
    expect(aiQueue.aiSuggestions).toHaveLength(1);
    expect(aiQueue.aiSuggestions[0].proposedText).toContain("reformulé");
    expect(aiQueue.aiLoading).toBe(false);
  });

  it("propagates RAG sources on summarize", async () => {
    vi.mocked(fetchRagContext).mockResolvedValue({
      context: "=== CONTEXTE ===\nExtrait",
      sources: ["Note liée"],
      sourceRefs: [{ title: "Note liée", path: "liee.md", excerpt: "Extrait" }],
    });
    vi.mocked(invoke).mockImplementation(async (cmd: string) => {
      if (cmd === "ollama_summarize_note_stream") return "Résumé concis en trois phrases.";
      throw new Error(`unexpected ${cmd}`);
    });
    await runAiAction(baseDeps(), { action: "summarize" });
    expect(aiQueue.aiSuggestions).toHaveLength(1);
    expect(aiQueue.aiSuggestions[0]?.sources).toEqual(["Note liée"]);
    expect(aiQueue.aiLoading).toBe(false);
  });

  it("resets aiLoading when invoke fails", async () => {
    vi.mocked(invoke).mockRejectedValue(new Error("Ollama down"));
    await runAiAction(baseDeps(), { action: "translate", translateTo: "en" });
    expect(aiQueue.aiLoading).toBe(false);
    expect(aiQueue.aiSuggestions).toHaveLength(0);
    expect(aiQueue.companionIssues.length).toBeGreaterThan(0);
  });

  it("calls streaming transform command for reformulate", async () => {
    vi.mocked(invoke).mockResolvedValue("Texte reformulé plus clair.");
    await runAiAction(baseDeps(), { action: "reformulate" });
    expect(invoke).toHaveBeenCalledWith(
      "ollama_transform_note_stream",
      expect.objectContaining({ action: "reformulate", requestId: expect.any(String) }),
    );
  });
});

describe("runSkill", () => {
  beforeEach(() => {
    resetAiQueue();
    noteSession.selectedPath = "notes/test.md";
    noteSession.aiEpoch = 1;
    vi.mocked(invoke).mockReset();
    vi.mocked(notify).mockReset();
  });

  it("passes mode: skill.llmMode to ollama_custom_prompt", async () => {
    vi.mocked(invoke).mockResolvedValue("## Décisions\n\n- Point A\n");
    await runSkill(
      baseDeps({
        content: "# CR\n\nNous avons décidé de reporter la livraison au sprint suivant.",
      }),
      "decisions",
    );
    expect(invoke).toHaveBeenCalledWith(
      "ollama_custom_prompt_stream",
      expect.objectContaining({ mode: "derive", requestId: expect.any(String) }),
    );
    expect(aiQueue.aiLoading).toBe(false);
  });

  it("attache planId et originalText chaîné pour une étape de plan", async () => {
    vi.mocked(invoke).mockResolvedValue("- Point A\n- Point B\n");
    const chained = "# Doc\n\nAprès brief";
    const planId = "plan-uuid";
    const suggestion = await runSkill(
      baseDeps({
        content: "# Doc\n\nCorps initial",
      }),
      "keypoints",
      {
        planId,
        stepIndex: 2,
        stepCount: 3,
        chainedContent: chained,
      },
    );
    expect(suggestion?.planId).toBe(planId);
    expect(suggestion?.planStepIndex).toBe(2);
    expect(suggestion?.planStepCount).toBe(3);
    expect(suggestion?.originalText).toBe(chained);
    expect(suggestion?.scope).toContain("étape 2/3");
  });

  it("warns when note content exceeds soft limit before LLM call", async () => {
    const softLimit = contentSoftLimitFromNumCtx(null);
    const longBody = "x".repeat(softLimit + 500);
    vi.mocked(invoke).mockResolvedValue("Texte clarifié.");
    await runSkill(
      baseDeps({
        content: `# Long\n\n${longBody}`,
      }),
      "clarify",
    );
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ key: "ai-truncate", title: "Texte tronqué" }),
    );
    const call = vi.mocked(invoke).mock.calls.find((c) => c[0] === "ollama_custom_prompt_stream");
    const payload = call?.[1] as { content: string; mode: string };
    expect(payload.mode).toBe("transform");
    expect(payload.content.length).toBe(softLimit);
  });
});

describe("askScribeOnVault", () => {
  beforeEach(() => {
    resetAiQueue();
    noteSession.selectedPath = "notes/test.md";
    noteSession.aiEpoch = 1;
    vi.mocked(invoke).mockReset();
    vi.mocked(notify).mockReset();
  });

  const candidates = [
    { path: "notes/a.md", title: "Alpha", snippet: "extrait A" },
    { path: "notes/b.md", title: "Beta", snippet: "extrait B" },
  ];

  it("pousse une proposition avec sources et mode derive", async () => {
    vi.mocked(invoke).mockImplementation(async (cmd: string) => {
      if (cmd === "ollama_custom_prompt_stream") {
        return "## Synthèse\n\nLes notes Alpha et Beta convergent sur le même sujet.";
      }
      throw new Error(`unexpected ${cmd}`);
    });
    const readNote = vi.fn(async (path: string) => `# ${path}\n\nContenu détaillé de ${path}`);
    await askScribeOnVault(
      baseDeps(),
      "Que disent ces notes ?",
      candidates,
      readNote,
    );
    expect(readNote).toHaveBeenCalled();
    expect(invoke).toHaveBeenCalledWith(
      "ollama_custom_prompt_stream",
      expect.objectContaining({ mode: "derive", requestId: expect.any(String) }),
    );
    expect(aiQueue.aiSuggestions).toHaveLength(1);
    expect(aiQueue.aiSuggestions[0]?.vaultScope).toBe(true);
    expect(aiQueue.aiSuggestions[0]?.sources).toContain("Alpha");
    expect(aiQueue.aiLoading).toBe(false);
  });

  it("signale l'absence de notes sans appeler Ollama", async () => {
    await askScribeOnVault(baseDeps(), "Question ?", [], vi.fn());
    expect(invoke).not.toHaveBeenCalled();
    expect(aiQueue.aiSuggestions).toHaveLength(0);
  });

  it("propose Réessayer quand Ollama est hors ligne", async () => {
    const deps = baseDeps({
      ollamaAvailable: false,
      ensureOllamaRunning: vi.fn().mockResolvedValue(false),
    });
    await askScribeOnVault(deps, "Question ?", candidates, vi.fn(async () => "x"));
    expect(aiQueue.companionIssues.length).toBeGreaterThan(0);
    expect(aiQueue.companionIssues[0]?.retry?.kind).toBe("vaultAsk");
    expect(aiQueue.aiLoading).toBe(false);
  });

  it("remet aiLoading après erreur Ollama", async () => {
    vi.mocked(invoke).mockRejectedValue(new Error("Ollama down"));
    await askScribeOnVault(baseDeps(), "Question ?", candidates, vi.fn(async () => "note"));
    expect(aiQueue.aiLoading).toBe(false);
    expect(aiQueue.companionIssues.length).toBeGreaterThan(0);
  });
});