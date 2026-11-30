import type { VaultEntry } from "$lib/types";

/** Chemins relatifs des dossiers du vault (racine = ""). */
export function listVaultFolderPaths(entries: VaultEntry[]): string[] {
  const out: string[] = [""];
  const walk = (items: VaultEntry[]) => {
    for (const e of items) {
      if (!e.isDir) continue;
      out.push(e.path);
      if (e.children?.length) walk(e.children);
    }
  };
  walk(entries);
  return [...new Set(out)].sort((a, b) => a.localeCompare(b, "fr"));
}

export function validateImportParentPath(path: string, allowed: string[]): string {
  const normalized = path.trim().replace(/^\/+|\/+$/g, "");
  if (!normalized) return "";
  return allowed.includes(normalized) ? normalized : "";
}

export function formatImportFolderHint(folders: string[]): string {
  const lines = folders.slice(0, 16).map((f) => (f ? f : "(racine du vault)"));
  return `Dossier de destination (relatif au vault).\n\n${lines.join("\n")}\n\nLaisse vide pour la racine.`;
}