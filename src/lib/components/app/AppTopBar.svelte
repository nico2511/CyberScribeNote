<script lang="ts">
  import PixelIcon from "$lib/components/PixelIcon.svelte";
  import AiStatusPill from "$lib/components/AiStatusPill.svelte";
  import type { ThemeMode } from "$lib/types";

  interface Props {
    recording: boolean;
    voiceHotkey: string;
    ollamaAvailable: boolean;
    activeModel: string;
    effectiveNumCtx?: number | null;
    aiLoading?: boolean;
    proactiveLoading?: boolean;
    streamPreviewLength?: number;
    activeStream?: boolean;
    chatModelMissing?: boolean;
    statusMessage: string;
    theme: ThemeMode;
    onVoiceToggle: () => void;
    onOllamaClick: () => void;
    onSearch: () => void;
    onSettings: () => void;
    onThemeToggle: () => void;
    focusMode?: boolean;
    onFocusToggle?: () => void;
  }

  let {
    recording,
    voiceHotkey,
    ollamaAvailable,
    activeModel,
    effectiveNumCtx = null,
    aiLoading = false,
    proactiveLoading = false,
    streamPreviewLength = 0,
    activeStream = false,
    chatModelMissing = false,
    statusMessage,
    theme,
    onVoiceToggle,
    onOllamaClick,
    onSearch,
    onSettings,
    onThemeToggle,
    focusMode = false,
    onFocusToggle,
  }: Props = $props();
</script>

<header class="flex shrink-0 items-center justify-between px-4 py-2">
  <div class="flex items-center gap-3 text-xs text-text-muted">
    <button
      type="button"
      class="rounded-lg px-2 py-0.5 transition hover:bg-surface-muted {recording ? 'bg-danger/20' : ''}"
      onclick={onVoiceToggle}
      aria-label="Dictée vocale, raccourci {voiceHotkey}"
      title="Push-to-talk ({voiceHotkey}) — appuyez pour parler, rappuyez pour arrêter"
    >
      <span class="inline-flex items-center gap-1">
        <PixelIcon name="mic" size={16} class={recording ? "text-danger" : ""} />
        {recording ? "REC…" : voiceHotkey}
      </span>
    </button>
    <button
      type="button"
      class="rounded-lg transition hover:bg-surface-muted"
      onclick={onOllamaClick}
      title="Statut IA locale — ouvrir les réglages Ollama"
    >
      <AiStatusPill
        model={activeModel}
        {effectiveNumCtx}
        {ollamaAvailable}
        {aiLoading}
        {proactiveLoading}
        {streamPreviewLength}
        {activeStream}
      />
    </button>
    {#if chatModelMissing && ollamaAvailable}
      <span class="text-danger">Modèle non installé</span>
    {/if}
    {#if statusMessage}
      <span class="text-accent-blue">· {statusMessage}</span>
    {/if}
  </div>
  <div class="flex items-center gap-2">
    {#if onFocusToggle}
      <button
        type="button"
        class="rounded-2xl border border-border px-3 py-1.5 text-xs transition hover:bg-surface-muted {focusMode
          ? 'bg-accent-lavender/25 ring-1 ring-accent-lavender/50'
          : ''}"
        onclick={onFocusToggle}
        title="Mode focus — masque panneaux latéraux (Ctrl+.)"
        aria-pressed={focusMode}
      >
        {focusMode ? "◉ Focus" : "◎ Focus"}
        <kbd class="ml-1 rounded border border-border px-1 text-[10px]">Ctrl+.</kbd>
      </button>
    {/if}
    <button
      type="button"
      class="rounded-2xl border border-border px-3 py-1.5 text-xs transition hover:bg-surface-muted"
      onclick={onSearch}
    >
      ⌕ Recherche
      <kbd class="ml-1 rounded border border-border px-1 text-[10px]">Ctrl+T</kbd>
    </button>
    <button
      type="button"
      class="rounded-2xl border border-border px-3 py-1.5 text-xs transition hover:bg-surface-muted"
      onclick={onSettings}
    >
      ⚙ Réglages
      <kbd class="ml-1 rounded border border-border px-1 text-[10px]">Ctrl+,</kbd>
    </button>
    <button
      type="button"
      class="rounded-2xl border border-border px-3 py-1.5 text-xs transition hover:bg-surface-muted"
      onclick={onThemeToggle}
    >
      {theme === "light" ? "☾ Sombre" : "☀ Clair"}
    </button>
  </div>
</header>