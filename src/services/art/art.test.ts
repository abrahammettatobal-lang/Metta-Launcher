import { describe, expect, it } from "vitest";
import type { Song } from "../api/art";
import { givePainting, giveSong, lengthText, nextDisc, pixels, place, sizesFor, titleFrom } from "./art";

describe("cuadros propios", () => {
  it("propone tamaños con la forma de la foto", () => {
    expect(sizesFor(1920, 1080)).toEqual([[2, 1], [3, 2], [4, 2], [6, 3], [8, 5]]);
    expect(sizesFor(1000, 1000)[0]).toEqual([1, 1]);
    expect(sizesFor(600, 800)).toContainEqual([3, 4]);
    expect(sizesFor(4000, 100)).toEqual([[8, 1]]);
  });

  it("recorta por el centro, o por donde se le diga", () => {
    const wide = { w: 400, h: 100 };
    expect(place(wide, { w: 64, h: 64 }, "cover").from).toEqual({ x: 150, y: 0, w: 100, h: 100 });
    expect(place(wide, { w: 64, h: 64 }, "cover", 0).from.x).toBe(0);
    expect(place(wide, { w: 64, h: 64 }, "cover", 1).from.x).toBe(300);
    expect(place(wide, { w: 64, h: 64 }, "contain").to).toEqual({ x: 0, y: 24, w: 64, h: 16 });
    expect(place(wide, { w: 64, h: 64 }, "stretch").to).toEqual({ x: 0, y: 0, w: 64, h: 64 });
  });

  it("nunca pasa de 2048 puntos ni baja de lo que usa el juego", () => {
    expect(pixels(2, 1, 64)).toEqual({ w: 128, h: 64 });
    expect(pixels(16, 16, 128)).toEqual({ w: 2048, h: 2048 });
    expect(pixels(16, 1, 16)).toEqual({ w: 256, h: 16 });
  });

  it("nombres y duraciones", () => {
    expect(titleFrom("mi_foto-de.gato.png")).toBe("Mi foto de gato");
    expect(titleFrom(".png")).toBe("Sin nombre");
    expect(lengthText(59.6)).toBe("1:00");
    expect(lengthText(185)).toBe("3:05");
  });

  it("la orden para conseguirlos cambia con la versión", () => {
    const p = { id: "gato", name: "Gato", author: "", width: 1, height: 1 };
    const s: Song = { id: "x", name: "X", author: "", seconds: 1, disc: "minecraft:music_disc_13" };
    expect(givePainting("1.21.11", p)).toBe('/give @s minecraft:painting[painting/variant="metta_arte:gato"]');
    expect(givePainting("1.21.1", p)).toContain("entity_data={id:");
    expect(giveSong("1.21.1", s)).toContain('{song:"metta_arte:x"}');
    expect(nextDisc(["minecraft:music_disc_13", "minecraft:music_disc_cat"], [s])).toBe("minecraft:music_disc_cat");
    expect(nextDisc([], [])).toBe("minecraft:music_disc_cat");
  });
});
