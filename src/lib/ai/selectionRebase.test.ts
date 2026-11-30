import { describe, expect, it } from "vitest";
import { rebaseSelectionInContent, resolveSelectionInDocument } from "./selectionRebase";
import { resolveSelectionRangeWithRebase } from "$lib/app/applySuggestion";

const anchor = "Le chat dort sur le canapé.";
const selection = { start: 3, end: 7, text: "chat" };

describe("rebaseSelectionInContent", () => {
  it("retrouve le passage après insertion dans un paragraphe avant", () => {
    const original = anchor;
    const edited = `Préface ajoutée.\n\n${original}`;
    const range = rebaseSelectionInContent(edited, selection, anchor);
    expect(range).not.toBeNull();
    const excerpt = edited.slice(range!.start, range!.end);
    expect(excerpt).toBe("chat");
  });

  it("retrouve le passage après insertion dans un paragraphe après", () => {
    const original = anchor;
    const edited = `${original}\n\nPost-scriptum.`;
    const range = rebaseSelectionInContent(edited, selection, anchor);
    expect(range).not.toBeNull();
    expect(edited.slice(range!.start, range!.end)).toBe("chat");
  });

  it("fonctionne sur plusieurs paragraphes", () => {
    const para1 = "Introduction du document.";
    const para2 = anchor;
    const para3 = "Conclusion brève.";
    const original = `${para1}\n\n${para2}\n\n${para3}`;
    const edited = `Note en tête.\n\n${original}`;
    const range = rebaseSelectionInContent(edited, selection, anchor);
    expect(range).not.toBeNull();
    expect(edited.slice(range!.start, range!.end)).toBe("chat");
  });

  it("refuse quand le paragraphe ciblé a été modifié", () => {
    const edited = "Le chien court dans le jardin.";
    const range = rebaseSelectionInContent(edited, selection, anchor);
    expect(range).toBeNull();
  });
});

describe("resolveSelectionInDocument", () => {
  it("liste les occurrences avec lignes et extraits", () => {
    const content = "Entête. alpha beta alpha";
    const result = resolveSelectionInDocument(content, { start: 0, end: 5, text: "alpha" });
    expect(result.status).toBe("ambiguous");
    if (result.status === "ambiguous") {
      expect(result.occurrences).toHaveLength(2);
      expect(result.occurrences[0].previewBefore.length).toBeGreaterThan(0);
      expect(result.recommendedIndex).toBeDefined();
    }
  });

  it("résout avec occurrenceIndex", () => {
    const content = "Entête. alpha beta alpha";
    const result = resolveSelectionInDocument(
      content,
      { start: 0, end: 5, text: "alpha" },
      undefined,
      { occurrenceIndex: 0 },
    );
    expect(result.status).toBe("resolved");
    if (result.status === "resolved") {
      expect(content.slice(result.range.start, result.range.end)).toBe("alpha");
    }
  });
});

describe("resolveSelectionRangeWithRebase", () => {
  it("préfère les offsets directs si encore valides", () => {
    const content = anchor;
    const sel = { start: 3, end: 7, text: "chat" };
    expect(resolveSelectionRangeWithRebase(content, sel, anchor)).toEqual({
      start: 3,
      end: 7,
    });
  });
});