<script lang="ts">
  import { onMount, onDestroy } from "svelte";
  import type { UnlistenFn } from "@tauri-apps/api/event";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { registerVoiceListeners, type VoiceCrashState } from "$lib/app/voiceListeners";
  import { resolveFirstRunUi } from "$lib/app/appBootstrap";
  import { runAppStartup } from "$lib/app/appStartup";
  import { registerOllamaStreamListeners } from "$lib/app/ollamaStream";
  import { runStartupUpdateCheck } from "$lib/app/updateCheck";
  import {
    createNoteWithPrompt,
    createFolderWithPrompt,
    deleteVaultPath,
    renameVaultPath,
    moveVaultPath,
  } from "$lib/app/vaultUiActions";
  import {
    exportCurrentNote,
    importDocumentsAsNotes,
    importTextFilesAsNotes,
    notifyImportedNoteQuickActions,
  } from "$lib/app/noteImportExport";
  import { openNoteByWikilinkQuery } from "$lib/app/openWikilinkNote";
  import {
    importImagesFromPaths,
    importPastedImageForNote,
    insertImageFromPicker,
  } from "$lib/app/noteImageActions";
  import Sidebar from "$lib/components/Sidebar.svelte";
  import MarkdownEditor from "$lib/components/MarkdownEditor.svelte";
  import AiCompanionPanel from "$lib/components/AiCompanionPanel.svelte";
  import AppTopBar from "$lib/components/app/AppTopBar.svelte";
  import AppNoteEmptyState from "$lib/components/app/AppNoteEmptyState.svelte";
  import AppPageOverlays from "$lib/components/app/AppPageOverlays.svelte";
  import { saveTheme, toggleTheme } from "$lib/stores/theme";
  import type { ParagraphSpan } from "$lib/note/paragraph";
  import {
    loadProactiveEnabled,
    saveProactiveEnabled,
    loadAutoTypoFixEnabled,
    saveAutoTypoFixEnabled,
    loadAutoSummarizeEnabled,
    saveAutoSummarizeEnabled,
    loadCompanionOpen,
    saveCompanionOpen,
    loadCompanionAnchoredWidth,
    saveCompanionAnchoredWidth,
  } from "$lib/stores/companion";
  import { aiSessionHistoryState, recordAiHistory } from "$lib/stores/aiSessionHistory.svelte";
  import { type AiActionRequest, type TextSelection } from "$lib/voice/commands";
  import { type SkillId } from "$lib/ai/skills";
  import { routeSkillsFromIntent, type SkillRouteInput } from "$lib/ai/skillRouter";
  import { runSkillSequence } from "$lib/app/skillPlan";
  import type { BuddyAction } from "$lib/ai/scribeBuddy";
  import {
    buddySession,
    resolveBuddyMood,
    refreshBuddyTip,
    bumpBuddyTyping,
    setBuddyEnabled,
    dismissBuddyTip,
    handleBuddyAction as handleBuddyActionCore,
    clearBuddyTimers,
  } from "$lib/stores/buddySession.svelte";
  import {
    searchSession,
    openSearchPanel,
    closeSearchPanel,
    runVaultSearch,
    toggleSearchMode,
  } from "$lib/stores/searchSession.svelte";
  import {
    scribePaletteSession,
    openScribePalette,
    closeScribePalette,
  } from "$lib/stores/scribePaletteSession.svelte";
  import {
    applySuggestion as applyAiSuggestion,
    applyPlanSuggestions,
    type ApplyDestination,
    type ApplySuggestionOptions,
  } from "$lib/app/applySuggestion";
  import { aiStreamWasCancelled } from "$lib/app/aiStreamRequest";
  import { processVoiceTranscript } from "$lib/app/voiceTranscriptHandler";
  import {
    scanNoteForSuggestions,
    handleEditingIdle as handleEditingIdleProactive,
    type ProactiveScanDeps,
  } from "$lib/app/proactiveScan";
  import { maybeAutoSummarize } from "$lib/app/autoSummarize";
  import { createAutoTypoNotice, runBatchAutoTypoFix } from "$lib/app/autoTypoFlow";
  import type { TextRangePatch } from "$lib/ai/typoPatches";
  import { parseNoteContext, setNoteContext, noteBody } from "$lib/note/frontmatter";
  import { dismissToast, notify } from "$lib/stores/notifications";
  import {
    noteSession,
    loadNote as loadNoteFromStore,
    persistNote,
    reloadNoteFromDisk,
    forceSaveCurrentNote,
    flushPendingNoteSave,
    scheduleNoteAutoSave,
    noteContentChange,
    resetNoteSession,
    repairCurrentNoteWikilinks,
  } from "$lib/stores/noteSession.svelte";
  import {
    voiceSession,
    refreshVoice,
    handleVoiceToggle as handleVoiceToggleStore,
    appendTranscript as appendTranscriptStore,
    enqueueVoiceTranscript,
    getVoiceLoadingToastId,
    setVoiceLoadingToastId,
    isVoiceBusy,
  } from "$lib/stores/voiceSession.svelte";
  import {
    aiQueue,
    silenceAiHelpers as markAiQuiet,
    isAiQuiet,
    dismissSuggestion,
    dismissAllSuggestionsForNote,
    suggestionsForActiveNote,
    dismissCompanionIssue,
    editorHighlightFromSuggestions,
    resetAiQueue,
    focusCompanionProposals,
  } from "$lib/stores/aiQueue.svelte";
  import {
    ollamaSession,
    ensureOllamaRunning as ensureOllamaCore,
    activeOllamaModel,
    activeChatModelMissing,
  } from "$lib/stores/ollamaSession.svelte";
  import { vaultStore, refreshVault, createNote as createVaultNotePath } from "$lib/stores/vaultStore.svelte";
  import { invoke } from "$lib/tauri/api";
  import { flattenNotes, noteStem } from "$lib/vault/wikilinks";
  import { computeBacklinks, type BacklinkHit } from "$lib/vault/backlinks";
  import type { RagHit, SearchResult } from "$lib/types";
  import {
    runAiAction,
    runSkill,
    runCustomPrompt,
    runSuggestionAdjustment,
    askScribeOnVault,
    aiOrchestratorDepsFromPage,
  } from "$lib/app/aiOrchestrator";
  import { createAutoClearStatusSetter } from "$lib/app/statusMessageAutoClear";
  import type { AiCompanionRetryContext, ThemeMode } from "$lib/types";
  import { recordRecentNote } from "$lib/stores/recentNotes";

  let theme = $state<ThemeMode>("light");
  let focusMode = $state(false);
  let settingsOpen = $state(false);
  let splashOpen = $state(false);
  let setupOpen = $state(false);
  let startupReady = $state(false);
  let companionPersistReady = $state(false);
  let companionWidth = $state(loadCompanionAnchoredWidth());
  let companionNearby = $state<SearchResult[]>([]);
  let companionBacklinks = $state<BacklinkHit[]>([]);
  let companionContextLoading = $state(false);
  let historyOpen = $state(false);
  $effect(() => {
    noteSession.selectedPath;
    historyOpen = false;
  });

  let proactiveEnabled = $state(false);
  let autoTypoFixEnabled = $state(false);
  let autoSummarizeEnabled = $state(false);
  let customPromptFocused = $state(false);
  let noteEditorHandle = $state<{ applyTargetedTextPatches: (patches: TextRangePatch[]) => number } | null>(
    null,
  );
  let editorCursor = $state<number | null>(null);
  let editorSelection = $state<TextSelection | null>(null);
  /** Dernière position curseur connue (pour insérer la dictée au bon endroit). */
  let lastCaretOffset = 0;
  let pendingImageMarkdown = $state<string | null>(null);
  let proactiveStatus = $state("");
  let statusMessage = $state("");
  const autoClearStatus = createAutoClearStatusSetter(
    () => statusMessage,
    (msg) => {
      statusMessage = msg;
    },
  );
  function setStatus(msg: string) {
    autoClearStatus(msg);
  }
  let autoSummaryTimer: ReturnType<typeof setTimeout> | null = null;
  let unlisteners: UnlistenFn[] = [];

  let title = $derived.by(() => {
    if (!noteSession.selectedPath) return "Aucune note sélectionnée";
    const name = noteSession.selectedPath.split("/").pop() ?? noteSession.selectedPath;
    return name.replace(/\.md$/, "");
  });

  let activeModel = $derived(activeOllamaModel());
  let effectiveNumCtx = $derived(ollamaSession.status.effectiveNumCtx ?? null);
  let chatModelMissing = $derived(activeChatModelMissing());

  $effect(() => {
    if (chatModelMissing) {
      notify({
        kind: "warning",
        title: "Modèle Ollama",
        message: `Le modèle « ${activeModel} » n'est pas installé. Ouvrez les réglages pour le télécharger ou en choisir un autre.`,
        key: "ollama-model-missing",
      });
    }
  });

  let noteContext = $derived(parseNoteContext(noteSession.content));
  let customPromptTargetLabel = $derived.by(() =>
    editorSelection
      ? `sélection (${editorSelection.text.length} car.)`
      : "note entière",
  );
  let occurrenceEditorHighlight = $state<{ start: number; end: number } | null>(null);
  let editorHighlight = $derived(
    occurrenceEditorHighlight ?? editorHighlightFromSuggestions(),
  );

  const voiceCrash: VoiceCrashState = { restarts: 0, windowStart: 0 };
  let noteScanTimer: ReturnType<typeof setTimeout> | null = null;
  let fullTypoScanTimer: ReturnType<typeof setTimeout> | null = null;

  const proactiveStatusRef = { value: "" };
  $effect(() => {
    proactiveStatusRef.value = proactiveStatus;
  });

  const showAutoTypoNotice = createAutoTypoNotice(
    (msg) => {
      setStatus(msg);
    },
    () => statusMessage,
  );

  function autoTypoDeps() {
    return {
      enabled: autoTypoFixEnabled,
      activeModel,
      ollamaAvailable: ollamaSession.status.available,
      ensureOllamaRunning,
      getLastCaret: () => lastCaretOffset,
      setLastCaret: (n: number) => {
        lastCaretOffset = n;
      },
      setEditorCursor: (n: number | null) => {
        editorCursor = n;
      },
      scheduleAutoSave,
      scheduleFullTypoScan,
      scheduleNoteScan,
      showNotice: showAutoTypoNotice,
      proactiveStatus: proactiveStatusRef,
      applyTextPatches: (patches: TextRangePatch[]) =>
        noteEditorHandle?.applyTargetedTextPatches(patches) ?? 0,
    };
  }

  function proactiveDeps(): ProactiveScanDeps {
    return {
      proactiveEnabled,
      autoTypoFixEnabled,
      noteContext,
      activeModel,
      ollamaAvailable: ollamaSession.status.available,
      proactiveStatus: proactiveStatusRef,
      setStatus: (msg) => {
        setStatus(msg);
        proactiveStatus = proactiveStatusRef.value;
      },
      runBatchAutoTypoFix: () => runBatchAutoTypoFix(autoTypoDeps()),
      scheduleNoteScan,
    };
  }

  function silenceAiHelpers(ms = 90000) {
    markAiQuiet(ms);
    if (noteScanTimer) {
      clearTimeout(noteScanTimer);
      noteScanTimer = null;
    }
  }

  async function handleVoiceToggle() {
    await handleVoiceToggleStore((msg) => {
      setStatus(msg);
    });
  }

  $effect(() => {
    if (voiceSession.status.modelLoading && !getVoiceLoadingToastId()) {
      setVoiceLoadingToastId(
        notify({
          kind: "info",
          title: "Chargement du modèle Whisper…",
          message: "La dictée sera disponible une fois le chargement terminé.",
          durationMs: 0,
          key: "voice-loading",
        }),
      );
      return;
    }
    if (!voiceSession.status.modelLoading && getVoiceLoadingToastId()) {
      dismissToast(getVoiceLoadingToastId()!);
      setVoiceLoadingToastId(null);
      if (voiceSession.status.modelLoaded && voiceSession.status.running) {
        notify({
          kind: "success",
          title: "Dictée prête",
          message: `Appuyez sur ${voiceSession.status.hotkey} pour parler, rappuyez pour transcrire.`,
          key: "voice-ready",
        });
      } else if (voiceSession.status.running && !voiceSession.status.modelLoaded) {
        notify({
          kind: "warning",
          title: "Modèle Whisper non chargé",
          message:
            voiceSession.status.error ??
            "Réglages → Voix → « Appliquer la config voix », puis réessayez.",
          key: "voice-not-loaded",
        });
      }
    }
  });

  async function handleAutoTypoFix(_span: ParagraphSpan) {
    if (!autoTypoFixEnabled || isVoiceBusy()) return;
    await runBatchAutoTypoFix(autoTypoDeps());
  }

  function handleAutoTypoToggle(enabled: boolean) {
    autoTypoFixEnabled = enabled;
    saveAutoTypoFixEnabled(enabled);
    if (enabled) void runBatchAutoTypoFix(autoTypoDeps());
  }

  function appendTranscript(fragment: string) {
    appendTranscriptStore(fragment, (ms) => silenceAiHelpers(ms));
    if (autoTypoFixEnabled) {
      setTimeout(() => {
        if (!isVoiceBusy()) void runBatchAutoTypoFix(autoTypoDeps());
      }, 5000);
    }
  }

  function voiceDeps() {
    return {
      setStatus: (msg: string) => {
        setStatus(msg);
      },
      silenceAiHelpers,
      openSearch: () => openSearchPanel(),
      runSearch: runVaultSearch,
      openNoteByQuery,
      ensureOllamaRunning,
      openSettings,
      ollamaAvailable: ollamaSession.status.available,
      customPromptFocused,
      companionOpen: aiQueue.companionOpen,
      appendTranscript,
      handleAiAction,
      handleSkill,
      handleSkillPlan,
      getEditorSelection: () => editorSelection,
    };
  }

  async function handleVoiceTranscript(text: string) {
    const chain = enqueueVoiceTranscript(() => processVoiceTranscript(voiceDeps(), text));
    await chain;
  }

  function vaultUiDeps() {
    return {
      setStatus: (msg: string) => {
        setStatus(msg);
      },
      openNote: loadNote,
      openSettings,
      vaultEntries: vaultStore.entries,
      onImportedNoteActions: handleImportedNoteActions,
    };
  }

  function handleImportedNoteActions(relativePath: string) {
    notifyImportedNoteQuickActions(relativePath, {
      summarize: () => void handleAiAction({ action: "summarize" }),
      keypoints: () => void handleSkill("keypoints"),
      extractTasks: () => void handleSkill("actions"),
    });
  }

  async function refreshCompanionContext() {
    if (!noteSession.selectedPath) return;
    companionContextLoading = true;
    const path = noteSession.selectedPath;
    const stem = noteStem(path);
    const body = noteBody(noteSession.content).trim();
    try {
      if (body.length >= 12) {
        const hits = await invoke<RagHit[]>("rag_query", {
          query: body.slice(0, 900),
          topK: 8,
          excludePath: path,
        });
        companionNearby = hits.map((h) => ({
          path: h.path,
          title: h.title?.trim() || noteStem(h.path),
          snippet: h.text.trim().slice(0, 120) || "Extrait proche",
        }));
      } else {
        companionNearby = [];
      }
      const searchHits = await invoke<SearchResult[]>("search_vault", { query: `[[${stem}]]` });
      const contents = new Map<string, string>([[path, noteSession.content]]);
      for (const hit of searchHits) {
        if (hit.path === path) continue;
        try {
          const raw = await invoke<string>("read_note", { relativePath: hit.path });
          contents.set(hit.path, raw);
        } catch {
          /* ignore */
        }
      }
      companionBacklinks = computeBacklinks(stem, vaultStore.entries, contents, path);
    } catch {
      companionNearby = [];
      companionBacklinks = [];
    } finally {
      companionContextLoading = false;
    }
  }

  function noteImageDeps() {
    return {
      setStatus: (msg: string) => {
        setStatus(msg);
      },
      queueMarkdown: (markdown: string, statusMsg: string) => {
        pendingImageMarkdown = markdown;
        setStatus(statusMsg);
      },
    };
  }

  async function openNoteByQuery(query: string) {
    await openNoteByWikilinkQuery(query, {
      entries: vaultStore.entries,
      setStatus: (msg) => {
        setStatus(msg);
      },
      openNote: loadNote,
    });
  }

  async function createNoteForWikilink(parentPath: string, title: string) {
    try {
      return await createVaultNotePath(parentPath, title);
    } catch (e) {
      setStatus(String(e));
      return null;
    }
  }

  function handleOpenWikilink(title: string, offerCreate = false) {
    void openNoteByWikilinkQuery(
      title,
      {
        entries: vaultStore.entries,
        setStatus,
        openNote: loadNote,
        createNote: createNoteForWikilink,
      },
      { offerCreate },
    );
  }

  async function ensureOllamaRunning(silent = false) {
    return ensureOllamaCore(silent, (msg) => {
      setStatus(msg);
    });
  }

  function aiDeps() {
    return aiOrchestratorDepsFromPage({
      content: noteSession.content,
      selectedPath: noteSession.selectedPath,
      noteContext: noteContext,
      editorSelection,
      ollamaAvailable: ollamaSession.status.available,
      activeModel,
      effectiveNumCtx,
      entries: vaultStore.entries,
      ensureOllamaRunning,
      openSettings,
      setStatus: (msg) => {
        setStatus(msg);
      },
      onContentChange: handleContentChange,
      setEditorCursor: (n) => {
        editorCursor = n;
      },
      setLastCaretOffset: (n) => {
        lastCaretOffset = n;
      },
      silenceAiHelpers,
    });
  }

  async function handleOllamaHeaderClick() {
    if (ollamaSession.status.available) {
      openSettings();
      return;
    }
    const ok = await ensureOllamaRunning();
    if (!ok) {
      openSettings();
      setStatus("Ollama hors ligne — lancez-le ou installez-le dans Réglages.");
    }
  }

  async function loadNote(path: string) {
    await loadNoteFromStore(path, {
      onBeforeSwitch: () => {
        if (autoSummaryTimer) clearTimeout(autoSummaryTimer);
        if (noteScanTimer) clearTimeout(noteScanTimer);
        if (fullTypoScanTimer) clearTimeout(fullTypoScanTimer);
      },
      onLoaded: () => {
        const loadedPath = noteSession.selectedPath;
        if (loadedPath) {
          const noteTitle = loadedPath.split("/").pop()?.replace(/\.md$/i, "") ?? loadedPath;
          recordRecentNote(loadedPath, noteTitle);
        }
        editorSelection = null;
        proactiveStatus = "";
        proactiveStatusRef.value = "";
        scheduleNoteScan(4000);
        scheduleAutoSummary(45000);
        buddySession.typing = false;
        buddySession.dismissedId = null;
        buddySession.hasRelated = false;
        refreshBuddyTip();
        void repairCurrentNoteWikilinks();
        void refreshCompanionContext();
      },
    });
  }

  function scheduleAutoSave() {
    scheduleNoteAutoSave(() => {
      if (noteSession.selectedPath) void persistNote(noteSession.selectedPath, noteSession.content);
    });
  }

  function scheduleFullTypoScan(delayMs = 1200) {
    if (!autoTypoFixEnabled || !noteSession.selectedPath) return;
    if (fullTypoScanTimer) clearTimeout(fullTypoScanTimer);
    fullTypoScanTimer = setTimeout(() => {
      if (voiceSession.status.recording || voiceSession.status.transcribing) return;
      void runBatchAutoTypoFix(autoTypoDeps());
    }, delayMs);
  }

  function handleContentChange(value: string) {
    noteContentChange(value, () => scheduleAutoSave());
    scheduleFullTypoScan(1200);
    if (!isAiQuiet()) {
      scheduleNoteScan(8000);
    }
    scheduleAutoSummary(40000);
    bumpBuddyTyping(() => refreshBuddyTip(editorSelection?.text));
  }

  function summarizeDeps() {
    return {
      enabled: autoSummarizeEnabled,
      activeModel,
      setStatus: (msg: string) => {
        setStatus(msg);
      },
      ensureOllamaRunning,
      ollamaAvailable: ollamaSession.status.available,
    };
  }

  function scheduleAutoSummary(delayMs = 40000) {
    if (!autoSummarizeEnabled || !noteSession.selectedPath) return;
    const sinceOpen = Date.now() - noteSession.noteOpenedAt;
    const wait = Math.max(delayMs, 45000 - sinceOpen);
    if (autoSummaryTimer) clearTimeout(autoSummaryTimer);
    autoSummaryTimer = setTimeout(() => {
      void maybeAutoSummarize(
        summarizeDeps(),
        noteSession.selectedPath!,
        noteSession.content,
      );
    }, wait);
  }

  function handleAutoSummarizeToggle(enabled: boolean) {
    autoSummarizeEnabled = enabled;
    saveAutoSummarizeEnabled(enabled);
    if (enabled) scheduleAutoSummary(5000);
  }

  async function handleCreateNote(parentPath: string) {
    await createNoteWithPrompt(parentPath, vaultUiDeps());
  }

  async function handleCreateFolder(parentPath: string) {
    await createFolderWithPrompt(parentPath);
  }

  async function handleDelete(path: string) {
    await deleteVaultPath(path, vaultUiDeps());
  }

  async function handleRename(path: string) {
    await renameVaultPath(path, vaultUiDeps());
  }

  async function handleMove(sourcePath: string, destinationParent: string) {
    await moveVaultPath(sourcePath, destinationParent, vaultUiDeps());
  }

  async function handleAiAction(request: AiActionRequest) {
    await runAiAction(aiDeps(), request);
  }

  async function handleSkill(id: SkillId) {
    await runSkill(aiDeps(), id);
  }

  function setCompanionOpen(open: boolean) {
    aiQueue.companionOpen = open;
  }

  async function handleSkillPlan(ids: SkillId[]) {
    setCompanionOpen(true);
    await runSkillSequence(
    ids,
    (id, ctx) => runSkill(aiDeps(), id, ctx),
    (msg) => {
      setStatus(msg);
    },
    {
      initialContent: noteSession.content,
      shouldAbort: () => aiStreamWasCancelled(),
    },
  );
  }

  function applySuggestionDeps(): import("$lib/app/applySuggestion").ApplySuggestionDeps {
    return {
      onContentChange: handleContentChange,
      setEditorCursor: (n) => {
        editorCursor = n;
      },
      getCaretOffset: () => lastCaretOffset,
      silenceAiHelpers,
      setStatus: (msg) => {
        setStatus(msg);
      },
      buddyEnabled: buddySession.enabled,
      onBuddyApplied: (tip) => {
        buddySession.tip = tip;
      },
      refreshBuddyTip: () => refreshBuddyTip(editorSelection?.text),
      vaultEntries: vaultStore.entries,
      onOpenNote: (path) => loadNote(path),
    };
  }

  let vaultNoteTitles = $derived(flattenNotes(vaultStore.entries).map((e) => noteStem(e.path)));

  let skillRouteContext = $derived<Omit<SkillRouteInput, "text">>({
    noteExcerpt: noteSession.content.slice(0, 1200),
    hasSelection: !!editorSelection?.text,
    hasUrl: !!editorSelection?.text && /https?:\/\//i.test(editorSelection.text),
    hasRelated: buddySession.hasRelated,
  });

  async function handleCustomPrompt(instruction: string) {
    await runCustomPrompt(aiDeps(), instruction);
  }

  async function handleCompanionIssueRetry(ctx: AiCompanionRetryContext) {
    if (ctx.kind === "aiAction") await runAiAction(aiDeps(), ctx.request);
    else if (ctx.kind === "skill") await runSkill(aiDeps(), ctx.skillId);
    else if (ctx.kind === "vaultAsk") {
      await askScribeOnVault(aiDeps(), ctx.query, ctx.candidates, async (path) =>
        invoke<string>("read_note", { relativePath: path }),
      );
    } else await runCustomPrompt(aiDeps(), ctx.instruction);
  }

  function handleOpenRagSource(query: string) {
    void openNoteByWikilinkQuery(query, {
      entries: vaultStore.entries,
      setStatus,
      openNote: loadNote,
    });
  }


  function toggleCompanion() {
    setCompanionOpen(!aiQueue.companionOpen);
    if (aiQueue.companionOpen) {
      if (autoTypoFixEnabled) void runBatchAutoTypoFix(autoTypoDeps());
      scheduleNoteScan(5000);
    }
  }

  function openScribePaletteFromPage(initialQuery = "") {
    if (!noteSession.selectedPath) return;
    openScribePalette(initialQuery);
  }

  function handleBuddyPrimaryOpen() {
    const pendingSuggestions = suggestionsForActiveNote(noteSession.selectedPath).length > 0;
    const pendingIssues = aiQueue.companionIssues.some(
      (i) => !i.notePath || i.notePath === noteSession.selectedPath,
    );
    if (pendingSuggestions || pendingIssues) setCompanionOpen(true);
    else openScribePaletteFromPage();
  }

  function handleScribePaletteQuery(q: string) {
    scribePaletteSession.query = q;
  }

  async function handleScribePaletteSkill(id: SkillId) {
    closeScribePalette();
    await handleSkill(id);
  }

  async function handleScribePaletteBrain(instruction: string) {
    closeScribePalette();
    const plan = routeSkillsFromIntent({ text: instruction, ...skillRouteContext });
    if (plan && plan.skills.length >= 2 && plan.confidence >= 0.68) {
      await handleSkillPlan(plan.skills);
    } else if (plan?.skills.length === 1) {
      await handleSkill(plan.skills[0]);
    } else {
      await handleCustomPrompt(instruction);
    }
  }

  async function handleScribePaletteFreePrompt(instruction: string) {
    closeScribePalette();
    setCompanionOpen(true);
    await handleCustomPrompt(instruction);
  }

  function scheduleNoteScan(delayMs = 5000) {
    if (!noteSession.selectedPath) return;
    if (isAiQuiet()) return;
    if (!proactiveEnabled && !autoTypoFixEnabled) return;
    if (noteScanTimer) clearTimeout(noteScanTimer);
    noteScanTimer = setTimeout(async () => {
      await scanNoteForSuggestions(proactiveDeps());
      proactiveStatus = proactiveStatusRef.value;
    }, delayMs);
  }

  function applySuggestion(
    id: string,
    destination?: ApplyDestination,
    options?: ApplySuggestionOptions,
  ) {
    const row = suggestionsForActiveNote(noteSession.selectedPath).find((s) => s.id === id);
    const ok = applyAiSuggestion(applySuggestionDeps(), id, destination, options);
    if (ok && row) {
      occurrenceEditorHighlight = null;
      recordAiHistory("applied", {
        targetLabel: row.label,
        notePath: noteSession.selectedPath,
        preview: row.proposedText || row.originalText,
        fullText: row.proposedText,
      });
    }
  }

  function handleOccurrenceHighlight(range: { start: number; end: number } | null) {
    occurrenceEditorHighlight = range;
  }

  function applySuggestionPlan(planId: string) {
    const result = applyPlanSuggestions(applySuggestionDeps(), planId);
    if (!result.ok) {
      setStatus(result.message);
    }
  }

  function dismissSuggestionWithHistory(id: string) {
    const row = suggestionsForActiveNote(noteSession.selectedPath).find((s) => s.id === id);
    dismissSuggestion(id);
    if (row) {
      recordAiHistory("dismissed", {
        targetLabel: row.label,
        notePath: noteSession.selectedPath,
        preview: row.proposedText || row.originalText,
        fullText: row.proposedText,
      });
    }
  }

  async function handleSuggestionAdjust(id: string, instruction: string) {
    const row = suggestionsForActiveNote(noteSession.selectedPath).find((s) => s.id === id);
    await runSuggestionAdjustment(aiDeps(), id, instruction);
    if (row) {
      recordAiHistory("adjusted", {
        targetLabel: row.label,
        notePath: noteSession.selectedPath,
        preview: instruction,
        fullText: row.proposedText,
      });
    }
  }

  async function copyHistoryText(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("Texte copié.");
    } catch {
      setStatus("Copie impossible.");
    }
  }

  async function handleEditingIdle(span: ParagraphSpan) {
    await handleEditingIdleProactive(proactiveDeps(), span);
    proactiveStatus = proactiveStatusRef.value;
  }

  function handleBuddyToggle(enabled: boolean) {
    setBuddyEnabled(enabled);
  }

  function handleBuddyAction(action: BuddyAction) {
    handleBuddyActionCore(action, {
      openCompanion: () => {
        setCompanionOpen(true);
      },
      runSkill: (id) => void handleSkill(id),
      runSkillPlan: (ids) => void handleSkillPlan(ids),
    });
  }

  let buddyMood = $derived(resolveBuddyMood());

  async function handleInsertImage() {
    await insertImageFromPicker(noteImageDeps());
  }

  async function importPastedImage(base64: string, extension: string) {
    await importPastedImageForNote(base64, extension, noteImageDeps());
  }

  function handleImportImages(paths: string[]) {
    void importImagesFromPaths(paths, noteImageDeps());
  }

  function openSettings() {
    settingsOpen = true;
  }

  function closeSettings() {
    settingsOpen = false;
  }

  async function selectFromSearch(path: string) {
    closeSearchPanel();
    await loadNote(path);
  }

  async function handleSearchAskScribe() {
    const query = searchSession.query.trim();
    const candidates = searchSession.results.map((r) => ({
      path: r.path,
      title: r.title,
      snippet: r.snippet,
    }));
    if (!query || !candidates.length) return;
    closeSearchPanel();
    setCompanionOpen(true);
    focusCompanionProposals();
    await askScribeOnVault(aiDeps(), query, candidates, async (path) =>
      invoke<string>("read_note", { relativePath: path }),
    );
  }

  function handleProactiveToggle(enabled: boolean) {
    proactiveEnabled = enabled;
    saveProactiveEnabled(enabled);
  }

  function handleNoteContextChange(value: string) {
    const next = setNoteContext(noteSession.content, value);
    handleContentChange(next);
  }

  async function handleExport() {
    await exportCurrentNote(vaultUiDeps());
  }

  async function handleImportText() {
    await importTextFilesAsNotes(vaultUiDeps());
  }

  async function handleImportDocuments() {
    await importDocumentsAsNotes(vaultUiDeps());
  }

  function handleThemeToggle() {
    theme = toggleTheme(theme);
    saveTheme(theme);
  }

  async function handleForceSave() {
    if (!noteSession.selectedPath) return;
    try {
      await flushPendingNoteSave();
      notify({
        kind: "success",
        title: "Note sauvegardée",
        key: "note-save-ok",
        durationMs: 2500,
      });
    } catch {
      // persistNote notifie déjà l'échec
    }
  }

  function toggleFocusMode() {
    if (!noteSession.selectedPath) return;
    focusMode = !focusMode;
  }

  function exitFocusMode() {
    focusMode = false;
  }

  function onGlobalKeydown(e: KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      void handleForceSave();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "t") {
      e.preventDefault();
      if (searchSession.open) closeSearchPanel();
      else openSearchPanel();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      if (!noteSession.selectedPath) return;
      if (scribePaletteSession.open) closeScribePalette();
      else openScribePaletteFromPage();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key === ",") {
      e.preventDefault();
      if (settingsOpen) closeSettings();
      else openSettings();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key === ".") {
      e.preventDefault();
      toggleFocusMode();
      return;
    }
    if (e.key === "Escape" && focusMode && !searchSession.open && !settingsOpen) {
      e.preventDefault();
      exitFocusMode();
    }
  }

  onMount(async () => {
    const startup = await runAppStartup((msg) => {
      setStatus(msg);
    });
    theme = startup.theme;
    proactiveEnabled = startup.proactiveEnabled;
    autoTypoFixEnabled = startup.autoTypoFixEnabled;
    autoSummarizeEnabled = startup.autoSummarizeEnabled;
    aiQueue.companionOpen = loadCompanionOpen();
    companionPersistReady = true;

    unlisteners.push(
      ...(await registerVoiceListeners(
        {
          onTranscript: handleVoiceTranscript,
          setStatus: (msg) => {
            setStatus(msg);
          },
          refreshVoice,
        },
        voiceCrash,
      )),
    );

    unlisteners.push(await registerOllamaStreamListeners());

    const firstRun = resolveFirstRunUi();
    setupOpen = firstRun.setupOpen;
    splashOpen = firstRun.splashOpen;
    startupReady = true;

    const appWindow = getCurrentWindow();
    unlisteners.push(
      await appWindow.onCloseRequested(async (event) => {
        if (!noteSession.dirty || !noteSession.selectedPath) return;
        event.preventDefault();
        const flush = flushPendingNoteSave().catch(() => undefined);
        const timeout = new Promise<void>((resolve) => setTimeout(resolve, 2500));
        await Promise.race([flush, timeout]);
        await appWindow.close();
      }),
    );
  });

  $effect(() => {
    if (!startupReady || setupOpen || splashOpen) return;
    void runStartupUpdateCheck();
  });

  $effect(() => {
    if (!companionPersistReady) return;
    const open = aiQueue.companionOpen;
    saveCompanionOpen(open);
  });

  onDestroy(() => {
    for (const u of unlisteners) u();
    clearBuddyTimers();
  });

  $effect(() => {
    void aiQueue.aiLoading;
    void aiQueue.proactiveLoading;
    void aiQueue.aiSuggestions.length;
    void noteSession.selectedPath;
    if (buddySession.enabled) refreshBuddyTip(editorSelection?.text);
  });
