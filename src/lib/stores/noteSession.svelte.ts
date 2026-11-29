import { invoke } from "$lib/tauri/api";
import { ensureVisibleContextBlock, touchUpdatedDate } from "$lib/note/frontmatter";
import { repairCorruptedWikilinkMarkdown } from "$lib/markdown/bridge";
import { notify } from "$lib/stores/notifications";
import type { NoteDiskFingerprint } from "$lib/types";

export const noteSession = $state({
  selectedPath: null as string | null,
  content: "",
  savedContent: "",
  dirty: false,
  saving: false,
  saveFailed: false,
  externalConflict: false,
  diskContentHash: null as string | null,
  aiEpoch: 0,
  noteOpenedAt: 0,
});

let saveTimer: ReturnType<typeof setTimeout> | null = null;

function saveErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message.trim()) return err.message;
  return "Impossible d'enregistrer la note sur le disque.";
}

function isConflictError(err: unknown): boolean {
  const msg = saveErrorMessage(err);
  return msg.includes("CONFLICT:");
}

async function refreshDiskFingerprint(path: string): Promise<void> {
  const fp = await invoke<NoteDiskFingerprint>("get_note_fingerprint", { relativePath: path });
  noteSession.diskContentHash = fp.contentHash;
}

export async function persistNote(
  path: string,
  body: string,
  options?: { force?: boolean },
): Promise<void> {
  noteSession.saving = true;
  try {
    const clean = repairCorruptedWikilinkMarkdown(body);
    const stamped = touchUpdatedDate(clean);
    const force = options?.force === true;
    await invoke("write_note", {
      relativePath: path,
      content: stamped,
      expectedContentHash: force ? null : noteSession.diskContentHash,
      force,
    });
    noteSession.savedContent = stamped;
    noteSession.dirty = false;
    noteSession.saveFailed = false;
    noteSession.externalConflict = false;
    await refreshDiskFingerprint(path);
    if (noteSession.selectedPath === path && stamped !== noteSession.content) {
      noteSession.content = stamped;
    }
  } catch (err) {
    if (isConflictError(err)) {
      noteSession.externalConflict = true;
      noteSession.saveFailed = true;
      noteSession.dirty = true;
      notify({
        kind: "warning",
        title: "Modification externe détectée",
        message:
          "Un autre programme a changé ce fichier sur le disque. Rechargez depuis le disque ou forcez l'enregistrement.",
        key: "note-external-conflict",
      });
      return;
    }
    noteSession.saveFailed = true;
    noteSession.dirty = true;
    notify({
      kind: "error",
      title: "Échec de la sauvegarde",
      message: saveErrorMessage(err),
      key: "note-save-error",
    });
    throw err;
  } finally {
    noteSession.saving = false;
  }
}

export async function reloadNoteFromDisk(path: string): Promise<void> {
  const raw = await invoke<string>("read_note", { relativePath: path });
  noteSession.content = ensureVisibleContextBlock(repairCorruptedWikilinkMarkdown(raw));
  noteSession.savedContent = noteSession.content;
  noteSession.dirty = false;
  noteSession.externalConflict = false;
  noteSession.saveFailed = false;
  await refreshDiskFingerprint(path);
}

export async function forceSaveCurrentNote(): Promise<void> {
  const path = noteSession.selectedPath;
  if (!path) return;
  await persistNote(path, noteSession.content, { force: true });
}

export async function loadNote(
  path: string,
  hooks?: {
    onBeforeSwitch?: () => void | Promise<void>;
    onLoaded?: () => void | Promise<void>;
  },
): Promise<void> {
  if (noteSession.selectedPath && noteSession.selectedPath !== path && noteSession.dirty) {
    await persistNote(noteSession.selectedPath, noteSession.content);
  }
  await hooks?.onBeforeSwitch?.();

  noteSession.aiEpoch += 1;
  noteSession.noteOpenedAt = Date.now();

  noteSession.selectedPath = path;
  const raw = await invoke<string>("read_note", { relativePath: path });
  noteSession.content = ensureVisibleContextBlock(repairCorruptedWikilinkMarkdown(raw));
  noteSession.savedContent = noteSession.content;
  noteSession.dirty = false;
  noteSession.externalConflict = false;
  noteSession.saveFailed = false;
  await refreshDiskFingerprint(path);

  if (noteSession.content !== raw) {
    await persistNote(path, noteSession.content);
  }

  await hooks?.onLoaded?.();
}

export function cancelScheduledNoteSave(): void {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
}

export function scheduleNoteAutoSave(onSave: () => void, delayMs = 1200): void {
  if (!noteSession.selectedPath) return;
  cancelScheduledNoteSave();
  saveTimer = setTimeout(() => {
    if (noteSession.dirty && noteSession.selectedPath) onSave();
  }, delayMs);
}

/** Annule l'autosave en attente et écrit immédiatement si la note est modifiée. */
export async function flushPendingNoteSave(): Promise<void> {
  cancelScheduledNoteSave();
  const path = noteSession.selectedPath;
  if (!path || !noteSession.dirty) return;
  await persistNote(path, noteSession.content);
}

export function noteContentChange(value: string, onDirty: () => void): void {
  const clean = repairCorruptedWikilinkMarkdown(value);
  noteSession.content = clean;
  noteSession.dirty = clean !== noteSession.savedContent;
  onDirty();
}

/** Répare le contenu courant et persiste si des spans HTML littéraux étaient présents. */
export async function repairCurrentNoteWikilinks(): Promise<boolean> {
  const path = noteSession.selectedPath;
  if (!path) return false;
  const fixed = repairCorruptedWikilinkMarkdown(noteSession.content);
  if (fixed === noteSession.content) return false;
  noteSession.content = fixed;
  noteSession.dirty = fixed !== noteSession.savedContent;
  await persistNote(path, fixed);
  return true;
}

export function resetNoteSession(): void {
  noteSession.selectedPath = null;
  noteSession.content = "";
  noteSession.savedContent = "";
  noteSession.dirty = false;
  noteSession.saving = false;
  noteSession.saveFailed = false;
  noteSession.externalConflict = false;
  noteSession.diskContentHash = null;
}