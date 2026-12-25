import type { GameData, Recipe } from "../api/gameData";

/** Consultas sobre las recetas del juego y cálculo de materiales. */
export interface RecipeBook {
  options: (cell: string[]) => string[];
  of: (item: string) => Recipe[];
  uses: (item: string) => Recipe[];
  /** Receta con la que se desglosa un objeto, o `null` si es un material básico. */
  main: (item: string) => Recipe | null;
}

const TABLE = new Set(["shaped", "shapeless"]);

export function recipeBook(data: Pick<GameData, "recipes" | "tags">): RecipeBook {
  const made = new Map<string, Recipe[]>();
  const used = new Map<string, Set<Recipe>>();
  const options = (cell: string[]) => [...new Set(cell.flatMap((c) => (c.startsWith("#") ? (data.tags[c] ?? []) : [c])))];
  for (const r of data.recipes) {
    for (const id of new Set([r.result, ...(r.also ?? []).map((m) => m.id)])) {
      const list = made.get(id);
      if (list) list.push(r);
      else made.set(id, [r]);
    }
    for (const cell of r.cells) for (const id of options(cell)) used.set(id, (used.get(id) ?? new Set()).add(r));
  }
  const of = (item: string) => made.get(item) ?? [];

  /** «Deshacer»: sacar lingotes de un bloque, o un lingote de sus pepitas. */
  const undoes = (r: Recipe) => {
    const cells = r.cells.map(options).filter((c) => c.length);
    const first = cells[0]?.[0] ?? "";
    if (first.endsWith("_nugget") && r.result.endsWith("_ingot")) return true;
    if (r.result.endsWith("_nugget")) return false;
    return cells.length === 1 && of(first).some((b) => b.cells.length > 1 && b.cells.every((c) => options(c).join() === r.result));
  };
  const candidate = (item: string) => of(item).find((r) => TABLE.has(r.kind) && !undoes(r)) ?? null;

  const memo = new Map<string, Recipe | null>();
  /** Un objeto que se necesita a sí mismo no se puede desglosar. */
  const loops = (item: string, seen: Set<string>, root: string): boolean => {
    const r = candidate(item);
    return (
      !!r &&
      r.cells.some((cell) => {
        const next = options(cell)[0];
        if (!next || (next !== root && seen.has(next))) return false;
        return next === root || loops(next, seen.add(next), root);
      })
    );
  };
  const main = (item: string) => {
    if (!memo.has(item)) memo.set(item, loops(item, new Set([item]), item) ? null : candidate(item));
    return memo.get(item) ?? null;
  };
  return { options, of, uses: (item) => [...(used.get(item) ?? [])], main };
}

export interface Material {
  /** Identificador, o todas las opciones separadas por `|`. */
  key: string;
  options: string[];
  count: number;
  /** Se puede desglosar en algo más básico. */
  craftable: boolean;
}

export interface Craft {
  key: string;
  options: string[];
  times: number;
  made: number;
}

export interface Plan {
  materials: Material[];
  /** Qué fabricar, empezando por lo primero. */
  crafts: Craft[];
  /** Lo que sobra por fabricar de más. */
  spare: { key: string; options: string[]; count: number }[];
}

/**
 * Lo que hace falta para fabricar una lista. Los objetos pedidos siempre se
 * desglosan; el resto, solo si `expand` lo dice.
 */
export function planMaterials(book: RecipeBook, targets: { id: string; count: number }[], expand: (key: string) => boolean): Plan {
  const need = new Map<string, number>();
  const stock = new Map<string, number>();
  const crafts = new Map<string, Craft>();
  const wanted = new Set(targets.map((t) => t.id));
  const options = (key: string) => key.split("|");
  for (const t of targets) need.set(t.id, (need.get(t.id) ?? 0) + t.count);
  const opens = (key: string) => (wanted.has(key) || expand(key)) && book.main(options(key)[0]);
  for (let turn = 0; turn < 5000; turn++) {
    const key = [...need.keys()].find((k) => opens(k));
    if (!key) break;
    const missing = need.get(key)!;
    need.delete(key);
    const have = stock.get(key) ?? 0;
    const recipe = book.main(options(key)[0])!;
    const times = Math.ceil(Math.max(0, missing - have) / recipe.count);
    stock.set(key, have + times * recipe.count - missing);
    if (!times) continue;
    const c = crafts.get(key) ?? { key, options: options(key), times: 0, made: 0 };
    // Al volver a pedirlo pasa al final: lo que se fabrica con él va después.
    crafts.delete(key);
    crafts.set(key, { ...c, times: c.times + times, made: c.made + times * recipe.count });
    for (const cell of recipe.cells) {
      const k = book.options(cell).join("|");
      if (k) need.set(k, (need.get(k) ?? 0) + times);
    }
  }
  return {
    materials: [...need]
      .map(([key, count]) => ({ key, options: options(key), count, craftable: !!book.main(options(key)[0]) }))
      .sort((a, b) => b.count - a.count),
    crafts: [...crafts.values()].reverse(),
    spare: [...stock].filter(([, n]) => n > 0).map(([key, count]) => ({ key, options: options(key), count })),
  };
}

/** «3 pilas y 12», para saber cuántas casillas ocupa. */
export function stacks(count: number, size = 64): string {
  const [full, rest] = [Math.floor(count / size), count % size];
  if (!full) return String(count);
  const piles = `${full} ${full === 1 ? "pila" : "pilas"}`;
  return rest ? `${piles} y ${rest}` : piles;
}
