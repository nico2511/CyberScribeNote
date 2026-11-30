import { describe, expect, it } from "vitest";
import {
  paletteClampIndex,
  paletteDefaultIndex,
  paletteMoveHighlight,
  paletteRowAtIndex,
  paletteSelectableRows,
} from "./scribePaletteNav";

describe("scribePaletteNav — navigation clavier", () => {
  const rowsOnline = paletteSelectableRows("clarifier", true);
  const rowsOffline = paletteSelectableRows("clarifier", false);

  it("propose Cerveau et prompt libre pour une consigne libre", () => {
    const kinds = rowsOnline.map((r) => r.kind);
    expect(kinds.slice(0, 2)).toEqual(["brain", "freePrompt"]);
    expect(rowsOnline.some((r) => r.kind === "skill" && r.skillId === "clarify")).toBe(true);
  });

  it("marque les actions IA bloquées quand Ollama est indisponible sans empêcher la navigation", () => {
    expect(rowsOffline.every((r) => r.iaBlocked)).toBe(true);
    expect(paletteDefaultIndex(rowsOffline)).toBe(0);
    const moved = paletteMoveHighlight(0, 1, rowsOffline);
    expect(moved).toBe(1);
  });

  it("déplace la surbrillance dans les lignes actives", () => {
    let idx = paletteDefaultIndex(rowsOnline);
    expect(idx).toBe(0);
    idx = paletteMoveHighlight(idx, 1, rowsOnline);
    expect(idx).toBe(1);
    idx = paletteMoveHighlight(0, -1, rowsOnline);
    expect(idx).toBe(rowsOnline.length - 1);
    idx = paletteClampIndex(99, rowsOnline);
    expect(idx).toBe(rowsOnline.length - 1);
  });

  it("résout la ligne active à Entrée", () => {
    const row = paletteRowAtIndex(0, rowsOnline);
    expect(row?.kind).toBe("brain");
    const last = paletteRowAtIndex(rowsOnline.length - 1, rowsOnline);
    expect(last?.kind).toBe("skill");
  });
});