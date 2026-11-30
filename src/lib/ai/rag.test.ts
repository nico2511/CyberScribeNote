import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("$lib/tauri/api", () => ({
  invoke: vi.fn(),
}));

vi.mock("$lib/stores/notifications", () => ({
  notify: vi.fn(),
}));

import { invoke } from "$lib/tauri/api";
import { notify } from "$lib/stores/notifications";
import { fetchRagContext, isBenignRagError } from "./rag";

describe("isBenignRagError", () => {
  it("treats missing index as benign", () => {
    expect(
      isBenignRagError(
        "Index RAG absent — lancez « Indexer le vault » dans Réglages.",
      ),
    ).toBe(true);
  });

  it("treats real failures as actionable", () => {
    expect(isBenignRagError("Ollama embeddings inaccessible : connection refused")).toBe(
      false,
    );
  });
});

describe("fetchRagContext", () => {
  beforeEach(() => {
    vi.mocked(invoke).mockReset();
    vi.mocked(notify).mockReset();
  });

  it("returns empty for short queries without calling invoke", async () => {
    const out = await fetchRagContext("court");
    expect(out).toEqual({ context: "", sources: [], sourceRefs: [] });
    expect(invoke).not.toHaveBeenCalled();
  });

  it("returns empty on benign missing-index error", async () => {
    vi.mocked(invoke).mockRejectedValue(
      "Index RAG absent — lancez « Indexer le vault » dans Réglages.",
    );
    const out = await fetchRagContext("requête assez longue pour rag");
    expect(out).toEqual({ context: "", sources: [], sourceRefs: [] });
    expect(notify).not.toHaveBeenCalled();
  });

  it("notifies on real RAG failures but continues without context", async () => {
    vi.mocked(invoke).mockRejectedValue("Ollama embeddings inaccessible : timed out");
    const out = await fetchRagContext("requête assez longue pour rag");
    expect(out).toEqual({ context: "", sources: [], sourceRefs: [] });
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        key: "rag-query-error",
        kind: "warning",
        title: "Recherche RAG",
      }),
    );
  });

  it("extracts unique source titles from hits", async () => {
    vi.mocked(invoke).mockResolvedValue([
      { path: "a.md", title: "Note A", text: "excerpt a", score: 0.9 },
      { path: "b.md", title: "Note B", text: "excerpt b", score: 0.8 },
      { path: "a.md", title: "Note A", text: "excerpt a2", score: 0.7 },
    ]);
    const out = await fetchRagContext("requête assez longue pour rag");
    expect(out.sources).toEqual(["Note A", "Note B"]);
    expect(out.sourceRefs).toHaveLength(3);
    expect(out.sourceRefs[0]?.path).toBe("a.md");
    expect(out.sourceRefs[0]?.excerpt).toBe("excerpt a");
    expect(out.context).toContain("Note A");
    expect(out.context).toContain("=== CONTEXTE");
  });
});