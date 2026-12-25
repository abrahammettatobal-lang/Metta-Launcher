import { describe, expect, it } from "vitest";
import type { OreInfo, Recipe } from "../api/gameData";
import { anvilPlan, pointsFor, type AnvilBook } from "./anvil";
import { atLeast, giveCommand } from "./give";
import { bestHeight, curve } from "./ores";
import { COMMANDS } from "./commands";
import { POTIONS } from "./potions";
import { across, exitOf, linkOf, parseCoords, type Portal } from "./portals";
import { planMaterials, recipeBook, stacks } from "./recipes";
import { countCells, layer, totalBlocks, type ShapeSpec } from "./shapes";

const make = (result: string, count: number, cells: string[], kind: Recipe["kind"] = "shaped"): Recipe => ({ kind, result, count, width: 3, cells: cells.map((c) => (c ? [c] : [])), time: null });
const many = (n: number, id: string) => Array.from({ length: n }, () => id);

describe("recetas", () => {
  const book = recipeBook({
    tags: { "#planks": ["oak_planks", "birch_planks"], "#oak_logs": ["oak_log", "oak_wood"] },
    recipes: [
      make("oak_planks", 4, ["#oak_logs"], "shapeless"),
      make("stick", 4, many(2, "#planks")),
      make("torch", 4, ["coal", "stick"]),
      make("iron_ingot", 9, ["iron_block"]),
      make("iron_ingot", 1, many(9, "iron_nugget")),
      make("iron_ingot", 1, ["raw_iron"], "smelting"),
      make("iron_block", 1, many(9, "iron_ingot")),
      make("iron_nugget", 9, ["iron_ingot"]),
      make("template", 2, ["template", "diamond"]),
      make("ladder", 3, many(7, "stick")),
    ],
  });
  it("encuentra también lo que una máquina da de más", () => {
    const crush: Recipe = { ...make("dust", 1, ["ore"], "machine"), station: "mod:crushing", also: [{ id: "gold_nugget", count: 1, chance: 0.2 }, { id: "dust", count: 1 }] };
    const b = recipeBook({ tags: {}, recipes: [crush] });
    expect([b.of("gold_nugget").length, b.of("dust").length, b.uses("ore").length]).toEqual([1, 1, 1]);
    expect(b.main("dust")).toBeNull();
  });
  it("sabe qué es básico y qué se fabrica", () => {
    expect(book.main("iron_ingot")).toBeNull();
    expect(book.main("iron_block")?.cells).toHaveLength(9);
    expect(book.main("iron_nugget")?.count).toBe(9);
    expect(book.main("template")).toBeNull();
    expect(book.uses("birch_planks").map((r) => r.result)).toEqual(["stick"]);
  });
  it("solo desglosa lo que se le pide", () => {
    const direct = planMaterials(book, [{ id: "torch", count: 10 }], () => false);
    expect(direct.materials.map((m) => [m.key, m.count, m.craftable])).toEqual([["coal", 3, false], ["stick", 3, true]]);
    expect(direct.spare).toEqual([{ key: "torch", options: ["torch"], count: 2 }]);
  });
  it("llega hasta los troncos aprovechando lo que sobra", () => {
    const deep = planMaterials(book, [{ id: "torch", count: 4 }, { id: "ladder", count: 3 }], () => true);
    // 1 palo + 7 palos = 8 palos = 4 tablones = 1 tronco.
    expect(deep.materials.map((m) => [m.options[0], m.count])).toEqual([["coal", 1], ["oak_log", 1]]);
    expect(deep.crafts[0].options[0]).toBe("oak_planks");
    expect(deep.crafts.find((c) => c.key === "stick")?.made).toBe(8);
    const order = deep.crafts.map((c) => c.options[0]);
    expect(order.indexOf("stick")).toBeLessThan(order.indexOf("torch"));
    expect(order.indexOf("stick")).toBeLessThan(order.indexOf("ladder"));
  });
  it("cuenta en pilas", () => {
    expect([12, 64, 204, 128].map((n) => stacks(n))).toEqual(["12", "1 pila", "3 pilas y 12", "2 pilas"]);
  });
});

