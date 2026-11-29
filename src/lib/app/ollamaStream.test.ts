import { beforeEach, describe, expect, it, vi } from "vitest";
import { aiQueue } from "$lib/stores/aiQueue.svelte";

const listenMock = vi.fn();

vi.mock("@tauri-apps/api/event", () => ({
  listen: listenMock,
}));

vi.mock("$lib/tauri/api", () => ({
  invoke: vi.fn(),
}));

describe("ollamaStream", () => {
  beforeEach(() => {
    aiQueue.activeRequestId = null;
    aiQueue.streamPreview = "";
    aiQueue.streamCancelled = false;
    aiQueue.streamPreviewDone = false;
    listenMock.mockReset();
    listenMock.mockResolvedValue(() => {});
  });

  it("accumule les chunks pour la requête active", async () => {
    let chunkHandler: (event: { payload: { requestId: string; chunk: string } }) => void =
      () => {};
    listenMock.mockImplementation(async (name: string, handler: typeof chunkHandler) => {
      if (name === "ollama:stream-chunk") chunkHandler = handler;
      return () => {};
    });

    const { beginOllamaStream, registerOllamaStreamListeners } = await import("./ollamaStream");
    await registerOllamaStreamListeners();
    beginOllamaStream("req-a");
    chunkHandler({ payload: { requestId: "req-a", chunk: "Bon" } });
    chunkHandler({ payload: { requestId: "req-a", chunk: "jour" } });
    expect(aiQueue.streamPreview).toBe("Bonjour");

    chunkHandler({ payload: { requestId: "other", chunk: "!" } });
    expect(aiQueue.streamPreview).toBe("Bonjour");
  });
});