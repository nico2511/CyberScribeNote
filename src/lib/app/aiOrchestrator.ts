import { invoke } from "$lib/tauri/api";
import { buildAiProposal, buildLocalCorrection } from "$lib/ai/buildProposal";
import { fetchRagContext } from "$lib/ai/rag";
import {
  instructionIsDerivedOutput,
  instructionSkillMode,
  instructionWantsVaultContext,
  isGroundedAppendix,
  isGroundedTransform,
} from "$lib/ai/grounding";
import { packContentForAi, truncationWarningMessage } from "$lib/ai/promptBudget";
import {
  extractExistingSummary,
  formatSummaryAppendix,
  isDuplicateSummary,
  translateLangLabel,
} from "$lib/ai/languages";
import { formatExtractedLinksList, isLinkOnlyNote, proposedUrlsStayInSource } from "$lib/ai/links";
import { sanitizeAiOutput } from "$lib/ai/sanitize";
import {
  CLARIFY_SELECTION_MAX,
  extractUrls,
  formatEnrichContext,
  getSkill,
  hasMarkdownSection,
  isEmptyLlmAppendix,
  parseTagsProposal,
  parseTitleProposal,
  proposedWikilinksStayInVault,
  titleIsSolid,
  titleStaysOnTopic,
  withProposedTitle,
  type SkillId,
} from "$lib/ai/skills";
import { hasMeaningfulDiff } from "$lib/ai/textDiff";
import { repairMarkdownProposal } from "$lib/markdown/repair";
import { buildOutlineSection } from "$lib/markdown/structure";
import { noteBody } from "$lib/note/frontmatter";
import { locateSelectionInContent } from "$lib/note/caret";
import { flattenNotes, noteStem } from "$lib/vault/wikilinks";
import {
  aiStreamWasCancelled,
  invokeOllamaStreamCommand,
  newAiStreamRequestId,
} from "$lib/app/aiStreamRequest";
import {
  aiQueue,
  beginAiRequest,
  endAiRequest,
  pushCompanionIssue,
  pushSuggestion,
  stillCurrentAiRequest,
  updateSuggestion,
} from "$lib/stores/aiQueue.svelte";
import {
  buildAdjustmentInstruction,
  MAX_SUGGESTION_REVISIONS,
} from "$lib/ai/proposalIteration";
import { noteSession } from "$lib/stores/noteSession.svelte";
import { notify } from "$lib/stores/notifications";
import type { AiAction, AiSuggestion, VaultEntry } from "$lib/types";
import type { SkillPlanStepContext } from "$lib/app/skillPlan";
import type { AiActionRequest, TextSelection } from "$lib/voice/commands";
import { formatRelatedAppendix, relatedProposalStaysOnContext } from "$lib/app/relatedAppendix";
import { runFolderIndexSkill } from "$lib/app/folderIndexSkill";
import { clearOllamaStream } from "$lib/app/ollamaStream";
import type { AiCompanionRetryContext } from "$lib/types";
import type { RagFetchResult } from "$lib/ai/rag";
import {
  buildVaultAskPack,
  VAULT_ASK_INSTRUCTION_LEAD,
  type VaultAskCandidate,
} from "$lib/app/vaultAskContext";

function ragExtras(rag: RagFetchResult): Pick<AiSuggestionFields, "sources" | "sourceRefs"> {
  return {
    ...(rag.sources.length > 0 ? { sources: rag.sources } : {}),
    ...(rag.sourceRefs.length > 0 ? { sourceRefs: rag.sourceRefs } : {}),
  };
}

type AiSuggestionFields = {
  sources?: string[];
  sourceRefs?: import("$lib/types").RagSourceRef[];
};

function reportCompanionFailure(
  deps: AiOrchestratorDeps,
  message: string,
  options?: {
    notePath?: string | null;
    promptHint?: string;
    retry?: AiCompanionRetryContext;
    quiet?: boolean;
  },
): void {
  if (!options?.quiet) {
    pushCompanionIssue({
      message,
      notePath: options?.notePath ?? undefined,
      promptHint: options?.promptHint,
      retry: options?.retry,
    });
  }
  deps.setStatus(message);
}

export type AiOrchestratorDeps = {
  content: string;
  selectedPath: string | null;
  noteContext: string;
  editorSelection: TextSelection | null;
  ollamaAvailable: boolean;
  activeModel: string;
  effectiveNumCtx?: number | null;
  entries: VaultEntry[];
  ensureOllamaRunning: (silent?: boolean) => Promise<boolean>;
  openSettings: () => void;
  setStatus: (msg: string) => void;
  onContentChange: (next: string) => void;
  setEditorCursor: (n: number | null) => void;
  setLastCaretOffset: (n: number) => void;
  silenceAiHelpers: (ms: number) => void;
};

