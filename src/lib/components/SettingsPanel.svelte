<script lang="ts">
  import { onMount, onDestroy } from "svelte";
  import { invoke } from "$lib/tauri/api";
  import { listen, type UnlistenFn } from "@tauri-apps/api/event";
  import { openUrl } from "@tauri-apps/plugin-opener";
  import { open as openDialog } from "@tauri-apps/plugin-dialog";
  import type {
    AppConfig,
    MarkitdownStatus,
    OllamaDetect,
    OllamaStatus,
    PullProgress,
    RecommendedModel,
    UpdateInfo,
    VoiceDepsStatus,
    VoiceStatus,
    WhisperCacheEntry,
  } from "$lib/types";
  import { APP_BTC_DONATION, APP_NAME, APP_REPO_URL, APP_VERSION } from "$lib/version";
  import type { RagStatus } from "$lib/ai/rag";
  import { notify } from "$lib/stores/notifications";
  import { userConfirm } from "$lib/stores/userDialog";
  import SettingsOllamaSection from "$lib/components/settings/SettingsOllamaSection.svelte";
  import SettingsVaultSection from "$lib/components/settings/SettingsVaultSection.svelte";
  import SettingsRagSection from "$lib/components/settings/SettingsRagSection.svelte";
  import SettingsMarkitdownSection from "$lib/components/settings/SettingsMarkitdownSection.svelte";
  import SettingsVoiceSection from "$lib/components/settings/SettingsVoiceSection.svelte";
  import SettingsUpdateSection from "$lib/components/settings/SettingsUpdateSection.svelte";
  import SettingsAssistantSection from "$lib/components/settings/SettingsAssistantSection.svelte";

  interface Props {
    open: boolean;
    vaultPath?: string;
    onClose: () => void;
    onOllamaUpdated: (status: OllamaStatus) => void;
    onVaultChanged?: (path: string) => void;
    buddyEnabled?: boolean;
    autoTypoFixEnabled?: boolean;
    proactiveEnabled?: boolean;
    autoSummarizeEnabled?: boolean;
    onBuddyToggle?: (enabled: boolean) => void;
    onAutoTypoToggle?: (enabled: boolean) => void;
    onProactiveToggle?: (enabled: boolean) => void;
    onAutoSummarizeToggle?: (enabled: boolean) => void;
  }

  let {
    open,
    vaultPath = "",
    onClose,
    onOllamaUpdated,
    onVaultChanged,
    buddyEnabled = true,
    autoTypoFixEnabled = true,
    proactiveEnabled = false,
    autoSummarizeEnabled = false,
    onBuddyToggle = () => {},
    onAutoTypoToggle = () => {},
    onProactiveToggle = () => {},
    onAutoSummarizeToggle = () => {},
  }: Props = $props();

  let detect = $state<OllamaDetect | null>(null);
  let status = $state<OllamaStatus | null>(null);
  let config = $state<AppConfig>({
    ollamaHost: "http://127.0.0.1:11434",
    selectedModel: "llama3.2",
    voiceHotkey: "F8",
    whisperLanguage: "fr",
    whisperModel: "base",
    whisperDevice: "auto",
    whisperComputeType: "int8",
    whisperProfile: "fast",
    maxRecordSeconds: 90,
    vaultPath: null,
    txtSyncEnabled: false,
    noteHistoryEnabled: true,
    noteHistoryMax: 25,
    checkUpdatesOnStartup: true,
    updateSnoozeUntil: null,
    updateSnoozeVersion: null,
    lastUpdateCheck: null,
  });
  let updateInfo = $state<UpdateInfo | null>(null);
  let updateChecking = $state(false);
  let updateError = $state("");
  let defaultVault = $state("");
  let currentVault = $state("");
  let voiceDeps = $state<VoiceDepsStatus | null>(null);
  let markitdown = $state<MarkitdownStatus | null>(null);
  let voiceStatus = $state<VoiceStatus | null>(null);
  let whisperCache = $state<WhisperCacheEntry[]>([]);
  let whisperModelsDir = $state("");
  let ragStatus = $state<RagStatus | null>(null);
  let ragBusy = $state(false);
  let recommended = $state<RecommendedModel[]>([]);
  let pullProgress = $state<PullProgress | null>(null);
  let pulling = $state(false);
  let busy = $state(false);
  let loading = $state(false);
  let message = $state("");
  let error = $state("");
  let customModel = $state("");

  let unlisten: UnlistenFn | null = null;

  function formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} o`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} Go`;
  }

  async function loadConfigFast() {
    try {
      config = await invoke<AppConfig>("get_app_config");
      updateInfo = config.lastUpdateCheck ?? null;
      defaultVault = await invoke<string>("default_vault_path");
      currentVault = vaultPath || (await invoke<string>("init_vault"));
    } catch {
      /* garde les valeurs par défaut */
    }
  }

  $effect(() => {
    if (vaultPath) currentVault = vaultPath;
  });

  async function pickVaultFolder() {
    busy = true;
    error = "";
    message = "";
    try {
      const selected = await openDialog({
        directory: true,
        multiple: false,
        title: "Choisir le dossier du vault",
        defaultPath: currentVault || defaultVault || undefined,
      });
      if (!selected || Array.isArray(selected)) return;
      const next = await invoke<string>("set_vault_path", { path: selected });
      currentVault = next;
      config.vaultPath = next;
      message = `Vault : ${next}`;
      onVaultChanged?.(next);
      notify({
        kind: "success",
        title: "Vault",
        message: "Emplacement mis à jour.",
        key: "vault-path",
      });
    } catch (e) {
      error = String(e);
    } finally {
      busy = false;
    }
  }

  async function resetVaultFolder() {
    busy = true;
    error = "";
    message = "";
    try {
      const next = await invoke<string>("set_vault_path", { path: null });
      currentVault = next;
      config.vaultPath = null;
      message = `Vault par défaut : ${next}`;
      onVaultChanged?.(next);
    } catch (e) {
      error = String(e);
    } finally {
      busy = false;
    }
  }

  async function syncTxtNotesNow() {
    busy = true;
    try {
      const created = await invoke<string[]>("sync_txt_notes");
      message =
        created.length === 0
          ? "Aucun .txt à convertir (ou déjà convertis)."
          : `${created.length} note(s) .md créée(s) — fichiers .txt conservés`;
      notify({ kind: "success", title: "TXT → MD", message, key: "txt-sync" });
      onVaultChanged?.(currentVault);
    } catch (e) {
      error = String(e);
    } finally {
      busy = false;
    }
  }

  function openMarkitdownRepo() {
    void openUrl("https://github.com/microsoft/markitdown");
  }

  async function refreshAsync(silent = false) {
    if (!silent) loading = true;
    error = "";
    try {
      const [d, s, rec, vd, vs, wdir, wcache, rag, md] = await Promise.all([
        invoke<OllamaDetect>("ollama_detect"),
        invoke<OllamaStatus>("ollama_status"),
        invoke<RecommendedModel[]>("ollama_recommended_models"),
        invoke<VoiceDepsStatus>("voice_check_deps"),
        invoke<VoiceStatus>("voice_get_status"),
        invoke<string>("voice_models_dir"),
        invoke<WhisperCacheEntry[]>("voice_list_whisper_cache"),
        invoke<RagStatus>("rag_status").catch(() => null),
        invoke<MarkitdownStatus>("markitdown_status").catch(() => null),
      ]);
      detect = d;
      status = s;
      recommended = rec;
      voiceDeps = vd;
      voiceStatus = vs;
      whisperModelsDir = wdir;
      whisperCache = wcache;
      ragStatus = rag;
      markitdown = md;
      if (status) onOllamaUpdated(status);
    } catch (e) {
      if (!silent) error = String(e);
    } finally {
      loading = false;
    }
  }

  async function reindexRag() {
    ragBusy = true;
    error = "";
    message = "Indexation RAG en cours (embeddings)…";
    notify({
      kind: "info",
      title: "RAG",
      message: "Indexation en cours (nomic-embed-text)…",
      key: "rag",
      durationMs: 0,
    });
    try {
      ragStatus = await invoke<RagStatus>("rag_reindex");
      message = `Index RAG prêt — ${ragStatus.chunkCount} extraits · ${ragStatus.noteCount} notes.`;
      notify({
        kind: "success",
        title: "RAG indexé",
        message,
        key: "rag",
      });
    } catch (e) {
      error = String(e);
      message = "";
      notify({
        kind: "error",
        title: "RAG échoué",
        message: error,
        key: "rag",
        durationMs: 16000,
      });
    } finally {
      ragBusy = false;
    }
  }

  async function waitForWhisperModel(modelName: string, timeoutMs = 300_000): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 1500));
      voiceStatus = await invoke<VoiceStatus>("voice_get_status");
      if (voiceStatus?.error) {
        error = voiceStatus.error;
        notify({ kind: "error", title: "Échec du modèle Whisper", message: voiceStatus.error });
        return false;
      }
      if (voiceStatus?.modelLoaded) {
        notify({
          kind: "success",
          title: "Modèle Whisper prêt",
          message: `${modelName} · raccourci ${config.voiceHotkey}`,
        });
        return true;
      }
      if (!voiceStatus?.modelLoading && !voiceStatus?.modelLoaded && voiceStatus?.running) {
        error = `Le modèle « ${modelName} » n'a pas pu être chargé.`;
        notify({ kind: "error", title: "Modèle non chargé", message: error });
        return false;
      }
      message = `Chargement du modèle ${modelName}…`;
    }
    error = `Timeout — le modèle « ${modelName} » met trop longtemps à charger.`;
    notify({ kind: "error", title: "Chargement trop long", message: error });
    return false;
  }

  async function applyVoiceConfig() {
    busy = true;
    error = "";
    message = "Application de la configuration vocale…";
    notify({
      kind: "info",
      title: "Configuration vocale",
      message: `Chargement du modèle ${config.whisperModel}…`,
      key: "voice-apply",
    });
    try {
      await invoke("save_app_config", { config });
      await invoke("voice_restart", { force: true });
      await invoke("voice_preload_whisper_model");
      const ok = await waitForWhisperModel(config.whisperModel);
      if (ok) {
        message = `Voix prête · modèle ${config.whisperModel} · raccourci ${config.voiceHotkey}`;
      } else {
        message = "";
      }
      await refreshAsync(true);
    } catch (e) {
      error = String(e);
      message = "";
      notify({ kind: "error", title: "Configuration vocale échouée", message: error });
    } finally {
      busy = false;
    }
  }

  async function installVoiceDeps() {
    busy = true;
    error = "";
    message = "";
    try {
      message = await invoke<string>("voice_install_deps");
      await refreshAsync(true);
    } catch (e) {
      error = String(e);
    } finally {
      busy = false;
    }
  }

  async function installMarkitdownDeps() {
    busy = true;
    error = "";
    message = "Installation de MarkItDown (pip)…";
    try {
      message = await invoke<string>("markitdown_install_deps");
      notify({
        kind: "success",
        title: "MarkItDown",
        message,
        key: "markitdown-install",
      });
      await refreshAsync(true);
    } catch (e) {
      error = String(e);
      notify({ kind: "error", title: "MarkItDown", message: error, key: "markitdown-install" });
    } finally {
      busy = false;
    }
  }

  async function preloadWhisper() {
    await applyVoiceConfig();
  }

  function formatCheckedAt(iso: string): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return date.toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" });
  }

  async function checkForUpdateNow() {
    updateChecking = true;
    updateError = "";
    try {
      const info = await invoke<UpdateInfo>("check_app_update");
      updateInfo = info;
      config.lastUpdateCheck = info;
    } catch (e) {
      const msg = String(e).replace(/^Error:\s*/i, "");
      updateError =
        msg && msg.length < 200 ? msg : "Vérification impossible pour le moment.";
    } finally {
      updateChecking = false;
    }
  }

  async function openUpdateLink(url: string) {
    updateError = "";
    try {
      await openUrl(url);
    } catch {
      updateError = "Impossible d'ouvrir le lien.";
    }
  }

  async function saveConfig() {
    busy = true;
    error = "";
    message = "";
    try {
      await invoke("save_app_config", { config });
      message = "Configuration enregistrée.";
      await refreshAsync(true);
    } catch (e) {
      error = String(e);
    } finally {
      busy = false;
    }
  }

  async function installOllama() {
    busy = true;
    error = "";
    message = "";
    try {
      message = await invoke<string>("ollama_install");
    } catch (e) {
      error = String(e);
      try {
        await openUrl("https://ollama.com/download/windows");
        message = "Ouverture de la page de téléchargement Ollama…";
      } catch {
        /* ignore */
      }
    } finally {
      busy = false;
    }
  }

  async function startOllama() {
    busy = true;
    error = "";
    try {
      message = await invoke<string>("ollama_start_service");
      await new Promise((r) => setTimeout(r, 2500));
      await refreshAsync(true);
    } catch (e) {
      error = String(e);
    } finally {
      busy = false;
    }
  }

  async function pullModel(modelId: string) {
    if (pulling) return;
    pulling = true;
    pullProgress = { model: modelId, status: "Démarrage…", done: false };
    error = "";
    message = "";
    try {
      await invoke("ollama_pull_model", { model: modelId });
      message = `Modèle « ${modelId} » installé.`;
      config.selectedModel = modelId;
      await invoke("save_app_config", { config });
      await refreshAsync(true);
    } catch (e) {
      error = String(e);
    } finally {
      pulling = false;
      pullProgress = null;
    }
  }

  async function deleteModel(modelId: string) {
    if (!(await userConfirm(`Supprimer le modèle « ${modelId} » ?`))) return;
    busy = true;
    error = "";
    try {
      await invoke("ollama_delete_model", { model: modelId });
      message = `Modèle « ${modelId} » supprimé.`;
      await refreshAsync(true);
    } catch (e) {
      error = String(e);
    } finally {
      busy = false;
    }
  }

  function isInstalled(modelId: string): boolean {
    return status?.models.some((m) => m === modelId || m.startsWith(`${modelId}:`)) ?? false;
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  }

  onMount(async () => {
    unlisten = await listen<PullProgress>("ollama-pull-progress", (event) => {
      pullProgress = event.payload;
      if (event.payload.error) error = event.payload.error;
    });
  });

  onDestroy(() => {
    unlisten?.();
  });

  $effect(() => {
    if (open) {
      loadConfigFast();
      refreshAsync(true);
    }
  });
