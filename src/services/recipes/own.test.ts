import { describe, expect, it } from "vitest";
import type { Recipe } from "../api/gameData";
import { recipeBook } from "../tools/recipes";
import { changeKind, clash, emptyRecipe, IDEAS, recipeProblem, usefulIdeas } from "./own";

const m = (s: string) => `minecraft:${s}`;
const game = (over: Partial<Recipe>): Recipe => ({ kind: "shaped", result: m("x"), count: 1, width: 3, cells: [], time: null, ...over });
const book = recipeBook({
  tags: { "#minecraft:planks": [m("oak_planks"), m("birch_planks")] },
  recipes: [
    game({ result: m("stick"), width: 1, cells: [["#minecraft:planks"], ["#minecraft:planks"]] }),
    game({ result: m("axe"), width: 2, cells: [[m("iron")], [m("iron")], [m("iron")], [m("stick")], [], [m("stick")]] }),
    game({ result: m("dye"), kind: "shapeless", width: 2, cells: [[m("red")], [m("blue")]] }),
    game({ result: m("glass"), kind: "smelting", width: 1, cells: [[m("sand")]] }),
  ],
});
const table = (cells: (string | null)[], result = m("nuevo")) => ({ ...emptyRecipe(), cells: cells.map((c) => c && (c[0] === "#" ? c : m(c))), result });

describe("recetas propias", () => {
  it("dice qué falta", () => {
    expect(recipeProblem(emptyRecipe())).toMatch(/ingrediente/);
    expect(recipeProblem(table(["a"], ""))).toMatch(/consigue/);
    expect(recipeProblem({ ...table(["a"]), count: 65 })).toMatch(/64/);
    expect(recipeProblem(table(["a"]))).toBeNull();
  });
  it("cambia de sitio sin perder el ingrediente", () => {
    const oven = changeKind(table([null, "a", "b", null, null, null, null, null, null]), "smelting");
    expect([oven.cells[0], oven.cells.filter(Boolean).length, oven.count, oven.seconds]).toEqual([m("a"), 1, 1, 10]);
    expect(changeKind(oven, "shaped").seconds).toBeNull();
  });
  it("descubre choques con las del juego, estén donde estén", () => {
    expect(clash(table([null, null, null, null, "oak_planks", null, null, "birch_planks", null]), book)?.result).toBe(m("stick"));
    expect(clash(table(["oak_planks", "birch_planks", null, null, null, null, null, null, null]), book)).toBeNull();
    // El juego también acepta la forma en espejo.
    expect(clash(table(["iron", "iron", null, "stick", "iron", null, "stick", null, null]), book)?.result).toBe(m("axe"));
    expect(clash({ ...table(["blue", null, null, null, null, null, null, null, "red"]), kind: "shapeless" }, book)?.result).toBe(m("dye"));
    expect(clash(changeKind(table(["sand"]), "smelting"), book)?.result).toBe(m("glass"));
    expect(clash(changeKind(table(["sand"]), "smelting"), book, [m("glass")])).toBeNull();
    expect(clash(emptyRecipe(), book)).toBeNull();
  });
  it("las ideas están completas y no se repiten", () => {
    expect(IDEAS.every((i) => i.recipe.cells.length === 9 && !recipeProblem(i.recipe))).toBe(true);
    const all = [...new Set(IDEAS.flatMap((i) => [i.recipe.result, ...i.recipe.cells]))].filter((x): x is string => !!x);
    expect(usefulIdeas(all, [])).toHaveLength(IDEAS.length);
    expect(usefulIdeas(all, [IDEAS[0]!.recipe])).toHaveLength(IDEAS.length - 1);
    expect(usefulIdeas([], [])).toEqual([]);
  });
});