export async function runAiAction(deps: AiOrchestratorDeps, request: AiActionRequest): Promise<void> {
  const { action, selection: rawSel, translateTo } = request;
  const located = rawSel ? locateSelectionInContent(deps.content, rawSel) : null;
  const sel =
    rawSel && located
      ? { ...rawSel, start: located.start, end: located.end }
      : rawSel && rawSel.text
        ? rawSel
        : undefined;
  if (
    rawSel?.text &&
    !located &&
    (action === "translate" || action === "reformulate" || action === "correct")
  ) {
    const msg =
      "Sélection introuvable dans la note — resélectionnez le passage puis relancez l'action.";
    notify({ kind: "warning", title: "Sélection", message: msg, key: "ai-sel" });
    reportCompanionFailure(deps, msg, {
      notePath: deps.selectedPath,
      retry: { kind: "aiAction", request },
    });
    return;
  }
  const fullNote = !sel;
  const targetText = sel?.text ?? noteBody(deps.content);
  if (!targetText.trim()) {
    const msg = "La note est vide — rien à transformer.";
    notify({ kind: "warning", title: "IA", message: msg, key: "ai-empty" });
    reportCompanionFailure(deps, msg, {
      notePath: deps.selectedPath,
      retry: { kind: "aiAction", request },
    });
    return;
  }

  const epoch = noteSession.aiEpoch;
  const pathAtStart = deps.selectedPath;

  if (!deps.ollamaAvailable && action !== "correct") {
    const started = await deps.ensureOllamaRunning(true);
    if (!started) {
      deps.openSettings();
      deps.setStatus("Configurez ou démarrez Ollama dans les réglages.");
      return;
    }
  }

  const requestId = newAiStreamRequestId();
  beginAiRequest({ requestId });
  aiQueue.companionOpen = true;
  const lang = translateTo ?? "en";
  const labels: Record<AiAction, string> = {
    summarize: "Résumé",
    reformulate: "Reformulation",
    correct: "Correction",
    translate: `Traduction (${translateLangLabel(lang)})`,
    custom: "Prompt custom",
  };
  const scope =
    action === "summarize" ? "à ajouter en fin de note" : sel ? "sélection" : "note";
  deps.setStatus(`${labels[action]} (${scope}) — suggestion en cours…`);

  const stillCurrent = () => stillCurrentAiRequest(epoch, pathAtStart);

  try {
    let result = "";
    const ctx = deps.noteContext.trim() || null;
    const wantsRag = action === "summarize";
    const ragResult = wantsRag
      ? await fetchRagContext(targetText.slice(0, 800), pathAtStart)
      : { context: "", sources: [], sourceRefs: [] };

    if (!stillCurrent()) return;

    if (action === "correct" && !deps.ollamaAvailable) {
      result = "";
    } else if (action === "summarize") {
      result = await invokeOllamaStreamCommand(
        "ollama_summarize_note_stream",
        {
          content: targetText,
          model: deps.activeModel,
          noteContext: ctx,
          ragContext: ragResult.context || null,
        },
        requestId,
      );
    } else if (action === "translate") {
      result = await invokeOllamaStreamCommand(
        "ollama_transform_note_stream",
        {
          action: "translate",
          content: targetText,
          model: deps.activeModel,
          noteContext: ctx,
          targetLanguage: translateLangLabel(lang).toLowerCase(),
          ragContext: null,
        },
        requestId,
      );
    } else {
      result = await invokeOllamaStreamCommand(
        "ollama_transform_note_stream",
        {
          action,
          content: targetText,
          model: deps.activeModel,
          noteContext: action === "correct" ? null : ctx,
          targetLanguage: null,
          ragContext: null,
        },
        requestId,
      );
    }

    if (!stillCurrent()) return;

    if (aiStreamWasCancelled()) {
      deps.setStatus("Requête IA annulée.");
      return;
    }

    const proposal = buildAiProposal(action, targetText, result);
    if (!proposal && action === "correct") {
      const localOnly = buildLocalCorrection(targetText);
      if (localOnly && hasMeaningfulDiff(targetText, localOnly)) {
        pushSuggestion({
          action,
          label: labels[action],
          scope,
          proposedText: localOnly,
          originalText: targetText,
          source: "manual",
          notePath: pathAtStart ?? undefined,
          selection: sel ? { start: sel.start, end: sel.end, text: sel.text } : undefined,
        });
        deps.setStatus("Correction locale proposée.");
        return;
      }
    }

    if (!proposal) {
      const msg =
        action === "correct"
          ? "Aucune correction trouvée pour ce passage."
          : action === "reformulate"
            ? "L'IA a dérivé du contenu — proposition rejetée. Réessayez."
            : "Réponse IA vide — réessayez.";
      reportCompanionFailure(deps, msg, {
        notePath: pathAtStart,
        retry: { kind: "aiAction", request },
      });
      return;
    }

    if (action === "summarize") {
      if (isDuplicateSummary(extractExistingSummary(deps.content), proposal)) {
        const msg = "Ce résumé est déjà présent dans la note.";
        reportCompanionFailure(deps, msg, {
          notePath: pathAtStart,
          retry: { kind: "aiAction", request },
        });
        return;
      }
    }

    if (
      (action === "translate" || action === "reformulate") &&
      !hasMeaningfulDiff(targetText, proposal)
    ) {
      const msg = "La proposition est identique au texte actuel.";
      reportCompanionFailure(deps, msg, {
        notePath: pathAtStart,
        retry: { kind: "aiAction", request },
      });
      return;
    }

    const isSummary = action === "summarize";

    if (
      !isSummary &&
      sel &&
      (action === "reformulate" || action === "correct" || action === "translate")
    ) {
      deps.silenceAiHelpers(action === "translate" ? 120000 : 60000);
    }

    pushSuggestion({
      action,
      label: labels[action],
      scope,
      proposedText: proposal,
      originalText: isSummary ? "" : targetText,
      source: "manual",
      notePath: pathAtStart ?? undefined,
      applyMode: isSummary ? "append" : "replace",
      reason: isSummary ? "Sera ajouté en fin de note (complément)" : undefined,
      ...ragExtras(ragResult),
      selection:
        isSummary || !sel ? undefined : { start: sel.start, end: sel.end, text: sel.text },
    });
    deps.setStatus(
      isSummary
        ? "Résumé prêt — appliquez pour l'ajouter en fin de note."
        : `Suggestion « ${labels[action]} » prête — cliquez « Appliquer » dans le Compagnon.`,
    );
  } catch (e) {
    if (!stillCurrent()) return;
    if (aiStreamWasCancelled()) {
      deps.setStatus("Requête IA annulée.");
      return;
    }
    if (action === "correct") {
      const proposal = buildAiProposal("correct", targetText, "");
      if (proposal) {
        pushSuggestion({
          action,
          label: labels[action],
          scope,
          proposedText: proposal,
          originalText: targetText,
          source: "manual",
          notePath: pathAtStart ?? undefined,
          selection: sel ? { start: sel.start, end: sel.end, text: sel.text } : undefined,
        });
        deps.setStatus("Correction locale proposée.");
        return;
      }
    }
    const msg = `Erreur IA : ${e}`;
    reportCompanionFailure(deps, msg, {
      notePath: pathAtStart,
      retry: { kind: "aiAction", request },
    });
  } finally {
    endAiRequest(requestId);
  }
}

