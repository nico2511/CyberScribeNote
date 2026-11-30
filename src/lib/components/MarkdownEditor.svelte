<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import { Editor } from "@tiptap/core";
  import StarterKit from "@tiptap/starter-kit";
  import Link from "@tiptap/extension-link";
  import Placeholder from "@tiptap/extension-placeholder";
  import Underline from "@tiptap/extension-underline";
  import TextAlign from "@tiptap/extension-text-align";
  import Highlight from "@tiptap/extension-highlight";
  import TaskList from "@tiptap/extension-task-list";
  import TaskItem from "@tiptap/extension-task-item";
  import { Table } from "@tiptap/extension-table";
  import TableRow from "@tiptap/extension-table-row";
  import TableHeader from "@tiptap/extension-table-header";
  import TableCell from "@tiptap/extension-table-cell";
  import EditorContextMenu from "./EditorContextMenu.svelte";
  import EditorBubbleMenu from "./EditorBubbleMenu.svelte";
  import type { SkillId } from "$lib/ai/skills";
  import OutlinePanel from "./OutlinePanel.svelte";
  import MarkdownFormatToolbar from "./MarkdownFormatToolbar.svelte";
  import MarkdownEditorNoteHeader from "./MarkdownEditorNoteHeader.svelte";
  import MarkdownEditorActionBar from "./MarkdownEditorActionBar.svelte";
  import type { AiAction } from "$lib/types";
  import type { AiActionRequest, TextSelection } from "$lib/voice/commands";
  import type { TranslateLang } from "$lib/ai/languages";
  import {
    extractOutline,
    htmlToMarkdown,
    markdownToHtml,
    mergeBodyMarkdown,
  } from "$lib/markdown/bridge";
  import type { OutlineItem } from "$lib/markdown/outline";
  import { editingTargetAtCursor, lineAtCursor } from "$lib/note/paragraph";
  import type { ParagraphSpan } from "$lib/note/paragraph";
  import { parseFrontmatterMeta, setFrontmatterTags, noteBody } from "$lib/note/frontmatter";
  import { ResizableImage } from "$lib/tiptap/resizableImage";
  import { SuggestionHighlight } from "$lib/tiptap/suggestionHighlight";
  import { WikiLink } from "$lib/tiptap/wikiLink";
  import { resolveMediaUrl } from "$lib/vault/media";
  import { userPrompt } from "$lib/stores/userDialog";
  import {
    detectWikilinkTrigger,
    filterNoteTitlesForWikilink,
    insertWikilinkCompletion,
    wikilinkAtCursor,
    wikilinkTargetExists,
  } from "$lib/vault/wikilinkEditor";
  import type { TextRangePatch } from "$lib/ai/typoPatches";
  import { sortPatchesDescending } from "$lib/ai/typoPatches";

  interface Props {
    content: string;
    title: string;
    notePath: string;
    vaultPath: string;
    dirty: boolean;
    saving: boolean;
    saveFailed?: boolean;
    externalConflict?: boolean;
    onReloadFromDisk?: () => void | Promise<void>;
    onForceSave?: () => void | Promise<void>;
    ollamaAvailable: boolean;
    aiLoading: boolean;
    activeModel?: string;
    effectiveNumCtx?: number | null;
    proactiveLoading?: boolean;
    streamPreviewLength?: number;
    activeStream?: boolean;
    onChange: (value: string) => void;
    onSave: () => void;
    onAiAction: (request: AiActionRequest) => void;
    onInsertImage: () => void;
    onImportImages: (paths: string[]) => void | Promise<void>;
    onPasteImageBytes: (base64: string, extension: string) => void | Promise<void>;
    onExport: () => void;
    onOpenHistory?: () => void;
    onToggleCompanion?: () => void;
    companionOpen?: boolean;
    /** Activité IA (manuel + proactif) pour la barre de travail. */
    companionBusy?: boolean;
    companionBusyLabel?: string;
    onSelectionChange?: (selection: TextSelection | null) => void;
    onCaretChange?: (offset: number) => void;
    onEditingIdle?: (span: ParagraphSpan) => void;
    onAutoTypoFix?: (span: ParagraphSpan) => void;
    autoTypoFixEnabled?: boolean;
    highlightRange?: { start: number; end: number } | null;
    editorCursor?: number | null;
    onCursorRestored?: () => void;
    onOpenWikilink?: (title: string) => void;
    onCreateWikilink?: (title: string) => void;
    vaultNoteTitles?: string[];
    insertImageMarkdown?: string | null;
    onImageMarkdownConsumed?: () => void;
    /** Texte de dictée à insérer au caret TipTap courant (évite les offsets markdown décalés). */
    dictationInsert?: { text: string; id: number } | null;
    onDictationConsumed?: () => void;
    focusMode?: boolean;
    onExitFocus?: () => void;
    scribePaletteOpen?: boolean;
    onOpenScribePalette?: () => void;
    onSkill?: (id: SkillId) => void;
  }

  let {
    content,
    title,
    notePath,
    vaultPath,
    dirty,
    saving,
    saveFailed = false,
    externalConflict = false,
    onReloadFromDisk,
    onForceSave,
    ollamaAvailable,
    aiLoading,
    activeModel = "",
    effectiveNumCtx = null,
    proactiveLoading = false,
    streamPreviewLength = 0,
    activeStream = false,
    onChange,
    onSave,
    onAiAction,
    onInsertImage,
    onImportImages,
    onPasteImageBytes,
    onExport,
    onOpenHistory,
    onToggleCompanion,
    companionOpen = false,
    companionBusy = false,
    companionBusyLabel = "",
    onSelectionChange,
    onCaretChange,
    onEditingIdle,
    onAutoTypoFix,
    autoTypoFixEnabled = false,
    highlightRange = null,
    editorCursor = null,
    onCursorRestored,
    onOpenWikilink,
    onCreateWikilink,
    vaultNoteTitles = [],
    insertImageMarkdown = null,
    onImageMarkdownConsumed,
    dictationInsert = null,
    onDictationConsumed,
    focusMode = false,
    onExitFocus,
    scribePaletteOpen = false,
    onOpenScribePalette,
    onSkill,
  }: Props = $props();

  let editorHost = $state<HTMLDivElement | null>(null);
  let editor: Editor | null = null;
  let applyingExternal = false;
  let lastEmitted = "";
  let selection = $state<TextSelection | null>(null);
  let selectionPinned = $state(false);
  let editorMenuOpen = $state(false);
  let editorMenuPos = $state({ x: 0, y: 0 });
  let editorMenuHasSelection = $state(false);
  let outlineItems = $state<OutlineItem[]>([]);
  let proactiveTimer: ReturnType<typeof setTimeout> | null = null;
  let autoTypoTimer: ReturnType<typeof setTimeout> | null = null;
  let imageSelected = $state(false);
  let bubbleVisible = $state(false);
  let bubbleX = $state(0);
  let bubbleY = $state(0);
  let wikiMenuOpen = $state(false);
  let wikiMenuItems = $state<string[]>([]);
  let wikiMenuIndex = $state(0);
  let wikiMenuX = $state(0);
  let wikiMenuY = $state(0);
  let wikiTrigger = $state<{ openBracketPos: number; filter: string } | null>(null);

  function fullMarkdownFromEditor(): string {
    if (!editor) return content;
    const body = htmlToMarkdown(editor.getHTML());
    return mergeBodyMarkdown(content, body);
  }

  function emitChange() {
    if (!editor || applyingExternal) return;
    const next = fullMarkdownFromEditor();
    if (next === lastEmitted) return;
    lastEmitted = next;
    outlineItems = extractOutline(next);
    onChange(next);
    onCaretChange?.(cursorMdOffset());
    scheduleAutoTypoCheck();
    scheduleProactiveCheck();
  }

  function mdOffsetToPos(md: string, offset: number): number {
    if (!editor) return 1;
    const bodyStart = md.startsWith("---")
      ? (() => {
          const end = md.indexOf("---", 3);
          if (end === -1) return 0;
          let s = end + 3;
          while (s < md.length && md[s] === "\n") s++;
          return s;
        })()
      : 0;
    const bodyOffset = Math.max(0, Math.min(offset - bodyStart, md.length - bodyStart));
    const doc = editor.state.doc;
    const maxPos = doc.content.size;

    // Approximation stable : chercher la position PM dont le texte (avec \n)
    // a la même longueur que le préfixe markdown — mieux que garder un ancien from.
    let best = 1;
    let bestDelta = Number.POSITIVE_INFINITY;
    const step = Math.max(1, Math.floor(maxPos / 400));
    for (let pos = 1; pos <= maxPos; pos += step) {
      const len = doc.textBetween(0, pos, "\n\n", "\n").length;
      const delta = Math.abs(len - bodyOffset);
      if (delta < bestDelta) {
        bestDelta = delta;
        best = pos;
        if (delta === 0) break;
      }
    }
    // Raffiner autour du meilleur candidat
    const lo = Math.max(1, best - step);
    const hi = Math.min(maxPos, best + step);
    for (let pos = lo; pos <= hi; pos++) {
      const len = doc.textBetween(0, pos, "\n\n", "\n").length;
      const delta = Math.abs(len - bodyOffset);
      if (delta < bestDelta) {
        bestDelta = delta;
        best = pos;
      }
    }
    return Math.max(1, best);
  }

  function readSelectionFromEditor() {
    if (!editor) {
      selection = null;
      imageSelected = false;
      onSelectionChange?.(null);
      return;
    }
    imageSelected = editor.isActive("image");
    onCaretChange?.(cursorMdOffset());
    const { from, to, empty } = editor.state.selection;
    if (empty) {
      if (!selectionPinned) {
        selection = null;
        onSelectionChange?.(null);
      }
      return;
    }
    const text = editor.state.doc.textBetween(from, to, "\n");
    if (!text.trim()) {
      selection = null;
      onSelectionChange?.(null);
      return;
    }
    // Map ProseMirror positions to markdown offsets
    const md = fullMarkdownFromEditor();
    const startOffset = prosePosToMdOffset(from);
    const endOffset = prosePosToMdOffset(to);
    selection = { start: startOffset, end: endOffset, text };
    selectionPinned = false;
    onSelectionChange?.(selection);
    updateBubbleFromSelection();
  }

  function updateBubbleFromSelection() {
    if (!editor || editorMenuOpen || scribePaletteOpen || focusMode) {
      bubbleVisible = false;
      return;
    }
    const { from, to, empty } = editor.state.selection;
    if (empty || imageSelected || !selection?.text.trim()) {
      bubbleVisible = false;
      return;
    }
    const start = editor.view.coordsAtPos(from);
    const end = editor.view.coordsAtPos(to);
    bubbleX = (start.left + end.right) / 2;
    bubbleY = start.top;
    bubbleVisible = true;
  }

  /** Convert a ProseMirror position to an approximate markdown body offset. */
  function prosePosToMdOffset(pos: number): number {
    if (!editor) return pos;
    const md = fullMarkdownFromEditor();
    const bodyStart = (() => {
      if (!md.startsWith("---")) return 0;
      const end = md.indexOf("---", 3);
      if (end === -1) return 0;
      let s = end + 3;
      while (s < md.length && md[s] === "\n") s++;
      return s;
    })();
    const body = md.slice(bodyStart);
    // Séparateur de blocs aligné sur le Markdown (paragraphes = \n\n)
    const textBefore = editor.state.doc.textBetween(0, pos, "\n\n", "\n");
    if (!textBefore) return bodyStart;

    // Préférer la dernière occurrence du préfixe (évite de retomber sur un doublon plus haut)
    const idx = body.lastIndexOf(textBefore);
    if (idx >= 0) return bodyStart + idx + textBefore.length;

    // Fallback longueur (souvent off-by-n sur les newlines, mais stable)
    return bodyStart + Math.min(body.length, textBefore.length);
  }

  /** Insère la dictée à la position TipTap réelle (pas via offsets markdown approximatifs). */
  function insertDictationFragment(raw: string) {
    if (!editor) return;
    let trimmed = raw.trim();
    if (!trimmed) return;

    const { from } = editor.state.selection;
    const docSize = editor.state.doc.content.size;
    const before =
      from > 1 ? editor.state.doc.textBetween(Math.max(0, from - 1), from, "", "") : "";
    const after =
      from < docSize ? editor.state.doc.textBetween(from, Math.min(docSize, from + 1), "", "") : "";

    // Évite « .. » si Whisper finit par un point et qu'il y en a déjà un après le caret
    if (after && /^[.,;:!?…]/.test(after) && /[.,;:!?…]$/.test(trimmed)) {
      trimmed = trimmed.replace(/[.,;:!?…]+$/u, "");
    }

    let text = trimmed;
    if (!text) {
      if (after && /^[.,;:!?…]/.test(after)) {
        editor.chain().focus().setTextSelection(from + 1).run();
        onCaretChange?.(cursorMdOffset());
      }
      return;
    }

    if (before && !/\s$/.test(before) && !/^[,.;:!?…]/.test(text)) {
      text = ` ${text}`;
    }
    if (after && !/^\s/.test(after) && !/\s$/.test(text) && !/^[.,;:!?…]/.test(after)) {
      text = `${text} `;
    }

    applyingExternal = true;
    // insertText place le caret APRES le texte (insertContent peut le laisser avant le « . »)
    editor
      .chain()
      .focus()
      .command(({ tr, state, dispatch }) => {
        const pos = state.selection.from;
        if (dispatch) {
          tr.insertText(text, pos);
          dispatch(tr);
        }
        return true;
      })
      .run();

    // Si on est encore juste avant un point (n-1), avancer d'un cran
    const pos = editor.state.selection.from;
    const size = editor.state.doc.content.size;
    const nextCh =
      pos < size ? editor.state.doc.textBetween(pos, Math.min(size, pos + 1), "", "") : "";
    const prevCh =
      pos > 1 ? editor.state.doc.textBetween(Math.max(0, pos - 1), pos, "", "") : "";
    if (nextCh && /^[.,;:!?…]/.test(nextCh) && prevCh && /[\p{L}\d]/u.test(prevCh)) {
      editor.commands.setTextSelection(pos + nextCh.length);
    }

    applyingExternal = false;
    emitChange();
    onCaretChange?.(cursorMdOffset());
  }

  function cursorMdOffset(): number {
    if (!editor) return fullMarkdownFromEditor().length;
    const { from } = editor.state.selection;
    return prosePosToMdOffset(from);
  }

  /** Applique des corrections orthographiques sans réécriture globale du document. */
  export function applyTargetedTextPatches(patches: TextRangePatch[]): number {
    if (!editor || patches.length === 0) return 0;

    const md = fullMarkdownFromEditor();
    const ordered = sortPatchesDescending(patches);
    const steps: Array<{ from: number; to: number; insert: string }> = [];

    for (const patch of ordered) {
      if (patch.start < 0 || patch.end > md.length || patch.start > patch.end) continue;
      const expected = md.slice(patch.start, patch.end);
      const from = mdOffsetToPos(md, patch.start);
      const to = mdOffsetToPos(md, patch.end);
      if (to < from) continue;

      const actual = editor.state.doc.textBetween(from, to, "\n", "\n");
      if (actual !== expected && actual !== expected.replace(/\r/g, "")) continue;

      steps.push({ from, to, insert: patch.insert });
    }

    if (!steps.length) return 0;
    steps.sort((a, b) => b.from - a.from || b.to - a.to);

    applyingExternal = true;
    const applied = editor
      .chain()
      .command(({ tr, dispatch }) => {
        for (const step of steps) {
          if (step.insert.length > 0 || step.to > step.from) {
            tr.insertText(step.insert, step.from, step.to);
          }
        }
        if (dispatch) dispatch(tr);
        return true;
      })
      .run();
    applyingExternal = false;

    if (!applied) return 0;
    emitChange();
    return steps.length;
  }

  function scheduleAutoTypoCheck() {
    if (!onAutoTypoFix || !autoTypoFixEnabled) return;
    if (autoTypoTimer) clearTimeout(autoTypoTimer);
    autoTypoTimer = setTimeout(() => {
      const md = fullMarkdownFromEditor();
      const cursor = cursorMdOffset();
      const span = lineAtCursor(md, cursor);
      if (!span) return;

      const at = Math.min(Math.max(0, cursor - span.start), span.text.length);
      const before = span.text.slice(0, at);
      // Espace final / frappe en cours → ne pas réécrire (évite le curseur qui recule)
      if (/\s$/.test(before) || (before.length > 0 && /\S$/.test(before) && !/[.!?…]$/.test(before))) {
        return;
      }

      onAutoTypoFix(span);
    }, 1600);
  }

  function scheduleProactiveCheck() {
    if (!onEditingIdle) return;
    if (proactiveTimer) clearTimeout(proactiveTimer);
    proactiveTimer = setTimeout(() => {
      const md = fullMarkdownFromEditor();
      const cursor = cursorMdOffset();
      const span = editingTargetAtCursor(md, cursor);
      if (span) onEditingIdle(span);
    }, 4000);
  }

  function setEditorFromMarkdown(md: string, preferredMdOffset?: number | null) {
    if (!editor) return;
    applyingExternal = true;
    const caretMd =
      preferredMdOffset != null ? preferredMdOffset : cursorMdOffset();
    const html = markdownToHtml(md, notePath, vaultPath);
    editor.commands.setContent(html || "<p></p>", { emitUpdate: false });
    lastEmitted = md;
    outlineItems = extractOutline(md);
    const pos = mdOffsetToPos(md, caretMd);
    const size = editor.state.doc.content.size;
    const restore = Math.min(Math.max(1, pos), Math.max(1, size));
    try {
      editor.commands.setTextSelection(restore);
      editor.commands.scrollIntoView();
    } catch {
      /* ignore */
    }
    applyingExternal = false;
  }

  function insertImageAtCursor(relativePath: string, alt = "image") {
    if (!editor) return;
    const src = vaultPath ? resolveMediaUrl(relativePath, notePath, vaultPath) : relativePath;
    editor
      .chain()
      .focus()
      .insertContent({
        type: "image",
        attrs: {
          src,
          alt,
          "data-md-src": relativePath,
        },
      })
      .run();
    emitChange();
  }

  function onImageResize(width: string) {
    if (!editor) return;
    editor.chain().focus().updateAttributes("image", { width }).run();
    emitChange();
  }

  function prepareAiMenu() {
    readSelectionFromEditor();
    selectionPinned = !!selection;
  }

  function openScribePaletteFromEditor() {
    readSelectionFromEditor();
    selectionPinned = !!selection;
    bubbleVisible = false;
    onOpenScribePalette?.();
  }

  function bubbleReformulate() {
    const target = selection;
    selectionPinned = false;
    bubbleVisible = false;
    onAiAction({ action: "reformulate", selection: target ?? undefined });
    selection = null;
    onSelectionChange?.(null);
  }

  function bubbleCorrect() {
    const target = selection;
    selectionPinned = false;
    bubbleVisible = false;
    onAiAction({ action: "correct", selection: target ?? undefined });
    selection = null;
    onSelectionChange?.(null);
  }

  function bubbleShorten() {
    selectionPinned = !!selection;
    bubbleVisible = false;
    onSkill?.("shorten");
  }

  $effect(() => {
    if (scribePaletteOpen) {
      prepareAiMenu();
      bubbleVisible = false;
    } else if (!editorMenuOpen) {
      updateBubbleFromSelection();
    }
  });

  function clearAiMenuPin() {
    selectionPinned = false;
  }

  function handleAiRun(action: AiAction, translateTo?: TranslateLang) {
    const targetSel = selection;
    clearAiMenuPin();
    onAiAction({ action, selection: targetSel ?? undefined, translateTo });
    selection = null;
    onSelectionChange?.(null);
  }

  function refreshWikilinkSuggestMenu() {
    if (!editor) return;
    const cursor = cursorMdOffset();
    const md = fullMarkdownFromEditor();
    const trig = detectWikilinkTrigger(md, cursor);
    if (!trig || !vaultNoteTitles.length) {
      wikiMenuOpen = false;
      wikiTrigger = null;
      return;
    }
    wikiTrigger = trig;
    wikiMenuItems = filterNoteTitlesForWikilink(vaultNoteTitles, trig.filter);
    wikiMenuOpen = wikiMenuItems.length > 0;
    wikiMenuIndex = 0;
    const coords = editor.view.coordsAtPos(editor.state.selection.from);
    wikiMenuX = coords.left;
    wikiMenuY = coords.bottom + 6;
  }

  function applyWikilinkPick(title: string) {
    if (!editor || !wikiTrigger) return;
    const md = fullMarkdownFromEditor();
    const cursor = cursorMdOffset();
    const { next, cursor: newCursor } = insertWikilinkCompletion(
      md,
      wikiTrigger.openBracketPos,
      cursor,
      title,
    );
    setEditorFromMarkdown(next, newCursor);
    wikiMenuOpen = false;
    wikiTrigger = null;
    emitChange();
  }

  function handleWikiMenuKeydown(e: KeyboardEvent) {
    if (!wikiMenuOpen) return false;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      wikiMenuIndex = (wikiMenuIndex + 1) % wikiMenuItems.length;
      return true;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      wikiMenuIndex = (wikiMenuIndex - 1 + wikiMenuItems.length) % wikiMenuItems.length;
      return true;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      wikiMenuOpen = false;
      return true;
    }
    if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault();
      const pick = wikiMenuItems[wikiMenuIndex];
      if (pick) applyWikilinkPick(pick);
      return true;
    }
    return false;
  }

  function handleWindowClick(e: MouseEvent) {
    const target = e.target as HTMLElement;
    if (target.closest?.(".wikilink")) {
      const title = target.closest(".wikilink")?.getAttribute("data-wikilink");
      if (title) {
        e.preventDefault();
        const useCreate = e.ctrlKey || e.metaKey;
        if (useCreate && !wikilinkTargetExists(title, vaultNoteTitles)) {
          onCreateWikilink?.(title);
        } else {
          onOpenWikilink?.(title);
        }
        return;
      }
    }
    const md = fullMarkdownFromEditor();
    const hit = wikilinkAtCursor(md, cursorMdOffset());
    if (hit && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      if (!wikilinkTargetExists(hit.title, vaultNoteTitles)) {
        onCreateWikilink?.(hit.title);
      } else {
        onOpenWikilink?.(hit.title);
      }
    }
  }

  function openEditorContextMenu(e: MouseEvent) {
    e.preventDefault();
    readSelectionFromEditor();
    const hasTextRange = !!editor && !editor.state.selection.empty;
    editorMenuHasSelection = !!selection || hasTextRange;
    selectionPinned = !!selection;
    editorMenuPos = { x: e.clientX, y: e.clientY };
    editorMenuOpen = true;
    bubbleVisible = false;
  }

  function closeEditorContextMenu() {
    editorMenuOpen = false;
    selectionPinned = false;
    updateBubbleFromSelection();
  }

  function runClipboardCommand(command: "cut" | "copy" | "paste") {
    if (!editor) return;
    editor.view.dom.focus();
    const ok = document.execCommand(command);
    if (ok && command !== "copy") emitChange();
  }

  function cutFromContextMenu() {
    if (!editor || editor.state.selection.empty) return;
    runClipboardCommand("cut");
  }

  function copyFromContextMenu() {
    if (!editor || editor.state.selection.empty) return;
    runClipboardCommand("copy");
  }

  function pasteFromContextMenu() {
    runClipboardCommand("paste");
  }

  function handleEditorMenuAction(request: AiActionRequest) {
    closeEditorContextMenu();
    onAiAction({
      ...request,
      selection: selection ?? request.selection,
    });
    selection = null;
  }

  async function handleContextFormat(
    action:
      | "bold"
      | "italic"
      | "underline"
      | "strike"
      | "h1"
      | "h2"
      | "h3"
      | "bullet"
      | "ordered"
      | "task"
      | "code"
      | "codeBlock"
      | "quote"
      | "link",
  ) {
    if (!editor) return;
    const chain = editor.chain().focus();
    switch (action) {
      case "bold":
        chain.toggleBold().run();
        break;
      case "italic":
        chain.toggleItalic().run();
        break;
      case "underline":
        chain.toggleUnderline().run();
        break;
      case "strike":
        chain.toggleStrike().run();
        break;
      case "h1":
        chain.toggleHeading({ level: 1 }).run();
        break;
      case "h2":
        chain.toggleHeading({ level: 2 }).run();
        break;
      case "h3":
        chain.toggleHeading({ level: 3 }).run();
        break;
      case "bullet":
        chain.toggleBulletList().run();
        break;
      case "ordered":
        chain.toggleOrderedList().run();
        break;
      case "task":
        chain.toggleTaskList().run();
        break;
      case "code":
        chain.toggleCode().run();
        break;
      case "codeBlock":
        chain.toggleCodeBlock().run();
        break;
      case "quote":
        chain.toggleBlockquote().run();
        break;
      case "link": {
        const prev = editor.getAttributes("link").href as string | undefined;
        const url = await userPrompt("URL du lien", prev ?? "https://");
        if (url === null) break;
        if (!url.trim()) chain.extendMarkRange("link").unsetLink().run();
        else chain.extendMarkRange("link").setLink({ href: url.trim() }).run();
        break;
      }
    }
    closeEditorContextMenu();
  }

  function pathsFromDataTransfer(dataTransfer: DataTransfer | null): string[] {
    const paths: string[] = [];
    for (const file of dataTransfer?.files ?? []) {
      const path = (file as File & { path?: string }).path;
      if (path) paths.push(path);
    }
    return paths;
  }

  async function handleDrop(e: DragEvent) {
    e.preventDefault();
    const paths = pathsFromDataTransfer(e.dataTransfer);
    if (paths.length) await onImportImages(paths);
  }

  async function handlePaste(e: ClipboardEvent) {
    const items = e.clipboardData?.items;
    if (!items) return;

    for (const item of items) {
      if (item.kind !== "file" || !item.type.startsWith("image/")) continue;
      e.preventDefault();
      const file = item.getAsFile();
      if (!file) continue;

      const path = (file as File & { path?: string }).path;
      if (path) {
        await onImportImages([path]);
        return;
      }

      const extension = file.type.split("/")[1]?.replace("jpeg", "jpg") || "png";
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = reader.result;
          if (typeof result !== "string") {
            reject(new Error("Lecture image impossible"));
            return;
          }
          const payload = result.includes(",") ? result.split(",")[1] : result;
          resolve(payload);
        };
        reader.onerror = () => reject(reader.error ?? new Error("Lecture image impossible"));
        reader.readAsDataURL(file);
      });

      await onPasteImageBytes(base64, extension);
      return;
    }
  }

  function navigateOutline(offset: number) {
    if (!editor) return;
    const pos = mdOffsetToPos(content, offset);
    editor.chain().focus().setTextSelection(pos).scrollIntoView().run();
    try {
      const dom = editor.view.domAtPos(pos);
      const el =
        (dom.node as HTMLElement).nodeType === Node.TEXT_NODE
          ? (dom.node as Text).parentElement
          : (dom.node as HTMLElement);
      el?.scrollIntoView({ block: "center", behavior: "smooth" });
    } catch {
      /* ignore */
    }
  }

  const noteMeta = $derived(parseFrontmatterMeta(content));

  async function editTags() {
    const current = noteMeta.tags.join(", ");
    const next = await userPrompt("Tags (séparés par des virgules)", current);
    if (next == null) return;
    const tags = next
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    onChange(setFrontmatterTags(content, tags));
  }

  const toolbarPrimary: { label: string; title: string; action: () => void }[] = [
    {
      label: "↶",
      title: "Annuler",
      action: () => editor?.chain().focus().undo().run(),
    },
    {
      label: "↷",
      title: "Rétablir",
      action: () => editor?.chain().focus().redo().run(),
    },
    {
      label: "B",
      title: "Gras",
      action: () => editor?.chain().focus().toggleBold().run(),
    },
    {
      label: "I",
      title: "Italique",
      action: () => editor?.chain().focus().toggleItalic().run(),
    },
    {
      label: "H1",
      title: "Titre 1",
      action: () => editor?.chain().focus().toggleHeading({ level: 1 }).run(),
    },
    {
      label: "H2",
      title: "Titre 2",
      action: () => editor?.chain().focus().toggleHeading({ level: 2 }).run(),
    },
    {
      label: "H3",
      title: "Titre 3",
      action: () => editor?.chain().focus().toggleHeading({ level: 3 }).run(),
    },
    {
      label: "•",
      title: "Liste à puces",
      action: () => editor?.chain().focus().toggleBulletList().run(),
    },
    {
      label: "1.",
      title: "Liste numérotée",
      action: () => editor?.chain().focus().toggleOrderedList().run(),
    },
    {
      label: "☑",
      title: "Liste de tâches",
      action: () => editor?.chain().focus().toggleTaskList().run(),
    },
    {
      label: "🔗",
      title: "Lien",
      action: () => {
        void (async () => {
          const url = await userPrompt("URL du lien :");
          if (!url) return;
          editor?.chain().focus().extendMarkRange("link").setLink({ href: url }).run();
        })();
      },
    },
    {
      label: "[[ ]]",
      title: "Wikilink",
      action: () => {
        void (async () => {
          const name = await userPrompt("Titre de la note :");
          if (!name?.trim()) return;
          editor?.commands.setWikiLink(name.trim());
          emitChange();
        })();
      },
    },
  ];

  const toolbarMore: { label: string; title: string; action: () => void }[] = [
    {
      label: "S",
      title: "Barré",
      action: () => editor?.chain().focus().toggleStrike().run(),
    },
    {
      label: "<>",
      title: "Code",
      action: () => editor?.chain().focus().toggleCode().run(),
    },
    {
      label: "{ }",
      title: "Bloc code",
      action: () => editor?.chain().focus().toggleCodeBlock().run(),
    },
    {
      label: "❝",
      title: "Citation",
      action: () => editor?.chain().focus().toggleBlockquote().run(),
    },
    {
      label: "—",
      title: "Ligne horizontale",
      action: () => editor?.chain().focus().setHorizontalRule().run(),
    },
    {
      label: "⊞",
      title: "Tableau",
      action: () =>
        editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
    },
  ];

  onMount(() => {
    if (!editorHost) return;

    editor = new Editor({
      element: editorHost,
      extensions: [
        StarterKit.configure({
          heading: { levels: [1, 2, 3, 4] },
        }),
        Underline,
        Highlight.configure({ multicolor: false }),
        TextAlign.configure({
          types: ["heading", "paragraph"],
          alignments: ["left", "center", "right", "justify"],
        }),
        TaskList,
        TaskItem.configure({ nested: true }),
        Link.configure({ openOnClick: false, autolink: true }),
        Placeholder.configure({
          placeholder: "Écrivez… Clic droit pour l'IA · [[Note]] pour un wikilink · glisser une image.",
        }),
        ResizableImage.configure({
          inline: false,
          allowBase64: false,
        }),
        WikiLink.configure({
          onOpen: (t) => onOpenWikilink?.(t),
        }),
        SuggestionHighlight,
        Table.configure({ resizable: true }),
        TableRow,
        TableHeader,
        TableCell,
      ],
      content: markdownToHtml(content, notePath, vaultPath) || "<p></p>",
      editorProps: {
        attributes: {
          class: "tiptap-editor prose-note focus:outline-none",
        },
        handleDOMEvents: {
          keydown: (_view, event) => (handleWikiMenuKeydown(event as KeyboardEvent) ? true : false),
          contextmenu: (_view, event) => {
            openEditorContextMenu(event as MouseEvent);
            return true;
          },
          paste: (_view, event) => {
            const ce = event as ClipboardEvent;
            const items = ce.clipboardData?.items;
            if (items) {
              for (const item of items) {
                if (item.kind === "file" && item.type.startsWith("image/")) {
                  void handlePaste(ce);
                  return true; // Prevent ProseMirror default paste for images
                }
              }
            }
            return false;
          },
        },
      },
      onUpdate: () => {
        emitChange();
        refreshWikilinkSuggestMenu();
      },
      onSelectionUpdate: () => {
        readSelectionFromEditor();
        refreshWikilinkSuggestMenu();
      },
    });

    lastEmitted = content;
    outlineItems = extractOutline(content);
  });

  onDestroy(() => {
    if (proactiveTimer) clearTimeout(proactiveTimer);
    if (autoTypoTimer) clearTimeout(autoTypoTimer);
    editor?.destroy();
    editor = null;
  });

  // Sync external content + restore caret (même tick : évite le saut au titre)
  $effect(() => {
    const md = content;
    const cursor = editorCursor;
    const range = highlightRange;
    if (!editor) return;

    if (md !== lastEmitted) {
      // Autosave qui ne touche que le YAML : ne pas remonter le doc (casse le caret / point)
      if (cursor == null && noteBody(md) === noteBody(lastEmitted)) {
        lastEmitted = md;
        return;
      }
      setEditorFromMarkdown(md, cursor);
      if (cursor != null) {
        onCursorRestored?.();
        return;
      }
    } else if (cursor != null) {
      const pos = mdOffsetToPos(md, cursor);
      try {
        editor.chain().focus().setTextSelection(pos).scrollIntoView().run();
      } catch {
        /* ignore */
      }
      onCursorRestored?.();
      return;
    }

    if (range) {
      const from = mdOffsetToPos(md, range.start);
      const to = mdOffsetToPos(md, range.end);
      try {
        editor.commands.setSuggestionHighlight(from < to ? { from, to } : null);
      } catch {
        /* ignore */
      }
    } else {
      try {
        editor.commands.setSuggestionHighlight(null);
      } catch {
        /* ignore */
      }
    }
  });

  $effect(() => {
    const snippet = insertImageMarkdown;
    if (!snippet || !editor) return;
    const m = /!\[([^\]]*)\]\(([^)]+)\)/.exec(snippet);
    if (m) {
      insertImageAtCursor(m[2], m[1].replace(/\|w:.*$/, "") || "image");
    }
    onImageMarkdownConsumed?.();
  });

  $effect(() => {
    const payload = dictationInsert;
    if (!payload?.text || !editor) return;
    // dépend de payload.id pour ré-insérer un même texte
    void payload.id;
    insertDictationFragment(payload.text);
    onDictationConsumed?.();
  });
