import { NOTE_SKILLS, type NoteSkill, type SkillId } from "./skills";

/** Quatre intentions de la palette Scribe (tous les skills du catalogue). */
export type ScribeIntentionId = "corriger" | "reecrire" | "synthetiser" | "organiser";

export interface ScribeIntention {
  id: ScribeIntentionId;
  label: string;
  subtitle: string;
}

export const SCRIBE_INTENTIONS: ScribeIntention[] = [
  { id: "corriger", label: "Corriger", subtitle: "Orthographe, grammaire, clarté du Markdown" },
  { id: "reecrire", label: "Réécrire", subtitle: "Reformuler, raccourcir, modèles" },
  { id: "synthetiser", label: "Synthétiser", subtitle: "Résumés, plans, titres, points clés" },
  { id: "organiser", label: "Organiser & relier", subtitle: "Tâches, tags, liens, wikiliens" },
];

/** Favoris affichés dans le panneau Compagnon (réduits à trois). */
export const SCRIBE_QUICK_FAVORITES: SkillId[] = ["proofread", "clarify", "brief"];

const INTENTION_BY_SKILL: Record<SkillId, ScribeIntentionId> = {
  proofread: "corriger",
  structure: "corriger",
  clarify: "reecrire",
  shorten: "reecrire",
  template: "reecrire",
  outline: "synthetiser",
  keypoints: "synthetiser",
  brief: "synthetiser",
  plan: "synthetiser",
  title: "synthetiser",
  questions: "synthetiser",
  decisions: "synthetiser",
  folderIndex: "organiser",
  enrich: "organiser",
  tags: "organiser",
  related: "organiser",
  wikilinks: "organiser",
  actions: "organiser",
  sources: "organiser",
};

export function skillIntention(id: SkillId): ScribeIntentionId {
  return INTENTION_BY_SKILL[id];
}

export function intentionMeta(id: ScribeIntentionId): ScribeIntention {
  const hit = SCRIBE_INTENTIONS.find((i) => i.id === id);
  if (!hit) throw new Error(`Intention inconnue : ${id}`);
  return hit;
}

/** Vérifie que les 19 skills sont couverts une seule fois. */
export function catalogCoverage(): { skills: SkillId[]; duplicates: SkillId[]; missing: SkillId[] } {
  const mapped = NOTE_SKILLS.map((s) => s.id);
  const seen = new Set<SkillId>();
  const duplicates: SkillId[] = [];
  for (const id of mapped) {
    if (seen.has(id)) duplicates.push(id);
    seen.add(id);
  }
  const missing = NOTE_SKILLS.filter((s) => !(s.id in INTENTION_BY_SKILL)).map((s) => s.id);
  return { skills: mapped, duplicates, missing };
}

function normalizeQuery(q: string): string {
  return q
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
}

/** Filtre par nom, description (hint) ou intention. */
export function filterScribeSkills(query: string): NoteSkill[] {
  const n = normalizeQuery(query);
  if (!n) return [...NOTE_SKILLS];
  const tokens = n.split(/\s+/).filter(Boolean);
  return NOTE_SKILLS.filter((skill) => {
    const hay = normalizeQuery(
      `${skill.label} ${skill.hint} ${skill.id} ${intentionMeta(skillIntention(skill.id)).label}`,
    );
    return tokens.every((t) => hay.includes(t));
  });
}

export function skillsByIntention(
  query: string,
): { intention: ScribeIntention; skills: NoteSkill[] }[] {
  const filtered = filterScribeSkills(query);
  return SCRIBE_INTENTIONS.map((intention) => ({
    intention,
    skills: filtered.filter((s) => skillIntention(s.id) === intention.id),
  })).filter((g) => g.skills.length > 0);
}

export function favoriteSkills(): NoteSkill[] {
  return SCRIBE_QUICK_FAVORITES.map((id) => NOTE_SKILLS.find((s) => s.id === id)).filter(
    (s): s is NoteSkill => !!s,
  );
}