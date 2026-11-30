import { open, save } from "@tauri-apps/plugin-dialog";
import { invoke } from "$lib/tauri/api";
import { notify } from "$lib/stores/notifications";
import { userConfirm } from "$lib/stores/userDialog";
import { refreshVault } from "$lib/stores/vaultStore.svelte";
import { noteSession } from "$lib/stores/noteSession.svelte";
import { userPrompt } from "$lib/stores/userDialog";
import type { ImportDocumentsResult, MarkitdownStatus, VaultEntry } from "$lib/types";
import {
  formatImportFolderHint,
  listVaultFolderPaths,
  validateImportParentPath,
} from "$lib/app/importDestination";

export type NoteIoDeps = {
  setStatus: (msg: string) => void;
  openNote: (path: string) => Promise<void>;
  openSettings?: () => void;
  vaultEntries?: VaultEntry[];
  onImportedNoteActions?: (relativePath: string) => void;
};

export async function pickImportParentPath(entries: VaultEntry[]): Promise<string | null> {
  const folders = listVaultFolderPaths(entries);
  const hint = formatImportFolderHint(folders);
  const raw = await userPrompt(`${hint}\n\nDossier de destination :`, "");
  if (raw === null) return null;
  return validateImportParentPath(raw, folders);
}

export async function exportCurrentNote(deps: NoteIoDeps): Promise<void> {
  if (!noteSession.selectedPath) return;
  const dest = await save({
    defaultPath: noteSession.selectedPath.split("/").pop() ?? "note.md",
    filters: [{ name: "Markdown", extensions: ["md"] }],
  });
  if (!dest) return;
  await invoke("export_note", { relativePath: noteSession.selectedPath, destination: dest });
  deps.setStatus("Note exportée.");
}

const IMPORT_CONFIRM =
  "Les fichiers sélectionnés seront importés comme notes Markdown (.md) dans le vault.\n\n" +
  "Les fichiers .txt déjà présents dans le vault sont convertis en .md puis le .txt source est supprimé automatiquement (Sync TXT).\n\n" +
  "Les fichiers externes choisis ici restent intacts hors du vault — seule une copie .md est créée.\n\nContinuer ?";

export async function importTextFilesAsNotes(deps: NoteIoDeps): Promise<void> {
  const picked = await open({
    multiple: true,
    filters: [{ name: "Texte / Markdown", extensions: ["txt", "text", "md"] }],
    title: "Importer des notes (.txt → .md)",
  });
  if (!picked) return;
  const paths = Array.isArray(picked) ? picked : [picked];
  if (!(await userConfirm(IMPORT_CONFIRM))) return;
  const parentPath = deps.vaultEntries?.length ? await pickImportParentPath(deps.vaultEntries) : "";
  if (parentPath === null) return;
  try {
    const created = await invoke<string[]>("import_text_files", {
      paths,
      parentPath: parentPath ?? "",
    });
    await refreshVault();
    const msg =
      created.length === 1
        ? `Importé en Markdown : ${created[0]}`
        : `${created.length} notes importées en .md`;
    deps.setStatus(msg);
    notify({ kind: "success", title: "Import TXT → MD", message: msg, key: "import-txt" });
    if (created[0]) {
      await deps.openNote(created[0]);
      deps.onImportedNoteActions?.(created[0]);
    }
  } catch (e) {
    deps.setStatus(String(e));
    notify({ kind: "error", title: "Import", message: String(e), key: "import-txt" });
  }
}

const DOC_IMPORT_CONFIRM =
  "Les documents seront convertis en Markdown (.md) via Microsoft MarkItDown et ajoutés au vault.\n\n" +
  "Formats : PDF, Word, PowerPoint, Excel, HTML, EPUB, CSV…\n" +
  "Les fichiers sources hors du vault ne sont pas modifiés.\n\nContinuer ?";

const DOC_EXTENSIONS = [
  "pdf",
  "docx",
  "doc",
  "pptx",
  "ppt",
  "xlsx",
  "xls",
  "html",
  "htm",
  "epub",
  "csv",
  "json",
  "xml",
  "rtf",
  "odt",
  "msg",
  "eml",
];

/** Import PDF / Office / HTML → .md via MarkItDown (Python). */
export async function importDocumentsAsNotes(deps: NoteIoDeps): Promise<void> {
  let status: MarkitdownStatus | null = null;
  try {
    status = await invoke<MarkitdownStatus>("markitdown_status");
  } catch {
    /* ignore */
  }

  if (!status?.depsOk) {
    const msg = status?.error?.trim()
      || "MarkItDown n'est pas prêt. Installez-le dans Réglages → Import documents.";
    deps.setStatus(msg);
    notify({
      kind: "warning",
      title: "Import documents",
      message: msg,
      key: "import-doc",
    });
    deps.openSettings?.();
    return;
  }

  const picked = await open({
    multiple: true,
    filters: [
      {
        name: "Documents (MarkItDown)",
        extensions: DOC_EXTENSIONS,
      },
    ],
    title: "Importer des documents → Markdown",
  });
  if (!picked) return;
  const paths = Array.isArray(picked) ? picked : [picked];
  if (!(await userConfirm(DOC_IMPORT_CONFIRM))) return;
  const parentPath = deps.vaultEntries?.length ? await pickImportParentPath(deps.vaultEntries) : "";
  if (parentPath === null) return;

  deps.setStatus(`Conversion MarkItDown (${paths.length} fichier${paths.length > 1 ? "s" : ""})…`);
  try {
    const result = await invoke<ImportDocumentsResult>("import_documents", {
      paths,
      parentPath: parentPath ?? "",
    });
    const created = result.created;
    await refreshVault();
    let msg =
      created.length === 1
        ? `Document importé : ${created[0]}`
        : `${created.length} documents importés en .md`;
    if (result.warnings?.length) {
      msg += `\n\nAvertissements :\n${result.warnings.join("\n")}`;
    }
    deps.setStatus(msg);
    const notifyKind = result.warnings?.length ? "info" : "success";
    notify({
      kind: notifyKind,
      title: "Import MarkItDown",
      message: msg,
      key: "import-doc",
    });
    if (created[0]) {
      await deps.openNote(created[0]);
      deps.onImportedNoteActions?.(created[0]);
    }
  } catch (e) {
    deps.setStatus(String(e));
    notify({ kind: "error", title: "Import documents", message: String(e), key: "import-doc" });
  }
}

/** Notification post-import avec actions Scribe courantes. */
export function notifyImportedNoteQuickActions(
  relativePath: string,
  actions: { summarize: () => void; keypoints: () => void; extractTasks: () => void },
) {
  const label = relativePath.split("/").pop()?.replace(/\.md$/i, "") ?? relativePath;
  notify({
    kind: "success",
    title: "Import terminé",
    message: `Tu peux enchaîner sur « ${label} » en un clic.`,
    key: `import-followup-${relativePath}`,
    durationMs: 0,
    actions: [
      { label: "Résumer", onClick: actions.summarize },
      { label: "Points clés", onClick: actions.keypoints },
      { label: "Extraire les tâches", onClick: actions.extractTasks },
    ],
  });
}
