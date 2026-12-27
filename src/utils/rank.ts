import { t } from "../i18n";
/** Búsqueda por palabras sueltas, sin tildes ni mayúsculas, con lo más parecido primero. */

export interface Rankable {
  label: string;
}

export const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

/** Menor es mejor; `null` si no coincide. Se busca en el idioma de la interfaz. */
export function score(label: string, query: string): number | null {
  const text = normalize(t(label));
  const q = normalize(query);
  if (!q) return 0;
  if (text === q) return 0;
  if (text.startsWith(q)) return 1;
  const words = q.split(/\s+/);
  const starts = text.split(/[\s·_-]+/);
  if (words.every((w) => starts.some((s) => s.startsWith(w)))) return 2;
  return words.every((w) => text.includes(w)) ? 3 : null;
}

export function rank<T extends Rankable>(items: T[], query: string): T[] {
  return items
    .map((item, i) => ({ item, i, s: score(item.label, query) }))
    .filter((x): x is typeof x & { s: number } => x.s !== null)
    .sort((a, b) => a.s - b.s || a.i - b.i)
    .map((x) => x.item);
}

/** Igual que `rank`, para cosas que no tienen un campo `label`. */
export const rankBy = <T>(items: T[], query: string, label: (item: T) => string): T[] =>
  rank(items.map((item) => ({ item, label: label(item) })), query).map((x) => x.item);
