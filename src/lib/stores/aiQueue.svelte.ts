import { withParagraphAnchor } from "$lib/ai/suggestionAnchors";
import type { SelectionOccurrence } from "$lib/ai/selectionRebase";
import type { AiCompanionIssue, AiSuggestion } from "$lib/types";
import { noteSession } from "$lib/stores/noteSession.svelte";

export const aiQueue = $state({
  aiLoading: false,
  aiSuggestions: [] as AiSuggestion[],
  proactiveLoading: false,
  companionOpen: false,
  /** Incrémenté pour forcer l'onglet Propositions dans le Compagnon. */
  companionFocusProposals: 0,
  activeRequestId: null as string | null,
  streamPreview: "",
  streamCancelled: false,
  streamPreviewDone: false,
  companionIssues: [] as AiCompanionIssue[],
  ambiguousSelections: {} as Record<
    string,
    { occurrences: SelectionOccurrence[]; recommendedIndex?: number }
  >,
});

export type AmbiguousSelectionPick = {
  occurrences: SelectionOccurrence[];
  recommendedIndex?: number;
};

let aiQuietUntil = 0;
let aiBusyDepth = 0;

/** Démarre une requête IA (compteur + indicateur compatible avec l'UI existante). */
export function beginAiRequest(options?: { requestId?: string | null }): void {
  aiBusyDepth += 1;
  aiQueue.aiLoading = true;
  if (options?.requestId) {
    aiQueue.activeRequestId = options.requestId;
    aiQueue.streamPreview = "";
    aiQueue.streamCancelled = false;
    aiQueue.streamPreviewDone = false;
  }
}

/** Termine une requête IA ; ne remet activeRequestId à null que si l'id correspond. */
export function endAiRequest(requestId?: string | null): void {
  if (requestId && aiQueue.activeRequestId === requestId) {
    aiQueue.activeRequestId = null;
  }
  aiBusyDepth = Math.max(0, aiBusyDepth - 1);
  if (aiBusyDepth === 0) {
    aiQueue.aiLoading = false;
  }
}

export function silenceAiHelpers(ms = 90000): void {
  aiQuietUntil = Date.now() + ms;
}

export function isAiQuiet(): boolean {
  return Date.now() < aiQuietUntil;
}

export function pushSuggestion(
  partial: Omit<AiSuggestion, "id"> & { id?: string },
  contentForAnchor?: string,
): AiSuggestion {
  const path = partial.notePath ?? noteSession.selectedPath ?? undefined;
  const anchorSource =
    contentForAnchor ?? (partial.selection && !partial.paragraphAnchor ? noteSession.content : undefined);
  const enriched = anchorSource
    ? withParagraphAnchor(anchorSource, { ...partial, notePath: path })
    : partial;
  const suggestion: AiSuggestion = {
    id: partial.id ?? crypto.randomUUID(),
    ...enriched,
    notePath: path,
  };
  aiQueue.aiSuggestions = [
    suggestion,
    ...aiQueue.aiSuggestions.filter((s) => {
      if (s.vaultScope) return true;
      if (s.notePath && s.notePath !== path) return true;
      return !s.notePath || s.notePath === path;
    }),
  ].slice(0, 12);
  return suggestion;
}

export function focusCompanionProposals(): void {
  aiQueue.companionFocusProposals += 1;
}

export function dismissSuggestion(id: string): void {
  clearAmbiguousSelection(id);
  aiQueue.aiSuggestions = aiQueue.aiSuggestions.filter((s) => s.id !== id);
}

export function setAmbiguousSelection(id: string, pick: AmbiguousSelectionPick): void {
  aiQueue.ambiguousSelections = { ...aiQueue.ambiguousSelections, [id]: pick };
}

export function clearAmbiguousSelection(id: string): void {
  if (!aiQueue.ambiguousSelections[id]) return;
  const next = { ...aiQueue.ambiguousSelections };
  delete next[id];
  aiQueue.ambiguousSelections = next;
}

export function ambiguousSelectionFor(id: string): AmbiguousSelectionPick | null {
  return aiQueue.ambiguousSelections[id] ?? null;
}

export function updateSuggestion(
  id: string,
  patch: Partial<Omit<AiSuggestion, "id">>,
): void {
  aiQueue.aiSuggestions = aiQueue.aiSuggestions.map((s) =>
    s.id === id ? { ...s, ...patch } : s,
  );
}

const COMPANION_ISSUE_MAX = 8;

export function pushCompanionIssue(issue: Omit<AiCompanionIssue, "id"> & { id?: string }): void {
  const entry: AiCompanionIssue = {
    id: issue.id ?? crypto.randomUUID(),
    ...issue,
  };
  const path = entry.notePath ?? noteSession.selectedPath ?? undefined;
  aiQueue.companionIssues = [
    { ...entry, notePath: path },
    ...aiQueue.companionIssues.filter((i) => !i.notePath || i.notePath === path),
  ].slice(0, COMPANION_ISSUE_MAX);
  aiQueue.companionOpen = true;
}

export function dismissCompanionIssue(id: string): void {
  aiQueue.companionIssues = aiQueue.companionIssues.filter((i) => i.id !== id);
}

export function clearCompanionIssuesForNote(path: string | null): void {
  if (!path) {
    aiQueue.companionIssues = [];
    return;
  }
  aiQueue.companionIssues = aiQueue.companionIssues.filter(
    (i) => i.notePath && i.notePath !== path,
  );
}

export function clearSuggestionsForNote(path: string | null): void {
  if (!path) {
    aiQueue.aiSuggestions = [];
    return;
  }
  aiQueue.aiSuggestions = aiQueue.aiSuggestions.filter((s) => s.notePath && s.notePath !== path);
}

/** Suggestions visibles pour la note active (les autres restent en mémoire). */
export function suggestionsForActiveNote(path: string | null): AiSuggestion[] {
  const vault = aiQueue.aiSuggestions.filter((s) => s.vaultScope);
  if (!path) return vault;
  return aiQueue.aiSuggestions.filter(
    (s) => s.vaultScope || !s.notePath || s.notePath === path,
  );
}

export function dismissAllSuggestionsForNote(path: string | null): void {
  if (!path) {
    aiQueue.aiSuggestions = [];
    return;
  }
  aiQueue.aiSuggestions = aiQueue.aiSuggestions.filter((s) => s.notePath && s.notePath !== path);
}

export function editorHighlightFromSuggestions(): { start: number; end: number } | null {
  const latest = aiQueue.aiSuggestions.find((s) => s.selection);
  if (!latest?.selection) return null;
  return { start: latest.selection.start, end: latest.selection.end };
}

export function stillCurrentAiRequest(epoch: number, pathAtStart: string | null): boolean {
  return epoch === noteSession.aiEpoch && noteSession.selectedPath === pathAtStart;
}

export function resetAiQueue(): void {
  aiQueue.aiSuggestions = [];
  aiQueue.companionIssues = [];
  aiQueue.ambiguousSelections = {};
  aiQueue.aiLoading = false;
  aiQueue.proactiveLoading = false;
  aiQueue.activeRequestId = null;
  aiQueue.streamPreview = "";
  aiQueue.streamCancelled = false;
  aiQueue.streamPreviewDone = false;
  aiQueue.companionFocusProposals = 0;
  aiQuietUntil = 0;
  aiBusyDepth = 0;
}