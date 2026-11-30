import { wikilinkTargets } from "$lib/ai/skills";
import type { VaultEntry } from "$lib/types";
import { flattenNotes, noteStem } from "./wikilinks";
import { normalizeWikilinkTitle } from "./wikilinkEditor";

export interface BacklinkHit {
  path: string;
  title: string;
}

/** Rétroliens : notes du vault dont le contenu cite la note cible via [[…]]. */
export function computeBacklinks(
  targetTitle: string,
  entries: VaultEntry[],
  contentsByPath: ReadonlyMap<string, string>,
  excludePath?: string | null,
): BacklinkHit[] {
  const target = normalizeWikilinkTitle(targetTitle);
  if (!target) return [];
  const hits: BacklinkHit[] = [];
  for (const note of flattenNotes(entries)) {
    if (excludePath && note.path === excludePath) continue;
    const body = contentsByPath.get(note.path) ?? "";
    if (!body.trim()) continue;
    const links = wikilinkTargets(body);
    if (links.some((l) => normalizeWikilinkTitle(l) === target)) {
      hits.push({ path: note.path, title: noteStem(note.path) });
    }
  }
  return hits.sort((a, b) => a.title.localeCompare(b.title, "fr"));
}