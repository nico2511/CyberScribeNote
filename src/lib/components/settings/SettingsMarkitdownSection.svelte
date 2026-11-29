<script lang="ts">
  import type { MarkitdownStatus } from "$lib/types";

  interface Props {
    markitdown: MarkitdownStatus | null;
    busy: boolean;
    installMarkitdownDeps: () => void;
    openMarkitdownRepo: () => void;
  }

  let { markitdown, busy, installMarkitdownDeps, openMarkitdownRepo }: Props = $props();
</script>

<!-- Import documents (MarkItDown) -->
<section class="space-y-3 border-t border-border pt-4">
  <h3 class="text-sm font-semibold">Import documents → Markdown</h3>
  <p class="text-[11px] leading-relaxed text-text-muted">
    Conversion via
    <a
      class="underline hover:text-text"
      href="https://github.com/microsoft/markitdown"
      onclick={(e) => {
        e.preventDefault();
        openMarkitdownRepo();
      }}>Microsoft MarkItDown</a
    >
    (PDF, Word, PowerPoint, Excel, HTML, EPUB…). Nécessite Python 3.10+ et le paquet pip
    (séparé de la voix). Depuis la barre latérale : bouton <strong>Doc</strong>.
  </p>
  <div class="rounded-2xl border border-border bg-surface-muted p-4 text-sm">
    <div class="flex justify-between py-1">
      <span class="text-text-muted">Python</span>
      <span class="truncate text-right text-[11px]" title={markitdown?.pythonPath}>
        {markitdown?.pythonFound ? markitdown.pythonPath : "Non trouvé"}
      </span>
    </div>
    <div class="flex justify-between py-1">
      <span class="text-text-muted">MarkItDown</span>
      <span class={markitdown?.depsOk ? "text-accent-mint" : "text-danger"}>
        {markitdown?.depsOk ? "Installé ✓" : "Manquant"}
      </span>
    </div>
    <div class="flex justify-between gap-2 py-1">
      <span class="shrink-0 text-text-muted">Script</span>
      <span
        class="truncate text-right text-[11px]"
        title={markitdown?.scriptPath}
      >
        {markitdown?.scriptPath
          ? markitdown.scriptPath.split(/[/\\]/).pop()
          : "Introuvable"}
      </span>
    </div>
  </div>
  {#if markitdown?.error}
    <p class="rounded-xl bg-danger/10 px-3 py-2 text-[11px] text-danger">{markitdown.error}</p>
  {/if}
  <button
    type="button"
    class="rounded-2xl bg-accent-mint/40 px-3 py-2 text-xs font-medium hover:bg-accent-mint/60 disabled:opacity-50"
    disabled={busy || !markitdown?.pythonFound}
    onclick={installMarkitdownDeps}
  >
    {markitdown?.depsOk ? "Réinstaller MarkItDown (pip)" : "Installer MarkItDown (pip)"}
  </button>
</section>