export type RunSkillPlanStep = SkillPlanStepContext;

function scopeWithPlanStep(scope: string, planStep?: RunSkillPlanStep): string {
  if (!planStep) return scope;
  if (scope.includes("étape ")) return scope;
  return `${scope} · étape ${planStep.stepIndex}/${planStep.stepCount}`;
}

export async function runSkill(
  deps: AiOrchestratorDeps,
  id: SkillId,
  planStep?: RunSkillPlanStep,
): Promise<AiSuggestion | null> {
  if (id === "folderIndex") {
    await runFolderIndexSkill(deps);
    return null;
  }
  if (!deps.selectedPath) return null;
  const skill = getSkill(id);
  const pathAtStart = deps.selectedPath;
  const epoch = noteSession.aiEpoch;
  const doc = planStep?.chainedContent ?? deps.content;

  function pushSkill(
    partial: Omit<AiSuggestion, "id">,
    anchor?: string,
  ): AiSuggestion {
    const merged: Omit<AiSuggestion, "id"> = {
      ...partial,
      scope: scopeWithPlanStep(partial.scope, planStep),
      ...(planStep
        ? {
            planId: planStep.planId,
            planStepIndex: planStep.stepIndex,
            planStepCount: planStep.stepCount,
          }
        : {}),
    };
    return pushSuggestion(merged, anchor ?? doc);
  }

  const targetText = deps.editorSelection?.text ?? noteBody(doc);
  if (!targetText.trim() && !skill.allowEmpty) {
    deps.setStatus("La note est vide — rien à concevoir.");
    return null;
  }

  aiQueue.companionOpen = true;
  const titles = flattenNotes(deps.entries).map((e) => noteStem(e.path));
  const currentTitle = noteStem(pathAtStart);
  const otherTitles = titles.filter((t) => t.trim() && t.toLowerCase() !== currentTitle.toLowerCase());

  if (id === "title" && titleIsSolid(doc)) {
    deps.setStatus(skill.emptyMessage);
    return null;
  }

  if (id === "decisions" && hasMarkdownSection(targetText, "Décisions")) {
    deps.setStatus(skill.emptyMessage);
    return null;
  }

  if (id === "sources") {
    if (hasMarkdownSection(targetText, "Sources") || extractUrls(targetText).length === 0) {
      deps.setStatus(skill.emptyMessage);
      return null;
    }
  }

  if (id === "outline" && !buildOutlineSection(targetText)) {
    deps.setStatus(skill.emptyMessage);
    return null;
  }

  if (id === "wikilinks" && otherTitles.length === 0) {
    deps.setStatus(skill.emptyMessage);
    return null;
  }

  if (!skill.needsLlm || !skill.llmInstruction) {
    deps.setStatus(skill.emptyMessage);
    return null;
  }

  if (!deps.ollamaAvailable) {
    const started = await deps.ensureOllamaRunning(true);
    if (!started) {
      deps.openSettings();
      deps.setStatus("Configurez ou démarrez Ollama dans les réglages.");
      return null;
    }
  }

  const requestId = newAiStreamRequestId();
  beginAiRequest({ requestId });
  deps.setStatus(`${skill.label} — en cours…`);
  const skillRetry: AiCompanionRetryContext = { kind: "skill", skillId: id };
  const failSkill = (message: string, promptHint?: string) => {
    reportCompanionFailure(deps, message, {
      notePath: pathAtStart,
      promptHint: promptHint ?? skill.llmInstruction,
      retry: skillRetry,
    });
  };
  try {
    let promptContent = targetText;
    if (skill.needsUrlFetch) {
      const urls = extractUrls(targetText);
      if (!urls.length) {
        deps.setStatus(skill.emptyMessage);
        return null;
      }
      const meta = await invoke<{
        url: string;
        title: string;
        description: string;
        siteName?: string | null;
        excerpt?: string | null;
      }>("fetch_page_meta", { url: urls[0] });
      if (!stillCurrentAiRequest(epoch, pathAtStart)) return null;
      promptContent = formatEnrichContext(meta);
    } else if (skill.id === "sources") {
      const urls = extractUrls(targetText);
      promptContent =
        `URL déjà présentes (n'en ajoute aucune) :\n${urls.map((u) => `- ${u}`).join("\n")}\n\nNote :\n${targetText}`;
    } else if (skill.id === "wikilinks") {
      promptContent =
        `Titres du vault (seuls liens autorisés) :\n${otherTitles.map((t) => `- ${t}`).join("\n")}\n\nNote :\n${targetText}`;
    }

    let ragContext: string | null = null;
    let ragMeta: RagFetchResult = { context: "", sources: [], sourceRefs: [] };
    const ragSourcesExtra = () => ragExtras(ragMeta);
    if (skill.wantsRag) {
      const rag = await fetchRagContext(
        targetText.slice(0, 800) || otherTitles.join(" "),
        pathAtStart,
      );
      if (!stillCurrentAiRequest(epoch, pathAtStart)) return null;
      ragMeta = rag;
      const ragPacked = formatRelatedAppendix(rag.context).trim();
      if (skill.id === "related" && !ragPacked) {
        failSkill(skill.emptyMessage);
        return null;
      }
      ragContext = ragPacked || null;
    }

    const contentPacked = packContentForAi(promptContent, deps.effectiveNumCtx);
    if (contentPacked.truncated) {
      notify({
        kind: "warning",
        title: "Texte tronqué",
        message: truncationWarningMessage(contentPacked),
        key: "ai-truncate",
      });
    }

    const result = await invokeOllamaStreamCommand(
      "ollama_custom_prompt_stream",
      {
        instruction: skill.llmInstruction,
        content: contentPacked.text,
        model: deps.activeModel,
        noteContext: deps.noteContext.trim() || null,
        ragContext,
        mode: skill.llmMode,
      },
      requestId,
    );
    if (!stillCurrentAiRequest(epoch, pathAtStart)) return null;

    if (aiStreamWasCancelled()) {
      deps.setStatus("Requête IA annulée.");
      return null;
    }

    let cleaned = sanitizeAiOutput(result, "custom", { backendSanitized: true });
    if (skill.id === "title") {
      const title = parseTitleProposal(cleaned);
      const noteForTitle = noteBody(doc) || targetText;
      if (!title || !titleStaysOnTopic(noteForTitle, title)) {
        failSkill(skill.emptyMessage);
        return null;
      }
      const proposed = withProposedTitle(doc, title);
      if (!hasMeaningfulDiff(doc, proposed)) {
        failSkill(skill.emptyMessage);
        return null;
      }
      deps.setStatus(`${skill.label} prêt — appliquez ou ignorez.`);
      return pushSkill({
        action: "custom",
        skillId: id,
        label: skill.label,
        scope: "titre",
        proposedText: proposed,
        originalText: doc,
        source: "manual",
        notePath: pathAtStart,
        applyMode: "replace",
        reason: `Titre proposé : ${title}`,
        ...ragSourcesExtra(),
      });
    }

    if (skill.id === "clarify") {
      const sel = deps.editorSelection;
      const selText = sel?.text.trim() ?? "";
      const shortSel = selText.length >= 8 && selText.length <= CLARIFY_SELECTION_MAX;
      if (shortSel && sel) {
        const proposed = cleaned.trim();
        if (!proposed || isEmptyLlmAppendix(proposed) || !isGroundedTransform(selText, proposed)) {
          failSkill(skill.emptyMessage);
          return null;
        }
        deps.setStatus(`${skill.label} prêt — la sélection sera remplacée.`);
        return pushSkill({
          action: "custom",
          skillId: id,
          label: skill.label,
          scope: "sélection",
          proposedText: proposed,
          originalText: selText,
          source: "manual",
          notePath: pathAtStart,
          applyMode: "replace",
          reason: skill.hint,
          selection: { start: sel.start, end: sel.end, text: sel.text },
          ...ragSourcesExtra(),
        });
      }
    }

    if (skill.id === "shorten") {
      const sel = deps.editorSelection;
      const selText = sel?.text.trim() ?? "";
      const shortSel = selText.length >= 8 && sel;
      if (shortSel) {
        const proposed = cleaned.trim();
        if (!proposed || isEmptyLlmAppendix(proposed) || !isGroundedTransform(selText, proposed)) {
          deps.setStatus(skill.emptyMessage);
          return null;
        }
        deps.setStatus(`${skill.label} prêt — la sélection sera remplacée.`);
        return pushSkill({
          action: "custom",
          skillId: id,
          label: skill.label,
          scope: "sélection",
          proposedText: proposed,
          originalText: selText,
          source: "manual",
          notePath: pathAtStart,
          applyMode: "replace",
          reason: skill.hint,
          selection: { start: sel.start, end: sel.end, text: sel.text },
          ...ragSourcesExtra(),
        });
      }
    }

    if (skill.id === "template") {
      const body = cleaned.trim();
      if (!body || !/^#{1,3}\s+\S/m.test(body)) {
        failSkill(skill.emptyMessage);
        return null;
      }
      const appending = Boolean(targetText.trim());
      const proposed = appending && !/^##\s+/.test(body) ? `## Template\n\n${body}` : body;
      deps.setStatus(`${skill.label} prêt — appliquez ou ignorez.`);
      return pushSkill({
        action: "custom",
        skillId: id,
        label: skill.label,
        scope: appending ? "à ajouter en fin de note" : "note",
        proposedText: proposed,
        originalText: appending ? "" : doc,
        source: "manual",
        notePath: pathAtStart,
        applyMode: appending ? "append" : "replace",
        reason: skill.hint,
        ...ragSourcesExtra(),
      });
    }

    if (skill.id === "related") {
      if (
        isEmptyLlmAppendix(cleaned) ||
        !ragContext ||
        !relatedProposalStaysOnContext(cleaned, ragContext)
      ) {
        failSkill(skill.emptyMessage);
        return null;
      }
      deps.setStatus(`${skill.label} prêt — appliquez ou ignorez.`);
      return pushSkill({
        action: "custom",
        skillId: id,
        label: skill.label,
        scope: "à ajouter en fin de note",
        proposedText: cleaned.trim(),
        originalText: planStep ? doc : "",
        source: "manual",
        notePath: pathAtStart,
        applyMode: "append",
        reason: skill.hint,
        ...ragSourcesExtra(),
      });
    }

    if (skill.id === "sources") {
      const body = cleaned.trim();
      const invented = Boolean(body) && !proposedUrlsStayInSource(targetText, body);
      if (!body || invented || extractUrls(body).length === 0) {
        failSkill(
          invented
            ? "L'IA a ajouté une URL absente de la note — section Sources rejetée."
            : skill.emptyMessage,
        );
        return null;
      }
      const proposed = /^##\s+/m.test(body) ? body : `## Sources\n\n${body}`;
      deps.setStatus(`${skill.label} prêt — appliquez ou ignorez.`);
      return pushSkill({
        action: "custom",
        skillId: id,
        label: skill.label,
        scope: "à ajouter en fin de note",
        proposedText: proposed,
        originalText: planStep ? doc : "",
        source: "manual",
        notePath: pathAtStart,
        applyMode: "append",
        reason: skill.hint,
        ...ragSourcesExtra(),
      });
    }

    if (skill.applyMode === "tags") {
      const tags = parseTagsProposal(cleaned);
      if (!tags.length) {
        failSkill(skill.emptyMessage);
        return null;
      }
      deps.setStatus(`${skill.label} prêt — appliquez ou ignorez.`);
      return pushSkill({
        action: "custom",
        skillId: id,
        label: skill.label,
        scope: "frontmatter",
        proposedText: `tags: ${tags.join(", ")}`,
        originalText: planStep ? doc : "",
        source: "manual",
        notePath: pathAtStart,
        applyMode: "tags",
        reason: `Tags proposés : ${tags.join(", ")}`,
        ...ragSourcesExtra(),
      });
    }

    if (skill.id === "enrich") {
      const fullBody = noteBody(doc);
      const linkOnly = isLinkOnlyNote(fullBody) && !deps.editorSelection;
      const mode = linkOnly ? "replace" : "append";
      const proposed =
        mode === "append" && !/^##\s+/.test(cleaned.trim())
          ? `## Lien enrichi\n\n${cleaned.trim()}`
          : cleaned.trim();
      deps.setStatus(
        `${skill.label} prêt — ${mode === "append" ? "sera ajouté en fin" : "remplacera le lien seul"}.`,
      );
      return pushSkill({
        action: "custom",
        skillId: id,
        label: skill.label,
        scope: mode === "append" ? "à ajouter en fin de note" : "note (lien seul)",
        proposedText: proposed,
        originalText: mode === "append" ? (planStep ? doc : "") : fullBody,
        source: "manual",
        notePath: pathAtStart,
        applyMode: mode,
        reason: skill.hint,
        ...ragSourcesExtra(),
      });
    }

    if (skill.applyMode === "replace") {
      cleaned = repairMarkdownProposal(cleaned);
      if (skill.id === "wikilinks" && !proposedWikilinksStayInVault(targetText, cleaned, otherTitles)) {
        failSkill("L'IA a inventé un wikilien — proposition rejetée.");
        return null;
      }
      if (!cleaned.trim() || !isGroundedTransform(targetText, cleaned)) {
        failSkill("L'IA a dérivé du contenu — proposition rejetée. Réessayez.");
        return null;
      }
    } else {
      if (isEmptyLlmAppendix(cleaned) || !isGroundedAppendix(targetText, cleaned)) {
        failSkill(skill.emptyMessage);
        return null;
      }
      if (skill.id === "brief") {
        cleaned = cleaned.trim();
      }
    }

    deps.setStatus(`${skill.label} prêt — appliquez ou ignorez.`);
    return pushSkill({
      action: "custom",
      skillId: id,
      label: skill.label,
      scope: skill.applyMode === "append" ? "à ajouter en fin de note" : "note",
      proposedText: cleaned,
      originalText: skill.applyMode === "append" ? (planStep ? doc : "") : doc,
      source: "manual",
      notePath: pathAtStart,
      applyMode: skill.applyMode,
      reason: skill.hint,
      ...ragSourcesExtra(),
    });
  } catch (e) {
    if (!stillCurrentAiRequest(epoch, pathAtStart)) return null;
    if (aiStreamWasCancelled()) {
      deps.setStatus("Requête IA annulée.");
      return null;
    }
    failSkill(`Erreur IA : ${e}`);
  } finally {
    endAiRequest(requestId);
  }
  return null;
}

