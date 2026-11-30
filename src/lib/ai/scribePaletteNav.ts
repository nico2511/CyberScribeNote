import type { SkillId } from "./skills";
import { filterScribeSkills } from "./scribeCatalog";
import {
  clampSearchHighlight,
  defaultSearchHighlight,
  moveSearchHighlight,
} from "$lib/stores/searchListNav";

export type PaletteSelectableKind = "brain" | "freePrompt" | "skill";

export interface PaletteSelectableRow {
  id: string;
  kind: PaletteSelectableKind;
  skillId?: SkillId;
  label: string;
  hint?: string;
  /** Exécution IA bloquée (ex. Ollama hors ligne) — la navigation reste possible. */
  iaBlocked?: boolean;
}

const FREE_PROMPT_MIN = 2;

export function paletteSelectableRows(query: string, ollamaAvailable: boolean): PaletteSelectableRow[] {
  const q = query.trim();
  const rows: PaletteSelectableRow[] = [];
  const iaBlocked = !ollamaAvailable;

  if (q.length >= FREE_PROMPT_MIN) {
    rows.push({
      id: "brain",
      kind: "brain",
      label: "Lancer avec le Cerveau (routage auto)",
      hint: q,
      iaBlocked,
    });
    rows.push({
      id: "freePrompt",
      kind: "freePrompt",
      label: "Prompt libre",
      hint: q,
      iaBlocked,
    });
  }

  for (const skill of filterScribeSkills(q)) {
    rows.push({
      id: `skill:${skill.id}`,
      kind: "skill",
      skillId: skill.id,
      label: skill.label,
      hint: skill.hint,
      iaBlocked,
    });
  }

  return rows;
}

export function paletteDefaultIndex(rows: PaletteSelectableRow[]): number {
  return defaultSearchHighlight(rows.length);
}

export function paletteMoveHighlight(current: number, delta: number, rows: PaletteSelectableRow[]): number {
  return moveSearchHighlight(current, delta, rows.length);
}

export function paletteClampIndex(index: number, rows: PaletteSelectableRow[]): number {
  return clampSearchHighlight(index, rows.length);
}

export function paletteRowAtIndex(index: number, rows: PaletteSelectableRow[]): PaletteSelectableRow | null {
  if (index < 0 || index >= rows.length) return null;
  return rows[index] ?? null;
}

export { moveSearchHighlight, clampSearchHighlight, defaultSearchHighlight };