import { describe, expect, it } from "vitest";
import {
  chatModelsFromInstalled,
  isChatModelInstalled,
  isEmbeddingModel,
} from "./ollamaModels";

describe("isEmbeddingModel", () => {
  it("detects common embedding model ids", () => {
    expect(isEmbeddingModel("nomic-embed-text")).toBe(true);
    expect(isEmbeddingModel("mxbai-embed-large")).toBe(true);
    expect(isEmbeddingModel("bge-m3:latest")).toBe(true);
    expect(isEmbeddingModel("snowflake-arctic-embed:137m")).toBe(true);
    expect(isEmbeddingModel("all-minilm:l6-v2")).toBe(true);
    expect(isEmbeddingModel("paraphrase-multilingual-MiniLM-L12-v2")).toBe(true);
    expect(isEmbeddingModel("e5-large-v2")).toBe(true);
  });

  it("keeps chat models", () => {
    expect(isEmbeddingModel("llama3.2")).toBe(false);
    expect(isEmbeddingModel("qwen2.5:3b")).toBe(false);
    expect(isEmbeddingModel("phi3")).toBe(false);
  });
});

describe("chatModelsFromInstalled", () => {
  it("filters embeddings but keeps chat models", () => {
    const list = ["llama3.2", "nomic-embed-text", "phi3"];
    expect(chatModelsFromInstalled(list)).toEqual(["llama3.2", "phi3"]);
  });
});

describe("isChatModelInstalled", () => {
  it("matches exact id and tag suffix", () => {
    expect(isChatModelInstalled("llama3.2", ["llama3.2:latest"])).toBe(true);
    expect(isChatModelInstalled("missing", ["llama3.2"])).toBe(false);
  });
});