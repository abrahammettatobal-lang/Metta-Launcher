import { describe, expect, it } from "vitest";
import type { Dial } from "../api/codelab";
import { changedValue, dialEdit, dialLabel, entriesOf, entryName, hasEdits, NO_CAP, parseDial, uncapEdits } from "./catalogue";
import { emptyRecipe, exportRecipe, importRecipe, manualEdits, withManualEdits } from "./recipe";

const dial = (entry: string, role: string, index: number, value: number, extra: Partial<Dial> = {}): Dial => ({
  entry,
  id: null,
  role,
  about: null,
  switch: false,
  class: "net.minecraft.A",
  method: "<clinit>",
  signature: "void ()",
  index,
  value: { type: "double", value },
  ...extra,
});
const scale = [dial("SCALE", "base", 0, 1), dial("SCALE", "min", 1, 0.0625), dial("SCALE", "max", 2, 16)];
const health = [dial("GENERIC_MAX_HEALTH", "base", 3, 20), dial("GENERIC_MAX_HEALTH", "min", 4, 1), dial("GENERIC_MAX_HEALTH", "max", 5, 1024)];
const empty = emptyRecipe("1");

describe("listas completas", () => {
  it("pone nombre a cada cosa", () => {
    const names = { "block.minecraft.stone": "Piedra", "entity.minecraft.zombie": "Zombi", "entity.minecraft.elder_guardian": "Guardián anciano" };
    expect(entryName("blocks", "STONE", "stone", names)).toBe("Piedra");
    expect(entryName("blocks", "leavesProperties", null, names)).toBe("Varios a la vez: leavesProperties");
    expect(entryName("stats", "ElderGuardian", null, names)).toBe("Guardián anciano");
    expect(entryName("stats", "EnderMan", null, { "entity.minecraft.enderman": "Enderman" })).toBe("Enderman");
    expect(entryName("attributes", "GENERIC_MAX_HEALTH", null, names)).toBe("Vida");
    expect(entryName("attributes", "SCALE", null, names)).toBe("Tamaño");
    expect(entryName("rules", "RULE_MAX_ENTITY_CRAMMING", "maxEntityCramming", names)).toBe(entryName("rules", "MAX_ENTITY_CRAMMING", "max_entity_cramming", names));
    expect(entryName("items", "COSA_NUEVA", null, names)).toBe("Cosa nueva");
    expect(dialLabel(dial("Zombie", "stat", 0, 35, { about: "MAX_HEALTH" }))).toBe("Vida");
  });

  it("no deja valores con los que el juego no arranca", () => {
    const ok = (d: Dial, raw: string, recipe = empty) => "value" in parseDial(d, raw, scale, recipe);
    expect(ok(scale[2]!, "10 000 000 000")).toBe(true);
    expect(ok(scale[2]!, "0,5")).toBe(false);
    expect(ok(scale[0]!, "20")).toBe(false);
    expect(ok(scale[0]!, "20", withManualEdits(empty, uncapEdits(entriesOf("attributes", scale, {}))))).toBe(true);
    const stack = dial("STICK", "stack", 9, 64, { value: { type: "int", value: 64 } });
    expect("error" in parseDial(stack, "100", [stack], empty)).toBe(true);
    expect("error" in parseDial(stack, "1,5", [stack], empty)).toBe(true);
    expect(parseDial(stack, "99", [stack], empty)).toEqual({ value: { type: "int", value: 99 } });
  });

  it("quita los topes y los devuelve", () => {
    const edits = uncapEdits(entriesOf("attributes", [...scale, ...health], {}));
    // Los dos máximos y el mínimo del tamaño; el resto de mínimos se respetan.
    expect(edits.map((e) => e.label)).toEqual(["Tamaño: mínimo", "Tamaño: máximo", "Vida: máximo"]);
    const on = withManualEdits(empty, edits);
    expect(hasEdits(on, edits)).toBe(true);
    expect(changedValue(on, scale[2]!)).toEqual({ type: "double", value: NO_CAP });
    expect(changedValue(on, scale[0]!)).toBeNull();
    const { recipe } = importRecipe(exportRecipe(on, "x"));
    expect(manualEdits(recipe)[0]!.label).toBe("Tamaño: mínimo");
    const off = withManualEdits(on, [...scale, ...health].map((d) => dialEdit(d, d.value)));
    expect(off.edits).toEqual([]);
    expect(hasEdits(off, edits)).toBe(false);
  });
});
