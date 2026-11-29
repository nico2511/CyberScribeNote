<script lang="ts">
  import type { NoteFrontmatterMeta } from "$lib/note/frontmatter";

  interface Props {
    title: string;
    saving: boolean;
    externalConflict: boolean;
    saveFailed: boolean;
    dirty: boolean;
    noteMeta: NoteFrontmatterMeta;
    onReloadFromDisk?: () => void | Promise<void>;
    onForceSave?: () => void | Promise<void>;
    onEditTags: () => void;
  }

  let {
    title,
    saving,
    externalConflict,
    saveFailed,
    dirty,
    noteMeta,
    onReloadFromDisk,
    onForceSave,
    onEditTags,
  }: Props = $props();
</script>

<div class="min-w-0">
  <h2 class="truncate text-lg font-semibold">{title || "Sans titre"}</h2>
  <p class="text-xs text-text-muted">
    {#if saving}
      Sauvegarde…
    {:else if externalConflict}
      Conflit : le fichier a été modifié ailleurs — non enregistré
    {:else if saveFailed}
      Échec de la sauvegarde — modifications non enregistrées
    {:else if dirty}
      Modifications non sauvegardées
    {:else}
      Sauvegardé
    {/if}
    {#if noteMeta.updated}
      <span class="text-text-muted/80"> · maj {noteMeta.updated}</span>
    {/if}
  </p>
  {#if externalConflict}
    <div class="mt-1 flex flex-wrap gap-2">
      <button
        type="button"
        class="rounded-lg border border-border px-2 py-0.5 text-[10px] transition hover:bg-surface-muted"
        onclick={() => onReloadFromDisk?.()}
      >
        Recharger depuis le disque
      </button>
      <button
        type="button"
        class="rounded-lg border border-danger/40 px-2 py-0.5 text-[10px] text-danger transition hover:bg-danger/10"
        onclick={() => onForceSave?.()}
      >
        Écraser sur le disque
      </button>
    </div>
  {/if}
  <button
    type="button"
    class="mt-1 max-w-full truncate rounded-lg px-1.5 py-0.5 text-left text-[10px] text-text-muted transition hover:bg-accent-lavender/20"
    title="Modifier les tags"
    onclick={onEditTags}
  >
    {#if noteMeta.tags.length}
      {noteMeta.tags.map((t) => `#${t}`).join(" ")}
    {:else}
      + tags
    {/if}
  </button>
</div>