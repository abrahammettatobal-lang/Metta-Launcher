import { describe as group, expect, it } from "vitest";
import type { Goal } from "../api/goals";
import { changeKind, choices, describe, emptyGoal, fromRaw, goalProblem, KINDS, layout, MARKS, markOf, nextId, pictureOf, removeGoal, toRaw, under } from "./goals";
import { fromPack, PACKS } from "./packs";

const names = {
  "item.minecraft.diamond": "Diamante", "item.minecraft.bread": "Pan", "block.minecraft.stone": "Piedra", "entity.minecraft.zombie": "Zombi",
  "entity.minecraft.cow": "Vaca", "entity.minecraft.wolf": "Lobo", "biome.minecraft.plains": "Llanura", "item.minecraft.stick": "Palo",
};
const items = ["diamond", "bread", "stone", "stick", "zombie_spawn_egg", "cow_spawn_egg", "wolf_spawn_egg", "chest", "map"].map((i) => `minecraft:${i}`);
const goal = (id: string, after: string | null = null, extra: Partial<Goal> = {}): Goal => ({ ...emptyGoal([]), id, after, ...extra });

group("retos propios", () => {
  it("cada tipo ofrece solo lo que le vale", () => {
    const of = (w: Parameters<typeof choices>[0]) => choices(w, items, ["minecraft:plains"], names).map((c) => c.name);
    expect(of("block")).toEqual(["Piedra"]);
    expect(of("food")).toEqual(["Pan"]);
    expect(of("tamable")).toEqual(["Lobo"]);
    expect(of("breedable")).toEqual(["Lobo", "Vaca"]);
    expect(of("entity")).toEqual(["Ender dragon", "Lobo", "Vaca", "Wither", "Zombi"]);
    expect(of("biome")).toEqual(["Llanura"]);
    // Una criatura de un mod no se sabe si se domestica.
    expect(choices("tamable", ["mod:bear_spawn_egg"], [], {})).toEqual([{ id: "mod:bear", name: "Bear" }]);
  });

  it("explica lo que hay que hacer", () => {
    const say = (kind: Goal["kind"], targets: string[], amount = 1, any = false) => describe({ kind, targets: targets.map((t) => `minecraft:${t}`), amount, any }, names);
    expect(say("have", ["diamond"], 5)).toBe("Consigue: Diamante × 5");
    expect(say("have", ["diamond", "bread"], 5)).toBe("Consigue: Diamante y Pan (5 de cada)");
    expect(say("kill", ["zombie", "cow"], 1, true)).toBe("Derrota: Zombi o Vaca");
    expect(say("stat", ["walk_one_cm"], 2_500_000)).toBe("Caminar: 25 km");
    expect(say("dimension", ["the_nether"])).toBe("Viaja al Nether");
    expect(say("dimension", ["overworld"])).toBe("Vuelve al mundo normal");
    expect(say("visit", Array(9).fill("plains"))).toBe("Visita: Llanura, Llanura, Llanura y 6 más");
  });

  it("las marcas se escriben en su unidad", () => {
    const hours = markOf("minecraft:play_time");
    expect(toRaw(hours, 1.5)).toBe(108_000);
    expect(fromRaw(hours, 108_000)).toBe(1.5);
    expect(new Set(MARKS.map((m) => m.id)).size).toBe(MARKS.length);
  });

  it("al cambiar de tipo conserva lo que aún vale", () => {
    const g = goal("r1", null, { targets: ["minecraft:diamond"], amount: 5 });
    expect(changeKind(g, "craft")).toMatchObject({ targets: ["minecraft:diamond"], amount: 5 });
    expect(changeKind(g, "kill")).toMatchObject({ targets: [], amount: 1 });
    expect(goalProblem(changeKind(g, "kill"))).toMatch(/Elige/);
    expect(goalProblem(changeKind(g, "stat"))).toBeNull();
    expect(goalProblem({ ...g, amount: 65 })).toMatch(/64/);
    for (const k of KINDS.filter((k) => !k.wants)) expect(goalProblem(changeKind(g, k.id))).toBeNull();
  });

  it("elige un dibujo que exista", () => {
    const has = (id: string) => items.includes(id);
    expect(pictureOf("have", "minecraft:diamond", has)).toBe("minecraft:diamond");
    expect(pictureOf("kill", "minecraft:cow", has)).toBe("minecraft:cow_spawn_egg");
    expect(pictureOf("visit", "minecraft:plains", has)).toBe("minecraft:map");
    expect(pictureOf("have", "#minecraft:logs", has)).toBe("minecraft:chest");
    expect(pictureOf("raid", undefined, has)).toBe("minecraft:stone");
  });

  it("quitar uno no deja sueltos los siguientes", () => {
    const list = [goal("r1"), goal("r2", "r1"), goal("r3", "r2"), goal("r5", "r2")];
    expect(removeGoal(list, "r2").map((g) => [g.id, g.after])).toEqual([["r1", null], ["r3", "r1"], ["r5", "r1"]]);
    expect([...under(list, "r2")]).toEqual(["r2", "r3", "r5"]);
    expect(nextId(list)).toBe("r6");
  });

  it("los coloca como en el juego, sin que se pisen", () => {
    const { placed, rows, columns, root } = layout([goal("r1"), goal("r2", "r1"), goal("r3", "r1"), goal("r4")]);
    expect(Object.fromEntries(placed.map((p) => [p.goal.id, [p.x, p.y]]))).toEqual({ r1: [1, 0.5], r2: [2, 0], r3: [2, 1], r4: [1, 2] });
    expect([rows, columns, root]).toEqual([3, 3, 1.25]);
    expect(layout([])).toEqual({ placed: [], rows: 1, columns: 1, root: 0 });
    // Un círculo en un archivo tocado a mano no lo deja colgado.
    expect(layout([goal("r1", "r2"), goal("r2", "r1")]).placed).toEqual([]);
  });
});

group("colecciones preparadas", () => {
  it("cada una se sostiene sola", () => {
    for (const p of PACKS) {
      p.goals.forEach((g, i) => {
        expect(g.after ?? -1, `${p.id}: ${g.title}`).toBeLessThan(i);
        if (g.kind === "have") expect(g.amount ?? 1).toBeLessThanOrEqual(64);
      });
      expect(new Set(p.goals.map((g) => g.title)).size).toBe(p.goals.length);
    }
  });

  it("deja fuera lo que no existe y une lo demás", () => {
    const pack = { id: "x", title: "", what: "", goals: [
      { title: "a", kind: "have" as const, targets: ["minecraft:diamond"], prizes: [{ id: "minecraft:nada", count: 1 }] },
      { title: "b", kind: "have" as const, targets: ["minecraft:nada"], after: 0 },
      { title: "c", kind: "kill" as const, targets: ["minecraft:zombie", "minecraft:nada"], any: true, after: 1 },
      { title: "d", kind: "kill" as const, targets: ["minecraft:zombie", "minecraft:nada"], after: 2 },
    ] };
    const made = fromPack(pack, [goal("r7")], items, [], names);
    expect(made.map((g) => [g.id, g.after, g.targets.length, g.prizes.length])).toEqual([["r8", null, 1, 0], ["r10", "r8", 1, 0]]);
    expect(made[1].text).toBe("Derrota: Zombi");
  });
});
