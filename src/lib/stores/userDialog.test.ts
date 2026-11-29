import { afterEach, describe, expect, it } from "vitest";
import {
  resetUserDialogForTests,
  resolveUserDialogCancel,
  resolveUserDialogConfirm,
  resolveUserDialogPromptValue,
  userConfirm,
  userPrompt,
} from "./userDialog";

afterEach(() => {
  resetUserDialogForTests();
});

describe("userDialog", () => {
  it("userConfirm resolves true on confirm", async () => {
    const promise = userConfirm("Continuer ?");
    resolveUserDialogConfirm();
    await expect(promise).resolves.toBe(true);
  });

  it("userConfirm resolves false on cancel", async () => {
    const promise = userConfirm("Continuer ?");
    resolveUserDialogCancel();
    await expect(promise).resolves.toBe(false);
  });

  it("userPrompt returns entered value on confirm", async () => {
    const promise = userPrompt("Nom :", "défaut");
    resolveUserDialogPromptValue("Ma note");
    await expect(promise).resolves.toBe("Ma note");
  });

  it("userPrompt returns null on cancel", async () => {
    const promise = userPrompt("Nom :");
    resolveUserDialogCancel();
    await expect(promise).resolves.toBeNull();
  });

  it("queues dialogs and resolves in order", async () => {
    const first = userConfirm("Un");
    const second = userPrompt("Deux", "");
    resolveUserDialogConfirm();
    await expect(first).resolves.toBe(true);
    resolveUserDialogPromptValue("ok");
    await expect(second).resolves.toBe("ok");
  });
});