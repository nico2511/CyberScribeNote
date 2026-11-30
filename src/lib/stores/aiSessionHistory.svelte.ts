import type { AiHistoryAction } from "./aiSessionHistory";
import {
  appendAiSessionHistory,
  findAiSessionHistoryEntry,
  truncateHistoryPreview,
  type AiSessionHistoryEntry,
} from "./aiSessionHistory";

export const aiSessionHistoryState = $state({
  entries: [] as AiSessionHistoryEntry[],
});

export function recordAiHistory(
  action: AiHistoryAction,
  opts: {
    targetLabel: string;
    notePath: string | null;
    preview: string;
    fullText?: string;
  },
) {
  aiSessionHistoryState.entries = appendAiSessionHistory(aiSessionHistoryState.entries, {
    action,
    targetLabel: opts.targetLabel,
    notePath: opts.notePath,
    preview: truncateHistoryPreview(opts.preview),
    fullText: opts.fullText,
  });
}

export function replayAiHistoryText(id: string): string | null {
  const row = findAiSessionHistoryEntry(aiSessionHistoryState.entries, id);
  return row?.fullText?.trim() || row?.preview || null;
}