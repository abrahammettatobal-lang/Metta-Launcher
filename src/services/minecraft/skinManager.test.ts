import { beforeEach, describe, expect, it, vi } from "vitest";

const disk = vi.hoisted(() => new Map<string, string>());
const packs = vi.hoisted(() => [] as unknown[]);
vi.mock("../bridge", () => ({
  pathExists: async (p: string) => [...disk.keys()].some((k) => k === p || k.startsWith(p + "/")),
  writeTextFile: async (p: string, t: string) => void disk.set(p, t),
  removeDirRecursive: async (p: string) => {
    for (const k of [...disk.keys()]) if (k.startsWith(p + "/")) disk.delete(k);
  },
  settingGet: async () => null,
  settingSet: async () => {},
  mkdirAllCmd: async () => {},
  writeBinaryFile: async () => {},
}));
vi.mock("../api/content", () => ({ setSkinPack: async (...args: unknown[]) => void packs.push(args) }));
import { applySavedOfflineSkin, skinFilesFor } from "./skinManager";

describe("la skin según la versión", () => {
  it("usa los archivos que conoce cada juego", () => {
    const at = (list: string[]) => list.map(skinFilesFor);
    expect(new Set(at(["b1.7.3", "a1.2.6", "1.2.5", "1.5.2", "13w16a"]))).toEqual(new Set(["textura"]));
    expect(new Set(at(["1.6.1", "1.6.4", "1.7.10", "13w36a"]))).toEqual(new Set(["clásica"]));
    expect(new Set(at(["1.8", "1.8.9", "1.12.2", "1.19.2", "1.19", "14w02a"]))).toEqual(new Set(["doble"]));
    expect(new Set(at(["1.19.3", "1.20", "1.21.11", "22w45a", "26.1", "25w14craftmine"]))).toEqual(new Set(["todas"]));
  });
});

describe("al cambiar de cuenta", () => {
  beforeEach(() => {
    disk.clear();
    packs.length = 0;
    disk.set("i/resourcepacks/MettaSkin/pack.mcmeta", "{}");
  });
  it("retira la skin que se puso sola", async () => {
    disk.set("i/resourcepacks/MettaSkin/.metta-auto", "");
    await applySavedOfflineSkin(null, "i", "1.21.11");
    expect([disk.size, packs]).toEqual([0, [["i", "1.21.11", false]]]);
  });
  it("respeta la que se instaló a mano", async () => {
    await applySavedOfflineSkin("sin-skin", "i", "1.8.9");
    expect([disk.size, packs]).toEqual([1, []]);
  });
});
