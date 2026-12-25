import type { Recipe } from "../api/gameData";
import type { OwnKind, OwnRecipe } from "../api/ownRecipes";
import type { RecipeBook } from "../tools/recipes";

export const KINDS: { value: OwnKind; label: string; help: string }[] = [
  { value: "shaped", label: "Mesa de trabajo", help: "Importa dónde pones cada cosa." },
  { value: "shapeless", label: "Mesa, en cualquier orden", help: "Da igual dónde pongas cada cosa." },
  { value: "smelting", label: "Horno", help: "Un objeto se convierte en otro con calor." },
  { value: "blasting", label: "Alto horno", help: "Como el horno, el doble de rápido." },
  { value: "smoking", label: "Ahumador", help: "Pensado para la comida." },
  { value: "campfire", label: "Fogata", help: "Sin combustible, pero despacio." },
  { value: "stonecutting", label: "Cortapiedras", help: "Eliges el resultado de una lista." },
];

export const onTable = (k: OwnKind) => k === "shaped" || k === "shapeless";
export const isOven = (k: OwnKind) => k === "smelting" || k === "blasting" || k === "smoking" || k === "campfire";
const SECONDS: Partial<Record<OwnKind, number>> = { smelting: 10, blasting: 5, smoking: 5, campfire: 30 };
export const usualSeconds = (k: OwnKind) => SECONDS[k] ?? 10;

export const emptyRecipe = (): OwnRecipe => ({ kind: "shaped", cells: Array(9).fill(null), result: "", count: 1 });

/** Al cambiar de sitio se conserva lo que ya estaba puesto. */
export function changeKind(r: OwnRecipe, kind: OwnKind): OwnRecipe {
  const cells = [...r.cells, ...Array(9).fill(null)].slice(0, 9) as OwnRecipe["cells"];
  if (onTable(kind)) return { ...r, kind, cells, seconds: null, xp: null };
  const first = cells.find(Boolean) ?? null;
  return { ...r, kind, cells: [first, ...Array(8).fill(null)], count: isOven(kind) ? 1 : r.count, seconds: isOven(kind) ? usualSeconds(kind) : null, xp: isOven(kind) ? (r.xp ?? 0.1) : null };
}

/** Qué falta para poder guardarla, o `null` si está lista. */
export function recipeProblem(r: OwnRecipe): string | null {
  if (!r.cells.some(Boolean)) return "Pon al menos un ingrediente.";
  if (!r.result) return "Elige qué se consigue.";
  if (!Number.isInteger(r.count) || r.count < 1 || r.count > 64) return "La cantidad va de 1 a 64.";
  return null;
}

/** Casillas sin bordes vacíos, para comparar formas estén donde estén. */
function shape(cells: (string[] | null)[], width: number): (string[] | null)[][] {
  const rows: (string[] | null)[][] = [];
  for (let i = 0; i < cells.length; i += width) rows.push(cells.slice(i, i + width));
  while (rows.length && rows[0]!.every((c) => !c)) rows.shift();
  while (rows.length && rows.at(-1)!.every((c) => !c)) rows.pop();
  if (!rows.length) return rows;
  while (rows.every((r) => !r[0])) rows.forEach((r) => r.shift());
  while (rows.every((r) => !r.at(-1))) rows.forEach((r) => r.pop());
  return rows;
}

const meets = (a: string[] | null, b: string[] | null) => (!a || !b ? a === b : a.some((x) => b.includes(x)));

/** Receta del juego que usa lo mismo: al fabricar saldría una de las dos, sin saber cuál. */
export function clash(own: OwnRecipe, book: RecipeBook, removed: string[] = []): Recipe | null {
  const open = (c: string | null) => (c ? book.options([c]) : null);
  const mine = own.cells.map(open);
  const used = mine.filter((c): c is string[] => !!c?.length);
  const first = used[0]?.[0];
  if (!first) return null;
  const kind = onTable(own.kind) ? ["shaped", "shapeless"] : [own.kind];
  for (const r of book.uses(first)) {
    if (!kind.includes(r.kind) || removed.includes(r.result)) continue;
    const theirs = r.cells.map((c) => (c.length ? book.options(c) : null));
    if (!onTable(own.kind)) {
      // En el cortapiedras conviven varios resultados.
      if (own.kind !== "stonecutting" && meets(mine.find(Boolean) ?? null, theirs[0] ?? null)) return r;
      continue;
    }
    if (own.kind === "shaped" && r.kind === "shaped") {
      const [a, b] = [shape(mine, 3), shape(theirs, r.width)];
      const same = (flip: boolean) => a.length === b.length && a.every((row, y) => row.length === b[y]!.length && row.every((c, x) => meets(c, b[y]![flip ? row.length - 1 - x : x]!)));
      if (same(false) || same(true)) return r;
      continue;
    }
    const left = theirs.filter((c): c is string[] => !!c);
    if (left.length !== used.length) continue;
    const all = used.every((c) => {
      const i = left.findIndex((t) => meets(c, t));
      if (i >= 0) left.splice(i, 1);
      return i >= 0;
    });
    if (all) return r;
  }
  return null;
}

