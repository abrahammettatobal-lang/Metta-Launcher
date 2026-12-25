import { describe, expect, it } from "vitest";
import type { LootEntry, LootGroup, LootTable } from "../api/loot";
import { countText, editDrop, findTables, isDraw, isPlain, kindOf, lootIdeas, needsText, NO_EDIT, NO_LOOT, odds, percent, setTable, tableName } from "./loot";

const drop = (at: string, id: string, over: Partial<LootEntry> = {}): LootEntry => ({ at, kind: "item", id: `minecraft:${id}`, count: [1, 1], chance: null, weight: 1, ordered: false, needs: [], ...over });
const group = (at: string, drops: LootEntry[], over: Partial<LootGroup> = {}): LootGroup => ({ at, rolls: [1, 1], chance: null, needs: [], drops, ...over });
const names = { "entity.minecraft.enderman": "Enderman", "entity.minecraft.sheep": "Oveja", "item.minecraft.ender_pearl": "Perla de ender", "block.minecraft.stone": "Piedra", "block.minecraft.dirt": "Tierra", "entity.minecraft.zombie": "Zombi", "block.minecraft.cobblestone": "Roca" };
const all: LootTable[] = [
  { id: "entities/enderman", groups: [group("0", [drop("0/0", "ender_pearl", { count: [0, 1] })])] },
  { id: "entities/wither_skeleton", groups: [group("0", [drop("0/0", "wither_skeleton_skull")], { chance: 0.025, needs: ["player"] })] },
  { id: "blocks/stone", groups: [group("0", [drop("0/0/0", "stone", { ordered: true, needs: ["silk"] }), drop("0/0/1", "cobblestone", { ordered: true })])] },
  { id: "blocks/dirt", groups: [group("0", [drop("0/0", "dirt")])] },
];

describe("botín", () => {
  it("da nombre a cada tabla", () => {
    expect(["entities/enderman", "entities/sheep/light_blue", "blocks/stone", "chests/simple_dungeon", "shearing/sheep", "gameplay/hero_of_the_village/baby_gift", "chests/cosa_nueva"].map((t) => tableName(names, t))).toEqual([
      "Enderman", "Oveja azul claro", "Piedra", "Mazmorra", "Esquilar: oveja", "Regalo de un niño a un héroe", "Cosa nueva",
    ]);
  });
  it("busca por nombre y por lo que suelta", () => {
    expect(findTables(all, names, "entities", "perla").map((t) => t.id)).toEqual(["entities/enderman"]);
    expect(findTables(all, names, "blocks", "").map((t) => t.id)).toEqual(["blocks/stone"]);
    expect(findTables(all, names, "entities", "tierra").map((t) => t.id)).toEqual(["blocks/dirt"]);
    expect(isPlain(all[3]!)).toBe(true);
  });
  it("calcula lo que sale en un sorteo", () => {
    const g = group("0", [drop("0/0", "a", { weight: 1 }), drop("0/1", "b", { weight: 3 })], { rolls: [2, 2] });
    expect(isDraw(g)).toBe(true);
    expect(odds(g, g.drops[0]!, {})).toBeCloseTo(1 - 0.75 ** 2);
    expect(odds(g, g.drops[0]!, { "0/0": { weight: 3 }, "0": { chance: 0.5 } })).toBeCloseTo((1 - 0.5 ** 2) / 2);
    expect(odds(all[1]!.groups[0]!, all[1]!.groups[0]!.drops[0]!, {})).toBe(0.025);
    expect(isDraw(all[2]!.groups[0]!)).toBe(false);
  });
  it("olvida los cambios que dejan todo igual", () => {
    const d = all[0]!.groups[0]!.drops[0]!;
    const e = editDrop(NO_EDIT, d, { count: [2, 3] });
    expect(e.drops).toEqual({ "0/0": { count: [2, 3] } });
    expect(editDrop(e, d, { count: [0, 1] })).toEqual(NO_EDIT);
    expect(editDrop(NO_EDIT, d, { chance: 1 })).toEqual(NO_EDIT);
    expect(editDrop(editDrop(NO_EDIT, d, { removed: true }), d, { removed: false })).toEqual(NO_EDIT);
    expect(setTable(setTable(NO_LOOT, "entities/enderman", e), "entities/enderman", NO_EDIT)).toEqual(NO_LOOT);
  });
  it("las ideas cambian solo lo que existe y no se repiten", () => {
    const ideas = lootIdeas(all, NO_LOOT);
    expect(ideas.map((i) => i.title)).toEqual(["Todas las criaturas sueltan el doble", "Más cráneos de wither", "Los endermans siempre sueltan perla"]);
    expect(ideas[1]!.apply(NO_LOOT).tables["entities/wither_skeleton"]!.drops).toEqual({ "0": { chance: 0.25 } });
    const next = ideas.reduce((l, i) => i.apply(l), NO_LOOT);
    expect(next.mobs).toBe(2);
    expect(lootIdeas(all, next)).toEqual([]);
  });
  it("escribe cantidades y condiciones", () => {
    expect([countText([1, 1]), countText([-1, 1]), countText([2, 5])]).toEqual(["1", "de 0 a 1", "de 2 a 5"]);
    expect([percent(0.025), percent(0.005), percent(1), percent(0.333)]).toEqual(["2,5 %", "0,5 %", "100 %", "33 %"]);
    expect(needsText(["player", "fire"])).toBe("si la mata un jugador, si está ardiendo");
  });
});

describe("botín de los mods", () => {
  const all = { "entity.beasts.troll": "Trol", "block.create.zinc_ore": "Mena de cinc" };
  it("reconoce de quién es cada tabla", () => {
    expect([kindOf("beasts:entities/troll"), kindOf("create:blocks/zinc_ore"), kindOf("chests/igloo_chest")]).toEqual(["entities", "blocks", "chests"]);
    expect([tableName(all, "beasts:entities/troll"), tableName(all, "create:blocks/zinc_ore")]).toEqual(["Trol", "Mena de cinc"]);
  });
  it("esconde los bloques que se sueltan a sí mismos", () => {
    const own = (id: string): LootTable => ({ id: "create:blocks/gear", groups: [group("0", [drop("0/0", "x", { id })])] });
    expect([isPlain(own("create:gear")), isPlain(own("minecraft:gear"))]).toEqual([true, false]);
  });
});
