<script lang="ts">
  import type { AiCompanionIssue, AiCompanionRetryContext, AiSuggestion, RagSourceRef, VoiceStatus } from "$lib/types";
  import SuggestionDiff from "$lib/components/SuggestionDiff.svelte";
  import { type SkillId } from "$lib/ai/skills";
  import { favoriteSkills } from "$lib/ai/scribeCatalog";
  import { combineSkillPlan, routeSkillsFromIntent, type SkillRouteInput } from "$lib/ai/skillRouter";
  import {
    VOICE_CATEGORY_LABELS,
    VOICE_COMMANDS,
    type VoiceCommandInfo,
  } from "$lib/voice/commands";
  import {
    loadCompanionPanelPos,
    saveCompanionPanelPos,
    loadCompanionPanelSize,
    saveCompanionPanelSize,
    COMPANION_SIZE_PRESETS,
    companionPanelWidth,
    companionPanelMaxHeight,
    clampCompanionAnchoredWidth,
    COMPANION_ANCHORED_WIDTH_MIN,
    COMPANION_ANCHORED_WIDTH_MAX,
    loadCustomPrompt,
    saveCustomPrompt,
    loadCompanionSkillsOpen,
    saveCompanionSkillsOpen,
    loadCompanionVoiceOpen,
    saveCompanionVoiceOpen,
    defaultCompanionPanelPos,
    type CompanionPanelPos,
    type CompanionPanelSize,
  } from "$lib/stores/companion";
  import type { SearchResult } from "$lib/types";
  import type { BacklinkHit } from "$lib/vault/backlinks";
  import type { AiSessionHistoryEntry } from "$lib/stores/aiSessionHistory";
  import { aiQueue } from "$lib/stores/aiQueue.svelte";
  import AiStatusPill from "$lib/components/AiStatusPill.svelte";
  import { cancelOllamaStream } from "$lib/app/ollamaStream";
  import type { ApplyDestination } from "$lib/ai/proposalDestinations";
  import type { ApplySuggestionOptions } from "$lib/app/applySuggestion";
  import { ambiguousSelectionFor } from "$lib/stores/aiQueue.svelte";
  import {
    canReviseSuggestion,
    revisionBadgeLabel,
    MAX_SUGGESTION_REVISIONS,
  } from "$lib/ai/proposalIteration";

  interface Props {
    open: boolean;
    voiceStatus: VoiceStatus;
    noteContext: string;
    suggestions: AiSuggestion[];
    aiLoading: boolean;
    proactiveLoading: boolean;
    proactiveStatus?: string;
    customTargetLabel?: string;
    notePath?: string | null;
    ollamaAvailable?: boolean;
    activeModel?: string;
    effectiveNumCtx?: number | null;
    onToggleRecord: () => void;
    onContextChange: (value: string) => void;
    onCustomPrompt: (prompt: string) => void;
    onSkill: (id: SkillId) => void;
    /** Contexte optionnel pour proposer un plan multi-skills à côté du prompt. */
    skillRouteContext?: Omit<SkillRouteInput, "text">;
    onSkillPlan?: (ids: SkillId[]) => void;
    onApply: (id: string, destination?: ApplyDestination, options?: ApplySuggestionOptions) => void;
    onOccurrenceHighlight?: (range: { start: number; end: number } | null) => void;
    onApplyPlan?: (planId: string) => void;
    onAdjust?: (id: string, instruction: string) => void | Promise<void>;
    onDismiss: (id: string) => void;
    onDismissAll: () => void;
    companionIssues?: AiCompanionIssue[];
    onDismissIssue?: (id: string) => void;
    onRetryIssue?: (ctx: AiCompanionRetryContext) => void | Promise<void>;
    onOpenRagSource?: (query: string) => void;
    onClose: () => void;
    onCustomPromptFocusChange?: (focused: boolean) => void;
    /** Fragment de dictée à coller dans le prompt custom (id pour rejouer). */
    dictationToPrompt?: { text: string; id: number } | null;
    onDictationToPromptConsumed?: () => void;
    onOpenScribePalette?: () => void;
    /** Panneau ancré dans la mise en page (remplace l'overlay flottant). */
    anchored?: boolean;
    panelWidthPx?: number;
    onPanelWidthChange?: (width: number) => void;
    nearbyNotes?: SearchResult[];
    nearbyLoading?: boolean;
    backlinks?: BacklinkHit[];
    contextLoading?: boolean;
    onRefreshContext?: () => void;
    onOpenNotePath?: (path: string) => void;
    historyEntries?: AiSessionHistoryEntry[];
    onCopyHistoryText?: (text: string) => void;
  }

  let {
    open,
    voiceStatus,
    noteContext,
    suggestions,
    aiLoading,
    proactiveLoading,
    proactiveStatus = "",
    customTargetLabel = "note entière",
    notePath = null,
    ollamaAvailable = true,
    activeModel = "",
    effectiveNumCtx = null,
    onToggleRecord,
    onContextChange,
    onCustomPrompt,
    onSkill,
    skillRouteContext = undefined,
    onSkillPlan,
    onApply,
    onOccurrenceHighlight,
    onApplyPlan,
    onAdjust,
    onDismiss,
    onDismissAll,
    companionIssues = [],
    onDismissIssue,
    onRetryIssue,
    onOpenRagSource,
    onClose,
    onCustomPromptFocusChange,
    dictationToPrompt = null,
    onDictationToPromptConsumed,
    onOpenScribePalette,
    anchored = true,
    panelWidthPx = 380,
    onPanelWidthChange,
    nearbyNotes = [],
    nearbyLoading = false,
    backlinks = [],
    contextLoading = false,
    onRefreshContext,
    onOpenNotePath,
    historyEntries = [],
    onCopyHistoryText,
  }: Props = $props();

  type CompanionTab = "proposals" | "context" | "history";
  let activeTab = $state<CompanionTab>("proposals");
  let resizing = $state(false);

  $effect(() => {
    void aiQueue.companionFocusProposals;
    if (aiQueue.companionFocusProposals > 0) activeTab = "proposals";
  });

  let contextExpanded = $state(false);
  let skillsOpen = $state(false);
  let voiceSectionOpen = $state(false);
  let voiceCommandsOpen = $state(false);
  let customPrompt = $state("");
  let customPromptEl = $state<HTMLTextAreaElement | null>(null);
  let panelSize = $state<CompanionPanelSize>("m");
  let panelRef = $state<HTMLDivElement | null>(null);
  let pos = $state<CompanionPanelPos>({ x: 16, y: 16 });
  let dragging = $state(false);
  let dragOffset = $state({ x: 0, y: 0 });
  let lastDictationPromptId = $state<number | null>(null);
  /** true après la 1re hydratation de l'ouverture courante du panneau. */
  let wasOpen = $state(false);
  let adjustSuggestionId = $state<string | null>(null);
  let adjustDraft = $state("");
  let applyMenuSuggestionId = $state<string | null>(null);

  const voiceCategories = ["dictée", "ia", "navigation"] as const;

  const pendingCount = $derived(suggestions.length + companionIssues.length);

  type ProposalRow =
    | { kind: "plan-header"; planId: string; steps: AiSuggestion[] }
    | { kind: "suggestion"; suggestion: AiSuggestion };

  const orderedProposals = $derived.by((): ProposalRow[] => {
    const rows: ProposalRow[] = [];
    const planHeaders = new Set<string>();
    for (const s of suggestions) {
      if (s.planId && !planHeaders.has(s.planId)) {
        planHeaders.add(s.planId);
        const steps = suggestions
          .filter((x) => x.planId === s.planId)
          .sort((a, b) => (a.planStepIndex ?? 0) - (b.planStepIndex ?? 0));
        rows.push({ kind: "plan-header", planId: s.planId, steps });
      }
      rows.push({ kind: "suggestion", suggestion: s });
    }
    return rows;
  });

  function planApplicableSteps(steps: AiSuggestion[]): number {
    return steps.filter((s) => s.proposedText.trim()).length;
  }

  const latestRagRefs = $derived.by(() => {
    for (const s of suggestions) {
      const refs = ragRefsForSuggestion(s);
      if (refs.length) return refs;
    }
    return [];
  });

  const routedPlan = $derived.by(() => {
    const text = customPrompt.trim();
    if (text.length < 8) return null;
    const plan = routeSkillsFromIntent({ text, ...skillRouteContext });
    if (!plan || plan.skills.length < 2 || plan.confidence < 0.68) return null;
    return plan;
  });

  const voiceStateLabel = $derived.by(() => {
    if (voiceStatus.error) return "Erreur voix";
    if (!voiceStatus.running) return "Voix inactive";
    if (voiceStatus.recording) return "Enregistrement…";
    if (voiceStatus.transcribing) return "Transcription…";
    if (voiceStatus.modelLoading) return "Chargement…";
    if (!voiceStatus.modelLoaded) return "Modèle non chargé";
    return "Dictée prête";
  });

  const recordBtnClass = $derived.by(() => {
    if (voiceStatus.error || !voiceStatus.running) return "border-danger/40 bg-danger/10";
    if (voiceStatus.recording) return "border-danger bg-danger/15";
    if (voiceStatus.transcribing || voiceStatus.modelLoading) return "border-accent-blue/50 bg-accent-blue/10";
    return "border-border bg-surface-muted";
  });

  function commandsFor(cat: VoiceCommandInfo["category"]) {
    return VOICE_COMMANDS.filter((c) => c.category === cat);
  }

  $effect(() => {
    if (notePath) contextExpanded = false;
  });

  // Hydrate une seule fois à l'ouverture (évite de réécraser le prompt / la pos à chaque tick).
  $effect(() => {
    if (!open || typeof window === "undefined") {
      wasOpen = false;
      return;
    }
    if (wasOpen) return;
    wasOpen = true;
    skillsOpen = loadCompanionSkillsOpen();
    voiceSectionOpen = loadCompanionVoiceOpen();
    const size = loadCompanionPanelSize();
    const savedPos = loadCompanionPanelPos() ?? defaultCompanionPanelPos(size);
    const prompt = loadCustomPrompt();
    panelSize = size;
    if (pos.x !== savedPos.x || pos.y !== savedPos.y) pos = savedPos;
    if (customPrompt !== prompt) customPrompt = prompt;
  });

  $effect(() => {
    const frag = dictationToPrompt;
    if (!frag || frag.id === lastDictationPromptId) return;
    lastDictationPromptId = frag.id;
    const piece = frag.text.trim();
    if (!piece) {
      onDictationToPromptConsumed?.();
      return;
    }
    customPrompt = customPrompt.trim() ? `${customPrompt.trim()} ${piece}` : piece;
    saveCustomPrompt(customPrompt);
    onDictationToPromptConsumed?.();
    queueMicrotask(() => customPromptEl?.focus());
  });

  function setPanelSize(size: CompanionPanelSize) {
    if (panelSize === size) return;
    panelSize = size;
    saveCompanionPanelSize(size);
    pos = clampPos(pos);
    saveCompanionPanelPos(pos);
  }

  function submitCustomPrompt() {
    const trimmed = customPrompt.trim();
    if (!trimmed || aiLoading || proactiveLoading) return;
    saveCustomPrompt(customPrompt);
    onCustomPrompt(trimmed);
  }

  function onCustomPromptKeydown(e: KeyboardEvent) {
    // e.repeat : maintenir Ctrl+Entrée ne doit pas relancer N fois le prompt.
    if (e.repeat) return;
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      submitCustomPrompt();
    }
  }

  function panelWidth() {
    if (anchored) return clampCompanionAnchoredWidth(panelWidthPx);
    return companionPanelWidth(panelSize);
  }

  function onResizePointerDown(e: PointerEvent) {
    if (!anchored) return;
    e.preventDefault();
    resizing = true;
    const startX = e.clientX;
    const startW = panelWidth();
  const onMove = (ev: PointerEvent) => {
    if (!resizing) return;
    const delta = startX - ev.clientX;
    onPanelWidthChange?.(clampCompanionAnchoredWidth(startW + delta));
  };
    const onUp = () => {
      resizing = false;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  function panelMaxH() {
    return companionPanelMaxHeight(panelSize);
  }

  function clampPos(next: CompanionPanelPos): CompanionPanelPos {
    if (typeof window === "undefined") return next;
    const w = panelRef?.offsetWidth ?? panelWidth();
    const h = panelRef?.offsetHeight ?? 320;
    return {
      x: Math.min(Math.max(8, next.x), Math.max(8, window.innerWidth - w - 8)),
      y: Math.min(Math.max(8, next.y), Math.max(8, window.innerHeight - h - 8)),
    };
  }

  function onHeaderPointerDown(e: PointerEvent) {
    if ((e.target as HTMLElement).closest("button")) return;
    dragging = true;
    dragOffset = { x: e.clientX - pos.x, y: e.clientY - pos.y };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function onHeaderPointerMove(e: PointerEvent) {
    if (!dragging) return;
    pos = clampPos({ x: e.clientX - dragOffset.x, y: e.clientY - dragOffset.y });
  }

  function onHeaderPointerUp(e: PointerEvent) {
    if (!dragging) return;
    dragging = false;
    saveCompanionPanelPos(pos);
    (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
  }

  function toggleSkillsOpen() {
    skillsOpen = !skillsOpen;
    saveCompanionSkillsOpen(skillsOpen);
  }

  function toggleVoiceSectionOpen() {
    voiceSectionOpen = !voiceSectionOpen;
    saveCompanionVoiceOpen(voiceSectionOpen);
  }

  function openIssueInPrompt(hint: string) {
    const piece = hint.trim();
    if (!piece) return;
    customPrompt = piece;
    saveCustomPrompt(piece);
    queueMicrotask(() => customPromptEl?.focus());
  }

  function ragSourceTooltip(ref: RagSourceRef): string {
    const excerpt = ref.excerpt ? ` — ${ref.excerpt}` : "";
    return `${ref.path}${excerpt}`;
  }

  function ragRefsForSuggestion(s: AiSuggestion): RagSourceRef[] {
    if (s.sourceRefs?.length) return s.sourceRefs;
    return (s.sources ?? []).map((title) => ({
      title,
      path: title,
      excerpt: "",
    }));
  }

  function openRagRef(ref: RagSourceRef) {
    onOpenRagSource?.(ref.title || ref.path);
  }

  function toggleApplyMenu(id: string) {
    applyMenuSuggestionId = applyMenuSuggestionId === id ? null : id;
  }

  function closeApplyMenu() {
    applyMenuSuggestionId = null;
  }

  function applyWithDestination(id: string, destination: ApplyDestination) {
    closeApplyMenu();
    onApply(id, destination);
  }

  function occurrenceOrdinal(index: number): string {
    const n = index + 1;
    return n === 1 ? "1re occurrence" : `${n}e occurrence`;
  }

  function occurrenceSummary(
    occ: import("$lib/ai/selectionRebase").SelectionOccurrence,
  ): string {
    const parts = [occ.previewBefore, occ.match, occ.previewAfter].filter(Boolean);
    return parts.join(" ").trim() || occ.match;
  }

  function applyAtOccurrence(id: string, index: number) {
    onOccurrenceHighlight?.(null);
    onApply(id, undefined, { occurrenceIndex: index });
  }

  function openAdjust(id: string) {
    adjustSuggestionId = id;
    adjustDraft = "";
    closeApplyMenu();
  }

  function closeAdjust() {
    adjustSuggestionId = null;
    adjustDraft = "";
  }

  function submitAdjust(id: string) {
    const text = adjustDraft.trim();
    if (!text || aiLoading || proactiveLoading) return;
    void onAdjust?.(id, text);
    closeAdjust();
  }

  function onAdjustKeydown(e: KeyboardEvent, id: string) {
    if (e.key === "Escape") {
      e.preventDefault();
      closeAdjust();
      return;
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submitAdjust(id);
    }
  }

  $effect(() => {
    if (typeof window === "undefined" || !applyMenuSuggestionId) return;
    const onDoc = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("[data-apply-menu]")) return;
      closeApplyMenu();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeApplyMenu();
    };
    window.addEventListener("mousedown", onDoc);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDoc);
      window.removeEventListener("keydown", onKey);
    };
  });
