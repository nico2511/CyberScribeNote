import { formatSummaryAppendix } from "$lib/ai/languages";
import {
  buildLinkedNoteMarkdown,
  defaultApplyDestination,
  resolveLinkedNoteStem,
  type ApplyDestination,
} from "$lib/ai/proposalDestinations";
import { rebaseSelectionInContent } from "$lib/ai/selectionRebase";
import { parseTagsProposal } from "$lib/ai/skills";
import { repairCorruptedWikilinkMarkdown, mergeBodyMarkdown } from "$lib/markdown/bridge";
import { findPlainTextRangesInMarkdown, locatePlainTextInMarkdown } from "$lib/markdown/plainRange";
import { locateSelectionInContent } from "$lib/note/caret";
import { noteBody, setFrontmatterTags } from "$lib/note/frontmatter";
import { createNote } from "$lib/stores/vaultStore.svelte";
import { parentPath } from "$lib/vault/tree";
import { replaceTextRange } from "$lib/voice/commands";
import { invoke } from "$lib/tauri/api";
import { aiQueue } from "$lib/stores/aiQueue.svelte";
import { noteSession } from "$lib/stores/noteSession.svelte";
import { notify } from "$lib/stores/notifications";
import type { BuddyTip } from "$lib/ai/scribeBuddy";
import type { AiSuggestion, VaultEntry } from "$lib/types";

export type ApplySuggestionDeps = {
  onContentChange: (next: string) => void;
  setEditorCursor: (n: number | null) => void;
  getCaretOffset?: () => number;
  silenceAiHelpers: (ms: number) => void;
  setStatus: (msg: string) => void;
  buddyEnabled: boolean;
  onBuddyApplied: (tip: BuddyTip) => void;
  refreshBuddyTip: () => void;
  vaultEntries?: VaultEntry[];
  onOpenNote?: (path: string) => void | Promise<void>;
};

export type { ApplyDestination };

export type ApplySuggestionOptions = {
  suppressNotify?: boolean;
  suppressBuddy?: boolean;
  suppressStatus?: boolean;
};

export type ApplyPlanResult =
  | { ok: true; appliedCount: number }
  | { ok: false; appliedCount: number; blockedStep?: number; message: string };

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let pos = 0;
  while (true) {
    const idx = haystack.indexOf(needle, pos);
    if (idx < 0) break;
    count++;
    pos = idx + Math.max(1, needle.length);
  }
  return count;
}

/** Retrouve la plage à remplacer, ou null si introuvable / ambigu. */
export function resolveSelectionRange(
  content: string,
  selection: { start: number; end: number; text: string },
): { start: number; end: number } | null {
  const { text, start, end } = selection;
  if (!text) return null;

  if (start >= 0 && end <= content.length && content.slice(start, end) === text) {
    const plainAtOffset = findPlainTextRangesInMarkdown(content, text);
    if (plainAtOffset.length > 1) return null;
    if (plainAtOffset.length === 1) {
      return locatePlainTextInMarkdown(content, text, start);
    }
    return { start, end };
  }

  if (countOccurrences(content, text) > 1) {
    return null;
  }

  const located = locateSelectionInContent(content, selection);
  if (located && content.slice(located.start, located.end) === text) {
    const plainFromLocate = findPlainTextRangesInMarkdown(content, text);
    if (plainFromLocate.length > 1) return null;
    if (plainFromLocate.length === 1) {
      return locatePlainTextInMarkdown(content, text, start);
    }
    return located;
  }

  const markdownRanges = findPlainTextRangesInMarkdown(content, text);
  if (markdownRanges.length > 1) return null;
  if (markdownRanges.length === 1) {
    return locatePlainTextInMarkdown(content, text, start);
  }

  if (countOccurrences(content, text) === 1) {
    if (markdownRanges.length === 1) {
      return locatePlainTextInMarkdown(content, text, start);
    }
    const idx = content.indexOf(text);
    return { start: idx, end: idx + text.length };
  }

  return null;
}

export function resolveSelectionRangeWithRebase(
  content: string,
  selection: { start: number; end: number; text: string },
  paragraphAnchor?: string,
): { start: number; end: number } | null {
  const direct = resolveSelectionRange(content, selection);
  if (direct) return direct;
  return rebaseSelectionInContent(content, selection, paragraphAnchor);
}

export function contentStillMatchesOriginal(content: string, originalText: string): boolean {
  if (!originalText.trim()) return true;
  if (content === originalText) return true;
  return noteBody(content) === originalText;
}

function refuseApply(
  deps: ApplySuggestionDeps,
  message: string,
  title = "Suggestion",
  options?: ApplySuggestionOptions,
) {
  if (!options?.suppressStatus) deps.setStatus(message);
  if (!options?.suppressNotify) {
    notify({ kind: "warning", title, message, key: "apply-suggestion" });
  }
}

