import { describe, expect, it } from "vitest";
import type { PaletteEntry } from "../api/blueprints";
import { area, countCells, flatPixels, flatPlace, flatSize, handheld, origin } from "./plan";

const palette: PaletteEntry[] = [
  { id: "minecraft:air", props: "", color: null },
  { id: "minecraft:stone", props: "", color: [10, 20, 30] },
  { id: "minecraft:oak_stairs", props: "facing=east", color: [40, 50, 60] },
  { id: "minecraft:oak_stairs", props: "facing=west", color: [40, 50, 60] },
];

describe("planos", () => {
  it("mide cada vista", () => {
    expect(flatSize([3, 5, 7], "layer")).toEqual([3, 7]);
    expect(flatSize([3, 5, 7], "front")).toEqual([3, 5]);
    expect(flatSize([3, 5, 7], "side")).toEqual([7, 5]);
  });
  it("pinta la capa y deja entrever la de debajo", () => {
    const p = flatPixels(new Uint16Array([1, 0, 0]), palette, new Uint16Array([2, 2, 0]));
    expect([...p]).toEqual([10, 20, 30, 255, 40, 50, 60, 60, 0, 0, 0, 0]);
    expect([...flatPixels(new Uint16Array([0, 9]), palette)]).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  });
  it("junta el mismo bloque aunque mire a otro lado", () => {
    expect(countCells(new Uint16Array([0, 1, 2, 3, 3]), palette)).toEqual([
      ["minecraft:oak_stairs", 3],
      ["minecraft:stone", 1],
    ]);
  });
  it("dice dónde está una casilla", () => {
    expect(flatPlace([3, 5, 7], "layer", 0, 6, 4)).toBe("1 · 7, capa 5");
    expect(flatPlace([3, 5, 7], "front", 2, 0, 0)).toBe("columna 3, capa 5");
    expect(flatPlace([3, 5, 7], "side", 0, 4, 0)).toBe("fondo 7, capa 1");
  });
  it("reconoce de dónde sale cada archivo", () => {
    expect(origin("schematics/casa.litematic")).toBe("Litematica · LITEMATIC");
    expect(origin("config/worldedit/schematics/a.b.schem")).toBe("WorldEdit · SCHEM");
    expect(origin("saves/Mi mundo/generated/minecraft/structure/casa.nbt")).toBe("Bloque de estructura en «Mi mundo» · NBT");
  });
  it("dibuja lo de pared con su objeto", () => {
    expect(["wall_torch", "soul_wall_torch", "oak_wall_hanging_sign", "cobblestone_wall", "oak_planks"].map((n) => handheld(`minecraft:${n}`).slice(10))).toEqual(["torch", "soul_torch", "oak_hanging_sign", "cobblestone_wall", "oak_planks"]);
  });
  it("ordena las esquinas", () => {
    expect(area({ x: 5, z: -2 }, { x: -1, z: 3 })).toEqual({ x0: -1, x1: 5, z0: -2, z1: 3, width: 7, depth: 6 });
  });
});
