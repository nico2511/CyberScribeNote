import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { invoke } from "$lib/tauri/api";
import { aiQueue } from "$lib/stores/aiQueue.svelte";

export type OllamaStreamEvent = {
  requestId: string;
  chunk: string;
  done: boolean;
  cancelled?: boolean;
  error?: string;
};

export function beginOllamaStream(requestId: string): void {
  aiQueue.activeRequestId = requestId;
  aiQueue.streamPreview = "";
  aiQueue.streamCancelled = false;
  aiQueue.streamPreviewDone = false;
}

export function clearOllamaStream(): void {
  aiQueue.activeRequestId = null;
  aiQueue.streamPreview = "";
  aiQueue.streamCancelled = false;
  aiQueue.streamPreviewDone = false;
}

export async function cancelOllamaStream(): Promise<void> {
  const id = aiQueue.activeRequestId;
  if (!id) return;
  await invoke<boolean>("ollama_cancel_request", { requestId: id });
}

/** Événements Tauri `ollama:stream-chunk` / `ollama:stream-done`. */
export async function registerOllamaStreamListeners(): Promise<UnlistenFn> {
  const unChunk = await listen<OllamaStreamEvent>("ollama:stream-chunk", (event) => {
    if (event.payload.requestId !== aiQueue.activeRequestId) return;
    aiQueue.streamPreview += event.payload.chunk;
  });
  const unDone = await listen<OllamaStreamEvent>("ollama:stream-done", (event) => {
    if (event.payload.requestId !== aiQueue.activeRequestId) return;
    if (event.payload.cancelled) {
      aiQueue.streamCancelled = true;
    }
    aiQueue.streamPreviewDone = true;
  });
  return () => {
    unChunk();
    unDone();
  };
}