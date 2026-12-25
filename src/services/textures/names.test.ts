import { describe, expect, it } from "vitest";
import { findTextures, textureName } from "./names";

const names = { "block.minecraft.furnace": "Horno", "block.minecraft.stone": "Piedra", "item.minecraft.apple": "Manzana", "entity.minecraft.cow": "Vaca", "block.minecraft.wheat": "Trigo" };
const all = ["block/furnace_front_on", "block/furnace_side", "block/stone", "item/apple", "entity/cow/temperate_cow", "misc/shadow", "gui/title/minecraft"];

describe("texturas", () => {
  it("les pone un nombre que se entiende", () => {
    expect(all.map((t) => textureName(names, t))).toEqual(["Horno (delante, en marcha)", "Horno (lado)", "Piedra", "Manzana", "Vaca: temperate cow", "Shadow", "Title minecraft"]);
    expect(textureName(names, "entity/equipment/humanoid/stone")).toBe("Piedra (equipment humanoid)");
    expect(textureName(names, "block/wheat_stage7")).toBe("Trigo (fase 8)");
  });
  it("busca en español o por el nombre del archivo", () => {
    expect(findTextures(all, names, null, "horno")).toEqual(["block/furnace_side", "block/furnace_front_on"]);
    expect(findTextures(all, names, "item", "horno")).toEqual([]);
    expect(findTextures(all, names, null, "front")).toEqual(["block/furnace_front_on"]);
    expect(findTextures(all, names, "", "")).toEqual(["misc/shadow"]);
    expect(findTextures(all, names, "block", "")).toHaveLength(3);
  });
});
