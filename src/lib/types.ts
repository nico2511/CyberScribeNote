export interface VaultEntry {
  name: string;
  path: string;
  isDir: boolean;
  children?: VaultEntry[];
}

export interface SearchResult {
  path: string;
  title: string;
  snippet: string;
}

export interface NoteDiskFingerprint {
  contentHash: string;
  mtimeMs: number;
}

export interface OllamaStatus {
  available: boolean;
  models: string[];
  host: string;
  selectedModel: string;
  networkMode: string;
  isLocalhost: boolean;
  /** Fenêtre de contexte effective du modèle actif (`/api/show`), si connue. */
  effectiveNumCtx?: number | null;
  ollamaHostEnv?: string;
  ollamaModelsEnv?: string;
  networkGuidance?: string;
}

export interface OllamaDetect {
  cliInstalled: boolean;
  serviceRunning: boolean;
  host: string;
  selectedModel: string;
  networkMode: string;
  isLocalhost: boolean;
  ollamaHostEnv?: string;
  ollamaModelsEnv?: string;
  networkGuidance?: string;
}

/** Résultat de `check_app_update` (GitHub Releases, lecture seule). */
export interface UpdateInfo {
  current: string;
  latest: string;
  updateAvailable: boolean;
  releaseUrl: string;
  downloadUrl?: string | null;
  name: string;
  /** Extrait court du corps de release. */
  body?: string | null;
  checkedAt: string;
}

export interface AppConfig {
  ollamaHost: string;
  selectedModel: string;
  voiceHotkey: string;
  whisperLanguage: string;
  whisperModel: string;
  whisperDevice: string;
  whisperComputeType: string;
  whisperProfile: string;
  maxRecordSeconds: number;
  /** Chemin absolu du vault ; null/undefined = défaut Documents/CyberScribeNote/vault */
  vaultPath?: string | null;
  /** Convertir auto les .txt du vault en .md puis supprimer le .txt source. */
  txtSyncEnabled?: boolean;
  /** Snapshots à chaque sauvegarde. */
  noteHistoryEnabled?: boolean;
  /** Max versions par note. */
  noteHistoryMax?: number;
  /** Vérifier GitHub Releases au démarrage. Défaut : activé. */
  checkUpdatesOnStartup?: boolean;
  /** RFC3339 : fin du report « Plus tard » (7 jours). */
  updateSnoozeUntil?: string | null;
  /** Version (sans `v`) masquée par le report. */
  updateSnoozeVersion?: string | null;
  lastUpdateCheck?: UpdateInfo | null;
}

export interface RecommendedModel {
  id: string;
  label: string;
  size: string;
  description: string;
}

export interface PullProgress {
  model: string;
  status: string;
  completed?: number;
  total?: number;
  percent?: number;
  done: boolean;
  error?: string;
}

export type ThemeMode = "light" | "dark";

export type AiAction = "summarize" | "reformulate" | "correct" | "translate" | "custom";

export type AiSuggestionSource = "manual" | "proactive";

export interface AiSuggestion {
  id: string;
  action: AiAction;
  label: string;
  scope: string;
  proposedText: string;
  originalText: string;
  /** Note à laquelle cette suggestion appartient — ignore si différente de la note active. */
  notePath?: string;
  source?: AiSuggestionSource;
  reason?: string;
  /** Mode d'application : append = complément ; tags = frontmatter tags. */
  applyMode?: "replace" | "append" | "tags";
  /** Skill de conception si la suggestion vient du catalogue, pas d'un prompt libre. */
  skillId?: string;
  /** Titres ou chemins des notes citées via RAG pour cette proposition. */
  sources?: string[];
  /** Métadonnées RAG pour ouvrir la note et afficher un extrait au survol. */
  sourceRefs?: RagSourceRef[];
  selection?: { start: number; end: number; text: string };
  /** Nombre de fois que la proposition a été ajustée (max 2). */
  revisionCount?: number;
  /** Texte du paragraphe au moment de la proposition — pour rebaser la sélection. */
  paragraphAnchor?: string;
  /** Identifiant commun des propositions d'un plan Enchaîner multi-skills. */
  planId?: string;
  /** Position dans le plan (1 = première étape). */
  planStepIndex?: number;
  /** Nombre total d'étapes du plan. */
  planStepCount?: number;
  /** Proposition issue d'une recherche vault (Ctrl+T) — visible même hors note active. */
  vaultScope?: boolean;
}

export interface RagSourceRef {
  title: string;
  path: string;
  excerpt: string;
}

/** Contexte pour relancer une action IA depuis une carte d'erreur du Compagnon. */
export type AiCompanionRetryContext =
  | { kind: "aiAction"; request: import("$lib/voice/commands").AiActionRequest }
  | { kind: "skill"; skillId: import("$lib/ai/skills").SkillId }
  | { kind: "customPrompt"; instruction: string }
  | {
      kind: "vaultAsk";
      query: string;
      candidates: import("$lib/app/vaultAskContext").VaultAskCandidate[];
    };

export interface AiCompanionIssue {
  id: string;
  message: string;
  notePath?: string;
  promptHint?: string;
  retry?: AiCompanionRetryContext;
}

export interface ProactiveSuggestionResponse {
  suggest: boolean;
  label?: string;
  proposed?: string;
  reason?: string;
}

export interface VoiceStatus {
  running: boolean;
  recording: boolean;
  transcribing: boolean;
  modelLoaded: boolean;
  modelLoading: boolean;
  depsOk: boolean;
  hotkey: string;
  error?: string;
}

export interface VoiceDepsStatus {
  /** `"sidecar"` = voice_worker.exe ; `"python"` = script + Python */
  mode?: "sidecar" | "python" | string;
  pythonFound: boolean;
  pythonPath: string;
  depsOk: boolean;
  workerPath: string;
  error?: string;
}

export interface MarkitdownStatus {
  pythonFound: boolean;
  pythonPath: string;
  depsOk: boolean;
  scriptPath: string;
  error?: string;
}

export interface ImportDocumentsResult {
  created: string[];
  warnings?: string[];
}

export interface VoiceTranscript {
  text: string;
}

export interface WhisperCacheEntry {
  name: string;
  path: string;
  sizeBytes: number;
  isDir: boolean;
}

export interface RagHit {
  path: string;
  title: string;
  text: string;
  score: number;
}

export interface RagStatus {
  indexed: boolean;
  model: string;
  chunkCount: number;
  noteCount: number;
  updatedAt?: string;
  indexPath: string;
}
