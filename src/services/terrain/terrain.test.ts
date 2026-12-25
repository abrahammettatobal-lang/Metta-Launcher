import { describe, expect, it } from "vitest";
import type { Land } from "../api/terrain";
import { biomesFor, buildWarnings, changesIn, commonMobs, distanceText, EMPTY_PLAN, EVERYWHERE, IDEAS, isEmpty, mobRows, sectionOf, setAmount, setColor, setMob, setTimes, shownColors, stepName, stepOf, STEPS, thingName, timesOf } from "./terrain";

const mobs = { "minecraft:zombie": 90, "minecraft:creeper": 100, "minecraft:cow": 8 };
const land: Land = {
  things: [{ id: "minecraft:diamond_ore", vein: 12 }, { id: "minecraft:dirt", vein: 33 }, { id: "trees", vein: 0 }, { id: "dungeons", vein: 0 }],
  structures: [{ id: "villages", distance: 34 }, { id: "strongholds", distance: null }, { id: "shipwrecks", distance: 24 }],
  biomes: [
    { id: "minecraft:plains", place: "land", colors: { water: "#111111", sky: "#222222" }, weather: "rain", mobs },
    { id: "minecraft:ocean", place: "water", colors: {}, weather: "rain", mobs: { "minecraft:zombie": 90, "minecraft:cod": 10 } },
    { id: "minecraft:lush_caves", place: "cave", colors: {}, weather: "rain", mobs: { "minecraft:zombie": 90 } },
    { id: "minecraft:nether_wastes", place: "nether", colors: { fog: "#330808" }, weather: "dry", mobs: { "minecraft:ghast": 50 } },
  ],
  mobs: { "minecraft:zombie": "monster", "minecraft:creeper": "monster", "minecraft:cow": "creature", "minecraft:cod": "water_ambient", "minecraft:ghast": "monster", "minecraft:blaze": "monster" },
  loot: [],
  plan: EMPTY_PLAN,
};
const PLAINS = "minecraft:plains";

describe("cantidades", () => {
  it("cada paso tiene su nombre", () => {
    expect(STEPS.map(stepName)).toEqual(["Nada", "Un cuarto", "La mitad", "Normal", "El doble", "El triple", "×5", "×10", "×16"]);
    expect([0.3, 4.2, 100].map((n) => STEPS[stepOf(n)])).toEqual([0.25, 5, 16]);
  });
  it("lo que vuelve a lo normal no se guarda", () => {
    const one = setAmount(EMPTY_PLAN, "trees", { amount: 5 });
    expect(one.amounts).toEqual({ trees: { amount: 5, size: 1 } });
    expect(isEmpty(setAmount(one, "trees", { amount: 1 }))).toBe(true);
    const sets = setTimes(EMPTY_PLAN, "villages", 0);
    expect([timesOf(sets, "villages"), timesOf(sets, "igloos"), sets.structures]).toEqual([0, 1, { "minecraft:villages": 0 }]);
    expect(isEmpty(setTimes(sets, "villages", 1))).toBe(true);
  });
  it("reparte y nombra cada cosa", () => {
    expect(["minecraft:diamond_ore", "minecraft:ancient_debris", "minecraft:dirt", "trees", "geodes"].map(sectionOf)).toEqual(["ores", "ores", "rock", "plants", "places"]);
    expect([thingName({ "block.minecraft.dirt": "Tierra" }, "minecraft:dirt"), thingName({}, "trees")]).toEqual(["Tierra", "Árboles"]);
  });
  it("explica las distancias", () => {
    expect(distanceText(34, 1)).toBe("Una cada 550 bloques, más o menos");
    expect(distanceText(34, 4)).toBe("Una cada 250 bloques, más o menos");
    expect(distanceText(80, 0.25)).toBe("Una cada 2600 bloques, más o menos");
    expect([distanceText(34, 0), distanceText(null, 2)]).toEqual(["No aparecen", "En anillos alrededor del centro del mundo"]);
  });
});

