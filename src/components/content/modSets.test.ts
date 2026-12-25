import { describe, expect, it } from "vitest";
import type { ModSet } from "../../services/api/modsets";
import { changesText } from "./ModSetsDialog";

const set = (p: Partial<ModSet>): ModSet => ({ name: "x", on: 3, active: false, turnOn: [], turnOff: [], missing: [], ...p });

describe("conjuntos de mods", () => {
  it("cuenta qué cambia al usarlo", () => {
    expect(changesText(set({ turnOn: ["Iris"], turnOff: ["A", "B", "C", "D", "E"] }))).toBe("Enciende Iris. Apaga A, B, C y 2 más.");
    expect(changesText(set({ active: true }))).toBe("Puesto ahora.");
    expect(changesText(set({ active: true, missing: ["sodium"] }))).toContain("Ya no tienes: sodium");
  });
});
