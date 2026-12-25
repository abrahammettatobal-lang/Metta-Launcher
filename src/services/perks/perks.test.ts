import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import type { Perks } from "../api/perks";
import { ALL_PERKS, missing, phrases, PRESETS, setPerk } from "./perks";

const none: Perks = { on: [], magnet: 6, kit: [], welcome: "", undo: [] };

describe("comodidades", () => {
  it("están todas las que sabe hacer el programa, una sola vez", () => {
    const rust = readFileSync("src-tauri/src/perks.rs", "utf8");
    const list = /pub enum Perk \{([^}]+)\}/.exec(rust)![1]!.match(/\w+/g)!.map((n) => n[0]!.toLowerCase() + n.slice(1));
    expect(ALL_PERKS.map((p) => p.id).sort()).toEqual(list.sort());
    for (const p of PRESETS) for (const id of p.on) expect(list).toContain(id);
  });

  it("lo que se escribe en el chat existe de verdad", () => {
    const rust = readFileSync("src-tauri/src/perks.rs", "utf8");
    for (const s of ALL_PERKS.flatMap((p) => p.say ?? [])) expect(rust).toMatch(new RegExp(`c\\.(button|switch)\\("${s.text.replace("/trigger ", "")}"`));
  });

  it("encender y apagar no repite nada", () => {
    const on = setPerk(setPerk(none, "home", true), "home", true);
    expect(on.on).toEqual(["home"]);
    expect(phrases(on)).toHaveLength(2);
    expect(setPerk(on, "home", false).on).toEqual([]);
  });

  it("avisa de lo que falta por rellenar", () => {
    expect(missing({ ...none, on: ["kit", "welcome"] })).toHaveLength(2);
    expect(missing({ ...none, on: ["kit", "welcome"], welcome: "Hola", kit: [{ item: "minecraft:bread", count: 1 }] })).toEqual([]);
    expect(missing(none)).toEqual([]);
  });
});
