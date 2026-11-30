import { invoke } from "$lib/tauri/api";
import { autoFixAllTypoLines, lineNeedsAiTypoFix } from "$lib/ai/autoTypo";
import { buildAiProposal } from "$lib/ai/buildProposal";
import { finalizeCorrection } from "$lib/ai/localCorrect";
import { isFaithfulCorrection } from "$lib/ai/faithful";
import { hasMeaningfulDiff } from "$lib/ai/textDiff";
import { buildTypoPatches } from "$lib/ai/typoPatches";
import type { TextRangePatch } from "$lib/ai/typoPatches";
import { scanBodyTypoLines, bodyHasTypoLines } from "$lib/note/scanTypos";
import type { ParagraphSpan } from "$lib/note/paragraph";
import { aiQueue, pushSuggestion, stillCurrentAiRequest } from "$lib/stores/aiQueue.svelte";
import { noteSession, persistNote } from "$lib/stores/noteSession.svelte";
import { voiceSession } from "$lib/stores/voiceSession.svelte";

export type AutoTypoFlowDeps = {
  enabled: boolean;
  activeModel: string;
  ollamaAvailable: boolean;
  ensureOllamaRunning: (silent?: boolean) => Promise<boolean>;
  getLastCaret: () => number;
  setLastCaret: (n: number) => void;
  setEditorCursor: (n: number | null) => void;
  scheduleAutoSave: () => void;
  scheduleFullTypoScan: (delayMs?: number) => void;
  scheduleNoteScan: (delayMs?: number) => void;
  showNotice: (detail: string) => void;
  proactiveStatus: { value: string };
  applyTextPatches?: (patches: TextRangePatch[]) => number;
};

let busy = false;
let noticeTimer: ReturnType<typeof setTimeout> | null = null;

function hasPendingManualAiSuggestions(): boolean {
  return aiQueue.aiSuggestions.some((s) => s.source === "manual");
}

/** Garde-fous avant d'appliquer ou de proposer une correction IA asynchrone. */
export function canApplyAutoTypoAiCorrection(
  epochAtStart: number,
  pathAtStart: string | null,
  spanStart: number,
  spanEnd: number,
  lineTextAtStart: string,
): boolean {
  if (!stillCurrentAiRequest(epochAtStart, pathAtStart)) return false;
  return noteSession.content.slice(spanStart, spanEnd) === lineTextAtStart;
}

export function createAutoTypoNotice(showStatus: (msg: string) => void, getStatus: () => string) {
  return (detail: string) => {
    showStatus(detail);
    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => {
      if (getStatus() === detail) showStatus("");
    }, 3500);
  };
}

async function tryAiAutoTypoFix(
  deps: AutoTypoFlowDeps,
  span: ParagraphSpan,
  baseContent?: string,
): Promise<boolean> {
  if (!deps.enabled) return false;
  if (hasPendingManualAiSuggestions()) return false;

  const body = baseContent ?? noteSession.content;
  const lineText = body.slice(span.start, span.end);
  if (!lineNeedsAiTypoFix(lineText)) return false;

  const epochAtStart = noteSession.aiEpoch;
  const pathAtStart = noteSession.selectedPath;
  const lineTextAtStart = lineText;

  try {
    if (!deps.ollamaAvailable) {
      const ok = await deps.ensureOllamaRunning(true);
      if (!ok) return false;
    }

    deps.showNotice("Analyse de la phrase pour corriger les fautes…");
    const corrected = await invoke<string>("ollama_transform_note", {
      action: "correct",
      content: lineText,
      model: deps.activeModel,
      noteContext: null,
      targetLanguage: null,
      ragContext: null,
    });
    const proposal =
      buildAiProposal("correct", lineText, corrected) ??
      (() => {
        const merged = finalizeCorrection(lineText, corrected);
        if (hasMeaningfulDiff(lineText, merged) && isFaithfulCorrection(lineText, merged)) {
          return merged;
        }
        return null;
      })();
    if (!proposal) return false;

    if (
      !canApplyAutoTypoAiCorrection(epochAtStart, pathAtStart, span.start, span.end, lineTextAtStart)
    ) {
      return false;
    }

    pushSuggestion({
      action: "correct",
      label: "Correction orthographique",
      scope: "passage fautif",
      source: "proactive",
      proposedText: proposal,
      originalText: lineTextAtStart,
      notePath: pathAtStart ?? undefined,
      selection: { start: span.start, end: span.end, text: lineTextAtStart },
    });
    deps.showNotice("Correction proposée — appliquez ou ignorez.");
    return true;
  } catch {
    return false;
  }
}

async function runAiTypoFixPass(deps: AutoTypoFlowDeps, baseContent?: string): Promise<void> {
  if (!deps.enabled || !noteSession.selectedPath) return;

  for (let attempt = 0; attempt < 5; attempt++) {
    const body = baseContent ?? noteSession.content;
    const lines = scanBodyTypoLines(body).filter((line) => {
      const text = body.slice(line.start, line.end);
      return lineNeedsAiTypoFix(text);
    });
    if (!lines.length) break;

    const line = lines[0];
    const text = body.slice(line.start, line.end);
    const contentBeforeAi = noteSession.content;
    const applied = await tryAiAutoTypoFix(deps, { ...line, text }, body);
    if (!applied) break;
    if (noteSession.content === contentBeforeAi) break;
    baseContent = noteSession.content;
  }
}

export async function runBatchAutoTypoFix(deps: AutoTypoFlowDeps): Promise<void> {
  if (!deps.enabled || !noteSession.selectedPath || busy) return;
  if (hasPendingManualAiSuggestions()) return;
  if (voiceSession.status.recording || voiceSession.status.transcribing) return;
  busy = true;

  const epochAtStart = noteSession.aiEpoch;
  const pathAtStart = noteSession.selectedPath;

  try {
    aiQueue.aiSuggestions = aiQueue.aiSuggestions.filter(
      (s) => !(s.action === "correct" && s.source === "proactive"),
    );

    const before = noteSession.content;
    const caretBefore = deps.getLastCaret();
    const { content: next, count } = autoFixAllTypoLines(noteSession.content, caretBefore);
    let working = noteSession.content;
    if (count > 0 && next !== before) {
      if (!stillCurrentAiRequest(epochAtStart, pathAtStart)) return;
      const patches = buildTypoPatches(before, next, { caret: caretBefore });
      const applied = patches.length > 0 ? (deps.applyTextPatches?.(patches) ?? 0) : 0;
      if (applied > 0) {
        working = noteSession.content;
        noteSession.dirty = working !== noteSession.savedContent;
        deps.scheduleAutoSave();
        if (noteSession.selectedPath) await persistNote(noteSession.selectedPath, working);
        deps.showNotice(
          `✓ ${applied} faute${applied > 1 ? "s" : ""} corrigée${applied > 1 ? "s" : ""} automatiquement`,
        );
      }
    }
    await runAiTypoFixPass(deps, working);
    deps.proactiveStatus.value = bodyHasTypoLines(noteSession.content)
      ? "Certaines fautes nécessitent une correction manuelle."
      : count > 0
        ? "Fautes corrigées."
        : "";
  } finally {
    busy = false;
  }
}

export function isAutoTypoBusy(): boolean {
  return busy;
}