describe("yunque", () => {
  const b = (id: string, level: number, anvilCost: number): AnvilBook => ({ id, level, anvilCost });
  it("un solo libro cuesta sus niveles a mitad de precio", () => {
    expect(anvilPlan([b("mending", 1, 4)])).toMatchObject({ levels: 2, uses: 1, points: 16 });
    expect(anvilPlan([b("sharpness", 5, 1)])).toMatchObject({ levels: 5 });
  });
  it("junta los libros para no acumular usos", () => {
    const books = [b("sharpness", 5, 1), b("unbreaking", 3, 2), b("mending", 1, 4), b("looting", 3, 4), b("fire", 2, 4), b("knockback", 2, 2), b("sweeping", 3, 4)];
    const plan = anvilPlan(books)!;
    expect(plan.steps).toHaveLength(7);
    expect(plan.levels).toBe(plan.steps.reduce((n, s) => n + s.cost, 0));
    expect(Math.max(...plan.steps.map((s) => s.cost))).toBeLessThan(40);
    // De uno en uno saldría mucho más caro.
    const naive = books.reduce((sum, x, i) => sum + x.level * Math.max(1, Math.floor(x.anvilCost / 2)) + 2 ** i - 1, 0);
    expect(plan.levels).toBeLessThan(naive);
    // El último paso siempre deja todo en el objeto.
    const last = plan.steps[plan.steps.length - 1];
    expect(last.leftIsItem).toBe(true);
    expect([...last.left, ...last.right].sort()).toEqual(books.map((x) => x.id).sort());
  });
  it("nadie encuentra nada más barato probando todos los órdenes", () => {
    type Piece = { value: number; uses: number; item: boolean };
    const search = (pieces: Piece[]): number => {
      if (pieces.length === 1) return 0;
      let best = Infinity;
      pieces.forEach((l, i) =>
        pieces.forEach((r, j) => {
          if (i === j || r.item) return;
          const cost = r.value + 2 ** l.uses - 1 + 2 ** r.uses - 1;
          if (cost > 39) return;
          const joined = { value: l.value + r.value, uses: Math.max(l.uses, r.uses) + 1, item: l.item };
          best = Math.min(best, cost + search([...pieces.filter((_, k) => k !== i && k !== j), joined]));
        }),
      );
      return best;
    };
    const sets = [
      [b("a", 3, 8), b("b", 5, 1), b("c", 1, 4)],
      [b("a", 4, 1), b("b", 3, 2), b("c", 1, 4), b("d", 3, 8), b("e", 1, 8)],
      [b("a", 5, 1), b("b", 5, 1), b("c", 5, 1), b("d", 1, 1), b("e", 2, 4)],
    ];
    for (const books of sets) {
      for (const uses of [0, 2]) {
        const all = [{ value: 0, uses, item: true }, ...books.map((x) => ({ value: x.level * Math.max(1, Math.floor(x.anvilCost / 2)), uses: 0, item: false }))];
        expect(anvilPlan(books, uses)!.levels).toBe(search(all));
      }
    }
  });
  it("avisa si es demasiado caro", () => {
    expect(anvilPlan([b("thorns", 3, 8)], 5)).toBeNull();
    expect(anvilPlan([])).toMatchObject({ steps: [], levels: 0 });
  });
  it("puntos de experiencia", () => {
    expect([0, 1, 16, 30, 39].map(pointsFor)).toEqual([0, 7, 352, 1395, 2727]);
  });
});

describe("comando give", () => {
  const sword = { id: "minecraft:diamond_sword", count: 1, name: `L'"arma"`, unbreakable: true, enchantments: [{ id: "minecraft:sharpness", level: 5 }] };
  it("usa la sintaxis de cada versión", () => {
    expect(giveCommand("26.2", sword)).toBe(`/give @s minecraft:diamond_sword[enchantments={"minecraft:sharpness":5},custom_name="L'\\"arma\\"",unbreakable={}]`);
    expect(giveCommand("1.21.1", { ...sword, name: "Filo", unbreakable: false })).toBe(`/give @s minecraft:diamond_sword[enchantments={"minecraft:sharpness":5},custom_name='"Filo"']`);
    expect(giveCommand("1.20.1", { ...sword, name: "Filo" })).toBe(`/give @s minecraft:diamond_sword{Enchantments:[{id:"minecraft:sharpness",lvl:5s}],display:{Name:'"Filo"'},Unbreakable:1b}`);
    expect(giveCommand("1.21.11", { id: "minecraft:dirt", count: 5, name: " ", unbreakable: false, enchantments: [] })).toBe("/give @s minecraft:dirt 5");
  });
  it("compara versiones", () => {
    expect([atLeast("1.21.11", "1.21.5"), atLeast("1.20.4", "1.20.5"), atLeast("26.1", "1.21.5"), atLeast("1.21", "1.21")]).toEqual([true, false, true, true]);
  });
});

