import { describe, expect, it } from "vitest";
import type { VaultEntry } from "$lib/types";
import { computeBacklinks } from "./backlinks";

const entries: VaultEntry[] = [
  {
    name: "a.md",
    path: "a.md",
    isDir: false,
  },
  {
    name: "b.md",
    path: "b.md",
    isDir: false,
  },
];

describe("computeBacklinks", () => {
  it("liste les notes qui pointent vers la cible", () => {
    const map = new Map<string, string>([
      ["a.md", "Voir [[Cible]] ici"],
      ["b.md", "Sans lien"],
    ]);
    const hits = computeBacklinks("Cible", entries, map);
    expect(hits).toEqual([{ path: "a.md", title: "a" }]);
  });

  it("exclut la note courante", () => {
    const map = new Map<string, string>([["a.md", "[[Cible]]"]]);
    expect(computeBacklinks("Cible", entries, map, "a.md")).toEqual([]);
  });
});