<script lang="ts">
  import type { SkillId } from "$lib/ai/skills";
  import { skillsByIntention } from "$lib/ai/scribeCatalog";
  import {
    paletteClampIndex,
    paletteDefaultIndex,
    paletteMoveHighlight,
    paletteRowAtIndex,
    paletteSelectableRows,
    type PaletteSelectableRow,
  } from "$lib/ai/scribePaletteNav";

  interface Props {
    open: boolean;
    query: string;
    hasSelection: boolean;
    ollamaAvailable: boolean;
    onQueryChange: (q: string) => void;
    onSkill: (id: SkillId) => void;
    onBrain: (instruction: string) => void;
    onFreePrompt: (instruction: string) => void;
    onClose: () => void;
  }

  let {
    open,
    query,
    hasSelection,
    ollamaAvailable,
    onQueryChange,
    onSkill,
    onBrain,
    onFreePrompt,
    onClose,
  }: Props = $props();

  let inputEl = $state<HTMLInputElement | null>(null);
  let listEl = $state<HTMLDivElement | null>(null);
  let activeIndex = $state(-1);

  const targetLabel = $derived(hasSelection ? "Cible : sélection" : "Cible : note entière");

  const selectableRows = $derived(paletteSelectableRows(query, ollamaAvailable));
  const grouped = $derived(skillsByIntention(query));
  const idToFlatIndex = $derived.by(() => {
    const map = new Map<string, number>();
    selectableRows.forEach((row, i) => map.set(row.id, i));
    return map;
  });

  $effect(() => {
    if (open && inputEl) {
      inputEl.focus();
      inputEl.select();
    }
  });

  $effect(() => {
    void open;
    void query;
    void ollamaAvailable;
    activeIndex = paletteDefaultIndex(selectableRows);
  });

  $effect(() => {
    const row = paletteRowAtIndex(activeIndex, selectableRows);
    if (!row?.id || !listEl) return;
    const el = listEl.querySelector<HTMLElement>(`[data-palette-id="${row.id}"]`);
    el?.scrollIntoView({ block: "nearest" });
  });

  function rowActive(row: PaletteSelectableRow): boolean {
    const flat = idToFlatIndex.get(row.id);
    return flat != null && flat === activeIndex;
  }

  function activate(row: PaletteSelectableRow) {
    if (row.iaBlocked) return;
    const text = (row.hint ?? query).trim();
    if (row.kind === "skill" && row.skillId) {
      onSkill(row.skillId);
      return;
    }
    if (row.kind === "brain") {
      onBrain(text);
      return;
    }
    if (row.kind === "freePrompt") {
      onFreePrompt(text);
    }
  }

  function selectActive() {
    const row = paletteRowAtIndex(activeIndex, selectableRows);
    if (row) activate(row);
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      activeIndex = paletteMoveHighlight(activeIndex, 1, selectableRows);
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      activeIndex = paletteMoveHighlight(activeIndex, -1, selectableRows);
      return;
    }
    if (e.key === "Enter") {
      if (selectableRows.length === 0) return;
      e.preventDefault();
      if (activeIndex < 0) activeIndex = 0;
      selectActive();
    }
  }

  function onMouseEnterRow(row: PaletteSelectableRow) {
    const flat = idToFlatIndex.get(row.id);
    if (flat != null) activeIndex = paletteClampIndex(flat, selectableRows);
  }
</script>

{#if open}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <div
    class="fixed inset-0 z-[70] flex items-start justify-center bg-black/30 pt-[12vh] backdrop-blur-sm"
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
      aria-label="Palette Scribe"
      tabindex="-1"
    >
      <div class="border-b border-border px-4 py-3">
        <div class="flex items-center gap-3">
          <span class="text-accent-lavender" aria-hidden="true">✦</span>
          <input
            bind:this={inputEl}
            type="search"
            class="min-w-0 flex-1 bg-transparent text-sm text-text outline-none placeholder:text-text-muted"
            placeholder="Skill, consigne libre ou filtre…"
            value={query}
            oninput={(e) => onQueryChange(e.currentTarget.value)}
            aria-label="Recherche dans la palette Scribe"
            autocomplete="off"
            spellcheck="false"
          />
          <kbd
            class="hidden rounded-lg border border-border bg-surface-muted px-1.5 py-0.5 text-[10px] text-text-muted sm:inline"
          >
            Échap
          </kbd>
        </div>
        <p class="mt-1.5 text-[11px] text-text-muted">
          {targetLabel}
          {#if !ollamaAvailable}
            · <span class="text-danger">Ollama hors ligne — navigation seule</span>
          {/if}
        </p>
      </div>

      <div bind:this={listEl} class="max-h-[min(58vh,420px)] overflow-y-auto py-1" role="listbox">
        {#if !ollamaAvailable}
          <p class="px-4 py-2 text-xs text-text-muted">
            Démarrez Ollama dans les Réglages pour exécuter une action IA.
          </p>
        {/if}

        {#each selectableRows.filter((r) => r.kind === "brain" || r.kind === "freePrompt") as row (row.id)}
          <button
            type="button"
            role="option"
            aria-selected={rowActive(row)}
            data-palette-id={row.id}
            class="flex w-full flex-col gap-0.5 px-4 py-2 text-left transition hover:bg-accent-lavender/20 {row.iaBlocked
              ? 'cursor-not-allowed opacity-55'
              : ''} {rowActive(row) ? 'bg-accent-lavender/25' : ''}"
            disabled={row.iaBlocked}
            onclick={() => activate(row)}
            onmouseenter={() => onMouseEnterRow(row)}
          >
            <span class="text-xs font-semibold text-text">{row.label}</span>
            {#if row.hint}
              <span class="line-clamp-1 text-[11px] text-text-muted">{row.hint}</span>
            {/if}
          </button>
        {/each}

        {#each grouped as group (group.intention.id)}
          <div class="px-4 pt-2" role="presentation">
            <p class="text-[11px] font-semibold uppercase tracking-wide text-text-muted">
              {group.intention.label}
            </p>
            <p class="text-[10px] text-text-muted">{group.intention.subtitle}</p>
          </div>
          {#each group.skills as skill (skill.id)}
            {@const rowId = `skill:${skill.id}`}
            {@const row = selectableRows.find((r) => r.id === rowId)}
            {#if row}
              <button
                type="button"
                role="option"
                aria-selected={rowActive(row)}
                data-palette-id={row.id}
                class="flex w-full flex-col gap-0.5 px-4 py-2 text-left transition hover:bg-accent-lavender/15 {row.iaBlocked
                  ? 'cursor-not-allowed opacity-55'
                  : ''} {rowActive(row) ? 'bg-accent-lavender/20' : ''}"
                disabled={row.iaBlocked}
                onclick={() => activate(row)}
                onmouseenter={() => onMouseEnterRow(row)}
              >
                <span class="text-xs font-medium text-text">{skill.label}</span>
                <span class="text-[11px] text-text-muted">{skill.hint}</span>
              </button>
            {/if}
          {/each}
        {/each}

        {#if grouped.length === 0 && selectableRows.length === 0}
          <p class="px-4 py-6 text-center text-xs text-text-muted">Aucun skill ne correspond.</p>
        {/if}
      </div>

      <div class="border-t border-border px-4 py-2 text-[10px] text-text-muted">
        ↑↓ naviguer · Entrée valider · filtre par nom, description ou intention
      </div>
    </div>
  </div>
{/if}