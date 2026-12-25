import { gameName, type GameNames } from "../game/gameFiles";
import { creatureNbt, eggFor, merchantNbt, summon, type Creature, type Merchant } from "./beings";
import { giveItem, itemTitle, plainName, slug, type OwnItem, type Stack } from "./items";

/** Todo lo creado para un mundo. */
export interface Making {
  items: OwnItem[];
  merchants: Merchant[];
  creatures: Creature[];
}

export const NOTHING: Making = { items: [], merchants: [], creatures: [] };
export type Part = keyof Making;

const PREFIX: Record<Part, string> = { items: "i", merchants: "m", creatures: "c" };
export const nextId = (m: Making, part: Part) => `${PREFIX[part]}${Math.max(0, ...m[part].map((x) => Number(x.id.slice(1)) || 0)) + 1}`;

export const entityTitle = (names: GameNames, entity: string) => names[`entity.${entity.replace(/[:/]/g, ".")}`] ?? gameName({}, "item", entity);
export const merchantTitle = (m: Merchant) => plainName(m.name) || "Comerciante";
export const creatureTitle = (c: Creature, names: GameNames) => plainName(c.name) || entityTitle(names, c.entity);

export interface Built {
  /** Nombre de la función → sus órdenes. */
  functions: Record<string, string[]>;
  /** Identificador de cada cosa → sus funciones. */
  names: Record<string, { main: string; egg?: string }>;
}

/** Las órdenes que ponen en el juego todo lo creado. `items` son los objetos que existen en esa versión. */
export function build(m: Making, version: string, items: Set<string>, names: GameNames): Built {
  const taken = new Set(["todo"]);
  const out: Built = { functions: {}, names: {} };
  for (const it of m.items) {
    const name = slug(itemTitle(it, names), taken);
    out.functions[name] = [giveItem(version, it)];
    out.names[it.id] = { main: name };
  }
  const being = (id: string, title: string, entity: string, tags: Parameters<typeof summon>[1]) => {
    const main = slug(title, taken);
    out.functions[main] = [summon(entity, tags)];
    out.names[id] = { main };
    if (!items.has(`${entity}_spawn_egg`)) return;
    const egg = slug(`${main}_huevo`, taken);
    out.functions[egg] = [eggFor(version, entity, title, tags)];
    out.names[id].egg = egg;
  };
  for (const x of m.merchants) being(x.id, merchantTitle(x), "minecraft:villager", merchantNbt(version, x, m.items));
  for (const x of m.creatures) being(x.id, creatureTitle(x, names), x.entity, creatureNbt(version, x, m.items));
  if (m.items.length > 1) out.functions.todo = m.items.map((it) => giveItem(version, it));
  return out;
}

const uses = (s: Stack | null | undefined, id: string) => s?.own === id;

/** Quién usa un objeto propio: al borrarlo, vende o lleva el normal. */
export function usersOf(m: Making, id: string): number {
  return (
    m.merchants.filter((x) => x.trades.some((t) => uses(t.buy, id) || uses(t.extra, id) || uses(t.sell, id))).length +
    m.creatures.filter((x) => Object.values(x.gear).some((g) => uses(g, id))).length
  );
}

export function removeItem(m: Making, id: string): Making {
  const back = <T extends Stack | null | undefined>(s: T): T => (uses(s, id) ? { ...s!, own: null } : s) as T;
  return {
    items: m.items.filter((i) => i.id !== id),
    merchants: m.merchants.map((x) => ({ ...x, trades: x.trades.map((t) => ({ ...t, buy: back(t.buy), extra: back(t.extra), sell: back(t.sell) })) })),
    creatures: m.creatures.map((x) => ({ ...x, gear: Object.fromEntries(Object.entries(x.gear).map(([k, v]) => [k, back(v)])) })),
  };
}

export const makingLink = (p: { world: string; name: string; version: string }) => `/making?${new URLSearchParams(p)}`;
