export type UserDialogKind = "confirm" | "prompt";

export interface UserDialogRequest {
  id: string;
  kind: UserDialogKind;
  message: string;
  defaultValue?: string;
  confirmLabel?: string;
  cancelLabel?: string;
}

type Listener = (request: UserDialogRequest | null) => void;

type DialogEntry = {
  request: UserDialogRequest;
  resolve: (value: boolean | string | null) => void;
};

const listeners = new Set<Listener>();
const pending: DialogEntry[] = [];
let active: DialogEntry | null = null;

function emit() {
  const request = active?.request ?? null;
  for (const listener of listeners) listener(request);
}

function showNext() {
  if (active) return;
  active = pending.shift() ?? null;
  emit();
}

export function subscribeUserDialog(listener: Listener): () => void {
  listeners.add(listener);
  listener(active?.request ?? null);
  return () => listeners.delete(listener);
}

export function getUserDialogRequest(): UserDialogRequest | null {
  return active?.request ?? null;
}

export function userConfirm(
  message: string,
  options?: { confirmLabel?: string; cancelLabel?: string },
): Promise<boolean> {
  return new Promise((resolve) => {
    pending.push({
      request: {
        id: crypto.randomUUID(),
        kind: "confirm",
        message,
        confirmLabel: options?.confirmLabel,
        cancelLabel: options?.cancelLabel,
      },
      resolve: (v) => resolve(v === true),
    });
    showNext();
  });
}

export function userPrompt(
  message: string,
  defaultValue = "",
  options?: { confirmLabel?: string; cancelLabel?: string },
): Promise<string | null> {
  return new Promise((resolve) => {
    pending.push({
      request: {
        id: crypto.randomUUID(),
        kind: "prompt",
        message,
        defaultValue,
        confirmLabel: options?.confirmLabel,
        cancelLabel: options?.cancelLabel,
      },
      resolve: (v) => resolve(typeof v === "string" ? v : null),
    });
    showNext();
  });
}

function settle(value: boolean | string | null) {
  if (!active) return;
  active.resolve(value);
  active = null;
  showNext();
}

export function resolveUserDialogConfirm() {
  if (!active) return;
  settle(active.request.kind === "confirm" ? true : "");
}

export function resolveUserDialogCancel() {
  if (!active) return;
  settle(active.request.kind === "confirm" ? false : null);
}

export function resolveUserDialogPromptValue(value: string) {
  if (!active || active.request.kind !== "prompt") return;
  settle(value);
}

/** Test-only : vide la file et ferme le dialogue courant. */
export function resetUserDialogForTests() {
  pending.length = 0;
  active = null;
  emit();
}