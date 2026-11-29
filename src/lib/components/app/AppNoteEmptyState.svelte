<script lang="ts">
  import PixelIcon from "$lib/components/PixelIcon.svelte";

  interface Props {
    ollamaAvailable: boolean;
    onCreateNote: () => void;
    onOpenSettings: () => void;
  }

  let { ollamaAvailable, onCreateNote, onOpenSettings }: Props = $props();
</script>

<section
  class="flex flex-1 flex-col items-center justify-center gap-4 rounded-3xl border border-border bg-surface text-center shadow-sm"
>
  <PixelIcon name="note" size={24} class="text-accent-lavender" />
  <div>
    <h2 class="text-xl font-semibold">Sélectionnez ou créez une note</h2>
    <p class="mt-1 text-sm text-text-muted">
      Votre vault est dans Documents/CyberScribeNote/vault
    </p>
  </div>
  <div class="flex gap-2">
    <button type="button" class="btn-accent px-4 py-2 text-sm" onclick={onCreateNote}>
      + Nouvelle note
    </button>
    {#if !ollamaAvailable}
      <button
        type="button"
        class="btn-ghost border border-border px-4 py-2 text-sm"
        onclick={onOpenSettings}
      >
        Configurer Ollama
      </button>
    {/if}
  </div>
</section>