</script>

{#if open}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <div
    class="fixed inset-0 z-50 flex justify-end bg-black/25 backdrop-blur-sm"
    role="presentation"
    onclick={onClose}
  >
    <div
      class="flex h-full w-full max-w-md flex-col rounded-l-3xl border-l border-border bg-surface shadow-lg"
      style:box-shadow="var(--shadow)"
      onclick={(e) => e.stopPropagation()}
      onkeydown={handleKeydown}
      role="dialog"
      aria-modal="true"
      aria-label="Réglages"
      tabindex="-1"
    >
      <header class="flex items-center justify-between border-b border-border px-5 py-4">
        <div>
          <h2 class="text-lg font-semibold">Réglages</h2>
          <p class="text-xs text-text-muted">
            {#if loading}
              Actualisation en arrière-plan…
            {:else}
              Ollama & voix CyberScribe
            {/if}
          </p>
        </div>
        <button
          type="button"
          class="rounded-xl px-2 py-1 text-text-muted hover:bg-surface-muted"
          aria-label="Fermer les réglages"
          onclick={onClose}
        >
          ✕
        </button>
      </header>

      <div class="flex-1 space-y-6 overflow-y-auto px-5 py-4">
        <SettingsOllamaSection
          {loading}
          {detect}
          {status}
          {config}
          {busy}
          {pulling}
          {pullProgress}
          {recommended}
          {isInstalled}
          {installOllama}
          {startOllama}
          refreshAsync={() => refreshAsync()}
          {saveConfig}
          {pullModel}
        />

        <SettingsVaultSection
          {currentVault}
          {defaultVault}
          {busy}
          {config}
          {pickVaultFolder}
          {resetVaultFolder}
          {saveConfig}
          syncTxtNotesNow={() => syncTxtNotesNow()}
        />

        <SettingsRagSection {ragStatus} {busy} {ragBusy} {pulling} {reindexRag} />

        <SettingsMarkitdownSection
          {markitdown}
          {busy}
          {installMarkitdownDeps}
          {openMarkitdownRepo}
        />

        <SettingsVoiceSection
          {loading}
          {voiceDeps}
          {voiceStatus}
          {whisperCache}
          {whisperModelsDir}
          {config}
          {busy}
          {formatBytes}
          {installVoiceDeps}
          {preloadWhisper}
          {applyVoiceConfig}
        />

        <SettingsAssistantSection
          {buddyEnabled}
          {autoTypoFixEnabled}
          {proactiveEnabled}
          {autoSummarizeEnabled}
          {onBuddyToggle}
          {onAutoTypoToggle}
          {onProactiveToggle}
          {onAutoSummarizeToggle}
        />

        <SettingsUpdateSection
          {config}
          {updateInfo}
          {updateChecking}
          {updateError}
          {saveConfig}
          {checkForUpdateNow}
          {formatCheckedAt}
          {openUpdateLink}
        />

        {#if message}
          <p class="rounded-xl bg-accent-mint/20 px-3 py-2 text-xs text-accent-mint">{message}</p>
        {/if}
        {#if error}
          <p class="rounded-xl bg-danger/10 px-3 py-2 text-xs text-danger">{error}</p>
        {/if}

        <footer class="space-y-3 border-t border-border pt-4 text-center text-[10px] text-text-muted">
          <p>{APP_NAME} v{APP_VERSION}</p>
          <button
            type="button"
            class="text-accent-blue underline-offset-2 hover:underline"
            onclick={() => openUrl(APP_REPO_URL)}
          >
            {APP_REPO_URL}
          </button>
          <div class="rounded-xl border border-border bg-surface-muted px-3 py-2 text-left">
            <p class="font-medium text-text">Soutenir le projet</p>
            <p class="mt-1 text-text-muted">Bitcoin (BTC)</p>
            <p class="mt-0.5 break-all font-mono text-[9px] text-text" title={APP_BTC_DONATION}>
              {APP_BTC_DONATION}
            </p>
          </div>
        </footer>
      </div>
    </div>
  </div>
{/if}