/** Applique virtuellement une proposition sur un contenu (chaînage de plan). */
export function simulateVirtualApply(
  content: string,
  suggestion: AiSuggestion,
  destination?: ApplyDestination,
): string | null {
  const mode = destination ?? defaultApplyDestination(suggestion);
  if (mode === "linked-note" || mode === "caret") return null;

  if (suggestion.applyMode === "tags" || suggestion.skillId === "tags") {
    if (!contentStillMatchesOriginal(content, suggestion.originalText)) return null;
    const tags = parseTagsProposal(suggestion.proposedText);
    if (!tags.length) return null;
    return setFrontmatterTags(content, tags);
  }

  const defaultMode = defaultApplyDestination(suggestion);
  const useAppend =
    mode === "append" ||
    (mode !== "replace" &&
      mode !== "caret" &&
      (suggestion.applyMode === "append" ||
        suggestion.action === "summarize" ||
        defaultMode === "append"));
  if (useAppend) {
    const raw = repairCorruptedWikilinkMarkdown(suggestion.proposedText.trim());
    const block = /^##\s+/.test(raw)
      ? `\n\n---\n\n${raw}\n`
      : formatSummaryAppendix(raw, suggestion.label || "Résumé");
    return content + block;
  }

  if (suggestion.selection) {
    const range = resolveSelectionRangeWithRebase(
      content,
      suggestion.selection,
      suggestion.paragraphAnchor,
    );
    if (!range) return null;
    return replaceTextRange(content, range.start, range.end, suggestion.proposedText);
  }

  if (
    suggestion.action === "translate" ||
    suggestion.action === "reformulate" ||
    suggestion.action === "correct" ||
    suggestion.action === "custom"
  ) {
    if (!contentStillMatchesOriginal(content, suggestion.originalText)) return null;
    return mergeBodyMarkdown(content, suggestion.proposedText.trim() + "\n");
  }

  if (!contentStillMatchesOriginal(content, suggestion.originalText)) return null;
  return suggestion.proposedText;
}

export function planSuggestionsForNote(
  planId: string,
  notePath: string | null,
): AiSuggestion[] {
  return aiQueue.aiSuggestions
    .filter((s) => s.planId === planId && (!notePath || !s.notePath || s.notePath === notePath))
    .sort((a, b) => (a.planStepIndex ?? 0) - (b.planStepIndex ?? 0));
}

export function applyPlanSuggestions(
  deps: ApplySuggestionDeps,
  planId: string,
): ApplyPlanResult {
  const notePath = noteSession.selectedPath;
  const steps = planSuggestionsForNote(planId, notePath).filter((s) => s.proposedText.trim());
  if (steps.length < 2) {
    return { ok: false, appliedCount: 0, message: "Plan incomplet — aucune application groupée." };
  }

  const undoPath = notePath;
  const undoContent = noteSession.content;
  const silent: ApplySuggestionOptions = {
    suppressNotify: true,
    suppressBuddy: true,
    suppressStatus: true,
  };
  let applied = 0;

  for (const step of steps) {
    const ok = applySuggestion(deps, step.id, undefined, silent);
    if (!ok) {
      if (applied > 0 && undoPath && noteSession.selectedPath === undoPath) {
        deps.onContentChange(undoContent);
      }
      const total = step.planStepCount ?? steps.length;
      const idx = step.planStepIndex;
      const message = idx
        ? `Étape ${idx}/${total} bloquée — la note ne correspond plus à cette proposition.`
        : "Application du plan interrompue — conflit sur une étape.";
      notify({
        kind: "warning",
        title: "Plan",
        message,
        key: "apply-plan-blocked",
      });
      return {
        ok: false,
        appliedCount: applied,
        blockedStep: idx,
        message,
      };
    }
    applied += 1;
  }

  deps.setStatus(`Plan appliqué (${applied} étapes).`);
  notify({
    kind: "success",
    title: "Plan appliqué",
    message: `${applied} étape${applied === 1 ? "" : "s"} enregistrée${applied === 1 ? "" : "s"} sur la note.`,
    key: "plan-applied-undo",
    durationMs: 10000,
    actions: [
      {
        label: "Annuler",
        onClick: () => {
          if (undoPath && noteSession.selectedPath === undoPath) {
            deps.onContentChange(undoContent);
          }
        },
      },
    ],
  });
  return { ok: true, appliedCount: applied };
}

