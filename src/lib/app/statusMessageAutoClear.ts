/** Messages d'état laissés visibles jusqu'à remplacement explicite (Ollama, réglages). */
const PERSISTENT_STATUS_PREFIXES = [
  "Ollama hors ligne",
  "Configurez ou démarrez Ollama",
] as const;

export function statusMessageIsPersistent(message: string): boolean {
  const m = message.trim();
  if (!m) return true;
  return PERSISTENT_STATUS_PREFIXES.some((prefix) => m.startsWith(prefix));
}

/** Crée un setter avec effacement auto après 6 s (réinitialisé à chaque message). */
export function createAutoClearStatusSetter(
  getCurrent: () => string,
  setValue: (message: string) => void,
  delayMs = 6000,
): (message: string) => void {
  let timer: ReturnType<typeof setTimeout> | null = null;

  return (message: string) => {
    setValue(message);
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (!message.trim() || statusMessageIsPersistent(message)) return;
    timer = setTimeout(() => {
      if (getCurrent() === message) setValue("");
      timer = null;
    }, delayMs);
  };
}