export async function runCustomPrompt(deps: AiOrchestratorDeps, instruction: string): Promise<void> {
  if (!instruction.trim() || !deps.selectedPath) return;
  // Empêche Ctrl+Entrée en auto-répétition / double-clic de lancer N appels Ollama en parallèle.
  if (aiQueue.aiLoading || aiQueue.proactiveLoading) {
    deps.setStatus("Une requête IA est déjà en cours — attendez la fin.");
    return;
  }

  const epoch = noteSession.aiEpoch;
  const pathAtStart = deps.selectedPath;
  const sel = deps.editorSelection;
  const targetText = sel?.text ?? noteBody(deps.content);
  if (!targetText.trim()) {
    deps.setStatus("Rien à traiter — sélectionnez du texte ou écrivez dans la note.");
    return;
  }

  const trimmedInstruction = instruction.trim();
  const scope = sel ? "sélection" : "note";
  const label =
    trimmedInstruction.length > 42
      ? `Custom : ${trimmedInstruction.slice(0, 39)}…`
      : `Custom : ${trimmedInstruction}`;

  const wantsLocalLinks =
    /\b(lien|liens|urls?|http)\b/i.test(trimmedInstruction) &&
    instructionIsDerivedOutput(trimmedInstruction);

  const requestId = crypto.randomUUID();
  beginAiRequest({ requestId });
  aiQueue.companionOpen = true;

  try {
    if (!deps.ollamaAvailable) {
      const started = await deps.ensureOllamaRunning(true);
      if (!started) {
        const localList = wantsLocalLinks ? formatExtractedLinksList(targetText) : null;
        if (localList) {
          pushSuggestion({
            action: "custom",
            label,
            scope,
            proposedText: localList,
            originalText: targetText,
            source: "manual",
            notePath: pathAtStart,
            reason: `${trimmedInstruction} — Ollama est arrêté, URL déjà écrites uniquement.`,
            selection: sel ? { start: sel.start, end: sel.end, text: sel.text } : undefined,
          });
          deps.setStatus(
            `Ollama est arrêté — liste des liens déjà présents (${localList.split("\n").length}), sans rédaction IA.`,
          );
          return;
        }
        deps.openSettings();
        deps.setStatus("Configurez ou démarrez Ollama dans les réglages.");
        return;
      }
    }

    deps.setStatus(`Prompt custom (${scope}) — en cours…`);

    const wantsRag = instructionWantsVaultContext(trimmedInstruction);
    const ragForPrompt = wantsRag
      ? await fetchRagContext(targetText.slice(0, 800), pathAtStart)
      : { context: "", sources: [], sourceRefs: [] };
    const packed = packContentForAi(targetText, deps.effectiveNumCtx);
    if (packed.truncated) {
      notify({
        kind: "warning",
        title: "Texte tronqué",
        message: truncationWarningMessage(packed),
        key: "ai-truncate",
      });
    }
    const result = await invokeOllamaStreamCommand(
      "ollama_custom_prompt_stream",
      {
        instruction: trimmedInstruction,
        content: packed.text,
        model: deps.activeModel,
        noteContext: deps.noteContext.trim() || null,
        ragContext: ragForPrompt.context || null,
        mode: instructionSkillMode(trimmedInstruction),
      },
      requestId,
    );

    if (!stillCurrentAiRequest(epoch, pathAtStart)) return;

    if (aiQueue.streamCancelled) {
      deps.setStatus("Requête IA annulée.");
      return;
    }

    const proposal = buildAiProposal("custom", targetText, result, trimmedInstruction);
    if (!proposal) {
      const msg = result.trim()
        ? "L'IA a changé de sujet — proposition rejetée. Le contenu source est conservé, réessayez."
        : "Réponse IA vide — modifiez le prompt ou réessayez.";
      reportCompanionFailure(deps, msg, {
        notePath: pathAtStart,
        promptHint: trimmedInstruction,
        retry: { kind: "customPrompt", instruction: trimmedInstruction },
      });
      return;
    }

    pushSuggestion({
      action: "custom",
      label,
      scope,
      proposedText: proposal,
      originalText: targetText,
      source: "manual",
      notePath: pathAtStart,
      reason: trimmedInstruction,
      ...ragExtras(ragForPrompt),
      selection: sel ? { start: sel.start, end: sel.end, text: sel.text } : undefined,
    });
    deps.setStatus("Suggestion custom prête — appliquez ou ignorez.");
  } catch (e) {
    if (!stillCurrentAiRequest(epoch, pathAtStart) || aiQueue.streamCancelled) {
      if (aiQueue.streamCancelled) deps.setStatus("Requête IA annulée.");
      return;
    }
    reportCompanionFailure(deps, `Erreur IA : ${e}`, {
      notePath: pathAtStart,
      promptHint: trimmedInstruction,
      retry: { kind: "customPrompt", instruction: trimmedInstruction },
    });
  } finally {
    clearOllamaStream();
    endAiRequest(requestId);
  }
}

