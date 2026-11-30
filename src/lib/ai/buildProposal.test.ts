import { describe, expect, it } from "vitest";
import { buildAiProposal } from "./buildProposal";
import { NOTE_SKILLS } from "./skills";

const DOCKER_NOTE = `# Stacks Docker

Sauvegardes pour relancer les services.

\`\`\`yaml
services:
  homepage:
    image: ghcr.io/gethomepage/homepage:latest
    ports:
      - "3000:3000"
\`\`\`
`;

const RECIPE = `# Tarte aux pommes

## Ingrédients
- farine
- sucre
`;

describe("buildAiProposal", () => {
  const original = "Le chat dort sur le canapé.";

  it("returns null for correct when AI and local yield no meaningful fix", () => {
    expect(buildAiProposal("correct", original, original)).toBeNull();
  });

  it("accepts a faithful correction", () => {
    const proposed = buildAiProposal("correct", "Le chat dort sur le canape.", "Le chat dort sur le canapé.");
    expect(proposed).toBe("Le chat dort sur le canapé.");
  });

  it("reformulate rejects ungrounded drift", () => {
    expect(buildAiProposal("reformulate", DOCKER_NOTE, RECIPE)).toBeNull();
  });

  it("reformulate accepts grounded rewrite", () => {
    const grounded = "Le félin sommeille sur le sofa.";
    const out = buildAiProposal("reformulate", original, grounded);
    expect(out).toBeTruthy();
  });

  it("translate passes through sanitized output", () => {
    const out = buildAiProposal("translate", original, "The cat sleeps on the couch.");
    expect(out).toContain("cat");
  });

  it("custom respects backendSanitized flag", () => {
    const block = "ligne utile avec url https://x.test/path-long-enough\n";
    const raw = block.repeat(8);
    const strict = buildAiProposal("custom", original, raw, "Liste", { backendSanitized: false });
    const lenient = buildAiProposal("custom", original, raw, "Liste", { backendSanitized: true });
    expect(strict).toBeTruthy();
    expect(lenient).toBeTruthy();
    if (strict && lenient) {
      expect(lenient.length).toBeGreaterThanOrEqual(strict.length);
    }
  });

  it("returns null for custom drift when fidelity is required", () => {
    expect(buildAiProposal("custom", DOCKER_NOTE, RECIPE, "Répare le markdown")).toBeNull();
  });

  it("returns null when cleaned output is empty", () => {
    expect(buildAiProposal("reformulate", original, "   ")).toBeNull();
  });
});

describe("skills clarify / shorten — mode d'application", () => {
  it("utilise replace pour Clarifier et Raccourcir", () => {
    const clarify = NOTE_SKILLS.find((s) => s.id === "clarify");
    const shorten = NOTE_SKILLS.find((s) => s.id === "shorten");
    expect(clarify?.applyMode).toBe("replace");
    expect(shorten?.applyMode).toBe("replace");
  });
});