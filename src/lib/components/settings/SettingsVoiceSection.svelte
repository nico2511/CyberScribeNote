<script lang="ts">
  import type { AppConfig, VoiceDepsStatus, VoiceStatus, WhisperCacheEntry } from "$lib/types";

  interface Props {
    loading: boolean;
    voiceDeps: VoiceDepsStatus | null;
    voiceStatus: VoiceStatus | null;
    whisperCache: WhisperCacheEntry[];
    whisperModelsDir: string;
    config: AppConfig;
    busy: boolean;
    formatBytes: (bytes: number) => string;
    installVoiceDeps: () => void;
    preloadWhisper: () => void;
    applyVoiceConfig: () => void;
  }

  let {
    loading,
    voiceDeps,
    voiceStatus,
    whisperCache,
    whisperModelsDir,
    config,
    busy,
    formatBytes,
    installVoiceDeps,
    preloadWhisper,
    applyVoiceConfig,
  }: Props = $props();
</script>

<!-- Voix -->
<section class="space-y-3 border-t border-border pt-4">
  <h3 class="text-sm font-semibold">Voix (CyberScribe)</h3>
  <p class="text-[11px] leading-relaxed text-text-muted">
    L’app lance <strong>un seul</strong> worker en arrière-plan (pas les deux). Priorité au
    sidecar <code class="text-[10px]">voice_worker.exe</code> s’il est présent ; sinon
    Python + <code class="text-[10px]">voice_worker.py</code>. Dans les deux cas, le modèle
    Whisper (poids ML) est téléchargé dans le cache local au premier usage — d’où le bouton
    ci-dessous.
  </p>

  {#if loading && !voiceDeps}
    <div class="animate-pulse h-20 rounded-2xl bg-surface-muted"></div>
  {:else}
    <div class="rounded-2xl border border-border bg-surface-muted p-4 text-sm">
      <div class="flex justify-between py-1">
        <span class="text-text-muted">Mode</span>
        <span class={voiceDeps?.depsOk ? "text-accent-mint" : "text-danger"}>
          {voiceDeps?.mode === "sidecar"
            ? "Sidecar .exe (recommandé)"
            : voiceDeps?.workerPath
              ? "Python + script"
              : "Aucun worker"}
        </span>
      </div>
      <div class="flex justify-between gap-2 py-1">
        <span class="shrink-0 text-text-muted">Binaire / script</span>
        <span
          class="truncate text-right text-[11px] {voiceDeps?.workerPath
            ? 'text-accent-mint'
            : 'text-danger'}"
          title={voiceDeps?.workerPath}
        >
          {voiceDeps?.workerPath
            ? voiceDeps.workerPath.split(/[/\\]/).pop()
            : "Introuvable"}
        </span>
      </div>
      {#if voiceDeps?.mode !== "sidecar"}
        <div class="flex justify-between py-1">
          <span class="text-text-muted">Python</span>
          <span class="truncate text-right text-[11px]" title={voiceDeps?.pythonPath}>
            {voiceDeps?.pythonFound ? voiceDeps.pythonPath : "Non trouvé"}
          </span>
        </div>
        <div class="flex justify-between py-1">
          <span class="text-text-muted">Dépendances pip</span>
          <span class={voiceDeps?.depsOk ? "text-accent-mint" : "text-danger"}>
            {voiceDeps?.depsOk ? "OK" : "Manquantes"}
          </span>
        </div>
      {:else}
        <div class="flex justify-between py-1">
          <span class="text-text-muted">Python système</span>
          <span class="text-text-muted">Non requis</span>
        </div>
      {/if}
      <div class="flex justify-between py-1">
        <span class="text-text-muted">Modèle en mémoire</span>
        <span>{voiceStatus?.modelLoaded ? "Chargé ✓" : voiceStatus?.modelLoading ? "Chargement…" : "Non chargé"}</span>
      </div>
      <div class="flex justify-between py-1">
        <span class="text-text-muted">Worker actif</span>
        <span class={voiceStatus?.running ? "text-accent-mint" : "text-danger"}>
          {voiceStatus?.running ? "Oui" : "Non"}
        </span>
      </div>
    </div>

    {#if voiceDeps?.workerPath}
      <p class="truncate text-[10px] text-text-muted" title={voiceDeps.workerPath}>{voiceDeps.workerPath}</p>
    {/if}
    {#if voiceDeps?.error}
      <p class="rounded-xl bg-danger/10 px-3 py-2 text-[11px] text-danger">{voiceDeps.error}</p>
    {/if}
    {#if voiceStatus?.error}
      <p class="rounded-xl bg-danger/10 px-3 py-2 text-[11px] text-danger">{voiceStatus.error}</p>
    {/if}
  {/if}

  <div class="flex flex-wrap gap-2">
    {#if voiceDeps?.mode !== "sidecar" && !voiceDeps?.depsOk}
      <button type="button" class="rounded-2xl bg-accent-mint/40 px-3 py-2 text-xs font-medium hover:bg-accent-mint/60 disabled:opacity-50" disabled={busy} onclick={installVoiceDeps}>Installer dépendances (pip)</button>
    {/if}
    <button type="button" class="rounded-2xl bg-accent-lavender/40 px-3 py-2 text-xs font-medium hover:bg-accent-lavender/60 disabled:opacity-50" disabled={busy || !voiceDeps?.depsOk} onclick={preloadWhisper}>
      Télécharger / vérifier Whisper
    </button>
  </div>
  <p class="text-[10px] text-text-muted">
    Ce bouton ne lance ni pip ni Python : il demande au worker (exe ou script) de charger le
    modèle choisi et de le mettre en cache sous Documents/CyberScribeNote/models.
  </p>

  <div class="space-y-1">
    <p class="text-xs text-text-muted">Cache Whisper · {config.whisperModel}</p>
    <p class="truncate text-[10px] text-text-muted" title={whisperModelsDir}>{whisperModelsDir || "Documents/CyberScribeNote/models"}</p>
    {#if whisperCache.length === 0}
      <p class="text-[11px] text-text-muted">Aucun modèle dans le cache — cliquez « Télécharger / vérifier Whisper »</p>
    {:else}
      <ul class="max-h-32 space-y-1 overflow-y-auto rounded-xl border border-border bg-bg p-2 text-[10px]">
        {#each whisperCache as entry (entry.path)}
          <li class="flex justify-between gap-2">
            <span class="truncate" title={entry.path}>{entry.name}</span>
            <span class="shrink-0 text-text-muted">{formatBytes(entry.sizeBytes)}</span>
          </li>
        {/each}
      </ul>
    {/if}
  </div>

  <label class="block space-y-1">
    <span class="text-xs text-text-muted">Raccourci push-to-talk (PTT)</span>
    <input type="text" class="w-full rounded-xl border border-border bg-bg px-3 py-2 text-sm outline-none" bind:value={config.voiceHotkey} placeholder="F8" />
    <span class="text-[10px] text-text-muted">Appuyez pour démarrer l'enregistrement, rappuyez pour transcrire. Pas d'écoute continue.</span>
  </label>

  <div class="grid grid-cols-2 gap-2">
    <label class="block space-y-1">
      <span class="text-xs text-text-muted">Langue</span>
      <select class="w-full rounded-xl border border-border bg-bg px-2 py-2 text-xs" bind:value={config.whisperLanguage}>
        <option value="fr">Français</option>
        <option value="en">Anglais</option>
        <option value="auto">Auto</option>
      </select>
    </label>
    <label class="block space-y-1">
      <span class="text-xs text-text-muted">Modèle Whisper</span>
      <select class="w-full rounded-xl border border-border bg-bg px-2 py-2 text-xs" bind:value={config.whisperModel}>
        <option value="tiny">Tiny</option>
        <option value="base">Base</option>
        <option value="small">Small</option>
        <option value="medium">Medium</option>
      </select>
    </label>
    <label class="block space-y-1">
      <span class="text-xs text-text-muted">Profil</span>
      <select class="w-full rounded-xl border border-border bg-bg px-2 py-2 text-xs" bind:value={config.whisperProfile}>
        <option value="fast">Rapide</option>
        <option value="balanced">Équilibré</option>
        <option value="accurate">Précis</option>
      </select>
    </label>
    <label class="block space-y-1">
      <span class="text-xs text-text-muted">Durée max (s)</span>
      <input type="number" min="0" max="600" class="w-full rounded-xl border border-border bg-bg px-2 py-2 text-xs" bind:value={config.maxRecordSeconds} />
    </label>
  </div>
  <p class="text-[10px] text-text-muted">
    90 s recommandé pour les phrases longues. 25 s les coupe souvent. 0 = pas de limite.
  </p>

  <button
    type="button"
    class="btn-primary w-full py-2.5 text-xs"
    disabled={busy || !voiceDeps?.depsOk}
    onclick={applyVoiceConfig}
  >
    {busy ? "Application…" : "Appliquer la config voix"}
  </button>
  <p class="text-[10px] text-text-muted">
    Obligatoire après changement de modèle ou de raccourci. Attend la fin du chargement Whisper.
  </p>
</section>