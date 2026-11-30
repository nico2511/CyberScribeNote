/** États affichés sur la pastille IA unifiée. */
export type AiPhase = "offline" | "ready" | "thinking" | "streaming";

export type AiStatusInputs = {
  ollamaAvailable: boolean;
  aiLoading: boolean;
  proactiveLoading: boolean;
  streamPreviewLength?: number;
  activeStream?: boolean;
};

const PHASE_LABELS: Record<AiPhase, string> = {
  offline: "Hors ligne",
  ready: "Prêt",
  thinking: "Réflexion…",
  streaming: "Génération…",
};

/** Estimation prudente : ~3 caractères par token (aligné sur le palier Rust). */
export const CHARS_PER_TOKEN_ESTIMATE = 3;

/** Marge réservée au system prompt, consignes et réponse générée. */
export const PROMPT_RESPONSE_TOKEN_RESERVE = 4_096;

/** Repli conservateur quand `num_ctx` est inconnu (équiv. ~8k tokens utiles). */
export const FALLBACK_NUM_CTX = 8_192;

export function deriveAiPhase(input: AiStatusInputs): AiPhase {
  if (!input.ollamaAvailable) return "offline";
  const streaming =
    input.aiLoading &&
    (input.activeStream === true ||
      (input.streamPreviewLength ?? 0) > 0);
  if (streaming) return "streaming";
  if (input.aiLoading || input.proactiveLoading) return "thinking";
  return "ready";
}

export function formatNumCtxLabel(numCtx: number): string {
  if (!Number.isFinite(numCtx) || numCtx <= 0) return "?";
  if (numCtx >= 1024) {
    const k = numCtx / 1024;
    if (Number.isInteger(k)) return `${k}k`;
    if (k >= 10) return `${Math.round(k)}k`;
    return `${k.toFixed(1).replace(/\.0$/, "")}k`;
  }
  return String(Math.round(numCtx));
}

export function phaseLabel(phase: AiPhase): string {
  return PHASE_LABELS[phase];
}

export type AiStatusBadge = {
  phase: AiPhase;
  label: string;
  title: string;
};

export function buildAiStatusBadge(params: {
  model: string;
  effectiveNumCtx: number | null | undefined;
  phase: AiPhase;
}): AiStatusBadge {
  const model = params.model.trim() || "modèle";
  const ctxPart =
    params.phase === "offline" || params.effectiveNumCtx == null
      ? "ctx ?"
      : `ctx ${formatNumCtxLabel(params.effectiveNumCtx)}`;
  const state = phaseLabel(params.phase);
  const label = `${model} · ${ctxPart} · ${state}`;
  const title =
    params.phase === "offline"
      ? "Ollama hors ligne — ouvre les Réglages pour te connecter."
      : `IA locale : ${model}, fenêtre ${ctxPart.replace(/^ctx /, "")}, ${state}`;
  return { phase: params.phase, label, title };
}

export function resolveAiStatusBadge(
  input: AiStatusInputs & {
    model: string;
    effectiveNumCtx: number | null | undefined;
  },
): AiStatusBadge {
  const phase = deriveAiPhase(input);
  return buildAiStatusBadge({
    model: input.model,
    effectiveNumCtx: input.effectiveNumCtx,
    phase,
  });
}

/**
 * Seuil de caractères pour tronquer le contenu avant envoi à Ollama,
 * dérivé du `num_ctx` effectif du modèle actif.
 */
export function contentSoftLimitFromNumCtx(numCtx: number | null | undefined): number {
  const ctx =
    numCtx != null && Number.isFinite(numCtx) && numCtx > 0
      ? numCtx
      : FALLBACK_NUM_CTX;
  const usableTokens = Math.max(2_048, ctx - PROMPT_RESPONSE_TOKEN_RESERVE);
  return Math.floor(usableTokens * CHARS_PER_TOKEN_ESTIMATE);
}