<script lang="ts">
  import type { AiAction } from "$lib/types";
  import type { TextSelection } from "$lib/voice/commands";
  import { TRANSLATE_LANGUAGES, type TranslateLang } from "$lib/ai/languages";
  import AiStatusPill from "$lib/components/AiStatusPill.svelte";

  interface Props {
    ollamaAvailable: boolean;
    aiLoading: boolean;
    activeModel?: string;
    effectiveNumCtx?: number | null;
    proactiveLoading?: boolean;
    streamPreviewLength?: number;
    activeStream?: boolean;
    selection: TextSelection | null;
    companionOpen?: boolean;
    companionBusy?: boolean;
    companionBusyLabel?: string;
    onToggleCompanion?: () => void;
    dirty: boolean;
    saving: boolean;
    onInsertImage: () => void;
    onExport: () => void;
    onOpenHistory?: () => void;
    onSave: () => void;
    onImageResize: (width: string) => void;
    imageSelected?: boolean;
    onPrepareAiMenu: () => void;
    onAiMenuClosed: () => void;
    onAiRun: (action: AiAction, translateTo?: TranslateLang) => void;
    onOpenScribePalette?: () => void;
  }

  let {
    ollamaAvailable,
    aiLoading,
    activeModel = "",
    effectiveNumCtx = null,
    proactiveLoading = false,
    streamPreviewLength = 0,
    activeStream = false,
    selection,
    companionOpen = false,
    companionBusy = false,
    companionBusyLabel = "",
    onToggleCompanion,
    dirty,
    saving,
    onInsertImage,
    onExport,
    onOpenHistory,
    onSave,
    onImageResize,
    imageSelected = false,
    onPrepareAiMenu,
    onAiMenuClosed,
    onAiRun,
    onOpenScribePalette,
  }: Props = $props();

  let aiMenuOpen = $state(false);
  let translateMenuOpen = $state(false);
  let aiMenuRef = $state<HTMLDivElement | null>(null);
  let imageMenuOpen = $state(false);

  const aiActions: { id: AiAction; label: string; desc: string }[] = [
    { id: "summarize", label: "Résumer", desc: "Ajoute un résumé en fin de note" },
    { id: "reformulate", label: "Reformuler", desc: "Suggestion (panneau Compagnon)" },
    { id: "correct", label: "Corriger", desc: "Orthographe & grammaire" },
  ];

  function setImageWidth(width: string) {
    onImageResize(width);
    imageMenuOpen = false;
  }

  function toggleAiMenu(e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    imageMenuOpen = false;
    if (!aiMenuOpen) {
      onPrepareAiMenu();
      aiMenuOpen = true;
    } else {
      onAiMenuClosed();
      aiMenuOpen = false;
      translateMenuOpen = false;
    }
  }

  function runAi(e: MouseEvent, action: AiAction, translateTo?: TranslateLang) {
    e.stopPropagation();
    aiMenuOpen = false;
    translateMenuOpen = false;
    onAiRun(action, translateTo);
  }

  function handleWindowClick(e: MouseEvent) {
    const target = e.target as HTMLElement;
    if (aiMenuOpen && aiMenuRef && !aiMenuRef.contains(target)) {
      aiMenuOpen = false;
      translateMenuOpen = false;
      onAiMenuClosed();
    }
    if (imageMenuOpen && !target.closest?.("[data-image-menu]")) {
      imageMenuOpen = false;
    }
  }
</script>

<svelte:window onclick={handleWindowClick} />