export async function runSuggestionAdjustment(
  deps: AiOrchestratorDeps,
  suggestionId: string,
  userAdjustment: string,
): Promise<void> {
  const adjustment = userAdjustment.trim().slice(0, 800);
  if (!adjustment) return;

  const suggestion = aiQueue.aiSuggestions.find((s) => s.id === suggestionId);
  if (!suggestion) return;

  const rev = suggestion.revisionCount ?? 0;
  if (rev >= MAX_SUGGESTION_REVISIONS) {
    deps.setStatus("Limite d'ajustements atteinte pour cette proposition.");
    return;
  }

  if (aiQueue.aiLoading || aiQueue.proactiveLoading) {
    deps.setStatus("Une requête IA est déjà en cours — attendez la fin.");
    return;
  }

  if (!deps.selectedPath) return;
  if (suggestion.notePath && suggestion.notePath !== deps.selectedPath) {
    deps.setStatus("Cette proposition ne concerne pas la note active.");
    return;
  }

  const target = suggestion.proposedText.trim();
  if (!target) {
    deps.setStatus("Proposition vide — impossible d'ajuster.");
    return;
  }

  const epoch = noteSession.aiEpoch;
  const pathAtStart = deps.selectedPath;
  const requestId = newAiStreamRequestId();
  beginAiRequest({ requestId });
  aiQueue.companionOpen = true;

  try {
    if (!deps.ollamaAvailable) {
      const started = await deps.ensureOllamaRunning(true);
      if (!started) {
        deps.openSettings();
        deps.setStatus("Configurez ou démarrez Ollama dans les réglages.");
        return;
      }
    }

    deps.setStatus("Ajustement de la proposition…");
    const instruction = buildAdjustmentInstruction(adjustment);
    const packed = packContentForAi(target, deps.effectiveNumCtx);
    const result = await invokeOllamaStreamCommand(
      "ollama_custom_prompt_stream",
      {
        instruction,
        content: packed.text,
        model: deps.activeModel,
        noteContext: deps.noteContext.trim() || null,
        ragContext: null,
        mode: "transform",
      },
      requestId,
    );

    if (!stillCurrentAiRequest(epoch, pathAtStart)) return;
    if (aiStreamWasCancelled()) {
      deps.setStatus("Requête IA annulée.");
      return;
    }

    const proposal = buildAiProposal("custom", target, result, instruction);
    if (!proposal || !hasMeaningfulDiff(target, proposal)) {
      const msg = "Ajustement sans changement utile — précise ta consigne.";
      deps.setStatus(msg);
      notify({ kind: "warning", title: "Ajustement", message: msg, key: "adjust-suggestion" });
      return;
    }

    updateSuggestion(suggestionId, {
      proposedText: proposal,
      revisionCount: rev + 1,
    });
    deps.setStatus(`Proposition ajustée (${rev + 1}/${MAX_SUGGESTION_REVISIONS}).`);
  } catch (e) {
    if (!stillCurrentAiRequest(epoch, pathAtStart)) return;
    if (aiStreamWasCancelled()) {
      deps.setStatus("Requête IA annulée.");
      return;
    }
    reportCompanionFailure(deps, `Erreur IA : ${e}`, { notePath: pathAtStart, quiet: true });
  } finally {
    clearOllamaStream();
    endAiRequest(requestId);
  }
}

