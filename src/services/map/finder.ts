import type { Found, FoundKind, StoredItem } from "../api/finder";
import { gameName, plainText, type GameNames } from "../game/gameFiles";
import { t } from "../../i18n";

export type Group = "items" | "creatures" | "signs" | "spawners" | "unopened";

export const GROUPS: { value: Group; label: string; kinds: FoundKind[] }[] = [
  { value: "items", label: "Objetos", kinds: ["container"] },
  { value: "creatures", label: "Mascotas", kinds: ["pet", "named"] },
  { value: "signs", label: "Carteles", kinds: ["sign"] },
  { value: "spawners", label: "Generadores", kinds: ["spawner"] },
  { value: "unopened", label: "Por abrir", kinds: ["unopened"] },
];

export interface Hit {
  found: Found;
  /** Objetos que encajan con lo buscado. */
  items: StoredItem[];
  count: number;
}

const ENTITY = (names: GameNames, id: string) => names[`entity.${id.replace(":", ".")}`];

/** Nombre del sitio o de la criatura. */
export function placeName(names: GameNames, f: Found): string {
  if (f.name) return f.name;
  // Los nombres de antes de la 1.11 no llevan guiones bajos: «Chest».
  const id = f.id.toLowerCase();
  if (id === "minecraft:item") return "Tirado en el suelo";
  const creature = f.kind === "pet" || f.kind === "named" || f.kind === "spawner";
  return (creature ? ENTITY(names, id) : undefined) ?? (names[`block.${id.replace(":", ".")}`] || ENTITY(names, id)) ?? gameName(names, "item", id);
}

const words = (text: string) => plainText(text).split(/\s+/).filter(Boolean);

/** Busca por nombre en español, identificador, nombre puesto en el yunque o encantamiento. */
export function findThings(all: Found[], group: Group, text: string, names: GameNames): Hit[] {
  const kinds = GROUPS.find((g) => g.value === group)!.kinds;
  const wanted = words(text);
  const fits = (...parts: (string | null)[]) => {
    const full = plainText(parts.filter(Boolean).join(" "));
    return wanted.every((w) => full.includes(w));
  };
  const known = new Map<string, boolean>();
  const itemFits = (i: StoredItem) => {
    const key = `${i.id}|${i.name}|${i.enchantments}`;
    let ok = known.get(key);
    if (ok === undefined) {
      ok = fits(gameName(names, "item", i.id), i.id.slice(i.id.indexOf(":") + 1).replace(/_/g, " "), i.name, ...i.enchantments.map(([id]) => gameName(names, "enchantment", id)));
      known.set(key, ok);
    }
    return ok;
  };
  const out: Hit[] = [];
  for (const found of all) {
    if (!kinds.includes(found.kind)) continue;
    if (group === "items") {
      const items = wanted.length ? found.items.filter(itemFits) : found.items;
      if (items.length) out.push({ found, items, count: items.reduce((n, i) => n + i.count, 0) });
    } else if (fits(t(placeName(names, found)), found.text, found.owner)) out.push({ found, items: [], count: 1 });
  }
  return out.sort((a, b) => b.count - a.count);
}

/** Cuánto hay de cada cosa en todo el mundo, de más a menos. */
export function totals(hits: Hit[]): [string, number][] {
  const n = new Map<string, number>();
  for (const h of hits) for (const i of h.items) n.set(i.id, (n.get(i.id) ?? 0) + i.count);
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

/** Distancia en el plano, para ordenar por cercanía. */
export const distance = (f: Found, x: number, z: number) => Math.round(Math.hypot(f.at[0] - x, f.at[2] - z));
