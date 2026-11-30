import { describe, expect, it } from "vitest";
import type { VaultEntry } from "$lib/types";
import { listVaultFolderPaths, validateImportParentPath } from "./importDestination";

const tree: VaultEntry[] = [
  { name: "projets", path: "projets", isDir: true, children: [{ name: "a.md", path: "projets/a.md", isDir: false }] },
  { name: "inbox.md", path: "inbox.md", isDir: false },
];

describe("importDestination", () => {
  it("liste racine et sous-dossiers", () => {
    expect(listVaultFolderPaths(tree)).toEqual(["", "projets"]);
  });

  it("valide un dossier autorisé", () => {
    const allowed = listVaultFolderPaths(tree);
    expect(validateImportParentPath("projets", allowed)).toBe("projets");
    expect(validateImportParentPath("inconnu", allowed)).toBe("");
    expect(validateImportParentPath("  ", allowed)).toBe("");
  });
});