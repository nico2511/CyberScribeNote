export const scribePaletteSession = $state({
  open: false,
  query: "",
});

export function openScribePalette(initialQuery = ""): void {
  scribePaletteSession.open = true;
  scribePaletteSession.query = initialQuery;
}

export function closeScribePalette(): void {
  scribePaletteSession.open = false;
  scribePaletteSession.query = "";
}