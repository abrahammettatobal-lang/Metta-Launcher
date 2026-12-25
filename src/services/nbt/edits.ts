import type { NbtEdit, NbtStep } from "../api/nbt";

const same = (a: NbtStep[], b: NbtStep[]) => a.length === b.length && a.every((s, i) => s === b[i]);

/** Añade un cambio. Escribir otra vez en el mismo sitio sustituye al anterior: «Deshacer» vuelve al valor de verdad. */
export function pushEdit(edits: NbtEdit[], next: NbtEdit): NbtEdit[] {
  const last = edits.at(-1);
  if (next.op === "set" && last?.op === "set" && same(last.path, next.path)) return [...edits.slice(0, -1), next];
  return [...edits, next];
}

/** Dónde quedarse mirando si lo de ahora ya no existe. */
export function pathAfter(path: NbtStep[], edit: NbtEdit): NbtStep[] {
  if (edit.op !== "remove" && edit.op !== "rename") return path;
  const inside = path.length >= edit.path.length && edit.path.every((s, i) => s === path[i]);
  if (!inside) return path;
  const parent = edit.path.slice(0, -1);
  return edit.op === "remove" ? parent : [...parent, edit.name, ...path.slice(edit.path.length)];
}

export const dataLink = (p: { world: string; name: string }) => `/data?${new URLSearchParams(p)}`;
