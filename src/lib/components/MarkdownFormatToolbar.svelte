<script lang="ts">
  export interface FormatToolbarButton {
    label: string;
    title: string;
    action: () => void;
  }

  interface Props {
    buttons: FormatToolbarButton[];
  }

  let { buttons }: Props = $props();
</script>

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
</div>