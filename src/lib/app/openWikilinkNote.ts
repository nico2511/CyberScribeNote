import { notify } from "$lib/stores/notifications";
import { resolveWikilink } from "$lib/vault/wikilinks";
import { suggestNoteFilename } from "$lib/vault/wikilinkEditor";
import type { VaultEntry } from "$lib/types";
import { openSearchPanel, runVaultSearch } from "$lib/stores/searchSession.svelte";

export type OpenNoteDeps = {
  entries: VaultEntry[];
  setStatus: (msg: string) => void;
  openNote: (path: string) => Promise<void>;
  createNote?: (parentPath: string, title: string) => Promise<string | null>;
};

export type OpenWikilinkOptions = {
  /** Affiche une action « Créer la note » si le wikilien est cassé. */
  offerCreate?: boolean;
};

export async function openNoteByWikilinkQuery(
  query: string,
  deps: OpenNoteDeps,
  options?: OpenWikilinkOptions,
): Promise<boolean> {
  const match = resolveWikilink(query, deps.entries);
  if (!match) {
    const msg = `Aucune note trouvée pour « ${query} ».`;
    deps.setStatus(msg);
    const label = suggestNoteFilename(query);
    notify({
      kind: "warning",
      title: "Wikilien introuvable",
      message: msg,
      key: `wikilink-missing-${query}`,
      durationMs: options?.offerCreate && deps.createNote ? 0 : undefined,
      actions:
        options?.offerCreate && deps.createNote
          ? [
              {
                label: `Créer ${label}`,
                onClick: () => {
                  void deps.createNote!("", query.trim()).then((path) => {
                    if (path) void deps.openNote(path);
                  });
                },
              },
            ]
          : undefined,
    });
    if (!options?.offerCreate) {
      openSearchPanel();
      await runVaultSearch(query);
    }
    return false;
  }
  await deps.openNote(match.path);
  deps.setStatus(`Note ouverte : ${match.title}`);
  notify({
    kind: "success",
    title: "Scribe · ouvrir",
    message: `Note ouverte : ${match.title}`,
    key: "voice-cmd",
  });
  return true;
}
