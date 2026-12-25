import { invoke } from "@tauri-apps/api/core";
import { atLeast } from "./give";

export interface Favourite {
  text: string;
  /** Para qué sirve, con sus palabras. */
  name: string;
}

export const MINE = "metta.commands.mine";
export const READY = "metta.commands.ready";
/** Más largo no cabe en el chat del juego. */
export const CHAT_LIMIT = 256;
const MAX = 200;

/** Lo que se escribe, como lo quiere el chat: una línea que empieza por «/». */
export function tidyCommand(text: string): string {
  const line = text.replace(/\s*[\r\n]+\s*/g, " ").trim();
  return line && !line.startsWith("/") ? `/${line}` : line;
}

export const has = (list: Favourite[], text: string) => list.some((f) => f.text === text);
export const remove = (list: Favourite[], text: string) => list.filter((f) => f.text !== text);

/** Añade o cambia; `instead` es el comando que se estaba editando. */
export function put(list: Favourite[], f: Favourite, instead = f.text): Favourite[] {
  const next = { text: tidyCommand(f.text), name: f.name.trim() };
  if (next.text.length < 2) return list;
  const at = list.findIndex((x) => x.text === instead);
  const rest = list.map((x, i) => (i === at ? next : x)).filter((x, i) => i === at || x.text !== next.text);
  return at < 0 ? [...rest, next].slice(-MAX) : rest;
}

/** El primero es el que sale antes con la flecha arriba. */
export function move(list: Favourite[], text: string, by: -1 | 1): Favourite[] {
  const from = list.findIndex((f) => f.text === text);
  const to = from + by;
  if (from < 0 || to < 0 || to >= list.length) return list;
  const next = [...list];
  [next[from], next[to]] = [next[to]!, next[from]!];
  return next;
}

function stored<T>(key: string, fallback: T): T {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? "null") as T | null) ?? fallback;
  } catch {
    return fallback;
  }
}

/** Antes de abrir el juego: los favoritos, a un toque de la flecha arriba. */
export async function commandsReady(instancePath: string, version: string): Promise<void> {
  const mine = stored<Favourite[]>(MINE, []);
  if (!Array.isArray(mine) || !mine.length || !stored(READY, true) || !atLeast(version, "1.20.2")) return;
  await invoke("chat_commands_ready", { instancePath, commands: mine.map((f) => f.text) });
}