function vaultAskStillCurrent(epoch: number): boolean {
  return epoch === noteSession.aiEpoch;
}

export async function askScribeOnVault(
  deps: AiOrchestratorDeps,
  query: string,
  candidates: VaultAskCandidate[],
  readNote: (path: string) => Promise<string>,
): Promise<void> {
  const trimmedQuery = query.trim();
  if (!trimmedQuery) {
    deps.setStatus("Saisissez une question dans la recherche.");
    return;
  }
  if (!candidates.length) {
    const msg = "Aucune note à interroger — affinez la recherche.";
    notify({ kind: "warning", title: "Recherche vault", message: msg, key: "vault-ask-empty" });
    reportCompanionFailure(deps, msg, { quiet: true });
    return;
  }

  if (aiQueue.aiLoading || aiQueue.proactiveLoading) {
    deps.setStatus("Une requête IA est déjà en cours — attendez la fin.");
    return;
  }

  const epoch = noteSession.aiEpoch;
  const pathAtStart = deps.selectedPath;
  const vaultRetry: AiCompanionRetryContext = {
    kind: "vaultAsk",
    query: trimmedQuery,
    candidates,
  };

  const requestId = newAiStreamRequestId();
  beginAiRequest({ requestId });
  aiQueue.companionOpen = true;

  const noteCount = candidates.length;
  const label =
    trimmedQuery.length > 40
      ? `Vault : ${trimmedQuery.slice(0, 37)}…`
      : `Vault : ${trimmedQuery}`;

  try {
    if (!deps.ollamaAvailable) {
      const started = await deps.ensureOllamaRunning(true);
      if (!started) {
        deps.openSettings();
        deps.setStatus("Configurez ou démarrez Ollama dans les réglages.");
        reportCompanionFailure(deps, "Ollama hors ligne — démarrez-le dans Réglages.", {
          retry: vaultRetry,
        });
        return;
      }
    }

    deps.setStatus(`Scribe interroge le vault (${noteCount} note${noteCount > 1 ? "s" : ""})…`);

    const contents = new Map<string, string>();
    for (const hit of candidates) {
      if (!hit.path) continue;
      try {
        const raw = await readNote(hit.path);
        contents.set(hit.path, raw);
      } catch {
        contents.set(hit.path, hit.snippet ?? "");
      }
    }

    if (!vaultAskStillCurrent(epoch)) return;

    const pack = buildVaultAskPack(candidates, contents, deps.effectiveNumCtx);
    if (!pack.contextText.trim()) {
      reportCompanionFailure(deps, "Contexte vault vide — rien à envoyer à Scribe.", {
        retry: vaultRetry,
      });
      return;
    }
    if (pack.truncated) {
      notify({
        kind: "warning",
        title: "Texte tronqué",
        message:
          "Les extraits de notes ont été raccourcis pour tenir dans la fenêtre de contexte du modèle.",
        key: "vault-ask-truncate",
      });
    }

    const instruction = `${VAULT_ASK_INSTRUCTION_LEAD}${trimmedQuery}`;
    const result = await invokeOllamaStreamCommand(
      "ollama_custom_prompt_stream",
      {
        instruction,
        content: pack.contextText,
        model: deps.activeModel,
        noteContext: deps.noteContext.trim() || null,
        ragContext: null,
        mode: "derive",
      },
      requestId,
    );

    if (!vaultAskStillCurrent(epoch)) return;
    if (aiStreamWasCancelled()) {
      deps.setStatus("Requête IA annulée.");
      return;
    }

    let proposal = buildAiProposal("custom", pack.contextText, result, instruction, {
      backendSanitized: true,
    });
    if (!proposal?.trim()) {
      const cleaned = repairMarkdownProposal(sanitizeAiOutput(result, "custom", { backendSanitized: true }));
      proposal = cleaned.trim() ? cleaned : null;
    }
    if (!proposal?.trim()) {
      const msg = result.trim()
        ? "Réponse IA rejetée — reformulez la question ou réessayez."
        : "Réponse IA vide — modifiez la question ou réessayez.";
      reportCompanionFailure(deps, msg, {
        notePath: pathAtStart,
        promptHint: trimmedQuery,
        retry: vaultRetry,
      });
      return;
    }

    pushSuggestion({
      action: "custom",
      label,
      scope: `recherche (${noteCount} note${noteCount > 1 ? "s" : ""})`,
      proposedText: proposal,
      originalText: "",
      source: "manual",
      notePath: pathAtStart ?? undefined,
      vaultScope: true,
      applyMode: "append",
      reason: trimmedQuery,
      sources: pack.sources,
      sourceRefs: pack.sourceRefs,
    });
    deps.setStatus("Synthèse vault prête — appliquez ou ignorez.");
  } catch (e) {
    if (!vaultAskStillCurrent(epoch)) return;
    if (aiStreamWasCancelled()) {
      deps.setStatus("Requête IA annulée.");
      return;
    }
    reportCompanionFailure(deps, `Erreur IA : ${e}`, {
      notePath: pathAtStart,
      promptHint: trimmedQuery,
      retry: vaultRetry,
    });
  } finally {
    clearOllamaStream();
    endAiRequest(requestId);
  }
}

export function aiOrchestratorDepsFromPage(state: {
  content: string;
  selectedPath: string | null;
  noteContext: string;
  editorSelection: TextSelection | null;
  ollamaAvailable: boolean;
  activeModel: string;
  effectiveNumCtx?: number | null;
  entries: VaultEntry[];
  ensureOllamaRunning: (silent?: boolean) => Promise<boolean>;
  openSettings: () => void;
  setStatus: (msg: string) => void;
  onContentChange: (next: string) => void;
  setEditorCursor: (n: number | null) => void;
  setLastCaretOffset: (n: number) => void;
  silenceAiHelpers: (ms: number) => void;
}): AiOrchestratorDeps {
  return state;
}
