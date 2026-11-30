const COMPANION_OPEN_KEY = "cyberscribenote_companion_open";
const SKILLS_ACCORDION_KEY = "csn-companion-skills-open";
const VOICE_ACCORDION_KEY = "csn-companion-voice-open";
const PROACTIVE_KEY = "csn-companion-proactive";
const AUTO_TYPO_KEY = "csn-companion-auto-typo";
const AUTO_SUMMARY_KEY = "csn-companion-auto-summary";
const BUDDY_KEY = "csn-companion-buddy";
const PANEL_POS_KEY = "csn-companion-panel-pos";
const PANEL_SIZE_KEY = "csn-companion-panel-size";
const ANCHORED_WIDTH_KEY = "csn-companion-anchored-width";
const CUSTOM_PROMPT_KEY = "csn-companion-custom-prompt";

export const COMPANION_ANCHORED_WIDTH_MIN = 300;
export const COMPANION_ANCHORED_WIDTH_MAX = 540;
export const COMPANION_ANCHORED_WIDTH_DEFAULT = 380;

export type CompanionPanelSize = "s" | "m" | "l";

export interface CompanionPanelPos {
  x: number;
  y: number;
}

export const COMPANION_SIZE_PRESETS: Record<
  CompanionPanelSize,
  { width: number; maxHeightRatio: number; label: string; title: string }
> = {
  s: { width: 300, maxHeightRatio: 0.42, label: "S", title: "Discret" },
  m: { width: 380, maxHeightRatio: 0.62, label: "M", title: "Moyen" },
  l: { width: 480, maxHeightRatio: 0.85, label: "L", title: "Grand" },
};

/** Panneau Compagnon ouvert ou fermé (choix utilisateur). */
export function loadCompanionOpen(): boolean {
  if (typeof localStorage === "undefined") return false;
  return localStorage.getItem(COMPANION_OPEN_KEY) === "1";
}

export function saveCompanionOpen(open: boolean) {
  localStorage.setItem(COMPANION_OPEN_KEY, open ? "1" : "0");
}

export function loadCompanionSkillsOpen(): boolean {
  if (typeof localStorage === "undefined") return false;
  return localStorage.getItem(SKILLS_ACCORDION_KEY) === "1";
}

export function saveCompanionSkillsOpen(open: boolean) {
  localStorage.setItem(SKILLS_ACCORDION_KEY, open ? "1" : "0");
}

export function loadCompanionVoiceOpen(): boolean {
  if (typeof localStorage === "undefined") return false;
  return localStorage.getItem(VOICE_ACCORDION_KEY) === "1";
}

export function saveCompanionVoiceOpen(open: boolean) {
  localStorage.setItem(VOICE_ACCORDION_KEY, open ? "1" : "0");
}

export function loadProactiveEnabled(): boolean {
  if (typeof localStorage === "undefined") return false;
  // Opt-in : la reformulation auto changeait trop souvent le sens du texte
  const raw = localStorage.getItem(PROACTIVE_KEY);
  return raw === "1";
}

export function saveProactiveEnabled(enabled: boolean) {
  localStorage.setItem(PROACTIVE_KEY, enabled ? "1" : "0");
}

/** Correction orthographique auto : règles locales (sauvegarde immédiate) et propositions Ollama pour le reste. */
export function loadAutoTypoFixEnabled(): boolean {
  if (typeof localStorage === "undefined") return false;
  return localStorage.getItem(AUTO_TYPO_KEY) === "1";
}

export function saveAutoTypoFixEnabled(enabled: boolean) {
  localStorage.setItem(AUTO_TYPO_KEY, enabled ? "1" : "0");
}

/** Résumé automatique opt-in (idle / changement de note). */
export function loadAutoSummarizeEnabled(): boolean {
  if (typeof localStorage === "undefined") return false;
  return localStorage.getItem(AUTO_SUMMARY_KEY) === "1";
}

export function saveAutoSummarizeEnabled(enabled: boolean) {
  localStorage.setItem(AUTO_SUMMARY_KEY, enabled ? "1" : "0");
}

/** Petit compagnon pixel (réactionsctions locales). Opt-out possible. */
export function loadBuddyEnabled(): boolean {
  if (typeof localStorage === "undefined") return true;
  const raw = localStorage.getItem(BUDDY_KEY);
  return raw === null ? true : raw === "1";
}

export function saveBuddyEnabled(enabled: boolean) {
  localStorage.setItem(BUDDY_KEY, enabled ? "1" : "0");
}

export function loadCompanionPanelPos(): CompanionPanelPos | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(PANEL_POS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CompanionPanelPos;
    if (typeof parsed.x === "number" && typeof parsed.y === "number") return parsed;
  } catch {
    /* ignore */
  }
  return null;
}

export function saveCompanionPanelPos(pos: CompanionPanelPos) {
  localStorage.setItem(PANEL_POS_KEY, JSON.stringify(pos));
}

export function loadCompanionPanelSize(): CompanionPanelSize {
  if (typeof localStorage === "undefined") return "m";
  const raw = localStorage.getItem(PANEL_SIZE_KEY);
  return raw === "s" || raw === "m" || raw === "l" ? raw : "m";
}

export function saveCompanionPanelSize(size: CompanionPanelSize) {
  localStorage.setItem(PANEL_SIZE_KEY, size);
}

export function companionPanelWidth(size: CompanionPanelSize): number {
  const preset = COMPANION_SIZE_PRESETS[size];
  if (typeof window === "undefined") return preset.width;
  return Math.min(window.innerWidth * 0.92, preset.width);
}

export function companionPanelMaxHeight(size: CompanionPanelSize): number {
  const preset = COMPANION_SIZE_PRESETS[size];
  if (typeof window === "undefined") return 560;
  return Math.min(window.innerHeight * preset.maxHeightRatio, 820);
}

export function loadCustomPrompt(): string {
  if (typeof localStorage === "undefined") return "";
  return localStorage.getItem(CUSTOM_PROMPT_KEY) ?? "";
}

export function saveCustomPrompt(value: string) {
  localStorage.setItem(CUSTOM_PROMPT_KEY, value);
}

export function defaultCompanionPanelPos(size: CompanionPanelSize = "m"): CompanionPanelPos {
  if (typeof window === "undefined") return { x: 16, y: 16 };
  const width = companionPanelWidth(size);
  return {
    x: Math.max(8, window.innerWidth - width - 16),
    y: Math.max(8, window.innerHeight - 420),
  };
}

export function loadCompanionAnchoredWidth(): number {
  if (typeof window === "undefined") return COMPANION_ANCHORED_WIDTH_DEFAULT;
  const raw = Number(localStorage.getItem(ANCHORED_WIDTH_KEY));
  if (!Number.isFinite(raw)) return COMPANION_ANCHORED_WIDTH_DEFAULT;
  return Math.min(COMPANION_ANCHORED_WIDTH_MAX, Math.max(COMPANION_ANCHORED_WIDTH_MIN, Math.round(raw)));
}

export function saveCompanionAnchoredWidth(width: number) {
  const clamped = Math.min(
    COMPANION_ANCHORED_WIDTH_MAX,
    Math.max(COMPANION_ANCHORED_WIDTH_MIN, Math.round(width)),
  );
  localStorage.setItem(ANCHORED_WIDTH_KEY, String(clamped));
}

export function clampCompanionAnchoredWidth(width: number): number {
  return Math.min(
    COMPANION_ANCHORED_WIDTH_MAX,
    Math.max(COMPANION_ANCHORED_WIDTH_MIN, Math.round(width)),
  );
}
