/** Déplace la surbrillance clavier dans une liste de résultats (modulo bornes). */
export function moveSearchHighlight(current: number, delta: number, itemCount: number): number {
  if (itemCount <= 0) return -1;
  if (current < 0) return delta > 0 ? 0 : itemCount - 1;
  const next = current + delta;
  if (next < 0) return itemCount - 1;
  if (next >= itemCount) return 0;
  return next;
}

export function clampSearchHighlight(index: number, itemCount: number): number {
  if (itemCount <= 0) return -1;
  if (index < 0) return 0;
  if (index >= itemCount) return itemCount - 1;
  return index;
}

/** Index par défaut à l'ouverture : premier élément si la liste n'est pas vide. */
export function defaultSearchHighlight(itemCount: number): number {
  return itemCount > 0 ? 0 : -1;
}