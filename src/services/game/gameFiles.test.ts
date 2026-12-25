import { describe, expect, it } from "vitest";
import { allItems, gameName, searchItems } from "./gameFiles";

const NAMES = {
  "block.minecraft.stone": "Piedra",
  "item.minecraft.diamond_sword": "Espada de diamante",
  "block.minecraft.diamond_block": "Bloque de diamante",
  "item.minecraft.diamond": "Diamante",
  "block.minecraft.water": "Agua",
  "block.minecraft.potted_cactus": "Cactus en maceta",
  "biome.minecraft.plains": "Llanura",
  "item.minecraft.jungle_boat": "Barca de jungla",
};

const IDS = ["stone", "diamond_sword", "diamond_block", "diamond", "jungle_boat", "bow_pulling_0"].map((i) => `minecraft:${i}`);

describe("nombres del juego", () => {
  it("un bloque en la mano usa el nombre del bloque", () => {
    expect(gameName(NAMES, "item", "minecraft:stone")).toBe("Piedra");
    expect(gameName(NAMES, "biome", "minecraft:plains")).toBe("Llanura");
    expect(gameName(NAMES, "item", "mimod:gran_hacha")).toBe("Gran hacha");
  });
  it("lista solo lo que existe en la versión y tiene nombre", () => {
    expect(allItems(NAMES, IDS).map((i) => i.id)).toEqual([
      "minecraft:jungle_boat",
      "minecraft:diamond_block",
      "minecraft:diamond",
      "minecraft:diamond_sword",
      "minecraft:stone",
    ]);
  });
  it("busca sin tildes, en español o por identificador", () => {
    const items = allItems(NAMES, IDS);
    expect(searchItems(items, "diamante")[0].name).toBe("Diamante");
    expect(searchItems(items, "espada día")[0].id).toBe("minecraft:diamond_sword");
    expect(searchItems(items, "sword")).toHaveLength(1);
    expect(searchItems(items, "  ")).toEqual([]);
  });
});