</script>

<section class="flex h-full min-w-0 flex-1 flex-col overflow-hidden rounded-3xl border border-border bg-surface shadow-sm">
  <header class="flex items-center justify-between border-b border-border px-4 py-3">
    <MarkdownEditorNoteHeader
      {title}
      {saving}
      {externalConflict}
      {saveFailed}
      {dirty}
      {noteMeta}
      {onReloadFromDisk}
      {onForceSave}
      onEditTags={editTags}
    />

    <MarkdownEditorActionBar
      {ollamaAvailable}
      {aiLoading}
      {activeModel}
      {effectiveNumCtx}
      {proactiveLoading}
      {streamPreviewLength}
      {activeStream}
      {selection}
      {companionOpen}
      {companionBusy}
      {companionBusyLabel}
      {onToggleCompanion}
      {dirty}
      {saving}
      {onInsertImage}
      {onExport}
      {onOpenHistory}
      {onSave}
      {onImageResize}
      {imageSelected}
      onPrepareAiMenu={prepareAiMenu}
      onAiMenuClosed={clearAiMenuPin}
      onAiRun={handleAiRun}
      onOpenScribePalette={openScribePaletteFromEditor}
    />
  </header>

  <MarkdownFormatToolbar buttons={toolbarPrimary} moreButtons={toolbarMore} hidden={focusMode} />

  {#if !focusMode}
    <OutlinePanel items={outlineItems} onNavigate={navigateOutline} />
  {/if}

  <div
    class="relative flex min-h-0 flex-1 overflow-y-auto"
    role="region"
    aria-label="Zone d'édition TipTap"
    ondragover={(e) => e.preventDefault()}
    ondrop={handleDrop}
  >
    <div class="composer-reading-column flex w-full justify-center px-4 py-4 sm:px-8">
      <div bind:this={editorHost} class="tiptap-host w-full"></div>
      {#if wikiMenuOpen}
        <div
          class="fixed z-[60] max-h-48 min-w-[10rem] max-w-xs overflow-y-auto rounded-xl border border-border bg-surface py-1 shadow-lg"
          style:left="{wikiMenuX}px"
          style:top="{wikiMenuY}px"
          role="listbox"
          aria-label="Compléter le wikilien"
        >
          {#each wikiMenuItems as item, idx (item)}
            <button
              type="button"
              role="option"
              aria-selected={idx === wikiMenuIndex}
              class="block w-full px-3 py-1.5 text-left text-[11px] {idx === wikiMenuIndex
                ? 'bg-accent-blue/20 text-text'
                : 'text-text hover:bg-surface-muted'}"
              onmousedown={(e) => {
                e.preventDefault();
                applyWikilinkPick(item);
              }}
            >
              [[{item}]]
            </button>
          {/each}
        </div>
      {/if}
      <EditorBubbleMenu
        visible={bubbleVisible && !editorMenuOpen && !scribePaletteOpen}
        x={bubbleX}
        y={bubbleY}
        {ollamaAvailable}
        {aiLoading}
        onReformulate={bubbleReformulate}
        onCorrect={bubbleCorrect}
        onShorten={bubbleShorten}
        onOpenPalette={openScribePaletteFromEditor}
        onBold={() => void handleContextFormat("bold")}
        onItalic={() => void handleContextFormat("italic")}
        onLink={() => void handleContextFormat("link")}
      />
    </div>
    {#if focusMode}
      <button
        type="button"
        class="absolute bottom-4 right-4 rounded-full border border-border bg-surface/95 px-3 py-1.5 text-[11px] shadow-md backdrop-blur transition hover:bg-surface-muted"
        onclick={() => onExitFocus?.()}
      >
        Quitter focus
      </button>
    {/if}
  </div>

  <EditorContextMenu
    open={editorMenuOpen}
    x={editorMenuPos.x}
    y={editorMenuPos.y}
    hasSelection={editorMenuHasSelection}
    canPaste={typeof document !== "undefined" && !!document.queryCommandSupported?.("paste")}
    {ollamaAvailable}
    {aiLoading}
    onCut={cutFromContextMenu}
    onCopy={copyFromContextMenu}
    onPaste={pasteFromContextMenu}
    onAction={handleEditorMenuAction}
    onFormat={handleContextFormat}
    onOpenScribePalette={openScribePaletteFromEditor}
    onClose={closeEditorContextMenu}
  />
</section>

<svelte:window onclick={handleWindowClick} />