</script>

{#if open}
  <div
    bind:this={panelRef}
    class="{anchored
      ? 'relative flex h-full min-h-0 shrink-0 flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-md'
      : 'fixed z-50 flex flex-col overflow-hidden rounded-3xl border border-border bg-surface shadow-2xl'} {dragging && !anchored
      ? 'select-none'
      : ''}"
    style:width="{panelWidth()}px"
    style:max-height={anchored ? undefined : `${panelMaxH()}px`}
    style:left={anchored ? undefined : `${pos.x}px`}
    style:top={anchored ? undefined : `${pos.y}px`}
    style:box-shadow="var(--shadow)"
    aria-label="Compagnon IA — suggestions"
  >
    {#if anchored}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Redimensionner le panneau"
        title="Glisse pour ajuster la largeur ({COMPANION_ANCHORED_WIDTH_MIN}–{COMPANION_ANCHORED_WIDTH_MAX} px)"
        class="absolute left-0 top-0 z-10 h-full w-1.5 cursor-col-resize bg-transparent hover:bg-accent-lavender/30"
        onpointerdown={onResizePointerDown}
      ></div>
    {/if}
    <header
      role="toolbar"
      tabindex="0"
      aria-label={anchored ? "En-tête Compagnon IA" : "Déplacer le panneau compagnon IA"}
      class="flex items-center justify-between border-b border-border bg-surface-muted px-3 py-2 {anchored
        ? ''
        : 'cursor-grab active:cursor-grabbing'}"
      onpointerdown={anchored ? undefined : onHeaderPointerDown}
      onpointermove={anchored ? undefined : onHeaderPointerMove}
      onpointerup={anchored ? undefined : onHeaderPointerUp}
      onpointercancel={anchored ? undefined : onHeaderPointerUp}
    >
      <div class="min-w-0 pr-2">
        <h3 class="flex items-center gap-1.5 text-sm font-semibold">
          <span class="inline-flex text-accent-lavender">◈</span> Compagnon IA
        </h3>
        <AiStatusPill
          class="mt-1 max-w-full"
          model={activeModel}
          {effectiveNumCtx}
          ollamaAvailable={ollamaAvailable ?? false}
          {aiLoading}
          {proactiveLoading}
          streamPreviewLength={aiQueue.streamPreview.length}
          activeStream={Boolean(aiLoading && aiQueue.activeRequestId)}
        />
      </div>
      <div class="flex shrink-0 items-center gap-1">
        {#if !anchored}
        <div
          class="flex rounded-lg border border-border bg-surface p-0.5"
          role="group"
          aria-label="Taille du panneau"
        >
          {#each (["s", "m", "l"] as const) as size (size)}
            <button
              type="button"
              class="rounded-md px-2 py-0.5 text-[11px] font-semibold transition {panelSize === size
                ? 'bg-accent-lavender/35 text-text'
                : 'text-text-muted hover:bg-surface-muted hover:text-text'}"
              title={COMPANION_SIZE_PRESETS[size].title}
              aria-pressed={panelSize === size}
              onclick={() => setPanelSize(size)}
            >
              {COMPANION_SIZE_PRESETS[size].label}
            </button>
          {/each}
        </div>
        {/if}
        <button
          type="button"
          class="rounded-lg px-2 py-1 text-xs text-text-muted hover:bg-surface"
          onclick={onClose}
          aria-label="Fermer"
        >
          ✕
        </button>
      </div>
    </header>

    <div class="border-b border-border bg-surface px-2 py-1.5" role="tablist" aria-label="Sections du Compagnon">
      <div class="flex gap-1">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "proposals"}
          class="flex-1 rounded-lg px-2 py-1 text-[11px] font-semibold {activeTab === 'proposals'
            ? 'bg-accent-lavender/30 text-text'
            : 'text-text-muted hover:bg-surface-muted'}"
          onclick={() => (activeTab = "proposals")}
        >
          Propositions{#if pendingCount}<span class="ml-1 text-accent-lavender-text">({pendingCount})</span>{/if}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "context"}
          class="flex-1 rounded-lg px-2 py-1 text-[11px] font-semibold {activeTab === 'context'
            ? 'bg-accent-lavender/30 text-text'
            : 'text-text-muted hover:bg-surface-muted'}"
          onclick={() => (activeTab = "context")}
        >
          Contexte
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "history"}
          class="flex-1 rounded-lg px-2 py-1 text-[11px] font-semibold {activeTab === 'history'
            ? 'bg-accent-lavender/30 text-text'
            : 'text-text-muted hover:bg-surface-muted'}"
          onclick={() => (activeTab = "history")}
        >
          Historique IA
        </button>
      </div>
    </div>

    <div class="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <section class="border-b border-border bg-accent-lavender/10 px-3 py-2.5">
        <p class="text-[11px] font-semibold uppercase tracking-wide text-accent-lavender-text">
          Prompt personnalisé
        </p>
        <textarea
          bind:this={customPromptEl}
          class="mt-1.5 w-full resize-none rounded-xl border border-accent-lavender/40 bg-surface px-2 py-1.5 text-xs leading-relaxed outline-none focus:ring-2 focus:ring-accent-lavender"
          rows="3"
          placeholder="Ex. : Répare le Markdown… Dicte ici (PTT) quand le champ est focalisé."
          bind:value={customPrompt}
          oninput={() => saveCustomPrompt(customPrompt)}
          onkeydown={onCustomPromptKeydown}
          onfocus={() => onCustomPromptFocusChange?.(true)}
          onblur={() => onCustomPromptFocusChange?.(false)}
        ></textarea>
        <div class="mt-1.5 flex items-center justify-between gap-2">
          <p class="min-w-0 text-[11px] text-text-muted">
            Cible : <span class="font-medium text-text">{customTargetLabel}</span>
            <span class="block text-[11px]">Ctrl+Entrée envoie le prompt tel quel</span>
          </p>
          <div class="flex shrink-0 items-center gap-1">
            {#if aiLoading && aiQueue.activeRequestId}
              <button
                type="button"
                class="rounded-lg border border-danger/40 bg-danger/10 px-2.5 py-1.5 text-[11px] font-medium text-danger hover:bg-danger/20"
                aria-label="Annuler la requête IA en cours"
                onclick={() => void cancelOllamaStream()}
              >
                Annuler
              </button>
            {/if}
            <button
              type="button"
              class="btn-accent px-3 py-1.5 text-[11px] disabled:opacity-40"
              disabled={!customPrompt.trim() || aiLoading || proactiveLoading}
              onclick={submitCustomPrompt}
            >
              Lancer →
            </button>
          </div>
        </div>
        {#if routedPlan}
          <div class="mt-2 rounded-xl border border-accent-mint/40 bg-accent-mint/10 px-2 py-1.5">
            <p class="text-[11px] leading-snug text-text">{combineSkillPlan(routedPlan)}</p>
            <button
              type="button"
              class="mt-1 rounded-lg bg-accent-mint/35 px-2 py-0.5 text-[11px] font-semibold hover:bg-accent-mint/55 disabled:opacity-40"
              disabled={aiLoading || proactiveLoading || !onSkillPlan}
              onclick={() => onSkillPlan?.(routedPlan.skills)}
            >
              Enchaîner
            </button>
          </div>
        {/if}
      </section>

      {#if activeTab === "proposals" && companionIssues.length}
        <section class="space-y-2 border-b border-border bg-danger/5 px-3 py-2.5" aria-live="polite">
          {#each companionIssues as issue (issue.id)}
            <article class="rounded-xl border border-danger/35 bg-surface p-2.5">
              <div class="flex items-start justify-between gap-2">
                <p class="text-[11px] leading-snug text-text">{issue.message}</p>
                <button
                  type="button"
                  class="shrink-0 rounded-md px-1 text-xs text-text-muted hover:bg-surface-muted hover:text-text"
                  aria-label="Ignorer"
                  onclick={() => onDismissIssue?.(issue.id)}
                >
                  ✕
                </button>
              </div>
              <div class="mt-2 flex flex-wrap gap-1">
                {#if issue.retry}
                  <button
                    type="button"
                    class="rounded-lg bg-accent-blue/25 px-2 py-1 text-[11px] font-medium hover:bg-accent-blue/40"
                    onclick={() => void onRetryIssue?.(issue.retry!)}
                  >
                    Réessayer
                  </button>
                {/if}
                {#if issue.promptHint?.trim()}
                  <button
                    type="button"
                    class="rounded-lg border border-border px-2 py-1 text-[11px] hover:bg-surface-muted"
                    onclick={() => openIssueInPrompt(issue.promptHint!)}
                  >
                    Ouvrir dans le prompt libre
                  </button>
                {/if}
              </div>
            </article>
          {/each}
        </section>
      {/if}

      {#if activeTab === "proposals"}
      <div class="flex items-center justify-between border-b border-border bg-surface-muted/30 px-3 py-1.5">
        <span class="text-[11px] font-medium text-text-muted">
          {suggestions.length} suggestion{suggestions.length === 1 ? "" : "s"}
        </span>
        {#if suggestions.length}
          <button type="button" class="text-[11px] text-text-muted hover:text-text" onclick={onDismissAll}>
            Tout ignorer
          </button>
        {/if}
      </div>

      <div class="space-y-2 border-b border-border px-3 py-2.5">
      {#if aiLoading || proactiveLoading}
        <div class="space-y-1.5">
          <div class="flex items-center justify-between gap-2">
            <p class="text-xs text-accent-blue-text">
              {proactiveLoading ? "Analyse contextuelle…" : "Réflexion en cours…"}
            </p>
            {#if aiLoading && aiQueue.activeRequestId}
              <button
                type="button"
                class="rounded-lg border border-danger/40 bg-danger/10 px-2 py-0.5 text-[11px] font-medium text-danger hover:bg-danger/20"
                aria-label="Annuler la requête IA en cours"
                onclick={() => void cancelOllamaStream()}
              >
                Annuler
              </button>
            {/if}
          </div>
          {#if aiLoading && aiQueue.streamPreview}
            <pre
              class="max-h-32 overflow-y-auto whitespace-pre-wrap rounded-xl border border-accent-lavender/30 bg-surface-muted/60 px-2 py-1.5 font-sans text-[11px] leading-relaxed text-text"
              aria-live="polite"
              aria-label="Réponse IA en cours"
            >{aiQueue.streamPreview}</pre>
          {/if}
        </div>
      {:else if proactiveStatus}
        <p class="text-xs text-text-muted">{proactiveStatus}</p>
      {/if}

      {#if suggestions.length === 0 && !aiLoading && !proactiveLoading && !proactiveStatus}
        <p class="text-xs text-text-muted">
          Fautes corrigées automatiquement si l'option est active. Les skills proposent, elles n'écrivent pas toutes seules.
        </p>
      {/if}

      {#each orderedProposals as row (row.kind === "plan-header" ? `plan-${row.planId}` : row.suggestion.id)}
        {#if row.kind === "plan-header"}
          {@const applicable = planApplicableSteps(row.steps)}
          <div class="flex items-center justify-between gap-2 rounded-xl border border-accent-lavender/35 bg-accent-lavender/10 px-2.5 py-2">
            <div class="min-w-0">
              <p class="text-[11px] font-semibold text-accent-lavender-text">
                Plan · {row.steps.length} étape{row.steps.length === 1 ? "" : "s"}
              </p>
              <p class="text-[11px] leading-snug text-text-muted">
                {row.steps.map((st) => st.label).join(" → ")}
              </p>
            </div>
            {#if applicable >= 2 && onApplyPlan}
              <button
                type="button"
                class="shrink-0 rounded-lg bg-accent-mint/45 px-2 py-1 text-[11px] font-medium hover:bg-accent-mint/65 disabled:opacity-40"
                disabled={aiLoading || proactiveLoading}
                onclick={() => onApplyPlan(row.planId)}
              >
                Tout appliquer
              </button>
            {/if}
          </div>
        {:else}
        {@const s = row.suggestion}
        <article class="rounded-xl border border-border bg-surface-muted/80 p-2.5">
          <div class="mb-1 flex items-center justify-between gap-2">
            <span class="text-[11px] font-semibold text-accent-lavender-text">{s.label}</span>
            <div class="flex shrink-0 items-center gap-1.5 text-[11px] text-text-muted">
              {#if revisionBadgeLabel(s)}
                <span class="rounded-md bg-surface px-1 py-0.5 text-[11px] text-text-muted">
                  {revisionBadgeLabel(s)}
                </span>
              {/if}
              <span>
                {s.source === "proactive" ? "auto · " : ""}{s.scope}
              </span>
            </div>
          </div>
          {#if s.reason}
            <p class="mb-1.5 text-[11px] leading-snug text-text-muted italic">{s.reason}</p>
          {/if}
          {#if ragRefsForSuggestion(s).length}
            <div class="mb-1.5 flex flex-wrap items-center gap-1 text-[11px] text-text-muted">
              <span class="shrink-0 font-medium">Sources :</span>
              {#each ragRefsForSuggestion(s) as ref, i (ref.path + i)}
                {#if i > 0}<span aria-hidden="true">·</span>{/if}
                <button
                  type="button"
                  class="max-w-[8.5rem] truncate text-left text-accent-blue-text underline decoration-accent-blue/40 underline-offset-2 hover:decoration-accent-blue"
                  title={ragSourceTooltip(ref)}
                  onclick={() => openRagRef(ref)}
                >
                  {ref.title}
                </button>
              {/each}
            </div>
          {/if}
          {#if s.applyMode === "append" || s.action === "summarize"}
            <div class="mb-2 rounded-lg border border-accent-mint/40 bg-accent-mint/10 px-2 py-1.5">
              <p class="mb-1 text-[11px] font-semibold uppercase tracking-wide text-accent-mint">
                À ajouter en fin de note
              </p>
              <pre class="whitespace-pre-wrap font-sans text-[11px] leading-relaxed text-text">{s.proposedText}</pre>
            </div>
          {:else if s.applyMode === "tags"}
            <div class="mb-2 rounded-lg border border-accent-blue/40 bg-accent-blue/10 px-2 py-1.5">
              <p class="mb-1 text-[11px] font-semibold uppercase tracking-wide text-accent-blue-text">
                Tags frontmatter
              </p>
              <pre class="whitespace-pre-wrap font-sans text-[11px] leading-relaxed text-text">{s.proposedText}</pre>
            </div>
          {:else if s.proposedText.trim() || s.originalText.trim()}
            <SuggestionDiff originalText={s.originalText} proposedText={s.proposedText} />
          {:else}
            <p class="mb-2 text-[11px] text-danger">Proposition vide — relance ou ignore.</p>
          {/if}
          {#if ambiguousSelectionFor(s.id)}
            {@const pick = ambiguousSelectionFor(s.id)!}
            <div
              class="mb-2 space-y-1.5 rounded-lg border border-accent-blue/45 bg-accent-blue/10 px-2 py-1.5"
              role="group"
              aria-label="Choix de l'occurrence du passage"
            >
              <p class="text-[11px] font-semibold leading-snug text-accent-blue-text">
                Passage trouvé à {pick.occurrences.length} endroits — choisis où appliquer :
              </p>
              {#each pick.occurrences as occ (occ.index)}
                <button
                  type="button"
                  class="block w-full rounded-lg border px-2 py-1.5 text-left text-[11px] leading-snug transition-colors {pick.recommendedIndex ===
                  occ.index
                    ? 'border-accent-mint bg-accent-mint/20 text-text'
                    : 'border-border bg-surface hover:bg-surface-muted text-text'}"
                  onmouseenter={() =>
                    onOccurrenceHighlight?.({ start: occ.start, end: occ.end })}
                  onmouseleave={() => onOccurrenceHighlight?.(null)}
                  onclick={() => applyAtOccurrence(s.id, occ.index)}
                >
                  <span class="font-semibold text-accent-lavender-text">
                    {occurrenceOrdinal(occ.index)} (l. {occ.lineNumber})
                  </span>
                  {#if pick.recommendedIndex === occ.index}
                    <span class="ml-1 text-[11px] text-accent-mint">· le plus proche</span>
                  {/if}
                  <span class="mt-0.5 block text-text-muted">{occurrenceSummary(occ)}</span>
                </button>
              {/each}
            </div>
          {/if}
          {#if adjustSuggestionId === s.id}
            <div class="mb-2 space-y-1">
              <input
                type="text"
                class="w-full rounded-lg border border-border bg-surface px-2 py-1.5 text-[11px] outline-none focus:ring-1 focus:ring-accent-lavender"
                placeholder="Ex. plus court, garde le premier paragraphe…"
                bind:value={adjustDraft}
                onkeydown={(e) => onAdjustKeydown(e, s.id)}
                aria-label="Consigne d'ajustement"
              />
              <div class="flex gap-1">
                <button
                  type="button"
                  class="flex-1 rounded-lg bg-accent-blue/25 px-2 py-1 text-[11px] font-medium hover:bg-accent-blue/40 disabled:opacity-40"
                  disabled={!adjustDraft.trim() || aiLoading || proactiveLoading || !onAdjust}
                  onclick={() => submitAdjust(s.id)}
                >
                  Envoyer
                </button>
                <button
                  type="button"
                  class="rounded-lg border border-border px-2 py-1 text-[11px] hover:bg-surface"
                  onclick={closeAdjust}
                >
                  Annuler
                </button>
              </div>
            </div>
          {/if}
          <div class="flex flex-wrap gap-1">
            <div class="relative flex min-w-0 flex-1" data-apply-menu>
              <button
                type="button"
                class="min-w-0 flex-1 rounded-l-lg bg-accent-mint/40 px-2 py-1 text-[11px] font-medium hover:bg-accent-mint/60 disabled:opacity-40"
                disabled={!s.proposedText.trim()}
                onclick={() => onApply(s.id)}
              >
                {s.applyMode === "append" || s.action === "summarize"
                  ? "Ajouter en fin"
                  : s.applyMode === "tags"
                    ? "Appliquer les tags"
                    : "Appliquer"}
              </button>
              <button
                type="button"
                class="rounded-r-lg border-l border-accent-mint/30 bg-accent-mint/40 px-1.5 py-1 text-[11px] hover:bg-accent-mint/60 disabled:opacity-40"
                disabled={!s.proposedText.trim()}
                aria-expanded={applyMenuSuggestionId === s.id}
                aria-label="Autres destinations"
                onclick={() => toggleApplyMenu(s.id)}
              >
                ▾
              </button>
              {#if applyMenuSuggestionId === s.id}
                <div
                  class="absolute bottom-full right-0 z-10 mb-1 min-w-[11rem] rounded-xl border border-border bg-surface py-1 shadow-lg"
                  role="menu"
                >
                  {#if s.applyMode !== "tags"}
                    <button
                      type="button"
                      role="menuitem"
                      class="block w-full px-2.5 py-1.5 text-left text-[11px] hover:bg-surface-muted"
                      onclick={() => applyWithDestination(s.id, "replace")}
                    >
                      Remplacer
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      class="block w-full px-2.5 py-1.5 text-left text-[11px] hover:bg-surface-muted"
                      onclick={() => applyWithDestination(s.id, "caret")}
                    >
                      Insérer au curseur
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      class="block w-full px-2.5 py-1.5 text-left text-[11px] hover:bg-surface-muted"
                      onclick={() => applyWithDestination(s.id, "append")}
                    >
                      Ajouter en fin de note
                    </button>
                  {/if}
                  <button
                    type="button"
                    role="menuitem"
                    class="block w-full px-2.5 py-1.5 text-left text-[11px] hover:bg-surface-muted"
                    onclick={() => applyWithDestination(s.id, "linked-note")}
                  >
                    Nouvelle note liée
                  </button>
                </div>
              {/if}
            </div>
            {#if canReviseSuggestion(s) && onAdjust && s.proposedText.trim()}
              <button
                type="button"
                class="rounded-lg border border-border px-2 py-1 text-[11px] hover:bg-surface disabled:opacity-40"
                disabled={aiLoading || proactiveLoading || !ollamaAvailable}
                title="Jusqu'à {MAX_SUGGESTION_REVISIONS} ajustements"
                onclick={() =>
                  adjustSuggestionId === s.id ? closeAdjust() : openAdjust(s.id)}
              >
                Ajuster…
              </button>
            {/if}
            <button
              type="button"
              class="rounded-lg border border-border px-2 py-1 text-[11px] hover:bg-surface"
              onclick={() => onDismiss(s.id)}
            >
              Ignorer
            </button>
          </div>
        </article>
        {/if}
      {/each}
      </div>
      {/if}

      {#if activeTab === "context"}
        <section class="space-y-3 border-b border-border px-3 py-3">
          <div>
            <p class="text-[11px] font-semibold uppercase tracking-wide text-text-muted">Sources RAG (dernière action)</p>
            {#if latestRagRefs.length}
              <ul class="mt-1.5 space-y-1">
                {#each latestRagRefs as ref, i (ref.path + i)}
                  <li>
                    <button
                      type="button"
                      class="w-full rounded-lg border border-border bg-surface px-2 py-1.5 text-left text-[11px] hover:bg-surface-muted"
                      title={ragSourceTooltip(ref)}
                      onclick={() => openRagRef(ref)}
                    >
                      <span class="font-medium text-accent-blue-text">{ref.title}</span>
                      {#if ref.excerpt}
                        <span class="mt-0.5 block text-text-muted">{ref.excerpt}</span>
                      {/if}
                    </button>
                  </li>
                {/each}
              </ul>
            {:else}
              <p class="mt-1 text-[11px] text-text-muted">Aucune source listée pour l'instant.</p>
            {/if}
          </div>

          <div>
            <div class="flex items-center justify-between gap-2">
              <p class="text-[11px] font-semibold uppercase tracking-wide text-text-muted">Notes proches</p>
              <button
                type="button"
                class="rounded-md px-2 py-0.5 text-[11px] text-accent-blue-text hover:bg-surface-muted"
                disabled={contextLoading || nearbyLoading}
                onclick={() => onRefreshContext?.()}
              >
                Rafraîchir
              </button>
            </div>
            {#if nearbyLoading}
              <p class="mt-1 text-[11px] text-text-muted">Recherche sémantique…</p>
            {:else if nearbyNotes.length}
              <ul class="mt-1.5 space-y-1">
                {#each nearbyNotes as hit (hit.path)}
                  <li>
                    <button
                      type="button"
                      class="w-full rounded-lg border border-border px-2 py-1.5 text-left text-[11px] hover:bg-surface-muted"
                      onclick={() => onOpenNotePath?.(hit.path)}
                    >
                      <span class="font-medium">{hit.title}</span>
                      <span class="block truncate text-text-muted">{hit.snippet}</span>
                    </button>
                  </li>
                {/each}
              </ul>
            {:else}
              <p class="mt-1 text-[11px] text-text-muted">Ouvre une note ou rafraîchis pour voir des voisines RAG.</p>
            {/if}
          </div>

          <div>
            <p class="text-[11px] font-semibold uppercase tracking-wide text-text-muted">Rétroliens</p>
            {#if contextLoading}
              <p class="mt-1 text-[11px] text-text-muted">Calcul…</p>
            {:else if backlinks.length}
              <ul class="mt-1.5 space-y-1">
                {#each backlinks as hit (hit.path)}
                  <li>
                    <button
                      type="button"
                      class="w-full rounded-lg border border-border px-2 py-1.5 text-left text-[11px] hover:bg-surface-muted"
                      onclick={() => onOpenNotePath?.(hit.path)}
                    >
                      {hit.title}
                    </button>
                  </li>
                {/each}
              </ul>
            {:else}
              <p class="mt-1 text-[11px] text-text-muted">Aucun rétrolien vers cette note pour l'instant.</p>
            {/if}
          </div>
        </section>
      {/if}

      {#if activeTab === "history"}
        <section class="space-y-2 border-b border-border px-3 py-3">
          {#if historyEntries.length === 0}
            <p class="text-[11px] text-text-muted">Rien encore — les propositions appliquées, ajustées ou ignorées s'affichent ici.</p>
          {:else}
            {#each historyEntries as row (row.id)}
              <article class="rounded-xl border border-border bg-surface-muted/70 px-2.5 py-2">
                <div class="flex items-center justify-between gap-2 text-[11px] text-text-muted">
                  <span>{new Date(row.at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</span>
                  <span class="font-medium text-text">{row.action}</span>
                </div>
                <p class="mt-0.5 text-[11px] font-semibold">{row.targetLabel}</p>
                <p class="mt-1 text-[11px] leading-snug text-text-muted">{row.preview}</p>
                {#if row.fullText?.trim()}
                  <button
                    type="button"
                    class="mt-1.5 rounded-lg border border-border px-2 py-0.5 text-[11px] hover:bg-surface"
                    onclick={() => onCopyHistoryText?.(row.fullText ?? row.preview)}
                  >
                    Copier le texte proposé
                  </button>
                {/if}
              </article>
            {/each}
          {/if}
        </section>
      {/if}

      <section class="border-b border-border px-3 py-1">
        <button
          type="button"
          class="flex w-full items-center justify-between gap-2 py-2 text-left"
          aria-expanded={skillsOpen}
          onclick={toggleSkillsOpen}
        >
          <span class="text-[11px] font-semibold uppercase tracking-wide text-text-muted">Skills rapides</span>
          <span class="text-xs text-text-muted" aria-hidden="true">{skillsOpen ? "▾" : "▸"}</span>
        </button>
        {#if skillsOpen}
          <p class="pb-2 text-[11px] text-text-muted">
            Favoris du catalogue{ollamaAvailable ? "." : " (Ollama requis pour exécuter)."}
          </p>
          <div class="grid grid-cols-3 gap-1 pb-2">
            {#each favoriteSkills() as skill (skill.id)}
              <button
                type="button"
                class="rounded-lg border border-border bg-surface px-1.5 py-1 text-left transition hover:bg-accent-lavender/25 disabled:opacity-40"
                disabled={aiLoading || proactiveLoading || !ollamaAvailable}
                title={skill.hint}
                onclick={() => onSkill(skill.id)}
              >
                <span class="block text-[11px] font-semibold text-text">{skill.label}</span>
              </button>
            {/each}
          </div>
          <button
            type="button"
            class="mb-2.5 w-full rounded-lg border border-dashed border-accent-lavender/50 bg-accent-lavender/10 px-2 py-1.5 text-left text-[11px] font-medium text-accent-lavender transition hover:bg-accent-lavender/20"
            onclick={() => onOpenScribePalette?.()}
          >
            Tous les skills (Ctrl+K)
          </button>
        {/if}
      </section>

      <section class="border-b border-border bg-surface-muted/40 px-3 py-1" aria-live="polite">
        <button
          type="button"
          class="flex w-full items-center justify-between gap-2 py-2 text-left"
          aria-expanded={voiceSectionOpen}
          onclick={toggleVoiceSectionOpen}
        >
          <span class="text-[11px] font-semibold uppercase tracking-wide text-text-muted">Dictée & commandes vocales</span>
          <span class="text-xs text-text-muted" aria-hidden="true">{voiceSectionOpen ? "▾" : "▸"}</span>
        </button>
        {#if voiceSectionOpen}
          <div class="flex items-center gap-2 pb-1">
            <button
              type="button"
              class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition hover:scale-[1.02] {recordBtnClass}"
              onclick={onToggleRecord}
              title="Dictée · {voiceStatus.hotkey} · {voiceStateLabel}"
              aria-label="{voiceStateLabel}. Appuie sur {voiceStatus.hotkey} pour dicter."
            >
              <span class="text-xl" class:animate-pulse={voiceStatus.recording}>🎙</span>
            </button>
            <div class="min-w-0 flex-1">
              <p class="text-xs font-medium text-text">{voiceStateLabel}</p>
              <p class="text-[11px] text-text-muted">
                {#if voiceStatus.running}
                  {voiceStatus.hotkey} puis « Scribe, corrige » · rappuie pour envoyer
                {:else}
                  Réglages → Voix pour activer le worker
                {/if}
              </p>
              {#if voiceStatus.error}
                <p class="mt-0.5 text-[11px] text-danger">{voiceStatus.error}</p>
              {/if}
            </div>
            <button
              type="button"
              class="shrink-0 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition {voiceCommandsOpen
                ? 'border-accent-lavender bg-accent-lavender/25 text-text'
                : 'border-border bg-surface hover:bg-accent-lavender/15'}"
              onclick={() => (voiceCommandsOpen = !voiceCommandsOpen)}
              aria-expanded={voiceCommandsOpen}
            >
              🗣 Commandes
            </button>
          </div>
          {#if voiceCommandsOpen}
            <div class="mb-2.5 max-h-44 overflow-y-auto rounded-xl border border-border bg-surface py-1">
              {#each voiceCategories as cat (cat)}
                <div class="px-1 py-0.5">
                  <p class="px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                    {VOICE_CATEGORY_LABELS[cat]}
                  </p>
                  {#each commandsFor(cat) as cmd (cmd.phrase)}
                    <div class="mx-1 rounded-md px-2 py-1">
                      <p class="font-mono text-[11px] text-accent-blue-text">{cmd.phrase}</p>
                      <p class="text-[11px] leading-snug text-text-muted">{cmd.description}</p>
                    </div>
                  {/each}
                </div>
                {#if cat !== "navigation"}
                  <div class="my-1 border-t border-border/70"></div>
                {/if}
              {/each}
            </div>
          {/if}
        {/if}
      </section>

      <section class="border-b border-border px-3 py-2.5">
        <p class="text-[11px] font-semibold uppercase tracking-wide text-text-muted">Contexte (dans la note)</p>
        {#key notePath}
          {#if noteContext.trim()}
            <blockquote class="note-context note-context-inline mt-1 rounded-xl px-2 py-1.5 text-[11px] leading-relaxed">
              {noteContext.trim()}
            </blockquote>
          {:else}
            <p class="mt-1 text-[11px] text-text-muted">Aucun contexte — modifiable en tête de note.</p>
          {/if}
          <button
            type="button"
            class="mt-1 text-[11px] font-medium text-accent-blue-text hover:underline"
            onclick={() => (contextExpanded = !contextExpanded)}
          >
            {contextExpanded ? "Masquer le contexte" : "Modifier le contexte"}
          </button>
          {#if contextExpanded}
            <textarea
              id="note-context-field"
              class="mt-1 w-full resize-none rounded-xl border border-border bg-surface px-2 py-1.5 text-xs leading-relaxed outline-none focus:ring-1 focus:ring-accent-lavender"
              rows="2"
              placeholder="Ex. : runbook, journal, compte-rendu…"
              value={noteContext}
              oninput={(e) => onContextChange(e.currentTarget.value)}
            ></textarea>
          {/if}
        {/key}
        <p class="mt-2 text-[11px] text-text-muted">
          Options d'assistant (corrections, résumé, Scribe pixel) : <strong class="text-text">Ctrl+,</strong> → Assistant.
        </p>
      </section>
    </div>
  </div>
{/if}
