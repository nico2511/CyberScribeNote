import { describe, expect, it } from "vitest";
import {
  instructionIsDerivedOutput,
  instructionRequiresFidelity,
  instructionSkillMode,
  instructionWantsVaultContext,
  isGroundedTransform,
} from "./grounding";
import { buildAiProposal } from "./buildProposal";
import { sanitizeAiOutput } from "./sanitize";

const DOCKER_NOTE = `# Stacks Docker

Sauvegardes pour relancer les services.

\`\`\`yaml
services:
  homepage:
    image: ghcr.io/gethomepage/homepage:latest
    ports:
      - "3000:3000"
    volumes:
      - ./config:/app/config
    restart: unless-stopped
  nginx:
    image: nginx:alpine
    ports:
      - "80:80"
\`\`\`
`;

const RECIPE = `# Tarte aux pommes

## Ingrédients
- farine
- sucre
- beurre
- pommes

## Préparation
Préchauffer le four à 180°C. Faire revenir les pommes.
`;

describe("isGroundedTransform", () => {
  it("accepts a formatted version of the same docker note", () => {
    const formatted = `# Stacks Docker

- [Homepage](#homepage)
- [Nginx](#nginx)

## Homepage

\`\`\`yaml
services:
  homepage:
    image: ghcr.io/gethomepage/homepage:latest
    ports:
      - "3000:3000"
    volumes:
      - ./config:/app/config
    restart: unless-stopped
\`\`\`

## Nginx

\`\`\`yaml
services:
  nginx:
    image: nginx:alpine
    ports:
      - "80:80"
\`\`\`
`;
    expect(isGroundedTransform(DOCKER_NOTE, formatted)).toBe(true);
  });

  it("rejects a cooking recipe in place of docker stacks", () => {
    expect(isGroundedTransform(DOCKER_NOTE, RECIPE)).toBe(false);
  });
});

describe("instruction helpers", () => {
  it("requires fidelity by default", () => {
    expect(instructionRequiresFidelity("Mets en forme les balises markdown")).toBe(true);
    expect(instructionRequiresFidelity("invente une histoire")).toBe(false);
  });

  it("skips fidelity for extraction / list prompts", () => {
    expect(
      instructionRequiresFidelity("Extrais tous les liens et fais-moi une liste"),
    ).toBe(false);
    expect(instructionIsDerivedOutput("sous forme de liste")).toBe(true);
  });

  it("detects explicit vault context requests", () => {
    expect(instructionWantsVaultContext("croise avec mes autres notes")).toBe(true);
    expect(instructionWantsVaultContext("Répare le markdown")).toBe(false);
  });

  it("maps free-form instructions to skill modes", () => {
    expect(instructionSkillMode("Extrais tous les liens")).toBe("derive");
    expect(instructionSkillMode("Structurer le markdown")).toBe("format");
    expect(instructionSkillMode("Rédige un template daily")).toBe("generate");
    expect(instructionSkillMode("Raccourcis en deux phrases")).toBe("transform");
  });
});

describe("sanitizeAiOutput", () => {
  it("does not chop an inner yaml fence when wrapped in markdown", () => {
    const raw = "```markdown\n# Stacks\n\n```yaml\nservices:\n  web:\n    image: nginx\n```\n```";
    const out = sanitizeAiOutput(raw, "custom");
    expect(out).toContain("# Stacks");
    expect(out).toContain("```yaml");
    expect(out).toContain("nginx");
  });

  it("keeps a note that starts with a yaml fence", () => {
    const raw = "```yaml\nservices:\n  web:\n    image: nginx\n```\n\n# Suite";
    expect(sanitizeAiOutput(raw, "custom")).toBe(raw);
  });
});

describe("buildAiProposal custom", () => {
  it("rejects a hallucinated recipe", () => {
    expect(buildAiProposal("custom", DOCKER_NOTE, RECIPE, "Répare le markdown")).toBeNull();
  });

  it("accepts a derived link list from a dense source", () => {
    const bookmarks = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<DL>
  <DT><A HREF="https://github.com/nico2511/CyberScribeNote">CyberScribe</A>
  <DT><A HREF="https://ollama.com/download">Ollama</A>
  <DT><A HREF="https://example.com/docs/guide">Guide docs</A>
</DL>`;
    const list = `- [CyberScribe](https://github.com/nico2511/CyberScribeNote)
- [Ollama](https://ollama.com/download)
- [Guide docs](https://example.com/docs/guide)`;
    const out = buildAiProposal(
      "custom",
      bookmarks,
      list,
      "Extrais tous les liens sous forme de liste",
    );
    expect(out).toContain("https://ollama.com/download");
    expect(out).toContain("CyberScribe");
  });

  it("unwraps a TOC accidentally put in a code fence", () => {
    const raw = `# Stacks Docker

\`\`\`
- [Homepage](#homepage)
- [Nginx](#nginx)
\`\`\`

\`\`\`yaml
services:
  homepage:
    image: ghcr.io/gethomepage/homepage:latest
    restart: unless-stopped
  nginx:
    image: nginx:alpine
\`\`\`
`;
    const out = buildAiProposal("custom", DOCKER_NOTE, raw, "Mets en forme les balises markdown");
    expect(out).toBeTruthy();
    expect(out).toContain("- [Homepage](#homepage)");
    expect(out).not.toMatch(/```\n- \[Homepage\]/);
    expect(out).toContain("```yaml");
  });
});
