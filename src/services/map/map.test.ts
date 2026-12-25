import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readTile, TILE } from "../api/map";
import { loadMarks, saveMarks, type Mark } from "./marks";
import { gameName } from "../game/gameFiles";
import { dimensionName, STRUCTURES, structureKind, structureName } from "./places";
import { slimeRegion } from "./slime";
import { fit, otherSide, parseCoordinates, ruler, toScreen, toWorld, visibleRegions, zoomAt } from "./viewport";

const size = { width: 800, height: 600 };

describe("vista del mapa", () => {
  it("convierte entre pantalla y mundo en los dos sentidos", () => {
    const v = { x: -120, z: 55, scale: 2 };
    const at = toWorld(v, size, 10, 590);
    expect(toScreen(v, size, at.x, at.z)).toEqual({ px: 10, py: 590 });
  });
  it("al acercar, el punto bajo el cursor no se mueve", () => {
    const v = { x: 100, z: 200, scale: 1 };
    const before = toWorld(v, size, 700, 50);
    const after = toWorld(zoomAt(v, size, 700, 50, 1.7), size, 700, 50);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.z).toBeCloseTo(before.z);
    expect(zoomAt(v, size, 0, 0, 1e9).scale).toBe(16);
  });
  it("solo pide regiones que existen, empezando por el centro", () => {
    const known = new Set(["0,0", "-1,0", "5,5"]);
    expect(visibleRegions({ x: -100, z: 100, scale: 1 }, size, known)).toEqual([[-1, 0], [0, 0]]);
  });
  it("encuadra todo el mundo", () => {
    const v = fit([[-2, 0], [1, 0]], size);
    expect([v.x, v.z]).toEqual([0, 256]);
    expect(toScreen(v, size, -1024, 0).px).toBeGreaterThan(0);
    expect(fit([], size)).toEqual({ x: 0, z: 0, scale: 1 });
  });
  it("la regla usa números redondos", () => {
    for (const s of [1 / 32, 0.3, 1, 7, 16]) {
      const r = ruler(s);
      expect(r.px).toBeLessThanOrEqual(130);
      expect(/^[125]0*$/.test(String(r.blocks))).toBe(true);
    }
  });
  it("entiende coordenadas escritas de varias formas", () => {
    expect(parseCoordinates("120 -340")).toEqual({ x: 120, z: -340 });
    expect(parseCoordinates("/tp 1.5 64 −20")).toEqual({ x: 1.5, z: -20 });
    for (const bad of ["", "12", "1 2 3 4", "99999999 0", "hola"]) expect(parseCoordinates(bad)).toBeNull();
  });
  it("calcula dónde sale un portal", () => {
    expect(otherSide("minecraft:overworld", -9, 800)).toMatchObject({ x: -2, z: 100 });
    expect(otherSide("minecraft:the_nether", -2, 100)).toMatchObject({ x: -16, z: 800 });
    expect(otherSide("minecraft:the_end", 1, 1)).toBeNull();
  });
});

describe("chunks de slime", () => {
  it("coincide con Java", () => {
    const count = (seed: string) => slimeRegion(seed, -1, 0).reduce((a, b) => a + b, 0);
    const first = (seed: string) => [...slimeRegion(seed, -1, 0)].flatMap((v, i) => (v ? [i] : [])).slice(0, 6);
    // Valores calculados con java.util.Random.
    expect([count("0"), first("0")]).toEqual([99, [2, 10, 18, 20, 21, 24]]);
    expect([count("-5098478413284688206"), first("-5098478413284688206")]).toEqual([95, [12, 24, 25, 49, 55, 72]]);
  });
});

describe("nombres", () => {
  it("cada estructura cae en su grupo", () => {
    expect(structureKind("minecraft:village_plains").key).toBe("village");
    expect(structureKind("Village").key).toBe("village");
    expect(structureKind("minecraft:ruined_portal_desert").key).toBe("portal");
    expect(structureKind("mimod:torre").key).toBe("other");
    expect(new Set(STRUCTURES.map((s) => s.key)).size).toBe(STRUCTURES.length);
  });
  it("usa el nombre oficial y si no uno legible", () => {
    const names = { "block.minecraft.stone": "Piedra" };
    expect(gameName(names, "block", "minecraft:stone")).toBe("Piedra");
    expect(gameName(names, "block", "mimod:stone")).toBe("Stone");
    expect(structureName("minecraft:ruined_portal_ocean")).toBe("Portal en ruinas");
    expect(structureName("mimod:gran_torre")).toBe("Gran torre");
    expect(dimensionName("mimod:cueva/honda")).toBe("Cueva honda");
  });
});

describe("respuesta del motor", () => {
  it("separa las estructuras de la imagen", () => {
    const text = new TextEncoder().encode('[{"id":"minecraft:igloo","x":1,"z":2}]');
    const raw = new Uint8Array(4 + text.length + TILE * TILE * 4);
    new DataView(raw.buffer).setUint32(0, text.length, true);
    raw.set(text, 4);
    raw[4 + text.length] = 77;
    const t = readTile(raw.buffer);
    expect(t.structures[0].x).toBe(1);
    expect([t.pixels[0], t.pixels.length]).toEqual([77, TILE * TILE * 4]);
  });
});

describe("marcadores", () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());
  const mark: Mark = { id: "a", name: "Casa", x: 1, z: 2, y: 64, dimension: "minecraft:overworld", color: "#fff" };
  it("se guardan por mundo y se descarta lo que no se entiende", () => {
    saveMarks("/a", [mark]);
    expect(loadMarks("/a")).toEqual([mark]);
    expect(loadMarks("/b")).toEqual([]);
    store.set("metta-map:/a", JSON.stringify([mark, { id: 3 }, null]));
    expect(loadMarks("/a")).toEqual([mark]);
    store.set("metta-map:/a", "{roto");
    expect(loadMarks("/a")).toEqual([]);
    saveMarks("/a", []);
    expect(store.size).toBe(0);
  });
});