async function applyToLinkedNote(
  deps: ApplySuggestionDeps,
  suggestion: import("$lib/types").AiSuggestion,
): Promise<boolean> {
  const sourcePath = noteSession.selectedPath;
  if (!sourcePath || !suggestion.proposedText.trim()) {
    deps.setStatus("Impossible de créer la note liée.");
    return false;
  }
  if (!deps.vaultEntries?.length) {
    deps.setStatus("Index du vault indisponible — réessayez.");
    notify({
      kind: "warning",
      title: "Note liée",
      message: "Index du vault indisponible.",
      key: "linked-note",
    });
    return false;
  }

  const folder = parentPath(sourcePath);
  const stem = resolveLinkedNoteStem(
    sourcePath,
    suggestion,
    deps.vaultEntries,
    folder,
  );
  let path: string;
  try {
    path = await createNote(folder, stem);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    deps.setStatus(msg);
    notify({ kind: "warning", title: "Note liée", message: msg, key: "linked-note" });
    return false;
  }

  const markdown = buildLinkedNoteMarkdown(sourcePath, suggestion, stem);
  try {
    await invoke("write_note", { relativePath: path, content: markdown });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    deps.setStatus(msg);
    notify({ kind: "warning", title: "Note liée", message: msg, key: "linked-note" });
    return false;
  }

  aiQueue.aiSuggestions = aiQueue.aiSuggestions.filter((s) => s.id !== suggestion.id);
  deps.setStatus(`Note liée créée : ${stem}`);
  notify({
    kind: "success",
    title: "Note liée créée",
    message: stem,
    key: "linked-note-created",
    durationMs: 10000,
    actions: deps.onOpenNote
      ? [
          {
            label: "Ouvrir",
            onClick: () => {
              void deps.onOpenNote?.(path);
            },
          },
        ]
      : undefined,
  });
  void deps.onOpenNote?.(path);
  return true;
}

function insertAtCaret(deps: ApplySuggestionDeps, text: string): void {
  const offset = Math.min(
    Math.max(0, deps.getCaretOffset?.() ?? noteSession.content.length),
    noteSession.content.length,
  );
  const next = replaceTextRange(noteSession.content, offset, offset, text);
  deps.onContentChange(next);
  deps.setEditorCursor(offset + text.length);
}

