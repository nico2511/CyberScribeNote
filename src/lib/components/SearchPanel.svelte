<script lang="ts">
  import type { SearchResult } from "$lib/types";
  import PixelIcon from "./PixelIcon.svelte";
  import {
    clampSearchHighlight,
    defaultSearchHighlight,
    moveSearchHighlight,
  } from "$lib/stores/searchListNav";

  interface Props {
    open: boolean;
    query: string;
    results: SearchResult[];
    loading: boolean;
    mode?: "text" | "semantic";
    semanticReady?: boolean;
    semanticHint?: string;
    onQueryChange: (q: string) => void;
    onSelect: (path: string) => void;
    onClose: () => void;
    onToggleMode?: () => void;
    ollamaAvailable?: boolean;
    onAskScribe?: () => void;
  }

  let {
    open,
    query,
    results,
    loading,
    mode = "text",
    semanticReady = true,
    semanticHint = "",
    onQueryChange,
    onSelect,
    onClose,
    onToggleMode,
    ollamaAvailable = true,
    onAskScribe,
  }: Props = $props();

  let inputEl = $state<HTMLInputElement | null>(null);
  let listEl = $state<HTMLUListElement | null>(null);
  let activeIndex = $state(-1);

  const trimmedQuery = $derived(query.trim());
  const showRecents = $derived(!trimmedQuery && results.length > 0);
  const showVaultAsk = $derived(!!trimmedQuery && results.length > 0 && !showRecents);
  const vaultAskLabel = $derived(
    results.length === 1
      ? "Demander à Scribe sur cette note"
      : `Demander à Scribe sur ces ${results.length} notes`,
  );
  const vaultAskTitle = $derived(
    ollamaAvailable
      ? "Synthèse ancrée sur les notes trouvées (Ctrl+Entrée)"
      : "Ollama hors ligne — démarrez-le dans Réglages (Ctrl+,)",
  );
  const vaultAskEnabled = $derived(ollamaAvailable && !!onAskScribe && !loading);

  $effect(() => {
    if (open && inputEl) {
      inputEl.focus();
      inputEl.select();
    }
  });

  $effect(() => {
    void open;
    void results.length;
    void trimmedQuery;
    activeIndex = defaultSearchHighlight(results.length);
  });

  $effect(() => {
    if (activeIndex < 0 || !listEl) return;
    const row = listEl.querySelector<HTMLElement>(`[data-search-idx="${activeIndex}"]`);
    row?.scrollIntoView({ block: "nearest" });
  });

  function selectActive() {
    const hit = results[activeIndex];
    if (hit) onSelect(hit.path);
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      activeIndex = moveSearchHighlight(activeIndex, 1, results.length);
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      activeIndex = moveSearchHighlight(activeIndex, -1, results.length);
      return;
    }
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      if (!vaultAskEnabled || !showVaultAsk) return;
      e.preventDefault();
      onAskScribe?.();
      return;
    }
    if (e.key === "Enter") {
      if (results.length === 0) return;
      e.preventDefault();
      if (activeIndex < 0) activeIndex = 0;
      selectActive();
    }
  }

  function onMouseEnterRow(index: number) {
    activeIndex = clampSearchHighlight(index, results.length);
  }
</script>

{#if open}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <div
    class="fixed inset-0 z-50 flex items-start justify-center bg-black/30 pt-[15vh] backdrop-blur-sm"
    role="presentation"
    onclick={onClose}
  >
    <div
      class="w-full max-w-xl overflow-hidden rounded-2xl border border-border bg-surface shadow-lg"
      style:box-shadow="var(--shadow)"
      onclick={(e) => e.stopPropagation()}
      onkeydown={handleKeydown}
      role="dialog"
      aria-modal="true"
      aria-label="Recherche rapide"
      tabindex="-1"
    >
      <div class="flex items-center gap-3 border-b border-border px-4 py-3">
        <div
          class="flex shrink-0 rounded-lg border border-border bg-surface-muted p-0.5"
          role="group"
          aria-label="Mode de recherche"
        >
          <button
            type="button"
            class="rounded-md px-2 py-0.5 text-[11px] font-semibold transition {mode === 'text'
              ? 'bg-surface text-text'
              : 'text-text-muted hover:text-text'}"
            aria-pressed={mode === "text"}
            onclick={() => mode !== "text" && onToggleMode?.()}
          >
            Texte
          </button>
          <button
            type="button"
            class="rounded-md px-2 py-0.5 text-[11px] font-semibold transition {mode === 'semantic'
              ? 'bg-surface text-text'
              : 'text-text-muted hover:text-text'}"
            aria-pressed={mode === "semantic"}
            title={semanticReady ? "Recherche sémantique RAG locale" : semanticHint || "RAG indisponible"}
            onclick={() => mode !== "semantic" && onToggleMode?.()}
          >
            Sémantique
          </button>
        </div>
        <PixelIcon name="search" size={16} class="text-accent-blue" />
        <input
          bind:this={inputEl}
          type="search"
          class="flex-1 bg-transparent text-sm outline-none placeholder:text-text-muted"
          placeholder="Rechercher une note… (Ctrl+T)"
          value={query}
          oninput={(e) => onQueryChange(e.currentTarget.value)}
        />
        <kbd class="rounded-lg border border-border px-2 py-0.5 text-[10px] text-text-muted">Esc</kbd>
      </div>

      <div class="max-h-80 overflow-y-auto">
        {#if loading}
          <p class="px-4 py-6 text-center text-sm text-text-muted">Recherche…</p>
        {:else if trimmedQuery && results.length === 0}
          <p class="px-4 py-6 text-center text-sm text-text-muted">
            {mode === "semantic" && semanticHint ? semanticHint : "Aucun résultat"}
          </p>
        {:else if results.length > 0}
          {#if showRecents}
            <p class="border-b border-border/60 px-4 py-2 text-[10px] font-semibold uppercase tracking-wide text-text-muted">
              Notes récentes
            </p>
          {/if}
          <ul bind:this={listEl}>
            {#each results as result, idx (result.path)}
              <li>
                <button
                  type="button"
                  data-search-idx={idx}
                  class="flex w-full flex-col gap-0.5 border-b border-border/50 px-4 py-3 text-left transition hover:bg-surface-muted {activeIndex === idx
                    ? 'bg-accent-blue/15 ring-1 ring-inset ring-accent-blue/40'
                    : ''}"
                  onclick={() => onSelect(result.path)}
                  onmouseenter={() => onMouseEnterRow(idx)}
                >
                  <span class="text-sm font-medium">{result.title}</span>
                  <span class="truncate text-xs text-text-muted">{result.snippet || result.path}</span>
                </button>
              </li>
            {/each}
          </ul>
        {:else}
          <p class="px-4 py-6 text-center text-sm text-text-muted">
            Tapez pour rechercher dans vos notes
          </p>
        {/if}
      </div>
      {#if showVaultAsk}
        <div class="border-t border-border bg-surface-muted/40 px-4 py-3">
          <button
            type="button"
            class="flex w-full items-center justify-center gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-xs font-semibold transition hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-50"
            disabled={!vaultAskEnabled}
            title={vaultAskTitle}
            onclick={() => onAskScribe?.()}
          >
            <PixelIcon name="ai" size={16} class="text-accent-lavender-text" />
            {vaultAskLabel}
            <kbd class="rounded border border-border px-1.5 py-0.5 text-[9px] text-text-muted">Ctrl+Entrée</kbd>
          </button>
        </div>
      {/if}
    </div>
  </div>
{/if}