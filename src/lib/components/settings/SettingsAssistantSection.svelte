<script lang="ts">
  interface Props {
    buddyEnabled: boolean;
    autoTypoFixEnabled: boolean;
    proactiveEnabled: boolean;
    autoSummarizeEnabled: boolean;
    onBuddyToggle: (enabled: boolean) => void;
    onAutoTypoToggle: (enabled: boolean) => void;
    onProactiveToggle: (enabled: boolean) => void;
    onAutoSummarizeToggle: (enabled: boolean) => void;
  }

  let {
    buddyEnabled,
    autoTypoFixEnabled,
    proactiveEnabled,
    autoSummarizeEnabled,
    onBuddyToggle,
    onAutoTypoToggle,
    onProactiveToggle,
    onAutoSummarizeToggle,
  }: Props = $props();
</script>

<section class="space-y-3 border-t border-border pt-4">
  <h3 class="text-sm font-semibold">Assistant</h3>
  <p class="text-[11px] leading-relaxed text-text-muted">
  Scribe, corrections automatiques et comportement proactif. Les mêmes options étaient auparavant dans le panneau Compagnon.
  </p>

  <h4 class="pt-2 text-xs font-semibold text-text">Scribe & corrections</h4>

  <label class="flex cursor-pointer items-start gap-2.5 rounded-2xl border border-border bg-surface-muted p-3 text-[11px] text-text-muted">
    <input
      type="checkbox"
      class="mt-0.5"
      checked={buddyEnabled}
      onchange={(e) => onBuddyToggle(e.currentTarget.checked)}
    />
    <span>
      <strong class="text-text">Compagnon pixel</strong> — petit Scribe qui réagit à ton écriture (bulles locales)
    </span>
  </label>

  <label class="flex cursor-pointer items-start gap-2.5 rounded-2xl border border-border bg-surface-muted p-3 text-[11px] text-text-muted">
    <input
      type="checkbox"
      class="mt-0.5"
      checked={autoTypoFixEnabled}
      onchange={(e) => onAutoTypoToggle(e.currentTarget.checked)}
    />
    <span>
      <strong class="text-text">Correction auto des fautes</strong> — règles locales appliquées tout de suite (sauvegarde auto) ; cas difficiles en proposition Ollama
    </span>
  </label>

  <label class="flex cursor-pointer items-start gap-2.5 rounded-2xl border border-border bg-surface-muted p-3 text-[11px] text-text-muted">
    <input
      type="checkbox"
      class="mt-0.5"
      checked={proactiveEnabled}
      onchange={(e) => onProactiveToggle(e.currentTarget.checked)}
    />
    <span>
      <strong class="text-text">Suggestions contextuelles</strong> — corrections orthographiques seulement (opt-in, jamais de reformulation auto)
    </span>
  </label>

  <label class="flex cursor-pointer items-start gap-2.5 rounded-2xl border border-border bg-surface-muted p-3 text-[11px] text-text-muted">
    <input
      type="checkbox"
      class="mt-0.5"
      checked={autoSummarizeEnabled}
      onchange={(e) => onAutoSummarizeToggle(e.currentTarget.checked)}
    />
    <span>
      <strong class="text-text">Résumé automatique</strong> — suggestion d'ajout en fin de note après inactivité (~40 s)
    </span>
  </label>
</section>