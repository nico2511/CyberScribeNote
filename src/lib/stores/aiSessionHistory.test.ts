import { describe, expect, it } from "vitest";
import { appendAiSessionHistory, findAiSessionHistoryEntry, truncateHistoryPreview } from "./aiSessionHistory";

describe("aiSessionHistory", () => {
  it("tronque les aperçus longs", () => {
    const long = "a".repeat(200);
    expect(truncateHistoryPreview(long).length).toBeLessThanOrEqual(120);
  });

  it("empile et borne le journal", () => {
    let rows = appendAiSessionHistory([], {
      action: "applied",
      targetLabel: "Résumé",
      notePath: "n.md",
      preview: "texte",
    });
    rows = appendAiSessionHistory(rows, {
      action: "dismissed",
      targetLabel: "Tags",
      notePath: "n.md",
      preview: "autre",
    });
    expect(rows).toHaveLength(2);
    expect(rows[0].action).toBe("dismissed");
    expect(findAiSessionHistoryEntry(rows, rows[1].id)?.action).toBe("applied");
  });
});