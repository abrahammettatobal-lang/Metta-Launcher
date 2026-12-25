import { describe, expect, it } from "vitest";
import type { Advancement, PlayerProgress } from "../api/progress";
import { achieved, branches, gameDate, needName, pending, ranking, statTopics, statValue } from "./progress";

const names = {
  "biome.minecraft.desert": "Desierto",
  "biome.minecraft.plains": "Llanura",
  "entity.minecraft.zombie": "Zombi",
  "item.minecraft.apple": "Manzana",
  "stat.minecraft.jump": "Saltos",
  "trim_pattern.minecraft.rib": "Diseño de armadura de costillas",
};
const adv = (id: string, parent: string | null, needs: string[][] = [["x"]], over: Partial<Advancement> = {}): Advancement => ({ id, parent, title: id, description: "", icon: "", frame: "task", hidden: false, needs, ...over });
const all = [
  adv("story/root", null),
  adv("story/a", "story/root"),
  adv("story/b", "story/a"),
  adv("adventure/root", null, [["x", "y"]]),
  adv("adventure/time", "adventure/root", [["minecraft:plains"], ["minecraft:desert"], ["minecraft:river"]]),
  adv("adventure/secret", "adventure/root", [["x"]], { hidden: true }),
];
const player: PlayerProgress = {
  uuid: "u",
  name: null,
  advancements: {
    "story/root": { done: true, date: "2026-01-02 10:00:00 +0000", got: ["x"] },
    "adventure/root": { done: true, date: "2026-01-03 10:00:00 +0000", got: ["y"] },
    "adventure/time": { done: false, date: null, got: ["minecraft:river"] },
  },
  stats: { "minecraft:custom": { "minecraft:jump": 1500, "minecraft:walk_one_cm": 260077, "minecraft:play_time": 168701 }, "minecraft:mined": { "minecraft:stone": 5, "minecraft:dirt": 9 } },
};

describe("logros", () => {
  const b = branches(all, player, names);
  it("cuenta lo hecho por ramas y no destripa los secretos", () => {
    expect(b.map((x) => [x.id, x.done, x.goals.length])).toEqual([["story", 1, 3], ["adventure", 1, 2]]);
  });
  it("dice lo que falta, en español", () => {
    const time = b[1]!.goals[1]!;
    expect([time.have, time.total, time.missing]).toEqual([1, 3, ["Desierto", "Llanura"]]);
    expect(b[1]!.goals[0]!.have).toBe(1);
  });
  it("ordena lo empezado, lo posible y lo cerrado", () => {
    expect(pending(b.flatMap((x) => x.goals)).map((g) => g.advancement.id)).toEqual(["adventure/time", "story/a", "story/b"]);
    expect(achieved(b.flatMap((x) => x.goals)).map((g) => g.advancement.id)).toEqual(["adventure/root", "story/root"]);
  });
  it("funciona sin jugador", () => expect(branches(all, null, names)[0]!.done).toBe(0));
  it("pone nombre a cada requisito", () => {
    expect(needName(names, "adventure/kill_all_mobs", "minecraft:zombie")).toBe("Zombi");
    expect(needName(names, "husbandry/balanced_diet", "apple")).toBe("Manzana");
    expect(needName(names, "husbandry/complete_catalogue", "minecraft:black")).toBe("Blanco y negro");
    expect(needName(names, "husbandry/whole_pack", "minecraft:ashen")).toBe("Ceniza");
    expect(needName(names, "adventure/trim", "armor_trimmed_minecraft:rib_armor_trim_smithing_template_smithing_trim")).toBe("Diseño de armadura de costillas");
  });
  it("lee la fecha del juego", () => {
    expect(gameDate("2026-12-07 18:58:49 -0600")?.toISOString()).toBe("2026-12-08T00:58:49.000Z");
    expect(gameDate("ayer")).toBeNull();
  });
});

describe("estadísticas", () => {
  it("usa unidades que se entienden", () => {
    expect(statValue("walk_one_cm", 260077)).toBe("2,6 km");
    expect(statValue("walk_one_cm", 5000)).toBe("50 m");
    expect(statValue("play_time", 168701)).toBe("2 h 21 min");
    expect(statValue("damage_taken", 3650)).toBe("182,5 corazones");
  });
  it("las reparte por temas", () => {
    const { main, topics } = statTopics(player.stats, names);
    expect(main.map((m) => m.value)).toEqual(["2 h 21 min", "0", "0", "1500"]);
    expect(topics.map((t) => t.title)).toEqual(["Tiempo", "Distancias", "Lo demás"]);
    expect(ranking(player.stats, "minecraft:mined")[0]).toEqual(["minecraft:dirt", 9]);
    expect(ranking(player.stats, "nada")).toEqual([]);
  });
});
