import { invoke } from "$lib/tauri/api";
import { beginOllamaStream, clearOllamaStream } from "$lib/app/ollamaStream";
import { aiQueue } from "$lib/stores/aiQueue.svelte";

/** Appelle une commande Tauri streamable (requestId) et gère l'aperçu Compagnon. */
export async function invokeOllamaStreamCommand(
  command: string,
  payload: Record<string, unknown>,
  requestId: string,
): Promise<string> {
  beginOllamaStream(requestId);
  try {
    return await invoke<string>(command, { requestId, ...payload });
  } finally {
    clearOllamaStream();
  }
}

export function newAiStreamRequestId(): string {
  return crypto.randomUUID();
}

export function aiStreamWasCancelled(): boolean {
  return aiQueue.streamCancelled;
}