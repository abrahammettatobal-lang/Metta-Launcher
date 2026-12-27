/** Orden, filtro y grupos de la biblioteca. */
import type { InstanceRow } from "../bridge";
import { emptyMeta, type InstanceMeta } from "../api/library";
import { locale } from "../../i18n";

export type LibrarySort = "recent" | "name" | "created" | "size" | "version";

export interface LibraryItem {
  row: InstanceRow;
  meta: InstanceMeta;
}

export interface LibraryGroup {
  name: string;
  items: LibraryItem[];
}

const plain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

export function joinMeta(rows: InstanceRow[], metas: InstanceMeta[]): LibraryItem[] {
  const byId = new Map(metas.map((m) => [m.instanceId, m]));
  return rows.map((row) => ({ row, meta: byId.get(row.id) ?? emptyMeta(row.id) }));
}

/** Todas las palabras deben aparecer, en cualquier orden y sin acentos. */
export function matchesQuery({ row, meta }: LibraryItem, query: string): boolean {
  const text = plain([row.name, row.minecraftVersion, row.loaderType, meta.groupName, meta.notes].join(" "));
  return plain(query)
    .split(/\s+/)
    .every((w) => text.includes(w));
}

export function sortItems(items: LibraryItem[], sort: LibrarySort, sizes: Record<string, number> = {}): LibraryItem[] {
  const by = {
    name: (a: LibraryItem, b: LibraryItem) => a.row.name.localeCompare(b.row.name, locale(), { numeric: true }),
    recent: (a: LibraryItem, b: LibraryItem) => (b.row.lastPlayedAt ?? "").localeCompare(a.row.lastPlayedAt ?? ""),
    created: (a: LibraryItem, b: LibraryItem) => b.row.createdAt.localeCompare(a.row.createdAt),
    size: (a: LibraryItem, b: LibraryItem) => (sizes[b.row.id] ?? 0) - (sizes[a.row.id] ?? 0),
    version: (a: LibraryItem, b: LibraryItem) =>
      b.row.minecraftVersion.localeCompare(a.row.minecraftVersion, locale(), { numeric: true }),
  }[sort];
  return [...items].sort((a, b) => Number(b.meta.favorite) - Number(a.meta.favorite) || by(a, b) || a.row.name.localeCompare(b.row.name));
}

/** Grupos por orden alfabético; lo que no tiene grupo, al final y sin título. */
export function groupItems(items: LibraryItem[]): LibraryGroup[] {
  const groups = new Map<string, LibraryItem[]>();
  for (const i of items) {
    const name = i.meta.groupName.trim();
    groups.set(name, [...(groups.get(name) ?? []), i]);
  }
  return [...groups]
    .map(([name, list]) => ({ name, items: list }))
    .sort((a, b) => Number(!a.name) - Number(!b.name) || a.name.localeCompare(b.name, locale(), { numeric: true }));
}

export const groupNames = (items: LibraryItem[]): string[] =>
  groupItems(items)
    .map((g) => g.name)
    .filter(Boolean);
