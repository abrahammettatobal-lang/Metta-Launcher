import { describe, expect, it } from "vitest";
import { blank, CLEAR, fill, flip, fromHex, line, NO_TONE, paint, palette, pixel, push, redo, replaceColor, resize, rotate, samePicture, start, tint, toHex, tone, undo, type Color, type Picture } from "./pixels";

const RED: Color = [200, 40, 40, 255];
const BLUE: Color = [40, 40, 200, 255];
/** Dibujo a partir de letras: r, b o punto. */
const draw = (...rows: string[]): Picture => {
  let p = blank(rows[0]!.length, rows.length);
  rows.forEach((row, y) => [...row].forEach((c, x) => c !== "." && (p = paint(p, [{ x, y }], c === "r" ? RED : BLUE))));
  return p;
};
const show = (p: Picture) =>
  Array.from({ length: p.height }, (_, y) => Array.from({ length: p.width }, (_, x) => { const c = pixel(p, x, y); return !c[3] ? "." : c[0] > c[2] ? "r" : "b"; }).join(""));

describe("píxeles", () => {
  it("un trazo no deja huecos y no se sale", () => {
    expect(line({ x: 0, y: 0 }, { x: 3, y: 1 })).toHaveLength(4);
    expect(line({ x: 2, y: 2 }, { x: 2, y: 2 })).toEqual([{ x: 2, y: 2 }]);
    expect(show(paint(blank(3, 2), [{ x: 2, y: 1 }, { x: 9, y: 9 }], RED, 2))).toEqual(["...", "..r"]);
  });
  it("el espejo pinta a los dos lados", () => expect(show(paint(blank(4, 1), [{ x: 0, y: 0 }], RED, 1, true))).toEqual(["r..r"]));
  it("el bote rellena solo la zona que toca", () => {
    const p = draw("r.r", "rrr", ".r.");
    expect(show(fill(p, { x: 0, y: 0 }, BLUE))).toEqual(["b.b", "bbb", ".b."]);
    expect(show(fill(p, { x: 0, y: 2 }, BLUE))).toEqual(["r.r", "rrr", "br."]);
    expect(fill(p, { x: 0, y: 0 }, RED)).toBe(p);
    expect(fill(p, { x: -1, y: 0 }, RED)).toBe(p);
  });
  it("cambia un color en todas partes", () => {
    expect(show(replaceColor(draw("r.r", "b.r"), RED, BLUE))).toEqual(["b.b", "b.b"]);
    expect(show(replaceColor(draw("r.r"), RED, CLEAR))).toEqual(["..."]);
  });
  it("saca los colores que se usan, de oscuro a claro", () => {
    expect(palette(draw("rrb", "..."))).toEqual([BLUE, RED]);
    expect(palette(draw("rrb"), 1)).toEqual([RED]);
  });
  it("cambia el tono sin tocar lo transparente", () => {
    const p = draw("r.");
    expect(tone(p, NO_TONE)).toBe(p);
    const blue = pixel(tone(p, { ...NO_TONE, hue: -120 }), 0, 0);
    expect(blue[2]).toBeGreaterThan(blue[0]);
    expect(pixel(tone(p, { ...NO_TONE, saturation: -100 }), 0, 0).slice(0, 3)).toEqual([120, 120, 120]);
    expect(pixel(tone(p, { ...NO_TONE, light: 100 }), 0, 0)).toEqual([255, 255, 255, 255]);
    expect(pixel(tone(p, { ...NO_TONE, light: 50 }), 1, 0)[3]).toBe(0);
    const t = pixel(tint(p, BLUE), 0, 0);
    expect(t).toEqual(BLUE);
  });
  it("gira, voltea y cambia de tamaño", () => {
    const p = draw("rb", "..");
    expect(show(flip(p))).toEqual(["br", ".."]);
    expect(show(flip(p, true))).toEqual(["..", "rb"]);
    expect(show(rotate(p))).toEqual([".r", ".b"]);
    expect(samePicture(rotate(rotate(rotate(rotate(p)))), p)).toBe(true);
    expect(show(resize(p, 4, 4))).toEqual(["rrbb", "rrbb", "....", "...."]);
    expect(samePicture(resize(resize(p, 4, 4), 2, 2), p)).toBe(true);
    expect(rotate(draw("rb"))).toEqual(draw("rb"));
  });
  it("lee y escribe colores", () => {
    expect(toHex(RED)).toBe("#c82828");
    expect(fromHex("#C82828")).toEqual(RED);
    expect(fromHex("rojo")).toBeNull();
  });
  it("deshace y rehace", () => {
    const [a, b, c] = [draw("r."), draw("rb"), draw("bb")];
    let h = push(push(start(a), b), c);
    expect(push(h, draw("bb"))).toBe(h);
    h = undo(undo(undo(h)));
    expect(h.now).toBe(a);
    h = redo(h);
    expect(h.now).toBe(b);
    expect(push(h, a).future).toEqual([]);
  });
});
