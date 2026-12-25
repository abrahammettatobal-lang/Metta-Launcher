import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fieldsFor, inBlock, KINDS, kindsFor, optionsFor, startOf, type Values } from "./builder";
import { CHAT_LIMIT, has, move, put, remove, tidyCommand, type Favourite } from "./favourites";

const make = (id: string, version: string, change: Values = {}) => {
  const k = KINDS.find((x) => x.id === id)!;
  return k.make(version, { ...startOf(k), ...change });
};

describe("crear comandos", () => {
  it("escribe lo que entiende cada versión", () => {
    expect(make("give", "1.21.11", { name: "Mi pico", item: "minecraft:iron_pickaxe" })).toBe('/give @s minecraft:iron_pickaxe[custom_name="Mi pico"]');
    expect(make("summon", "1.21.11")).toBe("/summon minecraft:cat");
    expect(make("summon", "1.20.1", { name: "Nube", still: true })).toContain("NoAI:1b");
    expect(make("self", "1.21.1")).toBe("/attribute @s minecraft:generic.scale base set 2");
    expect(make("self", "1.21.11", { what: "movement_speed", times: 3, who: "@a" })).toBe("/execute as @a at @s run attribute @s minecraft:movement_speed base set 0.3");
    expect(make("locate", "1.21.11")).toBe("/locate structure #minecraft:village");
    expect(make("firework", "1.20.1")).toContain("Fireworks:{Explosions:[{Type:1b,Colors:[I;16733525]");
    expect(kindsFor("1.18.2").map((k) => k.id)).not.toContain("sign");
  });

  it("reparte la zona alrededor de quien lo escribe", () => {
    expect(make("fill", "1.21.11", { wide: 9, high: 5, deep: 9 })).toBe("/fill ~-4 ~-1 ~-4 ~4 ~3 ~4 minecraft:stone_bricks hollow");
    expect(make("fill", "1.21.11", { wide: 1, high: 1, deep: 2, mode: "", air: true })).toBe("/fill ~ ~-1 ~ ~ ~-1 ~1 minecraft:air");
    const fill = KINDS.find((k) => k.id === "fill")!;
    expect(fill.problem!({ ...startOf(fill), wide: 100, high: 100, deep: 100 })).toContain("32.768");
    expect(fill.problem!(startOf(fill))).toBeNull();
  });

  it("un nombre de jugador no puede colar otro comando", () => {
    expect(make("mode", "1.21.11", { who: "name", player: "Eva run op x" })).toBe("/gamemode creative Evarunopx");
    expect(make("mode", "1.21.11", { who: "name", player: "" })).toBe("/gamemode creative @s");
  });

  it("las opciones de inicio existen y todo cabe en el chat", () => {
    for (const k of KINDS) {
      const v = startOf(k);
      for (const f of k.fields) if (f.kind === "choice") expect(f.options.map((o) => o.value), `${k.id}.${f.key}`).toContain(f.start);
      expect(k.make("1.21.11", v).length, k.id).toBeLessThanOrEqual(CHAT_LIMIT);
      expect(fieldsFor(k, "1.21.11", v).length).toBeGreaterThan(0);
    }
  });

  /** Cada opción de cada comando, para que las lea el juego: METTA_CMDS=archivo. */
  it.runIf(process.env.METTA_CMDS)("se vuelcan para la prueba con el juego", () => {
    const version = "1.21.11";
    const out: string[] = [];
    for (const k of kindsFor(version)) {
      const base = { ...startOf(k), name: 'Señor "Ñu" \\ §cRojo', text: 'Hola "a" \\ todos' } as Values;
      const all: Values[] = [startOf(k), base];
      for (const f of k.fields) {
        for (const o of optionsFor(f, version)) all.push({ ...base, [f.key]: o.value, player: "Eva" });
        if (f.kind === "switch") all.push({ ...base, [f.key]: !f.start });
        if (f.kind === "number") all.push({ ...base, [f.key]: f.min }, { ...base, [f.key]: f.max });
      }
      for (const v of all) {
        const c = k.make(version, v);
        out.push(`${k.id}\t${c.slice(1)}`, `${k.id}-bloque\t${inBlock(version, c, true).slice(1)}`);
      }
    }
    writeFileSync(process.env.METTA_CMDS!, `${[...new Set(out)].join("\n")}\n`);
  });
});

describe("comandos favoritos", () => {
  const list: Favourite[] = [{ text: "/seed", name: "Semilla" }, { text: "/time set day", name: "De día" }];
  it("se añaden, cambian y ordenan sin repetirse", () => {
    expect(put(list, { text: "weather clear", name: " Sol " })).toHaveLength(3);
    expect(put(list, { text: "/seed", name: "Otra" })).toEqual([{ text: "/seed", name: "Otra" }, list[1]]);
    // Al editar uno hasta dejarlo igual que otro, queda uno solo.
    expect(put(list, { text: "/seed", name: "x" }, "/time set day")).toEqual([{ text: "/seed", name: "x" }]);
    expect(put(list, { text: " / ", name: "" })).toBe(list);
    expect(move(list, "/seed", 1).map((f) => f.text)).toEqual(["/time set day", "/seed"]);
    expect(move(list, "/seed", -1)).toBe(list);
    expect(has(remove(list, "/seed"), "/seed")).toBe(false);
  });
  it("un comando pegado de internet queda en una línea", () => {
    expect(tidyCommand("  give @s\n  minecraft:stone ")).toBe("/give @s minecraft:stone");
    expect(tidyCommand("")).toBe("");
  });
});