<div class="flex items-center gap-2">
  <button
    type="button"
    class="rounded-2xl border border-border bg-surface px-3 py-1.5 text-xs transition hover:bg-surface-muted"
    onclick={onInsertImage}
    title="Insérer une image à la position du curseur"
  >
    Image
  </button>

  {#if imageSelected}
    <div class="relative" data-image-menu>
      <button
        type="button"
        class="rounded-2xl border border-border bg-surface px-3 py-1.5 text-xs transition hover:bg-surface-muted"
        onclick={(e) => {
          e.stopPropagation();
          aiMenuOpen = false;
          imageMenuOpen = !imageMenuOpen;
        }}
        title="Redimensionner l'image sélectionnée"
        aria-label="Taille de l'image sélectionnée"
      >
        Taille
      </button>
      {#if imageMenuOpen}
        <div
          class="absolute right-0 top-full z-50 mt-1 min-w-[8rem] overflow-hidden rounded-xl border border-border bg-surface py-1 shadow-lg"
          style:box-shadow="var(--shadow)"
        >
          {#each [["280", "S"], ["420", "M"], ["640", "L"], ["100%", "100%"]] as [w, label]}
            <button
              type="button"
              class="block w-full px-3 py-1.5 text-left text-xs hover:bg-surface-muted"
              onclick={() => setImageWidth(w)}
            >
              {label}
            </button>
          {/each}
        </div>
      {/if}
    </div>
  {/if}

  <!-- Pas d'overflow-hidden ici : sinon le menu IA est clipé et « ne fait rien ». -->
  <div
    class="relative z-40 flex min-w-0 items-stretch rounded-2xl border border-border"
    bind:this={aiMenuRef}
  >
    {#if onToggleCompanion}
      <button
        type="button"
        class="relative min-w-[7.5rem] overflow-hidden rounded-l-2xl bg-surface px-3 py-1.5 text-xs transition hover:bg-surface-muted {companionOpen
          ? 'bg-accent-lavender/30'
          : ''}"
        onclick={(e) => {
          e.stopPropagation();
          aiMenuOpen = false;
          onToggleCompanion();
        }}
        title="Afficher / masquer le panneau Compagnon IA"
      >
        {#if companionBusy}
          <span
            class="pointer-events-none absolute inset-y-0 left-0 bg-accent-lavender/45 companion-work-bar"
            aria-hidden="true"
          ></span>
        {/if}
        <span class="relative z-[1]">Compagnon IA</span>
      </button>
    {/if}
    <button
      type="button"
      class="border-l border-border bg-surface px-2.5 py-1.5 text-xs font-medium transition hover:bg-accent-lavender/25 disabled:opacity-40 {aiMenuOpen
        ? 'bg-accent-lavender/30'
        : ''} {onToggleCompanion ? 'rounded-r-2xl' : 'rounded-2xl'}"
      disabled={aiLoading}
      title={ollamaAvailable ? "Actions IA (résumer, reformuler…)" : "Configurez Ollama dans les réglages"}
      onclick={toggleAiMenu}
      aria-label="Menu actions IA"
      aria-expanded={aiMenuOpen}
      aria-haspopup="menu"
    >
      {aiLoading ? "…" : "IA ▾"}
    </button>
    {#if aiMenuOpen}
      <div
        role="menu"
        class="absolute right-0 top-full z-[80] mt-1 min-w-[13rem] overflow-hidden rounded-xl border border-border bg-surface py-1 shadow-lg"
        style:box-shadow="var(--shadow)"
      >
        <button
          type="button"
          role="menuitem"
          class="block w-full border-b border-border px-3 py-2 text-left transition hover:bg-accent-lavender/20"
          onclick={(e) => {
            e.stopPropagation();
            aiMenuOpen = false;
            translateMenuOpen = false;
            onAiMenuClosed();
            onPrepareAiMenu();
            onOpenScribePalette?.();
          }}
        >
          <span class="block text-xs font-semibold text-accent-lavender">Palette Scribe…</span>
          <span class="block text-[10px] text-text-muted">Ctrl+K · tous les skills</span>
        </button>
        {#if !ollamaAvailable}
          <p class="border-b border-border px-3 py-2 text-xs text-text-muted">
            Ollama hors ligne — ouvrez les Réglages pour démarrer.
          </p>
        {/if}
        {#if selection}
          <p class="border-b border-border px-3 py-1.5 text-[10px] text-accent-lavender">
            Cible : sélection ({selection.text.length} car.)
          </p>
        {:else}
          <p class="border-b border-border px-3 py-1.5 text-[10px] text-text-muted">
            Cible : note entière
          </p>
        {/if}
        {#each aiActions as action (action.id)}
          <button
            type="button"
            role="menuitem"
            class="block w-full px-3 py-2 text-left transition hover:bg-surface-muted disabled:opacity-40"
            disabled={!ollamaAvailable || aiLoading}
            onclick={(e) => runAi(e, action.id)}
          >
            <span class="block text-xs font-medium">{action.label}</span>
            <span class="block text-[10px] text-text-muted">{action.desc}</span>
          </button>
        {/each}
        <button
          type="button"
          role="menuitem"
          class="block w-full px-3 py-2 text-left transition hover:bg-surface-muted disabled:opacity-40"
          disabled={!ollamaAvailable || aiLoading}
          onclick={(e) => {
            e.stopPropagation();
            translateMenuOpen = !translateMenuOpen;
          }}
        >
          <span class="block text-xs font-medium">Traduire ▾</span>
          <span class="block text-[10px] text-text-muted">EN · DE · ES · IT · PT · NL</span>
        </button>
        {#if translateMenuOpen}
          <div class="border-t border-border bg-surface-muted/50 py-1">
            {#each TRANSLATE_LANGUAGES as lang (lang.id)}
              <button
                type="button"
                role="menuitem"
                class="block w-full px-4 py-1.5 text-left text-xs transition hover:bg-accent-blue/20 disabled:opacity-40"
                disabled={!ollamaAvailable || aiLoading}
                onclick={(e) => runAi(e, "translate", lang.id)}
              >
                {lang.label}
                <span class="text-text-muted"> · {lang.native}</span>
              </button>
            {/each}
          </div>
        {/if}
      </div>
    {/if}
  </div>

  <button
    type="button"
    class="rounded-2xl border border-border bg-surface px-3 py-1.5 text-xs transition hover:bg-surface-muted"
    onclick={onExport}
  >
    Exporter
  </button>

  {#if onOpenHistory}
    <button
      type="button"
      class="rounded-2xl border border-border bg-surface px-3 py-1.5 text-xs transition hover:bg-surface-muted"
      title="Versions précédentes de cette note"
      onclick={onOpenHistory}
    >
      Historique
    </button>
  {/if}

  <button
    type="button"
    class="btn-accent px-3 py-1.5 text-xs disabled:opacity-40"
    disabled={!dirty || saving}
    onclick={onSave}
  >
    Sauver
  </button>

  <AiStatusPill
    class="hidden max-w-[min(14rem,32vw)] sm:inline-flex"
    model={activeModel}
    {effectiveNumCtx}
    {ollamaAvailable}
    {aiLoading}
    {proactiveLoading}
    {streamPreviewLength}
    {activeStream}
  />
</div>