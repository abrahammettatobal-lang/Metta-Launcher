import { createContext, useContext, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { locale, t } from "../../i18n";

/** Nombres oficiales, en el idioma de la interfaz, e imágenes del juego que ya está descargado. */
export type GameNames = Record<string, string>;

/** Instancia (identificador) o mundo (carpeta) de cuyos mods salen también nombres y dibujos. */
export const GameSource = createContext<string | null>(null);

let names: Promise<GameNames> | null = null;
let spoken = "";
export function gameNames(): Promise<GameNames> {
  if (spoken !== locale()) {
    spoken = locale();
    names = null;
  }
  names ??= invoke<GameNames>("game_names").then(
    (n) => {
      // Vacío: todavía no hay ninguna versión descargada. Se volverá a mirar.
      if (!Object.keys(n).length) names = null;
      return n;
    },
    () => {
      names = null;
      return {};
    },
  );
  return names;
}

export function useGameNames(): GameNames {
  const source = useContext(GameSource);
  const [value, set] = useState<GameNames>({});
  useEffect(() => {
    let live = true;
    void (async () => {
      const own = await gameNames();
      if (live) set(own);
      if (!source) return;
      const mods = await invoke<GameNames>("mod_names", { at: source }).catch(() => ({}));
      if (live) set({ ...own, ...mods });
    })();
    return () => {
      live = false;
    };
  }, [source]);
  return value;
}

/** `minecraft:oak_log` → «Oak log»: mejor que nada con los objetos de mods. */
export function pretty(id: string): string {
  const name = id.slice(id.indexOf(":") + 1).replace(/[_/]+/g, " ").trim();
  return name.charAt(0).toUpperCase() + name.slice(1);
}

type Kind = "block" | "item" | "biome" | "enchantment";

/** Nombre oficial, o el identificador hecho legible. */
export function gameName(all: GameNames, kind: Kind, id: string): string {
  const [space, name] = id.includes(":") ? id.split(":") : ["minecraft", id];
  const key = `${space}.${name.replace(/\//g, ".")}`;
  // Un bloque en la mano es un objeto, pero su nombre está con los bloques.
  return all[`${kind}.${key}`] ?? (kind === "item" ? all[`block.${key}`] : undefined) ?? pretty(id);
}

export interface Findable {
  id: string;
  name: string;
}

/** Objetos de una versión con su nombre. Los que no lo tienen son piezas internas. */
export function allItems(all: GameNames, ids: string[]): Findable[] {
  const key = (id: string) => id.replace(/[:/]/g, ".");
  return ids
    .filter((id) => all[`item.${key(id)}`] ?? all[`block.${key(id)}`])
    .map((id) => ({ id, name: gameName(all, "item", id) }))
    .sort((a, b) => a.name.localeCompare(b.name, locale()));
}

export const plainText = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Primero lo que empieza por lo escrito. Vale el nombre o el identificador. */
export function searchItems(items: Findable[], text: string, max = 30): Findable[] {
  const words = plainText(text).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return items
    .map((i) => ({ i, name: plainText(t(i.name)), id: i.id.slice(i.id.indexOf(":") + 1).replace(/[_/]/g, " ") }))
    .filter(({ name, id }) => words.every((w) => name.includes(w) || id.includes(w)))
    .sort((a, b) => Number(b.name.startsWith(words[0])) - Number(a.name.startsWith(words[0])) || a.name.length - b.name.length)
    .slice(0, max)
    .map(({ i }) => i);
}

const icons = new Map<string, string | null>();

/** Un mismo objeto de un mod puede cambiar de dibujo entre instancias. */
const iconKey = (id: string, source: string | null) => (id.startsWith("minecraft:") ? id : `${source ?? ""}|${id}`);

/** Dibujos de esos objetos, pidiendo solo los que aún no se conocen. */
export function useItemIcons(ids: string[]): (id: string) => string | null {
  const source = useContext(GameSource);
  const [, redraw] = useState(0);
  const key = [...new Set(ids)].sort().join("|");
  useEffect(() => {
    const missing = key.split("|").filter((id) => id && !icons.has(iconKey(id, source)));
    if (!missing.length) return;
    let live = true;
    // Se piden por tandas: cada una se dibuja en cuanto llega.
    for (let i = 0; i < missing.length; i += 300) {
      const part = missing.slice(i, i + 300);
      invoke<Record<string, string>>("game_icons", { ids: part, at: source })
        .then((found) => {
          for (const id of part) icons.set(iconKey(id, source), found[id] ?? null);
          if (live) redraw((n) => n + 1);
        })
        .catch(console.warn);
    }
    return () => {
      live = false;
    };
  }, [key, source]);
  return (id) => icons.get(iconKey(id, source)) ?? null;
}
