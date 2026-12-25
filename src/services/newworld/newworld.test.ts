import { describe, expect, it } from "vitest";
import { applyIdea, CLASSIC, EMPTY_WORLD, hasRule, IDEAS, ideasFor, LANDS, moveLayer, START_RULES, surface, toggleRule, totalHeight, worldProblem, worldWarnings } from "./newworld";
import { RULES } from "../rules/catalog";

describe("mundos a medida", () => {
  it("las ideas son mundos posibles", () => {
    for (const i of IDEAS) {
      const w = applyIdea({ ...EMPTY_WORLD, seed: "7", mode: 2 }, i);
      expect(worldProblem(w), i.title).toBeNull();
      expect(w).toMatchObject({ name: i.title, seed: "7", mode: i.set.mode ?? 0 });
    }
  });

  it("solo ofrece lo que existe en la versión", () => {
    const all = { has: () => true } as unknown as Set<string>;
    const lands = LANDS.map((l) => l.id);
    const titles = (biomes: string[], items = all, from = lands) => ideasFor(from, biomes, items).map((i) => i.title);
    expect(titles([])).not.toContain("Primavera eterna");
    expect(titles(["minecraft:cherry_grove"])).toContain("Primavera eterna");
    expect(titles([], all, ["normal"])).not.toContain("Para construir");
    expect(titles([], new Set())).not.toContain("Para construir");
  });

  it("las reglas del principio existen de verdad", () => {
    for (const r of START_RULES) {
      const known = RULES.find((x) => x.legacy === r.legacy);
      expect(known?.modern, r.legacy).toBe(r.modern.replace("minecraft:", ""));
    }
    const day = toggleRule(EMPTY_WORLD, "doDaylightCycle");
    expect(day.rules).toEqual([{ legacy: "doDaylightCycle", modern: "minecraft:advance_time", value: false }]);
    expect(hasRule(toggleRule(day, "doDaylightCycle"), "doDaylightCycle")).toBe(false);
    expect(toggleRule(EMPTY_WORLD, "nada")).toBe(EMPTY_WORLD);
  });

  it("las capas se cuentan y se mueven", () => {
    expect([totalHeight(CLASSIC), surface(CLASSIC)]).toEqual([4, -60]);
    expect(moveLayer(CLASSIC, 0, 1).map((l) => l.block)).toEqual(["minecraft:dirt", "minecraft:bedrock", "minecraft:grass_block"]);
    expect(moveLayer(CLASSIC, 0, -1)).toBe(CLASSIC);
    const flat = { ...EMPTY_WORLD, land: "flat" as const };
    expect(worldProblem({ ...flat, layers: [{ block: "a:b", height: 385 }] })).toMatch(/384/);
    expect(worldProblem({ ...EMPTY_WORLD, layers: [{ block: "a:b", height: 385 }] })).toBeNull();
    expect(worldWarnings({ ...flat, layers: [] })[0]).toMatch(/suelo/);
    expect(worldWarnings({ ...flat, layers: moveLayer(CLASSIC, 0, 1) })[0]).toMatch(/piedra base/);
    expect(worldWarnings(EMPTY_WORLD)).toEqual([]);
  });
});
