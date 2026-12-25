import { describe, expect, it } from "vitest";
import { clearSolidHat } from "../minecraft/skinManager";
import { blank, pixel, samePicture, type Color } from "../textures/pixels";
import { faces, mirrored, PARTS, pick, rectOf, SIDES, whereIs, LAYERS, type View } from "./model";
import { BASIC, changeModel, dab, dress, fillFace, guessModel, holes, inks, plug, reach } from "./skin";
import { parseSkins } from "./wardrobe";

const RED: Color = [200, 0, 0, 255];
const front: View = { yaw: 0, pitch: 0, swing: 0, scale: 10, x: 200, y: 200 };

describe("muñeco 3D", () => {
  it("ninguna cara pisa a otra en la imagen", () => {
    for (const model of ["classic", "slim"] as const) {
      const seen = new Set<string>();
      for (const { id } of PARTS)
        for (const layer of LAYERS)
          for (const side of SIDES) {
            const [u, v, w, h] = rectOf(id, side, layer, model);
            for (let y = v; y < v + h; y++)
              for (let x = u; x < u + w; x++) {
                expect(x < 64 && y < 64 && !seen.has(`${x},${y}`)).toBe(true);
                seen.add(`${x},${y}`);
                expect(whereIs(x, y, model)).toMatchObject({ part: id, side, layer });
              }
          }
    }
    expect(whereIs(63, 0, "classic")).toBeNull();
  });
  it("de frente se ven seis caras y cada punto cae en su píxel", () => {
    const list = faces("classic", front, new Set(), ["base"]);
    expect(list).toHaveLength(6);
    expect(list.every((f) => f.side === "front")).toBe(true);
    // Arriba a la izquierda de la cara: 4 unidades a la izquierda y 16 por encima del centro.
    expect(pick(list, 200 - 39, 200 - 159, "base")).toEqual({ part: "head", side: "front", layer: "base", x: 8, y: 8 });
    expect(pick(list, 200 + 39, 200 - 81, "base")).toMatchObject({ part: "head", x: 15, y: 15 });
    // Su brazo derecho queda a nuestra izquierda.
    expect(pick(list, 200 - 75, 200, "base")?.part).toBe("rightArm");
    expect(pick(list, 5, 5, "base")).toBeNull();
    expect(pick(list, 200, 200, "outer")).toBeNull();
  });
  it("por detrás la imagen sigue al derecho", () => {
    const list = faces("classic", { ...front, yaw: 180 }, new Set(), ["base"]);
    expect(list.every((f) => f.side === "back")).toBe(true);
    expect(pick(list, 200 - 39, 200 - 159, "base")).toMatchObject({ side: "back", x: 24, y: 8 });
    expect(pick(list, 200 - 75, 200, "base")?.part).toBe("leftArm");
  });
  it("lo de delante tapa lo de detrás", () => {
    const side = faces("classic", { ...front, yaw: 90 }, new Set(), ["base"]);
    expect(pick(side, 200, 200, "base")).toMatchObject({ part: "rightArm", side: "right" });
    const hidden = faces("classic", { ...front, yaw: 90 }, new Set(["rightArm"]), ["base"]);
    expect(pick(hidden, 200, 200, "base")).toMatchObject({ part: "body", side: "right" });
    const above = faces("classic", { ...front, pitch: 89 }, new Set(), ["base"]);
    expect(pick(above, 200, 200, "base")).toMatchObject({ part: "head", side: "top" });
  });
  it("el espejo cruza de un lado a otro y vuelve", () => {
    for (const model of ["classic", "slim"] as const)
      for (let y = 0; y < 64; y++)
        for (let x = 0; x < 64; x++) {
          const h = whereIs(x, y, model);
          if (h) expect(mirrored(mirrored(h, model), model)).toEqual(h);
        }
    expect(mirrored(whereIs(8, 8, "classic")!, "classic")).toMatchObject({ part: "head", side: "front", x: 15, y: 8 });
    expect(mirrored(whereIs(40, 20, "classic")!, "classic")).toMatchObject({ part: "leftArm", side: "left", x: 43, y: 52 });
  });
});

