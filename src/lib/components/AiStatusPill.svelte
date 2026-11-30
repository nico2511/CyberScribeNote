<script lang="ts">
  import { resolveAiStatusBadge } from "$lib/ai/aiStatus";

  interface Props {
    model: string;
    effectiveNumCtx?: number | null;
    ollamaAvailable: boolean;
    aiLoading: boolean;
    proactiveLoading: boolean;
    streamPreviewLength?: number;
    activeStream?: boolean;
    /** Texte plus court pour espaces étroits (état seul). */
    compact?: boolean;
    class?: string;
  }

  let {
    model,
    effectiveNumCtx = null,
    ollamaAvailable,
    aiLoading,
    proactiveLoading,
    streamPreviewLength = 0,
    activeStream = false,
    compact = false,
    class: className = "",
  }: Props = $props();

  const badge = $derived(
    resolveAiStatusBadge({
      model,
      effectiveNumCtx,
      ollamaAvailable,
      aiLoading,
      proactiveLoading,
      streamPreviewLength,
      activeStream,
    }),
  );

  const display = $derived(
    compact && badge.phase !== "offline"
      ? badge.label.split(" · ").slice(-1)[0] ?? badge.label
      : badge.label,
  );

  const phaseClass = $derived(
    badge.phase === "offline"
      ? "text-accent-blue"
      : badge.phase === "ready"
        ? "text-text-muted"
        : badge.phase === "streaming"
          ? "text-accent-lavender"
          : "text-accent-blue",
  );
</script>

<span
  class="inline-flex max-w-full items-center gap-1 truncate rounded-lg border border-border/80 bg-surface/80 px-2 py-0.5 text-[11px] leading-snug {phaseClass} {className}"
  title={badge.title}
  role="status"
  aria-live="polite"
>
  {#if badge.phase === "streaming" || badge.phase === "thinking"}
    <span
      class="inline-block h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-current opacity-80"
      aria-hidden="true"
    ></span>
  {/if}
  <span class="truncate">{display}</span>
</span>