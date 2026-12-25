import { describe, expect, it } from "vitest";
import type { Found, StoredItem } from "../api/finder";
import { distance, findThings, placeName, totals } from "./finder";

const names = {
  "block.minecraft.chest": "Cofre",
  "item.minecraft.diamond": "Diamante",
  "item.minecraft.diamond_sword": "Espada de diamante",
  "item.minecraft.enchanted_book": "Libro encantado",
  "enchantment.minecraft.mending": "Reparación",
  "entity.minecraft.wolf": "Lobo",
  "entity.minecraft.zombie": "Zombi",
  "entity.minecraft.chest_minecart": "Vagoneta con cofre",
};
const item = (id: string, count: number, over: Partial<StoredItem> = {}): StoredItem => ({ id: `minecraft:${id}`, count, name: null, enchantments: [], inside: null, ...over });
const place = (kind: Found["kind"], id: string, over: Partial<Found> = {}): Found => ({ kind, id: `minecraft:${id}`, at: [3, 64, 4], dimension: "minecraft:overworld", name: null, text: null, owner: null, items: [], ...over });
const world = [
  place("container", "chest", { items: [item("diamond", 3), item("bread", 10)] }),
  place("container", "chest_minecart", { items: [item("diamond", 20), item("diamond_sword", 1, { name: "Colmillo" })] }),
  place("container", "chest", { items: [item("enchanted_book", 1, { enchantments: [["minecraft:mending", 1]] })] }),
  place("pet", "wolf", { name: "Toby", owner: "Eva" }),
  place("sign", "sign", { text: "Mina de Íker" }),
  place("spawner", "zombie"),
  place("unopened", "chest"),
];
const search = (group: Parameters<typeof findThings>[1], text: string) => findThings(world, group, text, names);

describe("buscar en el mundo", () => {
  it("encuentra objetos y ordena por cantidad", () => {
    const hits = search("items", "diamante");
    expect(hits.map((h) => h.count)).toEqual([21, 3]);
    expect(totals(hits)).toEqual([["minecraft:diamond", 23], ["minecraft:diamond_sword", 1]]);
  });
  it("entiende tildes, nombres propios y encantamientos", () => {
    expect(search("items", "reparacion")).toHaveLength(1);
    expect(search("items", "colmillo")[0].items[0].id).toBe("minecraft:diamond_sword");
    expect(search("items", "bread")).toHaveLength(1);
    expect(search("signs", "iker")).toHaveLength(1);
    expect(search("creatures", "eva toby")).toHaveLength(1);
    expect(search("items", "netherita")).toEqual([]);
  });
  it("sin texto lo enseña todo de ese tipo", () => {
    expect(search("items", " ")).toHaveLength(3);
    expect(search("unopened", "")).toHaveLength(1);
  });
  it("pone nombre a cada sitio", () => {
    expect(world.map((f) => placeName(names, f))).toEqual(["Cofre", "Vagoneta con cofre", "Cofre", "Toby", "Sign", "Zombi", "Cofre"]);
    expect(placeName(names, place("container", "item"))).toBe("Tirado en el suelo");
  });
  it("mide la distancia", () => expect(distance(world[0], 0, 0)).toBe(5));
});
