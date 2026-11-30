import { describe, expect, it, vi } from "vitest";
import type { AiSuggestion } from "$lib/types";
import type { SkillId } from "$lib/ai/skills";
import { runSkillSequence } from "./skillPlan";

function stubSuggestion(
  partial: Partial<AiSuggestion> & Pick<AiSuggestion, "id" | "proposedText">,
): AiSuggestion {
  return {
    action: "custom",
    label: "Étape",
    scope: "note",
    originalText: "",
    ...partial,
  };
}

describe("runSkillSequence", () => {
  it("annonce le plan puis enchaîne les skills", async () => {
    const seen: string[] = [];
    const statuses: string[] = [];
    await runSkillSequence(
      ["brief", "tags"],
      async (id) => {
        seen.push(id);
      },
      (message) => statuses.push(message),
      { initialContent: "# Note\n\nCorps" },
    );
    expect(statuses).toEqual(["Je lance Brief puis Tags."]);
    expect(seen).toEqual(["brief", "tags"]);
  });

  it("passe un contenu chaîné replace puis append", async () => {
    const chainedSeen: string[] = [];
    await runSkillSequence(
      ["clarify", "brief"] as SkillId[],
      async (id, ctx) => {
        chainedSeen.push(ctx.chainedContent);
        if (id === "clarify") {
          return stubSuggestion({
            id: "s1",
            applyMode: "replace",
            proposedText: "# Doc\n\nCorps clarifié",
            originalText: ctx.chainedContent,
            planStepIndex: ctx.stepIndex,
          });
        }
        return stubSuggestion({
          id: "s2",
          applyMode: "append",
          proposedText: "## Brief\n\n- point",
          originalText: ctx.chainedContent,
        });
      },
      undefined,
      { initialContent: "# Doc\n\nCorps initial" },
    );
    expect(chainedSeen[0]).toBe("# Doc\n\nCorps initial");
    expect(chainedSeen[1]).toContain("Corps clarifié");
  });

  it("s'arrête proprement si shouldAbort est vrai avant une étape", async () => {
    const seen: SkillId[] = [];
    const abort = vi.fn()
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    const result = await runSkillSequence(
      ["brief", "tags", "related"] as SkillId[],
      async (id, ctx) => {
        seen.push(id);
        return stubSuggestion({
          id: `s-${ctx.stepIndex}`,
          proposedText: `${id} ok`,
          applyMode: "append",
        });
      },
      undefined,
      { initialContent: "note", shouldAbort: abort },
    );
    expect(seen).toEqual(["brief"]);
    expect(result.aborted).toBe(true);
    expect(result.produced).toBe(1);
  });
});