<script lang="ts">
  import { chatModelsFromInstalled } from "$lib/ai/ollamaModels";
  import type { AppConfig, OllamaDetect, OllamaStatus, PullProgress, RecommendedModel } from "$lib/types";

  interface Props {
    loading: boolean;
    detect: OllamaDetect | null;
    status: OllamaStatus | null;
    config: AppConfig;
    busy: boolean;
    pulling: boolean;
    pullProgress: PullProgress | null;
    recommended: RecommendedModel[];
    isInstalled: (modelId: string) => boolean;
    installOllama: () => void;
    startOllama: () => void;
    refreshAsync: () => void;
    saveConfig: () => void;
    pullModel: (modelId: string) => void;
  }

  let {
    loading,
    detect,
    status,
    config,
    busy,
    pulling,
    pullProgress,
    recommended,
    isInstalled,
    installOllama,
    startOllama,
    refreshAsync,
    saveConfig,
    pullModel,
  }: Props = $props();

  const chatModels = $derived(chatModelsFromInstalled(status?.models ?? []));
</script>

<!-- Ollama -->
<section class="space-y-3">
  <h3 class="text-sm font-semibold">État d'Ollama</h3>

  {#if loading && !detect}
    <div class="animate-pulse space-y-2 rounded-2xl border border-border bg-surface-muted p-4">
      <div class="h-3 w-2/3 rounded bg-border"></div>
      <div class="h-3 w-1/2 rounded bg-border"></div>
      <div class="h-3 w-3/4 rounded bg-border"></div>
    </div>
  {:else}
    <div class="rounded-2xl border border-border bg-surface-muted p-4 text-sm">
      <div class="flex justify-between py-1">
        <span class="text-text-muted">Application</span>
        <span class={detect?.cliInstalled ? "text-accent-mint" : "text-danger"}>
          {detect?.cliInstalled ? "Installée" : "Non installée"}
        </span>
      </div>
      <div class="flex justify-between py-1">
        <span class="text-text-muted">Service</span>
        <span class={detect?.serviceRunning ? "text-accent-mint" : "text-danger"}>
          {detect?.serviceRunning ? "Actif" : "Hors ligne"}
        </span>
      </div>
      <div class="flex justify-between py-1">
        <span class="text-text-muted">Connexion</span>
        <span>{detect?.networkMode ?? "—"} · {detect?.host ?? config.ollamaHost}</span>
      </div>
      <div class="flex justify-between py-1">
        <span class="text-text-muted">Modèles Ollama</span>
        <span>{status?.models.length ?? 0}</span>
      </div>
    </div>

    {#if detect?.networkGuidance}
      <p class="rounded-xl bg-accent-blue/10 px-3 py-2 text-[11px] text-text-muted">
        {detect.networkGuidance}
        {#if detect.ollamaHostEnv}
          <br /><span class="text-accent-blue">OLLAMA_HOST = {detect.ollamaHostEnv}</span>
        {/if}
        {#if detect.ollamaModelsEnv}
          <br /><span class="text-accent-blue">OLLAMA_MODELS = {detect.ollamaModelsEnv}</span>
        {:else}
          <br /><span class="text-danger">OLLAMA_MODELS non défini (défaut → .ollama)</span>
        {/if}
      </p>
    {/if}
  {/if}

  <div class="flex flex-wrap gap-2">
    {#if detect && !detect.cliInstalled}
      <button type="button" class="rounded-2xl bg-accent-lavender/50 px-3 py-2 text-xs font-medium hover:bg-accent-lavender/70 disabled:opacity-50" disabled={busy} onclick={installOllama}>Installer Ollama</button>
    {/if}
    {#if detect?.cliInstalled && !detect?.serviceRunning}
      <button type="button" class="rounded-2xl bg-accent-mint/40 px-3 py-2 text-xs font-medium hover:bg-accent-mint/60 disabled:opacity-50" disabled={busy} onclick={startOllama}>Démarrer Ollama</button>
    {/if}
    <button type="button" class="rounded-2xl border border-border px-3 py-2 text-xs hover:bg-surface-muted disabled:opacity-50" disabled={busy} onclick={() => refreshAsync()}>Actualiser</button>
  </div>
</section>

<!-- Connexion Ollama -->
<section class="space-y-3">
  <h3 class="text-sm font-semibold">Connexion Ollama</h3>
  <label class="block space-y-1">
    <span class="text-xs text-text-muted">Adresse (local ou réseau)</span>
    <input type="url" class="w-full rounded-xl border border-border bg-bg px-3 py-2 text-sm outline-none focus:border-accent-blue" bind:value={config.ollamaHost} placeholder="http://127.0.0.1:11434 ou http://192.168.x.x:11434" />
  </label>
  <label class="block space-y-1">
    <span class="text-xs text-text-muted">Modèle actif</span>
    <select class="w-full rounded-xl border border-border bg-bg px-3 py-2 text-sm outline-none focus:border-accent-blue" bind:value={config.selectedModel}>
      {#if chatModels.length}
        {#each chatModels as model (model)}
          <option value={model}>{model}</option>
        {/each}
      {:else}
        <option value={config.selectedModel}>{config.selectedModel} (à télécharger)</option>
      {/if}
    </select>
    {#if config.selectedModel && status?.available && chatModels.length && !chatModels.some((m) => m === config.selectedModel || m.startsWith(`${config.selectedModel}:`))}
      <p class="text-[11px] text-danger">
        Le modèle « {config.selectedModel} » n'est pas installé dans Ollama — téléchargez-le ci-dessous ou choisissez un autre modèle.
      </p>
    {/if}
  </label>
  <button type="button" class="w-full rounded-2xl bg-accent-blue/30 py-2 text-xs font-medium hover:bg-accent-blue/50 disabled:opacity-50" disabled={busy} onclick={saveConfig}>Enregistrer</button>
</section>

<!-- Modèles Ollama -->
<section class="space-y-3">
  <h3 class="text-sm font-semibold">Modèles Ollama recommandés</h3>
  {#if pullProgress}
    <div class="rounded-2xl border border-accent-blue/40 bg-accent-blue/10 p-3 text-xs">
      <p class="font-medium">{pullProgress.model}</p>
      <p class="text-text-muted">{pullProgress.status}</p>
      {#if pullProgress.percent != null}
        <div class="mt-2 h-1.5 overflow-hidden rounded-full bg-border">
          <div class="h-full rounded-full bg-accent-blue transition-all" style:width="{Math.min(pullProgress.percent, 100)}%"></div>
        </div>
      {/if}
    </div>
  {/if}
  {#if loading && recommended.length === 0}
    <div class="animate-pulse h-16 rounded-2xl bg-surface-muted"></div>
  {:else}
    <ul class="space-y-2">
      {#each recommended as model (model.id)}
        <li class="rounded-2xl border border-border bg-surface-muted p-3">
          <div class="flex items-start justify-between gap-2">
            <div>
              <p class="text-sm font-medium">{model.label}</p>
              <p class="text-xs text-text-muted">{model.description}</p>
            </div>
            {#if isInstalled(model.id)}
              <span class="shrink-0 rounded-lg bg-accent-mint/30 px-2 py-0.5 text-[10px]">Installé</span>
            {/if}
          </div>
          <div class="mt-2 flex gap-2">
            <button type="button" class="rounded-xl bg-accent-lavender/40 px-2 py-1 text-[11px] hover:bg-accent-lavender/60 disabled:opacity-40" disabled={pulling || isInstalled(model.id)} onclick={() => pullModel(model.id)}>
              {isInstalled(model.id) ? "Déjà là" : "Télécharger"}
            </button>
          </div>
        </li>
      {/each}
    </ul>
  {/if}
</section>