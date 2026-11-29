/** Modèles Ollama réservés aux embeddings (RAG) — exclus du sélecteur de modèle texte. */
export function isEmbeddingModel(name: string): boolean {
  const n = name.toLowerCase();
  if (n.includes("embed")) return true;
  if (n.includes("nomic-embed")) return true;
  if (n.includes("mxbai-embed")) return true;
  if (n.includes("bge-") || n.startsWith("bge:")) return true;
  if (n.includes("snowflake-arctic-embed")) return true;
  if (n.includes("all-minilm")) return true;
  if (n.includes("paraphrase-multilingual")) return true;
  if (n.includes("e5-") || n.startsWith("e5:")) return true;
  return false;
}

export function chatModelsFromInstalled(models: string[]): string[] {
  return models.filter((m) => !isEmbeddingModel(m));
}

export function isChatModelInstalled(modelId: string, models: string[]): boolean {
  if (!modelId.trim()) return false;
  return models.some((m) => m === modelId || m.startsWith(`${modelId}:`));
}