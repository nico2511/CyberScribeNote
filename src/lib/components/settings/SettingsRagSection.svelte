<script lang="ts">
  import type { RagStatus } from "$lib/ai/rag";

  interface Props {
    ragStatus: RagStatus | null;
    busy: boolean;
    ragBusy: boolean;
    pulling: boolean;
    reindexRag: () => void;
  }

  let { ragStatus, busy, ragBusy, pulling, reindexRag }: Props = $props();
</script>

<!-- RAG -->
<section class="space-y-3 border-t border-border pt-4">
  <h3 class="text-sm font-semibold">RAG · recherche sémantique</h3>
  <p class="text-[11px] text-text-muted leading-relaxed">
    Indexe le vault avec <code class="text-accent-blue">nomic-embed-text</code> pour enrichir
    les résumés. Les prompts custom et la reformulation restent ancrés sur la note
    ouverte (sauf si le prompt demande explicitement les autres notes).
  </p>
  <div class="rounded-2xl border border-border bg-surface-muted p-3 text-xs space-y-1">
    <div class="flex justify-between">
      <span class="text-text-muted">État</span>
      <span class={ragStatus?.indexed ? "text-accent-mint" : "text-text-muted"}>
        {ragStatus?.indexed ? "Indexé" : "Non indexé"}
      </span>
    </div>
    <div class="flex justify-between">
      <span class="text-text-muted">Extraits</span>
      <span>{ragStatus?.chunkCount ?? 0}</span>
    </div>
    <div class="flex justify-between">
      <span class="text-text-muted">Notes</span>
      <span>{ragStatus?.noteCount ?? 0}</span>
    </div>
    {#if ragStatus?.updatedAt}
      <p class="truncate text-[10px] text-text-muted" title={ragStatus.updatedAt}>
        Maj · {ragStatus.updatedAt}
      </p>
    {/if}
  </div>
  <button
    type="button"
    class="w-full rounded-2xl bg-accent-lavender/40 py-2 text-xs font-medium hover:bg-accent-lavender/60 disabled:opacity-50"
    disabled={busy || ragBusy || pulling}
    onclick={reindexRag}
  >
    {ragBusy ? "Indexation…" : "Indexer / réindexer le vault"}
  </button>
</section>