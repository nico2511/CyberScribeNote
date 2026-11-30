<script lang="ts">
  interface Props {
    visible: boolean;
    x: number;
    y: number;
    ollamaAvailable: boolean;
    aiLoading: boolean;
    onReformulate: () => void;
    onCorrect: () => void;
    onShorten: () => void;
    onOpenPalette: () => void;
    onBold: () => void;
    onItalic: () => void;
    onLink: () => void;
  }

  let {
    visible,
    x,
    y,
    ollamaAvailable,
    aiLoading,
    onReformulate,
    onCorrect,
    onShorten,
    onOpenPalette,
    onBold,
    onItalic,
    onLink,
  }: Props = $props();

  const stylePos = $derived.by(() => {
    const margin = 8;
    const width = 320;
    const left = Math.min(Math.max(margin, x - width / 2), window.innerWidth - width - margin);
    const top = Math.max(margin, y - 44);
    return `left:${left}px;top:${top}px;`;
  });

  const iaDisabled = $derived(!ollamaAvailable || aiLoading);
</script>

{#if visible}
  <div
    class="editor-bubble fixed z-[55] flex items-center gap-0.5 rounded-xl border border-border bg-surface/95 px-1 py-0.5 shadow-lg backdrop-blur"
    style={stylePos}
    style:box-shadow="var(--shadow)"
    role="toolbar"
    aria-label="Actions sur la sélection"
  >
    <button
      type="button"
      class="rounded-lg px-2 py-1 text-[11px] font-medium transition hover:bg-accent-lavender/25 disabled:opacity-40"
      disabled={iaDisabled}
      title="Reformuler la sélection"
      onclick={(e) => {
        e.stopPropagation();
        onReformulate();
      }}
    >
      Reformuler
    </button>
    <button
      type="button"
      class="rounded-lg px-2 py-1 text-[11px] font-medium transition hover:bg-accent-lavender/25 disabled:opacity-40"
      disabled={iaDisabled}
      title="Corriger orthographe et grammaire"
      onclick={(e) => {
        e.stopPropagation();
        onCorrect();
      }}
    >
      Corriger
    </button>
    <button
      type="button"
      class="rounded-lg px-2 py-1 text-[11px] font-medium transition hover:bg-accent-lavender/25 disabled:opacity-40"
      disabled={iaDisabled}
      title="Raccourcir en gardant les faits"
      onclick={(e) => {
        e.stopPropagation();
        onShorten();
      }}
    >
      Raccourcir
    </button>
    <button
      type="button"
      class="rounded-lg px-2 py-1 text-[11px] font-semibold text-accent-lavender transition hover:bg-accent-lavender/25"
      title="Palette Scribe (Ctrl+K)"
      onclick={(e) => {
        e.stopPropagation();
        onOpenPalette();
      }}
    >
      ✦ Demander…
    </button>

    <span class="mx-0.5 h-5 w-px bg-border" aria-hidden="true"></span>

    <button
      type="button"
      class="rounded-lg px-2 py-1 text-[11px] font-bold transition hover:bg-accent-blue/20"
      title="Gras"
      onclick={(e) => {
        e.stopPropagation();
        onBold();
      }}
    >
      B
    </button>
    <button
      type="button"
      class="rounded-lg px-2 py-1 text-[11px] italic transition hover:bg-accent-blue/20"
      title="Italique"
      onclick={(e) => {
        e.stopPropagation();
        onItalic();
      }}
    >
      I
    </button>
    <button
      type="button"
      class="rounded-lg px-2 py-1 text-[11px] transition hover:bg-accent-blue/20"
      title="Lien"
      onclick={(e) => {
        e.stopPropagation();
        onLink();
      }}
    >
      Lien
    </button>
  </div>
{/if}