describe("biomas", () => {
  it("los colores de uno mandan sobre los de todos", () => {
    let p = setColor(EMPTY_PLAN, EVERYWHERE, "sky", "#ff0000");
    p = setColor(p, EVERYWHERE, "water", "#00ff00");
    p = setColor(p, PLAINS, "water", "#0000ff");
    expect(shownColors(land, p, PLAINS)).toMatchObject({ sky: "#ff0000", water: "#0000ff" });
    expect(shownColors(land, p, "minecraft:nether_wastes")).toMatchObject({ sky: "#78a7ff", fog: "#330808" });
    p = setColor(setColor(setColor(p, PLAINS, "water", null), EVERYWHERE, "sky", null), EVERYWHERE, "water", null);
    expect(isEmpty(p)).toBe(true);
  });
  it("las criaturas suben, bajan, se quitan y se añaden", () => {
    let p = setMob(land, EMPTY_PLAN, PLAINS, "minecraft:cow", 5);
    p = setMob(land, p, PLAINS, "minecraft:creeper", 0);
    p = setMob(land, p, PLAINS, "minecraft:blaze", 1);
    expect(p.biomes[PLAINS]!.mobs).toEqual({ "minecraft:cow": 40, "minecraft:creeper": 0, "minecraft:blaze": 60 });
    const row = (id: string) => mobRows(land, p, PLAINS).find((r) => r.id === id);
    expect([row("minecraft:cow"), row("minecraft:blaze"), row("minecraft:zombie")]).toEqual([
      { id: "minecraft:cow", normal: 8, times: 5 },
      { id: "minecraft:blaze", normal: null, times: 1 },
      { id: "minecraft:zombie", normal: 90, times: 1 },
    ]);
    p = setMob(land, setMob(land, setMob(land, p, PLAINS, "minecraft:cow", 1), PLAINS, "minecraft:creeper", 1), PLAINS, "minecraft:blaze", null);
    expect(isEmpty(p)).toBe(true);
    expect(setMob(land, EMPTY_PLAN, PLAINS, "minecraft:creeper", 16).biomes[PLAINS]!.mobs["minecraft:creeper"]).toBe(1000);
  });
  it("en «todos» salen las más comunes, sin las del Nether", () => {
    expect(commonMobs(land)).toEqual(["minecraft:zombie", "minecraft:creeper", "minecraft:cow", "minecraft:cod"]);
    expect(mobRows(land, EMPTY_PLAN, EVERYWHERE)[0]).toEqual({ id: "minecraft:zombie", normal: 90, times: 1 });
  });
});

describe("ideas y construcciones", () => {
  it("todas las ideas cambian algo y se pueden sumar", () => {
    for (const i of IDEAS) expect(isEmpty(i.apply(land, EMPTY_PLAN)), i.title).toBe(false);
    const all = IDEAS.reduce((p, i) => i.apply(land, p), EMPTY_PLAN);
    expect(changesIn(all).biomes).toBe(1);
    const zombies = IDEAS.find((i) => i.title === "Apocalipsis zombi")!.apply(land, EMPTY_PLAN).biomes[EVERYWHERE]!.mobs;
    expect(zombies).toEqual({ "minecraft:zombie": 200, "minecraft:creeper": 0 });
    const veins = IDEAS.find((i) => i.title === "Gigavetas")!.apply(land, EMPTY_PLAN).amounts;
    expect(veins).toEqual({ "minecraft:diamond_ore": { amount: 0.5, size: 5 } });
  });
  it("elige los biomas que encajan y avisa de lo raro", () => {
    expect((["land", "seaFloor", "sky"] as const).map((w) => biomesFor(land, w).length)).toEqual([1, 1, 3]);
    const b = { id: "a", name: "A", size: [100, 80, 40] as [number, number, number], chests: 1, place: "underground" as const, biomes: [], every: 8, sink: 0, fit: true, clear: true, loot: "minecraft:chests/igloo_chest", guards: [] };
    expect(buildWarnings(b)).toHaveLength(3);
    expect(buildWarnings({ ...b, size: [10, 10, 10], loot: null })).toEqual([]);
  });
});