const id = (s: string | null) => (s ? (s.startsWith("#") ? `#minecraft:${s.slice(1)}` : `minecraft:${s}`) : null);
const table = (cells: (string | null)[], result: string, count = 1): OwnRecipe => ({ kind: "shaped", cells: cells.map(id), result: id(result)!, count });
const mix = (cells: string[], result: string, count = 1): OwnRecipe => ({ kind: "shapeless", cells: [...cells.map(id), ...Array(9 - cells.length).fill(null)], result: id(result)!, count });
const oven = (from: string, result: string, seconds = 10): OwnRecipe => ({ kind: "smelting", cells: [id(from), ...Array(8).fill(null)], result: id(result)!, count: 1, seconds, xp: 0.1 });
const _ = null;

/** Recetas que mucha gente echa en falta. */
export const IDEAS: { title: string; recipe: OwnRecipe }[] = [
  { title: "Carne podrida en cuero", recipe: oven("rotten_flesh", "leather") },
  { title: "Lana en hilo", recipe: mix(["#wool"], "string", 4) },
  { title: "Bloque de hierba", recipe: mix(["dirt", "short_grass"], "grass_block") },
  { title: "Telaraña", recipe: table(["string", _, "string", _, "string", _, "string", _, "string"], "cobweb") },
  { title: "Etiqueta", recipe: table([_, _, "string", _, "paper", _, "iron_nugget", _, _], "name_tag") },
  { title: "Caparazón de shulker", recipe: table(["purpur_block", "popped_chorus_fruit", "purpur_block", "purpur_block", "ender_pearl", "purpur_block", _, _, _], "shulker_shell") },
  { title: "Grava en pedernal", recipe: mix(["gravel", "gravel", "gravel"], "flint") },
  { title: "Botella de experiencia", recipe: mix(["glass_bottle", "lapis_lazuli", "glowstone_dust"], "experience_bottle") },
  { title: "Armadura de diamante para caballo", recipe: table(["diamond", _, "diamond", "diamond", "diamond", "diamond", "diamond", _, "diamond"], "diamond_horse_armor") },
  { title: "Tridente", recipe: table(["prismarine_shard", "prismarine_shard", "prismarine_shard", _, "diamond", _, _, "prismarine_shard", _], "trident") },
  { title: "Tótem de la inmortalidad", recipe: table(["emerald", "gold_block", "emerald", "gold_block", "nether_star", "gold_block", _, "gold_block", _], "totem_of_undying") },
  { title: "Slime con miel", recipe: mix(["honey_bottle", "lime_dye"], "slime_ball", 2) },
];

/** Las que existen en esa versión y no están ya puestas. */
export const usefulIdeas = (items: string[], own: OwnRecipe[]) => {
  const known = new Set(items);
  const has = (r: OwnRecipe) => own.some((o) => o.result === r.result && o.cells.join() === r.cells.join());
  return IDEAS.filter((i) => known.has(i.recipe.result) && i.recipe.cells.every((c) => !c || c.startsWith("#") || known.has(c)) && !has(i.recipe));
};

/** Grupos de objetos que valen unos por otros. */
export const GROUPS: { tag: string; label: string }[] = [
  { tag: "#minecraft:planks", label: "Cualquier tablón" },
  { tag: "#minecraft:logs", label: "Cualquier tronco" },
  { tag: "#minecraft:wool", label: "Cualquier lana" },
  { tag: "#minecraft:stone_crafting_materials", label: "Cualquier roca" },
  { tag: "#minecraft:coals", label: "Carbón o carbón vegetal" },
  { tag: "#minecraft:saplings", label: "Cualquier brote" },
  { tag: "#minecraft:flowers", label: "Cualquier flor" },
  { tag: "#minecraft:fishes", label: "Cualquier pescado" },
];

export const lootLink = (p: { world: string; name: string; version: string }) => `/loot?${new URLSearchParams(p)}`;
export const recipesLink = (p: { world: string; name: string; version: string }) => `/recipes?${new URLSearchParams(p)}`;
