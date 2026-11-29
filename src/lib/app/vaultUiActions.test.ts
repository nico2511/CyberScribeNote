import { describe, expect, it, vi } from "vitest";
import { deleteVaultPath } from "./vaultUiActions";
import * as userDialog from "$lib/stores/userDialog";

describe("vaultUiActions", () => {
  it("deleteVaultPath aborts when user declines confirm", async () => {
    vi.spyOn(userDialog, "userConfirm").mockResolvedValue(false);
    const setStatus = vi.fn();
    await deleteVaultPath("notes/x.md", { setStatus, openNote: async () => {} });
    expect(setStatus).not.toHaveBeenCalled();
  });
});