describe("skins", () => {
  it("el pincel no se sale de la cara", () => {
    const hit = whereIs(8, 8, "classic")!;
    const p = dab(blank(64, 64), hit, RED, 3, true, "classic");
    let n = 0;
    for (let i = 3; i < p.data.length; i += 4) if (p.data[i]) n++;
    expect(n).toBe(8);
    expect(pixel(p, 7, 8)[3]).toBe(0);
    expect(pixel(p, 15, 9)).toEqual(RED);
  });
  it("el pincel avisa de lo que va a tocar", () => {
    expect(reach(whereIs(15, 15, "classic")!, 3, "classic").map((h) => [h.x, h.y])).toEqual([[14, 14], [15, 14], [14, 15], [15, 15]]);
  });
  it("las muestras no repiten tonos casi iguales", () => {
    const list = inks(dress(BASIC, "classic"));
    expect(list.length).toBeGreaterThan(12);
    expect(list.length).toBeLessThanOrEqual(24);
    for (const [i, a] of list.entries()) for (const b of list.slice(i + 1)) expect(Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])).toBeGreaterThanOrEqual(36);
  });
  it("vacía el gorro macizo de las skins antiguas, como el juego", () => {
    const solid = blank(64, 64);
    solid.data.fill(255);
    clearSolidHat(solid);
    expect([pixel(solid, 40, 8)[3], pixel(solid, 40, 20)[3], pixel(solid, 10, 8)[3]]).toEqual([0, 255, 255]);
    const cut = blank(64, 64);
    cut.data.fill(255);
    cut.data[(31 * 64 + 63) * 4 + 3] = 0;
    clearSolidHat(cut);
    expect(pixel(cut, 40, 8)[3]).toBe(255);
  });
  it("el armario ignora lo que no entiende", () => {
    const ok = { id: "a", name: "A", model: "slim", png: "x", at: "" };
    expect(parseSkins(JSON.stringify([ok, null, { id: 1 }, { ...ok, model: "raro" }]))).toEqual([ok]);
    expect([parseSkins("{"), parseSkins(null), parseSkins("{}")]).toEqual([[], [], []]);
  });
  it("el bote llena solo su cara", () => {
    const p = fillFace(blank(64, 64), whereIs(20, 20, "classic")!, RED, false, "classic");
    expect(p.data.filter((v, i) => i % 4 === 3 && v).length).toBe(8 * 12);
    expect(fillFace(p, whereIs(20, 20, "classic")!, RED, false, "classic")).toBe(p);
  });
  it("la persona de partida está completa en los dos modelos", () => {
    for (const model of ["classic", "slim"] as const) {
      const p = dress({ ...BASIC, longHair: true }, model);
      expect(holes(p, model)).toBe(0);
      expect(guessModel(p)).toBe(model);
    }
    expect(holes(blank(64, 64), "classic")).toBe(1632);
    expect(holes(plug(blank(64, 64), RED, "slim"), "slim")).toBe(0);
  });
  it("cambia de brazos sin huecos", () => {
    const wide = dress(BASIC, "classic");
    const slim = changeModel(wide, "classic", "slim");
    expect([holes(slim, "slim"), guessModel(slim)]).toEqual([0, "slim"]);
    const again = changeModel(slim, "slim", "classic");
    expect([holes(again, "classic"), guessModel(again)]).toEqual([0, "classic"]);
    expect(changeModel(wide, "classic", "classic")).toBe(wide);
    // Lo que no son brazos no cambia.
    expect(samePicture(again, wide)).toBe(false);
    expect(pixel(again, 10, 12)).toEqual(pixel(wide, 10, 12));
  });
});
