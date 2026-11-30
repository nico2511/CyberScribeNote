import { describe, expect, it } from "vitest";
import { NOTE_SKILLS } from "./skills";
import {
  SCRIBE_QUICK_FAVORITES,
  catalogCoverage,
  favoriteSkills,
  filterScribeSkills,
  skillIntention,
  skillsByIntention,
} from "./scribeCatalog";

describe("scribeCatalog — couverture des 19 skills", () => {
  it("assigne chaque skill à une intention sans doublon ni perte", () => {
    const { skills, duplicates, missing } = catalogCoverage();
    expect(skills).toHaveLength(19);
    expect(duplicates).toEqual([]);
    expect(missing).toEqual([]);
    expect(new Set(skills).size).toBe(19);
  });

  it("place chaque skill du catalogue dans exactement une intention", () => {
    const grouped = skillsByIntention("");
    const flat = grouped.flatMap((g) => g.skills.map((s) => s.id));
    expect(flat.sort()).toEqual(NOTE_SKILLS.map((s) => s.id).sort());
    expect(new Set(flat).size).toBe(19);
  });

  it("filtre par libellé, hint et intention", () => {
    expect(filterScribeSkills("wikilien").map((s) => s.id)).toContain("wikilinks");
    expect(filterScribeSkills("orthographe").map((s) => s.id)).toContain("proofread");
    expect(filterScribeSkills("synthétiser brief").map((s) => s.id)).toContain("brief");
    expect(filterScribeSkills("zzzz-inexistant")).toHaveLength(0);
  });
});

describe("scribeCatalog — favoris compagnon", () => {
  it("expose trois favoris corriger / reformuler / résumer", () => {
    expect(SCRIBE_QUICK_FAVORITES).toHaveLength(3);
    expect(SCRIBE_QUICK_FAVORITES).toEqual(["proofread", "clarify", "brief"]);
    const labels = favoriteSkills().map((s) => s.label);
    expect(labels).toContain("Relire");
    expect(labels).toContain("Clarifier");
    expect(labels).toContain("Brief");
  });

  it("vérifie l'intention des favoris", () => {
    expect(skillIntention("proofread")).toBe("corriger");
    expect(skillIntention("clarify")).toBe("reecrire");
    expect(skillIntention("brief")).toBe("synthetiser");
  });
});