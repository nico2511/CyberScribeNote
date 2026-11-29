import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { resetInvokeImpl, setInvokeImpl } from "$lib/tauri/api";
import * as notifications from "$lib/stores/notifications";
import {
  noteSession,
  noteContentChange,
  flushPendingNoteSave,
  persistNote,
  resetNoteSession,
  scheduleNoteAutoSave,
} from "./noteSession.svelte";

describe("noteSession", () => {
  beforeEach(() => {
    resetInvokeImpl();
    resetNoteSession();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("noteContentChange marks dirty when content differs from saved", () => {
    noteSession.savedContent = "hello";
    noteContentChange("hello world", () => {});
    expect(noteSession.dirty).toBe(true);
    expect(noteSession.content).toBe("hello world");
  });

  it("scheduleNoteAutoSave fires when dirty", async () => {
    noteSession.selectedPath = "a.md";
    noteSession.content = "x";
    noteSession.savedContent = "";
    noteSession.dirty = true;
    const onSave = vi.fn();
    scheduleNoteAutoSave(onSave, 100);
    vi.advanceTimersByTime(150);
    expect(onSave).toHaveBeenCalledOnce();
  });

  it("persistNote surfaces write failures and keeps dirty state", async () => {
    const notifySpy = vi.spyOn(notifications, "notify").mockReturnValue("toast-1");
    setInvokeImpl(
      (async (cmd) => {
        if (cmd === "write_note") throw new Error("disque plein");
        throw new Error(cmd);
      }) as typeof tauriInvoke,
    );
    noteSession.selectedPath = "a.md";
    noteSession.content = "contenu";
    noteSession.savedContent = "";
    noteSession.dirty = true;

    await expect(persistNote("a.md", noteSession.content)).rejects.toThrow("disque plein");
    expect(noteSession.saveFailed).toBe(true);
    expect(noteSession.dirty).toBe(true);
    expect(noteSession.savedContent).toBe("");
    expect(notifySpy).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "error",
        key: "note-save-error",
      }),
    );
    notifySpy.mockRestore();
  });

  it("flushPendingNoteSave cancels debounce and persists immediately", async () => {
    let wrote = "";
    setInvokeImpl(
      (async (cmd, args) => {
        if (cmd === "write_note") {
          wrote = (args as { content: string }).content;
          return undefined;
        }
        if (cmd === "get_note_fingerprint") {
          return { contentHash: "after-save", mtimeMs: 2 };
        }
        throw new Error(cmd);
      }) as typeof tauriInvoke,
    );
    noteSession.selectedPath = "note.md";
    noteSession.content = "à sauver";
    noteSession.savedContent = "ancien";
    noteSession.dirty = true;

    scheduleNoteAutoSave(() => {
      throw new Error("autosave ne doit pas courir après flush");
    }, 5000);

    await flushPendingNoteSave();
    expect(wrote).toContain("à sauver");
    expect(noteSession.dirty).toBe(false);
    expect(noteSession.saveFailed).toBe(false);
    vi.advanceTimersByTime(6000);
  });

  it("loadNote invokes read_note and sets content", async () => {
    setInvokeImpl(
      (async (cmd, args) => {
        if (cmd === "read_note") {
          expect(args).toEqual({ relativePath: "notes/x.md" });
          return "# Title\n\nBody";
        }
        if (cmd === "get_note_fingerprint") {
          return { contentHash: "abc", mtimeMs: 1 };
        }
        if (cmd === "write_note") return undefined;
        throw new Error(cmd);
      }) as typeof tauriInvoke,
    );
    const { loadNote } = await import("./noteSession.svelte");
    await loadNote("notes/x.md");
    expect(noteSession.selectedPath).toBe("notes/x.md");
    expect(noteSession.content).toContain("Body");
    expect(noteSession.dirty).toBe(false);
    expect(noteSession.diskContentHash).toBe("abc");
  });

  it("persistNote marks external conflict without throwing", async () => {
    vi.spyOn(notifications, "notify").mockReturnValue("toast-conflict");
    setInvokeImpl(
      (async (cmd) => {
        if (cmd === "write_note") {
          throw new Error("CONFLICT: fichier modifié");
        }
        throw new Error(cmd);
      }) as typeof tauriInvoke,
    );
    noteSession.diskContentHash = "stale";
    noteSession.selectedPath = "n.md";
    noteSession.content = "local";
    await persistNote("n.md", "local");
    expect(noteSession.externalConflict).toBe(true);
    expect(noteSession.saveFailed).toBe(true);
    expect(noteSession.dirty).toBe(true);
  });
});