</script>

<svelte:window onkeydown={onGlobalKeydown} />

<div class="flex h-screen flex-col overflow-hidden bg-bg">
  <AppTopBar
    recording={voiceSession.status.recording}
    voiceHotkey={voiceSession.status.hotkey}
    ollamaAvailable={ollamaSession.status.available}
    activeModel={activeModel}
    {effectiveNumCtx}
    aiLoading={aiQueue.aiLoading}
    proactiveLoading={aiQueue.proactiveLoading}
    streamPreviewLength={aiQueue.streamPreview.length}
    activeStream={Boolean(aiQueue.aiLoading && aiQueue.activeRequestId)}
    chatModelMissing={chatModelMissing}
    {statusMessage}
    {theme}
    onVoiceToggle={handleVoiceToggle}
    onOllamaClick={handleOllamaHeaderClick}
    onSearch={openSearchPanel}
    onSettings={openSettings}
    onThemeToggle={handleThemeToggle}
    {focusMode}
    onFocusToggle={toggleFocusMode}
  />

  <!-- Léger inset : les arrondis ne collent plus aux bords de la fenêtre -->
  <div class="flex min-h-0 flex-1 gap-2.5 px-2.5 pb-2.5">
    {#if !focusMode}
      <Sidebar
      entries={vaultStore.entries}
      vaultPath={vaultStore.vaultPath}
      selectedPath={noteSession.selectedPath}
      onSelect={loadNote}
      onRefresh={refreshVault}
      onCreateNote={handleCreateNote}
      onCreateFolder={handleCreateFolder}
      onDelete={handleDelete}
      onMove={handleMove}
      onRename={handleRename}
      onImportText={handleImportText}
      onImportDocuments={handleImportDocuments}
    />
    {/if}

    {#if noteSession.selectedPath}
      <div class="flex min-h-0 min-w-0 flex-1 gap-2">
      <div class="min-h-0 min-w-0 flex-1">
      <MarkdownEditor
        bind:this={noteEditorHandle}
        content={noteSession.content}
        {title}
        notePath={noteSession.selectedPath}
        vaultPath={vaultStore.vaultPath}
        dirty={noteSession.dirty}
        saving={noteSession.saving}
        saveFailed={noteSession.saveFailed}
        externalConflict={noteSession.externalConflict}
        onReloadFromDisk={() => {
          const path = noteSession.selectedPath;
          if (path) void reloadNoteFromDisk(path);
        }}
        onForceSave={() => forceSaveCurrentNote()}
        ollamaAvailable={ollamaSession.status.available}
        aiLoading={aiQueue.aiLoading}
        activeModel={activeModel}
        {effectiveNumCtx}
        proactiveLoading={aiQueue.proactiveLoading}
        streamPreviewLength={aiQueue.streamPreview.length}
        activeStream={Boolean(aiQueue.aiLoading && aiQueue.activeRequestId)}
        companionOpen={aiQueue.companionOpen}
        companionBusy={aiQueue.aiLoading || aiQueue.proactiveLoading}
        onChange={handleContentChange}
        onSave={() => noteSession.selectedPath && persistNote(noteSession.selectedPath, noteSession.content)}
        onAiAction={handleAiAction}
        onInsertImage={handleInsertImage}
        onImportImages={handleImportImages}
        onPasteImageBytes={importPastedImage}
        onExport={handleExport}
        onOpenHistory={() => (historyOpen = true)}
        onToggleCompanion={toggleCompanion}
        onSelectionChange={(sel) => {
          editorSelection = sel;
          if (sel) lastCaretOffset = sel.end;
          if (buddySession.enabled) {
            setTimeout(() => refreshBuddyTip(sel?.text), sel?.text.trim() ? 350 : 200);
          }
        }}
        onCaretChange={(offset) => {
          lastCaretOffset = offset;
        }}
        onEditingIdle={handleEditingIdle}
        onAutoTypoFix={handleAutoTypoFix}
        {autoTypoFixEnabled}
        highlightRange={editorHighlight}
        {editorCursor}
        onCursorRestored={() => (editorCursor = null)}
        onOpenWikilink={(t) => handleOpenWikilink(t, false)}
        onCreateWikilink={(t) => handleOpenWikilink(t, true)}
        vaultNoteTitles={vaultNoteTitles}
        insertImageMarkdown={pendingImageMarkdown}
        onImageMarkdownConsumed={() => (pendingImageMarkdown = null)}
        dictationInsert={voiceSession.pendingDictation}
        onDictationConsumed={() => (voiceSession.pendingDictation = null)}
        {focusMode}
        onExitFocus={exitFocusMode}
        scribePaletteOpen={scribePaletteSession.open}
        onOpenScribePalette={() => openScribePaletteFromPage()}
        onSkill={(id) => void handleSkill(id)}
      />
      </div>
      {#if aiQueue.companionOpen && !focusMode}
        <AiCompanionPanel
          open={true}
          anchored={true}
          panelWidthPx={companionWidth}
          onPanelWidthChange={(w) => {
            companionWidth = w;
            saveCompanionAnchoredWidth(w);
          }}
          voiceStatus={voiceSession.status}
          onToggleRecord={handleVoiceToggle}
          {noteContext}
          notePath={noteSession.selectedPath}
          suggestions={suggestionsForActiveNote(noteSession.selectedPath)}
          aiLoading={aiQueue.aiLoading}
          proactiveLoading={aiQueue.proactiveLoading}
          {proactiveStatus}
          customTargetLabel={customPromptTargetLabel}
          onContextChange={handleNoteContextChange}
          onCustomPrompt={handleCustomPrompt}
          onSkill={handleSkill}
          {skillRouteContext}
          onSkillPlan={(ids) => void handleSkillPlan(ids)}
          ollamaAvailable={ollamaSession.status.available}
          activeModel={activeModel}
          {effectiveNumCtx}
          onApply={applySuggestion}
          onOccurrenceHighlight={handleOccurrenceHighlight}
          onApplyPlan={applySuggestionPlan}
          onAdjust={handleSuggestionAdjust}
          onDismiss={dismissSuggestionWithHistory}
          onDismissAll={() => dismissAllSuggestionsForNote(noteSession.selectedPath)}
          companionIssues={aiQueue.companionIssues.filter(
            (i) => !i.notePath || i.notePath === noteSession.selectedPath,
          )}
          onDismissIssue={dismissCompanionIssue}
          onRetryIssue={handleCompanionIssueRetry}
          onOpenRagSource={handleOpenRagSource}
          onClose={() => setCompanionOpen(false)}
          onCustomPromptFocusChange={(focused) => (customPromptFocused = focused)}
          dictationToPrompt={voiceSession.pendingPromptDictation}
          onDictationToPromptConsumed={() => (voiceSession.pendingPromptDictation = null)}
          onOpenScribePalette={() => openScribePaletteFromPage()}
          nearbyNotes={companionNearby}
          nearbyLoading={companionContextLoading}
          backlinks={companionBacklinks}
          contextLoading={companionContextLoading}
          onRefreshContext={() => void refreshCompanionContext()}
          onOpenNotePath={(path) => void loadNote(path)}
          historyEntries={aiSessionHistoryState.entries}
          onCopyHistoryText={(text) => void copyHistoryText(text)}
        />
      {/if}
      </div>
    {:else}
      <AppNoteEmptyState
        ollamaAvailable={ollamaSession.status.available}
        onCreateNote={() => handleCreateNote("")}
        onOpenSettings={openSettings}
      />
    {/if}
  </div>
</div>

<AppPageOverlays
  searchOpen={searchSession.open}
  searchQuery={searchSession.query}
  searchResults={searchSession.results}
  searchLoading={searchSession.loading}
  searchMode={searchSession.mode}
  searchSemanticReady={searchSession.semanticReady}
  searchSemanticHint={searchSession.semanticHint}
  onSearchQuery={runVaultSearch}
  onSearchSelect={selectFromSearch}
  onSearchClose={closeSearchPanel}
  onSearchToggleMode={toggleSearchMode}
  onSearchAskScribe={handleSearchAskScribe}
  searchOllamaAvailable={ollamaSession.status.available}
  {settingsOpen}
  vaultPath={vaultStore.vaultPath}
  onSettingsClose={closeSettings}
  onOllamaUpdated={(s) => (ollamaSession.status = s)}
  onVaultChanged={async (path) => {
    vaultStore.vaultPath = path;
    resetNoteSession();
    resetAiQueue();
    historyOpen = false;
    await refreshVault();
    setStatus(`Vault : ${path}`);
  }}
  voiceStatus={voiceSession.status}
  companionOpen={aiQueue.companionOpen}
  noteSelected={!!noteSession.selectedPath}
  {noteContext}
  notePath={noteSession.selectedPath}
  suggestions={suggestionsForActiveNote(noteSession.selectedPath)}
  aiLoading={aiQueue.aiLoading}
  proactiveLoading={aiQueue.proactiveLoading}
  {proactiveEnabled}
  {autoTypoFixEnabled}
  {autoSummarizeEnabled}
  buddyEnabled={buddySession.enabled}
  {proactiveStatus}
  customTargetLabel={customPromptTargetLabel}
  {skillRouteContext}
  ollamaAvailable={ollamaSession.status.available}
  dictationToPrompt={voiceSession.pendingPromptDictation}
  onVoiceToggle={handleVoiceToggle}
  onContextChange={handleNoteContextChange}
  onProactiveToggle={handleProactiveToggle}
  onAutoTypoToggle={handleAutoTypoToggle}
  onAutoSummarizeToggle={handleAutoSummarizeToggle}
  onBuddyToggle={handleBuddyToggle}
  onCustomPrompt={handleCustomPrompt}
  onSkill={handleSkill}
  onSkillPlan={(ids) => void handleSkillPlan(ids)}
  onApplySuggestion={applySuggestion}
  onSuggestionAdjust={handleSuggestionAdjust}
  onDismissSuggestion={dismissSuggestionWithHistory}
  onDismissAllSuggestions={() => dismissAllSuggestionsForNote(noteSession.selectedPath)}
  companionIssues={aiQueue.companionIssues.filter(
    (i) => !i.notePath || i.notePath === noteSession.selectedPath,
  )}
  onDismissCompanionIssue={dismissCompanionIssue}
  onRetryCompanionIssue={handleCompanionIssueRetry}
  onOpenRagSource={handleOpenRagSource}
  onCompanionClose={() => setCompanionOpen(false)}
  onCustomPromptFocusChange={(focused) => (customPromptFocused = focused)}
  onDictationToPromptConsumed={() => (voiceSession.pendingPromptDictation = null)}
  buddyVisible={buddySession.enabled}
  buddyMood={buddyMood}
  buddyTip={buddySession.tip}
  buddyPanelOpen={aiQueue.companionOpen}
  onBuddyAction={handleBuddyAction}
  onOpenCompanion={() => setCompanionOpen(true)}
  onOpenScribePalette={() => openScribePaletteFromPage()}
  onBuddyOpenPalette={handleBuddyPrimaryOpen}
  onDismissBuddyTip={dismissBuddyTip}
  scribePaletteOpen={scribePaletteSession.open}
  scribePaletteQuery={scribePaletteSession.query}
  scribePaletteHasSelection={!!editorSelection?.text}
  onScribePaletteQuery={handleScribePaletteQuery}
  onScribePaletteSkill={(id) => void handleScribePaletteSkill(id)}
  onScribePaletteBrain={(text) => void handleScribePaletteBrain(text)}
  onScribePaletteFreePrompt={(text) => void handleScribePaletteFreePrompt(text)}
  onScribePaletteClose={closeScribePalette}
  {setupOpen}
  onSetupComplete={() => {
    setupOpen = false;
    try {
      localStorage.setItem("csn-setup-done", "1");
      localStorage.setItem("csn-splash-dismissed", "1");
    } catch {
      /* ignore */
    }
  }}
  {splashOpen}
  onSplashDismiss={(dontShowAgain) => {
    splashOpen = false;
    if (dontShowAgain) {
      try {
        localStorage.setItem("csn-splash-dismissed", "1");
      } catch {
        /* ignore */
      }
    }
  }}
  {historyOpen}
  noteContent={noteSession.content}
  onHistoryClose={() => (historyOpen = false)}
  onHistoryRestored={(next) => {
    noteSession.content = next;
    noteSession.savedContent = next;
    noteSession.dirty = false;
    setStatus("Version restaurée.");
    notify({
      kind: "success",
      title: "Historique",
      message: "Ancienne version restaurée.",
      key: "history-restore",
    });
  }}
  {focusMode}
/>
