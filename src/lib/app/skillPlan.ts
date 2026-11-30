import { combineSkillPlan } from "$lib/ai/skillRouter";
import type { SkillId } from "$lib/ai/skills";
import { simulateVirtualApply } from "$lib/app/applySuggestion";
import type { AiSuggestion } from "$lib/types";

/** Contexte d'une étape dans un plan Enchaîner. */
export type SkillPlanStepContext = {
  planId: string;
  stepIndex: number;
  stepCount: number;
  /** Contenu de note après application virtuelle des étapes précédentes. */
  chainedContent: string;
};

export type RunSkillSequenceOptions = {
  initialContent: string;
  /** Retourne true pour arrêter le plan (ex. annulation stream). */
  shouldAbort?: () => boolean;
};

export type SkillPlanRunner = (
  id: SkillId,
  ctx: SkillPlanStepContext,
) => Promise<AiSuggestion | null | void>;

export function newSkillPlanId(): string {
  return crypto.randomUUID();
}

/** Enchaîne les skills d'un plan sur le contenu simulé étape par étape. */
export async function runSkillSequence(
  ids: readonly SkillId[],
  runSkill: SkillPlanRunner,
  setStatus?: (message: string) => void,
  options?: RunSkillSequenceOptions,
): Promise<{ planId: string; produced: number; aborted: boolean }> {
  if (!ids.length) {
    return { planId: "", produced: 0, aborted: false };
  }

  const planId = newSkillPlanId();
  setStatus?.(combineSkillPlan({ skills: [...ids] }));

  let chained = options?.initialContent ?? "";
  let produced = 0;

  for (let i = 0; i < ids.length; i++) {
    if (options?.shouldAbort?.()) {
      setStatus?.("Plan interrompu — les étapes déjà prêtes restent dans le Compagnon.");
      return { planId, produced, aborted: true };
    }

    const ctx: SkillPlanStepContext = {
      planId,
      stepIndex: i + 1,
      stepCount: ids.length,
      chainedContent: chained,
    };

    const suggestion = await runSkill(ids[i], ctx);
    if (!suggestion) continue;

    produced += 1;
    const next = simulateVirtualApply(chained, suggestion);
    if (next !== null) {
      chained = next;
    }
  }

  return { planId, produced, aborted: false };
}