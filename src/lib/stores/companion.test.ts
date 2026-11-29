import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadAutoTypoFixEnabled } from "./companion";

describe("loadAutoTypoFixEnabled", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", {
      getItem: vi.fn(() => null),
      setItem: vi.fn(),
    });
  });

  it("renvoie false par défaut quand rien n'est stocké (opt-in)", () => {
    expect(loadAutoTypoFixEnabled()).toBe(false);
  });

  it("renvoie true quand l'utilisateur a activé l'option", () => {
    vi.mocked(localStorage.getItem).mockReturnValue("1");
    expect(loadAutoTypoFixEnabled()).toBe(true);
  });

  it("renvoie false quand l'utilisateur a désactivé l'option", () => {
    vi.mocked(localStorage.getItem).mockReturnValue("0");
    expect(loadAutoTypoFixEnabled()).toBe(false);
  });
});