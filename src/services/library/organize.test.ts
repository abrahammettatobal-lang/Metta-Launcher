import { describe, expect, it } from "vitest";
import type { InstanceRow } from "../bridge";
import { emptyMeta } from "../api/library";
import { groupItems, groupNames, joinMeta, matchesQuery, sortItems } from "./organize";

const row = (id: string, over: Partial<InstanceRow> = {}): InstanceRow => ({
  id,
  name: id,
  minecraftVersion: "1.21.1",
  loaderType: "fabric",
  loaderVersion: "0.16",
  instancePath: "instances/" + id,
  icon: "default",
  minRamMb: 1024,
  maxRamMb: 4096,
  javaPath: null,
  jvmArgs: "",
  gameArgs: "",
  gameResolution: null,
  customClientJar: null,
  lastPlayedAt: null,
  createdAt: "2026-01-01",
  updatedAt: "2026-01-01",
  ...over,
});
const names = (list: { row: InstanceRow }[]) => list.map((i) => i.row.name);

const items = joinMeta(
  [
    row("Creación 10", { minecraftVersion: "1.9.4", lastPlayedAt: "2026-05-01", createdAt: "2026-03-01" }),
    row("Creación 2", { minecraftVersion: "1.21.8", lastPlayedAt: "2026-06-01", loaderType: "forge" }),
    row("Aventura", { minecraftVersion: "1.20.1" }),
  ],
  [
    { ...emptyMeta("Aventura"), favorite: true, groupName: "Con amigos", notes: "semilla 99" },
    { ...emptyMeta("ya-borrada"), groupName: "Fantasma" },
  ],
);

describe("biblioteca", () => {
  it("busca sin acentos, por varias palabras y en las notas", () => {
    const find = (q: string) => names(items.filter((i) => matchesQuery(i, q)));
    expect(find("creacion")).toHaveLength(2);
    expect(find("FORGE 1.21")).toEqual(["Creación 2"]);
    expect(find("amigos semilla")).toEqual(["Aventura"]);
    expect(find("  ")).toHaveLength(3);
  });
  it("los favoritos van primero y los números se ordenan bien", () => {
    expect(names(sortItems(items, "name"))).toEqual(["Aventura", "Creación 2", "Creación 10"]);
    expect(names(sortItems(items, "recent"))).toEqual(["Aventura", "Creación 2", "Creación 10"]);
    expect(names(sortItems(items, "version"))).toEqual(["Aventura", "Creación 2", "Creación 10"]);
    expect(names(sortItems(items, "size", { "Creación 10": 5 }))).toEqual(["Aventura", "Creación 10", "Creación 2"]);
  });
  it("agrupa y deja lo suelto al final", () => {
    expect(groupItems(items).map((g) => [g.name, g.items.length])).toEqual([
      ["Con amigos", 1],
      ["", 2],
    ]);
    expect(groupNames(items)).toEqual(["Con amigos"]);
  });
});
