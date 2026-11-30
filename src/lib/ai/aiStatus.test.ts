import { describe, expect, it } from "vitest";
import {
  buildAiStatusBadge,
  contentSoftLimitFromNumCtx,
  deriveAiPhase,
  formatNumCtxLabel,
  resolveAiStatusBadge,
} from "./aiStatus";

describe("formatNumCtxLabel", () => {
  it("formate les paliers usuels", () => {
    expect(formatNumCtxLabel(4096)).toBe("4k");
    expect(formatNumCtxLabel(8192)).toBe("8k");
    expect(formatNumCtxLabel(16384)).toBe("16k");
    expect(formatNumCtxLabel(32768)).toBe("32k");
  });

  it("affiche ? pour valeur invalide", () => {
    expect(formatNumCtxLabel(0)).toBe("?");
    expect(formatNumCtxLabel(-1)).toBe("?");
  });
});

describe("deriveAiPhase", () => {
  it("hors ligne sans Ollama", () => {
    expect(
      deriveAiPhase({
        ollamaAvailable: false,
        aiLoading: false,
        proactiveLoading: false,
      }),
    ).toBe("offline");
  });

  it("prêt quand Ollama joignable et inactif", () => {
    expect(
      deriveAiPhase({
        ollamaAvailable: true,
        aiLoading: false,
        proactiveLoading: false,
      }),
    ).toBe("ready");
  });

  it("réflexion pendant chargement sans flux", () => {
    expect(
      deriveAiPhase({
        ollamaAvailable: true,
        aiLoading: true,
        proactiveLoading: false,
        streamPreviewLength: 0,
        activeStream: false,
      }),
    ).toBe("thinking");
  });

  it("génération quand le flux a commencé", () => {
    expect(
      deriveAiPhase({
        ollamaAvailable: true,
        aiLoading: true,
        proactiveLoading: false,
        streamPreviewLength: 12,
      }),
    ).toBe("streaming");
  });

  it("génération avec requête stream active", () => {
    expect(
      deriveAiPhase({
        ollamaAvailable: true,
        aiLoading: true,
        proactiveLoading: false,
        activeStream: true,
      }),
    ).toBe("streaming");
  });
});

describe("buildAiStatusBadge", () => {
  it("compose modèle, ctx et état", () => {
    const badge = buildAiStatusBadge({
      model: "llama3.2",
      effectiveNumCtx: 8192,
      phase: "ready",
    });
    expect(badge.label).toBe("llama3.2 · ctx 8k · Prêt");
    expect(badge.phase).toBe("ready");
  });

  it("ctx inconnu hors ligne", () => {
    const badge = resolveAiStatusBadge({
      model: "llama3.2",
      effectiveNumCtx: null,
      ollamaAvailable: false,
      aiLoading: false,
      proactiveLoading: false,
    });
    expect(badge.label).toContain("Hors ligne");
    expect(badge.label).toContain("ctx ?");
  });
});

describe("contentSoftLimitFromNumCtx", () => {
  it("un petit num_ctx avertit plus tôt qu'un grand", () => {
    const small = contentSoftLimitFromNumCtx(4096);
    const large = contentSoftLimitFromNumCtx(32768);
    expect(small).toBeLessThan(large);
    expect(small).toBeLessThan(90_000);
    expect(large).toBeLessThan(90_000);
  });

  it("repli conservateur si ctx inconnu", () => {
    const fallback = contentSoftLimitFromNumCtx(null);
    const eightK = contentSoftLimitFromNumCtx(8192);
    expect(fallback).toBe(eightK);
  });
});