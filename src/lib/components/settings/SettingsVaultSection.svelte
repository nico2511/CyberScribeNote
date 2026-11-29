<script lang="ts">
  import type { AppConfig } from "$lib/types";

  interface Props {
    currentVault: string;
    defaultVault: string;
    busy: boolean;
    config: AppConfig;
    pickVaultFolder: () => void;
    resetVaultFolder: () => void;
    saveConfig: () => void;
    syncTxtNotesNow: () => void;
  }

  let {
    currentVault,
    defaultVault,
    busy,
    config,
    pickVaultFolder,
    resetVaultFolder,
    saveConfig,
    syncTxtNotesNow,
  }: Props = $props();
</script>

<!-- Vault -->
<section class="space-y-3 border-t border-border pt-4">
  <h3 class="text-sm font-semibold">Vault</h3>
  <p class="text-[11px] text-text-muted leading-relaxed">
    Dossier Markdown local. Le changement n'efface pas l'ancien emplacement.
  </p>
  <p class="break-all rounded-xl border border-border bg-surface-muted px-3 py-2 text-[11px]" title={currentVault}>
    {currentVault || "…"}
  </p>
  <div class="flex gap-2">
    <button
      type="button"
      class="flex-1 rounded-2xl bg-accent-lavender/40 py-2 text-xs font-medium hover:bg-accent-lavender/60 disabled:opacity-50"
      disabled={busy}
      onclick={pickVaultFolder}
    >
      Changer…
    </button>
    <button
      type="button"
      class="rounded-2xl border border-border px-3 py-2 text-xs hover:bg-surface-muted disabled:opacity-50"
      disabled={busy}
      title={defaultVault}
      onclick={resetVaultFolder}
    >
      Défaut
    </button>
  </div>
  <label class="flex cursor-pointer items-start gap-2 text-[11px] text-text">
    <input
      type="checkbox"
      class="mt-0.5"
      checked={config.txtSyncEnabled === true}
      onchange={(e) => {
        config.txtSyncEnabled = (e.currentTarget as HTMLInputElement).checked;
        void saveConfig();
      }}
    />
    <span>
      <span class="font-medium">Conversion TXT → MD</span>
      <span class="block text-text-muted">
        À chaque actualisation du vault, chaque .txt/.text sans note .md jumelle reçoit
        une copie en .md ; les fichiers .txt et les .md déjà présents ne sont ni supprimés
        ni écrasés. Désactivé par défaut — activez pour importer automatiquement vos .txt.
      </span>
    </span>
  </label>
  <label class="flex cursor-pointer items-start gap-2 text-[11px] text-text">
    <input
      type="checkbox"
      class="mt-0.5"
      checked={config.noteHistoryEnabled !== false}
      onchange={(e) => {
        config.noteHistoryEnabled = (e.currentTarget as HTMLInputElement).checked;
        void saveConfig();
      }}
    />
    <span>
      <span class="font-medium">Historique des notes</span>
      <span class="block text-text-muted">
        Snapshot local à chaque sauvegarde (bouton Historique dans l'éditeur).
      </span>
    </span>
  </label>
  {#if config.noteHistoryEnabled !== false}
    <label class="flex items-center justify-between gap-2 text-[11px] text-text">
      <span class="text-text-muted">Versions max / note</span>
      <input
        type="number"
        min="5"
        max="100"
        class="w-16 rounded-xl border border-border bg-surface px-2 py-1 text-right"
        value={config.noteHistoryMax ?? 25}
        onchange={(e) => {
          const n = Number((e.currentTarget as HTMLInputElement).value);
          config.noteHistoryMax = Number.isFinite(n)
            ? Math.min(100, Math.max(5, Math.round(n)))
            : 25;
          void saveConfig();
        }}
      />
    </label>
  {/if}
  <button
    type="button"
    class="btn-secondary w-full py-2 text-xs disabled:opacity-50"
    disabled={busy}
    onclick={syncTxtNotesNow}
  >
    Convertir les .txt maintenant (conserve les sources)
  </button>
</section>