export function applySuggestion(
  deps: ApplySuggestionDeps,
  id: string,
  destination?: ApplyDestination,
  options?: ApplySuggestionOptions,
): boolean {
  const suggestion = aiQueue.aiSuggestions.find((s) => s.id === id);
  if (!suggestion) return false;

  const mode = destination ?? defaultApplyDestination(suggestion);
  if (mode === "linked-note") {
    void applyToLinkedNote(deps, suggestion);
    return true;
  }

  const undoPath = noteSession.selectedPath;
  const undoContent = noteSession.content;

  if (
    suggestion.notePath &&
    noteSession.selectedPath &&
    suggestion.notePath !== noteSession.selectedPath
  ) {
    aiQueue.aiSuggestions = aiQueue.aiSuggestions.filter((s) => s.id !== id);
    deps.setStatus("Suggestion d'une autre note — ignorée.");
    return false;
  }

  deps.silenceAiHelpers(
    suggestion.action === "translate" ||
      suggestion.action === "reformulate" ||
      suggestion.action === "custom"
      ? 120000
      : 60000,
  );

  if (suggestion.applyMode === "tags" || suggestion.skillId === "tags") {
    if (!contentStillMatchesOriginal(noteSession.content, suggestion.originalText)) {
      refuseApply(
        deps,
        "La note a changé depuis la proposition de tags — appliquez à nouveau si besoin.",
        "Tags",
        options,
      );
      return false;
    }
    const tags = parseTagsProposal(suggestion.proposedText);
    if (!tags.length) {
      deps.setStatus("Aucun tag valide à appliquer.");
      return false;
    }
    deps.onContentChange(setFrontmatterTags(noteSession.content, tags));
    aiQueue.aiSuggestions = aiQueue.aiSuggestions.filter((s) => s.id !== id);
    if (deps.buddyEnabled && !options?.suppressBuddy) {
      deps.onBuddyApplied({
        id: "applied",
        mood: "ok",
        message: `Tags : ${tags.join(", ")}`,
        priority: 95,
      });
      setTimeout(() => deps.refreshBuddyTip(), 1800);
    }
    if (!options?.suppressStatus) deps.setStatus("Tags appliqués au frontmatter.");
    if (!options?.suppressNotify) {
      notify({
        kind: "success",
        title: "Suggestion appliquée",
        message: "Tags appliqués au frontmatter.",
        key: "suggestion-applied-undo",
        durationMs: 8000,
        actions: [
          {
            label: "Annuler",
            onClick: () => {
              if (undoPath && noteSession.selectedPath === undoPath) {
                deps.onContentChange(undoContent);
              }
            },
          },
        ],
      });
    }
    return true;
  }

  if (mode === "caret") {
    const piece = repairCorruptedWikilinkMarkdown(suggestion.proposedText.trim());
    if (!piece) {
      refuseApply(deps, "Proposition vide — rien à insérer.", "Suggestion", options);
      return false;
    }
    insertAtCaret(deps, piece);
    aiQueue.aiSuggestions = aiQueue.aiSuggestions.filter((s) => s.id !== id);
    if (!options?.suppressStatus) deps.setStatus("Proposition insérée au curseur.");
    if (!options?.suppressNotify) {
      notify({
        kind: "success",
        title: "Suggestion appliquée",
        message: "Texte inséré au curseur.",
        key: "suggestion-applied-undo",
        durationMs: 8000,
        actions: [
          {
            label: "Annuler",
            onClick: () => {
              if (undoPath && noteSession.selectedPath === undoPath) {
                deps.onContentChange(undoContent);
              }
            },
          },
        ],
      });
    }
    return true;
  }

  const defaultMode = defaultApplyDestination(suggestion);
  const useAppend =
    mode === "append" ||
    (mode !== "replace" &&
      mode !== "caret" &&
      (suggestion.applyMode === "append" ||
        suggestion.action === "summarize" ||
        defaultMode === "append"));
  if (useAppend) {
    const raw = repairCorruptedWikilinkMarkdown(suggestion.proposedText.trim());
    const block = /^##\s+/.test(raw)
      ? `\n\n---\n\n${raw}\n`
      : formatSummaryAppendix(raw, suggestion.label || "Résumé");
    deps.setEditorCursor(noteSession.content.length + block.length);
    deps.onContentChange(noteSession.content + block);
  } else if (suggestion.selection) {
    const range = resolveSelectionRangeWithRebase(
      noteSession.content,
      suggestion.selection,
      suggestion.paragraphAnchor,
    );
    if (!range) {
      refuseApply(
        deps,
        "Passage introuvable ou ambigu dans la note — la suggestion n'a pas été appliquée.",
        "Sélection",
        options,
      );
      return false;
    }
    const proposed = suggestion.proposedText;
    deps.onContentChange(
      replaceTextRange(noteSession.content, range.start, range.end, proposed),
    );
    deps.setEditorCursor(range.start + proposed.length);
  } else if (
    suggestion.action === "translate" ||
    suggestion.action === "reformulate" ||
    suggestion.action === "correct" ||
    suggestion.action === "custom"
  ) {
    if (!contentStillMatchesOriginal(noteSession.content, suggestion.originalText)) {
      refuseApply(
        deps,
        "La note a été modifiée depuis la proposition — relancez l'action ou appliquez à nouveau.",
        suggestion.label || "Suggestion",
        options,
      );
      return false;
    }
    const next = mergeBodyMarkdown(noteSession.content, suggestion.proposedText.trim() + "\n");
    deps.setEditorCursor(Math.min(next.length, Math.max(1, suggestion.proposedText.length)));
    deps.onContentChange(next);
  } else {
    if (!contentStillMatchesOriginal(noteSession.content, suggestion.originalText)) {
      refuseApply(
        deps,
        "La note a été modifiée depuis la proposition — relancez l'action ou appliquez à nouveau.",
        suggestion.label || "Suggestion",
        options,
      );
      return false;
    }
    deps.onContentChange(suggestion.proposedText);
    deps.setEditorCursor(Math.min(suggestion.proposedText.length, noteSession.content.length));
  }

  aiQueue.aiSuggestions = aiQueue.aiSuggestions.filter((s) => s.id !== id);
  if (deps.buddyEnabled && !options?.suppressBuddy) {
    deps.onBuddyApplied({
      id: "applied",
      mood: "ok",
      message: "C'est noté.",
      priority: 95,
    });
    setTimeout(() => deps.refreshBuddyTip(), 1800);
  }
  if (!options?.suppressStatus) {
    deps.setStatus(
      suggestion.action === "summarize" ? "Résumé ajouté en fin de note." : "Suggestion appliquée.",
    );
  }
  if (!options?.suppressNotify) {
    notify({
      kind: "success",
      title: "Suggestion appliquée",
      message:
        suggestion.action === "summarize"
          ? "Résumé ajouté en fin de note."
          : "Modification enregistrée sur la note.",
      key: "suggestion-applied-undo",
      durationMs: 8000,
      actions: [
        {
          label: "Annuler",
          onClick: () => {
            if (undoPath && noteSession.selectedPath === undoPath) {
              deps.onContentChange(undoContent);
            }
          },
        },
      ],
    });
  }
  return true;
}