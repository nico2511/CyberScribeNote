import { describe, expect, it } from "vitest";
import {
  detectWikilinkTrigger,
  filterNoteTitlesForWikilink,
  insertWikilinkCompletion,
  suggestNoteFilename,
  wikilinkAtCursor,
  wikilinkTargetExists,
} from "./wikilinkEditor";

describe("wikilinkEditor", () => {
  it("détecte une saisie [[ avec filtre", () => {
    const md = "Voir [[Doc";
    const trig = detectWikilinkTrigger(md, md.length);
    expect(trig).toEqual({ openBracketPos: 5, filter: "Doc" });
  });

  it("ignore un wikilien déjà fermé", () => {
    const md = "Voir [[Note]] puis ";
    expect(detectWikilinkTrigger(md, md.length)).toBeNull();
  });

  it("filtre les titres pour l'autocomplétion", () => {
    const titles = ["Docker", "Documentation", "Daily"];
    expect(filterNoteTitlesForWikilink(titles, "docu")).toEqual(["Documentation"]);
  });

  it("complète proprement un wikilien", () => {
    const md = "Lien [[Do";
    const { next, cursor } = insertWikilinkCompletion(md, 5, md.length, "Docker");
    expect(next).toBe("Lien [[Docker]]");
    expect(cursor).toBe(5 + "[[Docker]]".length);
  });

  it("détecte le wikilien sous le curseur", () => {
    const md = "A [[Ma note]] B";
    const hit = wikilinkAtCursor(md, 8);
    expect(hit?.title).toBe("Ma note");
    expect(hit?.start).toBe(2);
  });

  it("signale un wikilien cassé", () => {
    expect(wikilinkTargetExists("Absente", ["Docker", "Daily"])).toBe(false);
    expect(wikilinkTargetExists("docker", ["Docker"])).toBe(true);
  });

  it("propose un nom de fichier sûr", () => {
    expect(suggestNoteFilename("Projet: test")).toBe("Projet test.md");
  });
});