describe("formas", () => {
  const spec = (s: Partial<ShapeSpec>): ShapeSpec => ({ kind: "circle", width: 7, depth: 7, height: 7, filled: false, ...s });
  it("círculo simétrico y sin huecos", () => {
    const g = layer(spec({}), 0);
    expect(g.map((r) => r.map((c) => (c ? "#" : ".")).join(""))).toEqual(["..###..", ".#...#.", "#.....#", "#.....#", "#.....#", ".#...#.", "..###.."]);
  });
  it("hueca gasta menos y las mitades coinciden", () => {
    const full = spec({ kind: "sphere", width: 11, depth: 11, height: 11, filled: true });
    const hollow = { ...full, filled: false };
    expect(totalBlocks(hollow)).toBeLessThan(totalBlocks(full));
    expect(countCells(layer(hollow, 2))).toBe(countCells(layer(hollow, 8)));
    const dome = spec({ kind: "dome", width: 11, depth: 11, height: 5 });
    expect(countCells(layer({ ...dome, filled: true }, 4))).toBeLessThan(countCells(layer({ ...dome, filled: true }, 0)));
  });
  it("tamaños mínimos", () => {
    expect(totalBlocks(spec({ width: 1, depth: 1 }))).toBe(1);
    expect(totalBlocks(spec({ kind: "cone", width: 5, depth: 5, height: 1 }))).toBeGreaterThan(0);
  });
});

describe("portales", () => {
  const p = (id: string, nether: boolean, x: number, z: number, y = 64): Portal => ({ id, name: id, nether, x, y, z });
  it("divide y multiplica por ocho", () => {
    expect(across({ nether: false, x: -100, z: 801 })).toEqual({ x: -13, z: 100 });
    expect(across({ nether: true, x: -13, z: 100 })).toEqual({ x: -104, z: 800 });
  });
  it("encuentra el más cercano dentro del radio", () => {
    const home = p("casa", false, 0, 0);
    const near = p("n1", true, 3, 2);
    const far = p("n2", true, 17, 0);
    expect(exitOf(home, [home, far])).toBeNull();
    expect(exitOf(home, [home, far, near])).toBe(near);
    expect(linkOf(home, [home, near])).toEqual({ state: "ok", to: near });
  });
  it("detecta dos portales que comparten salida", () => {
    const [a, b, n] = [p("a", false, 0, 0), p("b", false, 60, 0), p("n", true, 1, 0)];
    expect(linkOf(a, [a, b, n]).state).toBe("ok");
    expect(linkOf(b, [a, b, n])).toEqual({ state: "one-way", to: n });
    expect(linkOf(p("c", false, 4000, 80), [a, b, n])).toEqual({ state: "new", x: 500, z: 10 });
  });
  it("lee coordenadas escritas de cualquier forma", () => {
    expect(parseCoords("-12.4 / 70 / 33")).toEqual([-13, 70, 33]);
    expect(parseCoords("100, 200")).toEqual([100, 64, 200]);
    expect(parseCoords("nada")).toBeNull();
  });
});

describe("minerales", () => {
  const ore = (from: number, amount: number[]): OreInfo => ({ block: "x", nether: false, place: null, from, amount });
  it("no manda a picar piedra base", () => {
    expect(bestHeight(ore(-64, [9, 8, 7, 6, 5, 4, 3]))).toEqual({ y: -59, peak: null, flat: null });
  });
  it("distingue lo de bajo tierra de lo de las montañas", () => {
    const two = ore(0, Array.from({ length: 300 }, (_, y) => (y === 16 ? 5 : y === 232 ? 9 : 1)));
    expect(bestHeight(two)).toEqual({ y: 16, peak: 232, flat: null });
    expect(bestHeight(ore(-32, Array.from({ length: 41 }, () => 2)))).toEqual({ y: -12, peak: null, flat: null });
  });
  it("dice cuándo da igual la altura", () => {
    expect(bestHeight(ore(32, Array.from({ length: 225 }, () => 2)))?.flat).toEqual([32, 256]);
  });
  it("la curva va de 0 a 1", () => {
    const c = curve(ore(0, [1, 2, 4, 2]), -4, 8, 6);
    expect(Math.max(...c)).toBe(1);
    expect(c).toHaveLength(6);
  });
});

describe("listas de ayuda", () => {
  it("no repiten entradas y los comandos empiezan por barra", () => {
    const all = COMMANDS.flatMap((g) => g.items.map((i) => i.text));
    expect(new Set(all).size).toBe(all.length);
    expect(all.every((t) => /^\/[a-z-]+/.test(t))).toBe(true);
    expect(new Set(POTIONS.map((p) => p.id)).size).toBe(POTIONS.length);
  });
});
