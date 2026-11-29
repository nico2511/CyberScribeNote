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
  import OutlinePanel from "./OutlinePanel.svelte";
  import type { AiAction } from "$lib/types";
  import type { AiActionRequest, TextSelection } from "$lib/voice/commands";
  import { TRANSLATE_LANGUAGES, type TranslateLang } from "$lib/ai/languages";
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
  import { WikiLink } from "$lib/tiptap/wikiLink";
  import { resolveMediaUrl } from "$lib/vault/media";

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
    insertImageMarkdown?: string | null;
    onImageMarkdownConsumed?: () => void;
    /** Texte de dictée à insérer au caret TipTap courant (évite les offsets markdown décalés). */
    dictationInsert?: { text: string; id: number } | null;
    onDictationConsumed?: () => void;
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
    autoTypoFixEnabled = true,
    highlightRange = null,
    editorCursor = null,
    onCursorRestored,
    onOpenWikilink,
    insertImageMarkdown = null,
    onImageMarkdownConsumed,
    dictationInsert = null,
    onDictationConsumed,
  }: Props = $props();

  let editorHost = $state<HTMLDivElement | null>(null);
  let editor: Editor | null = null;
  let applyingExternal = false;
  let lastEmitted = "";
  let aiMenuOpen = $state(false);
  let translateMenuOpen = $state(false);
  let aiMenuRef = $state<HTMLDivElement | null>(null);
  let selection = $state<TextSelection | null>(null);
  let selectionPinned = $state(false);
  let editorMenuOpen = $state(false);
  let editorMenuPos = $state({ x: 0, y: 0 });
  let editorMenuHasSelection = $state(false);
  let outlineItems = $state<OutlineItem[]>([]);
  let imageMenuOpen = $state(false);
  let proactiveTimer: ReturnType<typeof setTimeout> | null = null;
  let autoTypoTimer: ReturnType<typeof setTimeout> | null = null;

  const aiActions: { id: AiAction; label: string; desc: string }[] = [
    { id: "summarize", label: "Résumer", desc: "Ajoute un résumé en fin de note" },
    { id: "reformulate", label: "Reformuler", desc: "Suggestion (panneau Compagnon)" },
    { id: "correct", label: "Corriger", desc: "Orthographe & grammaire" },
  ];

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
      onSelectionChange?.(null);
      return;
    }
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

  function setImageWidth(width: string) {
    if (!editor) return;
    editor.chain().focus().updateAttributes("image", { width }).run();
    emitChange();
    imageMenuOpen = false;
  }

  function toggleAiMenu(e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    imageMenuOpen = false;
    if (!aiMenuOpen) {
      // Figer la sélection AVANT les clics du menu (sinon TipTap la perd)
      readSelectionFromEditor();
      selectionPinned = !!selection;
      aiMenuOpen = true;
    } else {
      selectionPinned = false;
      aiMenuOpen = false;
      translateMenuOpen = false;
    }
  }

  function runAi(e: MouseEvent, action: AiAction, translateTo?: TranslateLang) {
    e.stopPropagation();
    const targetSel = selection;
    aiMenuOpen = false;
    translateMenuOpen = false;
    selectionPinned = false;
    onAiAction({ action, selection: targetSel ?? undefined, translateTo });
    selection = null;
    onSelectionChange?.(null);
  }

  function handleWindowClick(e: MouseEvent) {
    const target = e.target as HTMLElement;
    if (aiMenuOpen && aiMenuRef && !aiMenuRef.contains(target)) {
      aiMenuOpen = false;
      translateMenuOpen = false;
    }
    if (imageMenuOpen && !target.closest?.("[data-image-menu]")) {
      imageMenuOpen = false;
    }
    if (target.closest?.(".wikilink")) {
      const title = target.closest(".wikilink")?.getAttribute("data-wikilink");
      if (title) {
        e.preventDefault();
        onOpenWikilink?.(title);
      }
    }
  }

  function openEditorContextMenu(e: MouseEvent) {
    e.preventDefault();
    readSelectionFromEditor();
    editorMenuHasSelection = !!selection;
    selectionPinned = !!selection;
    editorMenuPos = { x: e.clientX, y: e.clientY };
    editorMenuOpen = true;
  }

  function closeEditorContextMenu() {
    editorMenuOpen = false;
    selectionPinned = false;
  }

  function handleEditorMenuAction(request: AiActionRequest) {
    closeEditorContextMenu();
    onAiAction({
      ...request,
      selection: selection ?? request.selection,
    });
    selection = null;
  }

  function handleContextFormat(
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
        const url = window.prompt("URL du lien", prev ?? "https://");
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

  function editTags() {
    const current = noteMeta.tags.join(", ");
    const next = window.prompt("Tags (séparés par des virgules)", current);
    if (next == null) return;
    const tags = next
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    onChange(setFrontmatterTags(content, tags));
  }

  const toolbarButtons: { label: string; title: string; action: () => void }[] = [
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
      label: "U",
      title: "Souligné",
      action: () => editor?.chain().focus().toggleUnderline().run(),
    },
    {
      label: "S",
      title: "Barré",
      action: () => editor?.chain().focus().toggleStrike().run(),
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
      label: "H4",
      title: "Titre 4",
      action: () => editor?.chain().focus().toggleHeading({ level: 4 }).run(),
    },
    {
      label: "⟸",
      title: "Aligner à gauche",
      action: () => editor?.chain().focus().setTextAlign("left").run(),
    },
    {
      label: "≡",
      title: "Centrer",
      action: () => editor?.chain().focus().setTextAlign("center").run(),
    },
    {
      label: "⟹",
      title: "Aligner à droite",
      action: () => editor?.chain().focus().setTextAlign("right").run(),
    },
    {
      label: "⇔",
      title: "Justifier",
      action: () => editor?.chain().focus().setTextAlign("justify").run(),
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
      label: "🖍",
      title: "Surlignage",
      action: () => editor?.chain().focus().toggleHighlight().run(),
    },
    {
      label: "🔗",
      title: "Lien",
      action: () => {
        const url = prompt("URL du lien :");
        if (!url) return;
        editor?.chain().focus().extendMarkRange("link").setLink({ href: url }).run();
      },
    },
    {
      label: "[[ ]]",
      title: "Wikilink",
      action: () => {
        const name = prompt("Titre de la note :");
        if (!name?.trim()) return;
        editor?.commands.setWikiLink(name.trim());
        emitChange();
      },
    },
    {
      label: "⌫",
      title: "Effacer le formatage",
      action: () => editor?.chain().focus().unsetAllMarks().clearNodes().run(),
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
      onUpdate: () => emitChange(),
      onSelectionUpdate: () => readSelectionFromEditor(),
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
        editor.chain().focus().setTextSelection({ from, to }).run();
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
        onclick={editTags}
      >
        {#if noteMeta.tags.length}
          {noteMeta.tags.map((t) => `#${t}`).join(" ")}
        {:else}
          + tags
        {/if}
      </button>
    </div>

    <div class="flex items-center gap-2">
      <button
        type="button"
        class="rounded-2xl border border-border bg-surface px-3 py-1.5 text-xs transition hover:bg-surface-muted"
        onclick={onInsertImage}
        title="Insérer une image à la position du curseur"
      >
        Image
      </button>

      <div class="relative" data-image-menu>
        <button
          type="button"
          class="rounded-2xl border border-border bg-surface px-3 py-1.5 text-xs transition hover:bg-surface-muted"
          onclick={(e) => {
            e.stopPropagation();
            aiMenuOpen = false;
            imageMenuOpen = !imageMenuOpen;
          }}
          title="Redimensionner l'image sélectionnée"
        >
          Taille
        </button>
        {#if imageMenuOpen}
          <div
            class="absolute right-0 top-full z-50 mt-1 min-w-[8rem] overflow-hidden rounded-xl border border-border bg-surface py-1 shadow-lg"
            style:box-shadow="var(--shadow)"
          >
            {#each [["280", "S"], ["420", "M"], ["640", "L"], ["100%", "100%"]] as [w, label]}
              <button
                type="button"
                class="block w-full px-3 py-1.5 text-left text-xs hover:bg-surface-muted"
                onclick={() => setImageWidth(w)}
              >
                {label}
              </button>
            {/each}
          </div>
        {/if}
      </div>

      <!-- Pas d'overflow-hidden ici : sinon le menu IA est clipé et « ne fait rien ». -->
      <div
        class="relative z-40 flex min-w-0 items-stretch rounded-2xl border border-border"
        bind:this={aiMenuRef}
      >
        {#if onToggleCompanion}
          <button
            type="button"
            class="relative min-w-[7.5rem] overflow-hidden rounded-l-2xl bg-surface px-3 py-1.5 text-xs transition hover:bg-surface-muted {companionOpen
              ? 'bg-accent-lavender/30'
              : ''}"
            onclick={(e) => {
              e.stopPropagation();
              aiMenuOpen = false;
              onToggleCompanion();
            }}
            title="Afficher / masquer le panneau Compagnon IA"
          >
            {#if companionBusy}
              <span
                class="pointer-events-none absolute inset-y-0 left-0 bg-accent-lavender/45 companion-work-bar"
                aria-hidden="true"
              ></span>
            {/if}
            <span class="relative z-[1]">
              {companionBusy ? companionBusyLabel || "Scribe travaille…" : "Compagnon IA"}
            </span>
          </button>
        {/if}
        <button
          type="button"
          class="border-l border-border bg-surface px-2.5 py-1.5 text-xs font-medium transition hover:bg-accent-lavender/25 disabled:opacity-40 {aiMenuOpen
            ? 'bg-accent-lavender/30'
            : ''} {onToggleCompanion ? 'rounded-r-2xl' : 'rounded-2xl'}"
          disabled={aiLoading}
          title={ollamaAvailable ? "Actions IA (résumer, reformuler…)" : "Configurez Ollama dans les réglages"}
          onclick={toggleAiMenu}
          aria-label="Menu actions IA"
          aria-expanded={aiMenuOpen}
          aria-haspopup="menu"
        >
          {aiLoading ? "…" : "IA ▾"}
        </button>
        {#if aiMenuOpen}
          <div
            role="menu"
            class="absolute right-0 top-full z-[80] mt-1 min-w-[13rem] overflow-hidden rounded-xl border border-border bg-surface py-1 shadow-lg"
            style:box-shadow="var(--shadow)"
          >
            {#if !ollamaAvailable}
              <p class="border-b border-border px-3 py-2 text-xs text-text-muted">
                Ollama hors ligne — ouvrez les Réglages pour démarrer.
              </p>
            {/if}
            {#if selection}
              <p class="border-b border-border px-3 py-1.5 text-[10px] text-accent-lavender">
                Cible : sélection ({selection.text.length} car.)
              </p>
            {:else}
              <p class="border-b border-border px-3 py-1.5 text-[10px] text-text-muted">
                Cible : note entière
              </p>
            {/if}
            {#each aiActions as action (action.id)}
              <button
                type="button"
                role="menuitem"
                class="block w-full px-3 py-2 text-left transition hover:bg-surface-muted disabled:opacity-40"
                disabled={!ollamaAvailable || aiLoading}
                onclick={(e) => runAi(e, action.id)}
              >
                <span class="block text-xs font-medium">{action.label}</span>
                <span class="block text-[10px] text-text-muted">{action.desc}</span>
              </button>
            {/each}
            <button
              type="button"
              role="menuitem"
              class="block w-full px-3 py-2 text-left transition hover:bg-surface-muted disabled:opacity-40"
              disabled={!ollamaAvailable || aiLoading}
              onclick={(e) => {
                e.stopPropagation();
                translateMenuOpen = !translateMenuOpen;
              }}
            >
              <span class="block text-xs font-medium">Traduire ▾</span>
              <span class="block text-[10px] text-text-muted">EN · DE · ES · IT · PT · NL</span>
            </button>
            {#if translateMenuOpen}
              <div class="border-t border-border bg-surface-muted/50 py-1">
                {#each TRANSLATE_LANGUAGES as lang (lang.id)}
                  <button
                    type="button"
                    role="menuitem"
                    class="block w-full px-4 py-1.5 text-left text-xs transition hover:bg-accent-blue/20 disabled:opacity-40"
                    disabled={!ollamaAvailable || aiLoading}
                    onclick={(e) => runAi(e, "translate", lang.id)}
                  >
                    {lang.label}
                    <span class="text-text-muted"> · {lang.native}</span>
                  </button>
                {/each}
              </div>
            {/if}
          </div>
        {/if}
      </div>

      <button
        type="button"
        class="rounded-2xl border border-border bg-surface px-3 py-1.5 text-xs transition hover:bg-surface-muted"
        onclick={onExport}
      >
        Exporter
      </button>

      {#if onOpenHistory}
        <button
          type="button"
          class="rounded-2xl border border-border bg-surface px-3 py-1.5 text-xs transition hover:bg-surface-muted"
          title="Versions précédentes de cette note"
          onclick={onOpenHistory}
        >
          Historique
        </button>
      {/if}

      <button
        type="button"
        class="btn-accent px-3 py-1.5 text-xs disabled:opacity-40"
        disabled={!dirty || saving}
        onclick={onSave}
      >
        Sauver
      </button>
    </div>
  </header>

  <div
    class="flex flex-wrap items-center gap-1 border-b border-border bg-surface-muted/50 px-4 py-1.5"
    role="toolbar"
    aria-label="Formatage"
  >
    {#each toolbarButtons as btn (btn.title)}
      <button
        type="button"
        class="rounded-lg border border-border bg-surface px-2 py-0.5 font-mono text-[11px] transition hover:bg-accent-blue/20"
        title={btn.title}
        onclick={btn.action}
      >
        {btn.label}
      </button>
    {/each}
  </div>

  <OutlinePanel items={outlineItems} onNavigate={navigateOutline} />

  <div
    class="flex min-h-0 flex-1 overflow-y-auto"
    role="region"
    aria-label="Zone d'édition TipTap"
    ondragover={(e) => e.preventDefault()}
    ondrop={handleDrop}
  >
    <div bind:this={editorHost} class="tiptap-host flex-1 px-6 py-4"></div>
  </div>

  <EditorContextMenu
    open={editorMenuOpen}
    x={editorMenuPos.x}
    y={editorMenuPos.y}
    hasSelection={editorMenuHasSelection}
    {ollamaAvailable}
    {aiLoading}
    onAction={handleEditorMenuAction}
    onFormat={handleContextFormat}
    onClose={closeEditorContextMenu}
  />
</section>

<svelte:window onclick={handleWindowClick} />
