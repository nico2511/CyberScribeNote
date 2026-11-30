<script lang="ts">
  import type { FormatToolbarButton } from "$lib/components/markdownToolbarTypes";

  interface Props {
    buttons: FormatToolbarButton[];
    moreButtons?: FormatToolbarButton[];
    hidden?: boolean;
  }

  let { buttons, moreButtons = [], hidden = false }: Props = $props();

  let moreOpen = $state(false);
  let moreRef = $state<HTMLDivElement | null>(null);

  function toggleMore(e: MouseEvent) {
    e.stopPropagation();
    moreOpen = !moreOpen;
  }

  function runMore(btn: FormatToolbarButton) {
    btn.action();
    moreOpen = false;
  }

  function handleWindowClick(e: MouseEvent) {
    const target = e.target as HTMLElement;
    if (moreOpen && moreRef && !moreRef.contains(target)) {
      moreOpen = false;
    }
  }
</script>

<svelte:window onclick={handleWindowClick} onkeydown={(e) => e.key === "Escape" && (moreOpen = false)} />

{#if !hidden}
  <div
    class="flex flex-wrap items-center gap-1 border-b border-border bg-surface-muted/50 px-4 py-1.5"
    role="toolbar"
    aria-label="Formatage"
  >
    {#each buttons as btn (btn.title)}
      <button
        type="button"
        class="rounded-lg border border-border bg-surface px-2 py-0.5 font-mono text-[11px] transition hover:bg-accent-blue/20"
        title={btn.title}
        aria-label={btn.title}
        onclick={btn.action}
      >
        {btn.label}
      </button>
    {/each}

    {#if moreButtons.length > 0}
      <div class="relative" bind:this={moreRef}>
        <button
          type="button"
          class="rounded-lg border border-border bg-surface px-2 py-0.5 font-mono text-[11px] transition hover:bg-accent-blue/20 {moreOpen
            ? 'bg-accent-blue/20'
            : ''}"
          title="Plus d'outils de formatage"
          aria-label="Plus d'outils de formatage"
          aria-expanded={moreOpen}
          aria-haspopup="menu"
          onclick={toggleMore}
        >
          …
        </button>
        {#if moreOpen}
          <div
            role="menu"
            class="absolute left-0 top-full z-50 mt-1 min-w-[10rem] overflow-hidden rounded-xl border border-border bg-surface py-1 shadow-lg"
            style:box-shadow="var(--shadow)"
          >
            {#each moreButtons as btn (btn.title)}
              <button
                type="button"
                role="menuitem"
                class="block w-full px-3 py-1.5 text-left font-mono text-[11px] transition hover:bg-surface-muted"
                title={btn.title}
                onclick={() => runMore(btn)}
              >
                <span class="font-semibold">{btn.label}</span>
                <span class="ml-1 text-[10px] text-text-muted">{btn.title}</span>
              </button>
            {/each}
          </div>
        {/if}
      </div>
    {/if}
  </div>
{/if}