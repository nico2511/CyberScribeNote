export type AiHistoryAction = "applied" | "adjusted" | "dismissed";

export interface AiSessionHistoryEntry {
  id: string;
  at: number;
  action: AiHistoryAction;
  targetLabel: string;
  notePath: string | null;
  preview: string;
  fullText?: string;
}

export function truncateHistoryPreview(text: string, max = 120): string {
  const t = text.trim().replace(/\s+/g, " ");
  if (t.length <= max) return t;
  return `${t.slice(0, max - 1)}…`;
}

export function appendAiSessionHistory(
  entries: AiSessionHistoryEntry[],
  partial: Omit<AiSessionHistoryEntry, "id" | "at">,
  max = 40,
): AiSessionHistoryEntry[] {
  const row: AiSessionHistoryEntry = {
    ...partial,
    id: crypto.randomUUID(),
    at: Date.now(),
    preview: truncateHistoryPreview(partial.preview),
  };
  return [row, ...entries].slice(0, max);
}

export function findAiSessionHistoryEntry(
  entries: AiSessionHistoryEntry[],
  id: string,
): AiSessionHistoryEntry | undefined {
  return entries.find((e) => e.id === id);
}