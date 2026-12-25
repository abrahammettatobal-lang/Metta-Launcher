import { describe, expect, it } from "vitest";
import { attributeId, ATTRIBUTES, effectNumber } from "./attributes";
import { CREATURES } from "./base";
import { creatureNbt, emptyCreature, emptyMerchant, merchantNbt } from "./beings";
import { component, effectText, emptyItem, giveItem, itemArgument, powerText, slug, stackNbt, type OwnItem } from "./items";
import { build, nextId, NOTHING, removeItem, usersOf, type Making } from "./making";
import { creatureIdeas, itemIdeas, merchantIdeas } from "./presets";
import { byte, double, float, ints, snbt } from "./snbt";

const own = (rest: Partial<OwnItem>, item = "minecraft:diamond_sword"): OwnItem => ({ ...emptyItem("i1", item), ...rest });
const NOW = "1.21.11";

describe("escribir datos", () => {
  it("cada tipo como lo espera el juego", () => {
    expect(snbt({ a: 1, "minecraft:b": "di \"hola\"\\", c: [byte(true), float(0.1 + 0.2), double(2)], d: undefined, e: true, f: ints([1, -2]) })).toBe(
      '{a:1,"minecraft:b":"di \\"hola\\"\\\\",c:[1b,0.3f,2d],e:true,f:[I;1,-2]}',
    );
  });
});

describe("objetos a medida", () => {
  it("un objeto normal no lleva nada de más", () => {
    expect(giveItem(NOW, own({}))).toBe("give @s minecraft:diamond_sword 1");
    expect(giveItem("1.20.1", own({ count: 3 }))).toBe("give @s minecraft:diamond_sword 3");
  });

  it("el nombre cambia de formato en la 1.21.5", () => {
    const it = own({ name: "§6Rey" });
    expect(itemArgument(NOW, it)).toBe('minecraft:diamond_sword[minecraft:custom_name={text:"Rey",color:"#ffaa00",italic:false}]');
    expect(itemArgument("1.21.1", it)).toBe('minecraft:diamond_sword[minecraft:custom_name="{\\"text\\":\\"Rey\\",\\"color\\":\\"#ffaa00\\",\\"italic\\":false}"]');
    expect(itemArgument("1.20.1", it)).toBe('minecraft:diamond_sword{display:{Name:"{\\"text\\":\\"Rey\\",\\"color\\":\\"#ffaa00\\",\\"italic\\":false}"}}');
    expect(snbt(component("§aA§lB"))).toBe('{text:"",italic:false,extra:[{text:"A",color:"#55ff55",italic:false},{text:"B",color:"#55ff55",bold:true,italic:false}]}');
  });

  it("no pierde el daño que ya tenía", () => {
    const text = itemArgument(NOW, own({ powers: [{ id: "movement_speed", amount: 20, percent: true, anywhere: false }] }));
    expect(text).toContain('{type:"minecraft:attack_damage",id:"minecraft:base_attack_damage",amount:6d,operation:"add_value",slot:"mainhand"}');
    expect(text).toContain('{type:"minecraft:movement_speed",id:"metta:i1_0",amount:0.2d,operation:"add_multiplied_base",slot:"mainhand"}');
    // La armadura vale puesta, no en la mano.
    expect(itemArgument(NOW, own({ powers: [{ id: "armor", amount: 2, percent: false, anywhere: false }] }, "minecraft:iron_boots"))).toContain('slot:"feet"');
    const old = itemArgument("1.20.1", own({ powers: [{ id: "armor", amount: 2, percent: false, anywhere: true }] }));
    expect(old).toContain('{AttributeName:"minecraft:generic.armor",Name:"metta:i1_0",Amount:2d,Operation:0,UUID:[I;');
    expect(old.match(/Slot:/g)).toHaveLength(2);
  });

  it("los atributos se llaman distinto en cada época", () => {
    expect(attributeId(NOW, "scale")).toBe("minecraft:scale");
    expect(attributeId("1.21.1", "scale")).toBe("minecraft:generic.scale");
    expect(attributeId("1.21.1", "block_break_speed")).toBe("minecraft:player.block_break_speed");
    expect(new Set(ATTRIBUTES.map((a) => a.id)).size).toBe(ATTRIBUTES.length);
    expect([effectNumber("speed"), effectNumber("darkness")]).toEqual([1, 33]);
  });

  it("las pociones y la comida llevan sus efectos", () => {
    const effects = [{ id: "speed", level: 2, seconds: 30 }];
    expect(itemArgument(NOW, own({ effects, color: "#0000ff" }, "minecraft:potion"))).toBe('minecraft:potion[minecraft:potion_contents={custom_color:255,custom_effects:[{id:"minecraft:speed",amplifier:1b,duration:600}]}]');
    expect(itemArgument("1.20.1", own({ effects }, "minecraft:potion"))).toBe("minecraft:potion{CustomPotionEffects:[{Id:1b,Amplifier:1b,Duration:600}]}");
    expect(itemArgument("1.20.4", own({ effects }, "minecraft:potion"))).toContain("custom_potion_effects");
    expect(itemArgument(NOW, own({ effects, food: 5 }, "minecraft:stick"))).toContain('minecraft:consumable={on_consume_effects:[{type:"minecraft:apply_effects"');
    expect(itemArgument("1.21.1", own({ effects, food: 5 }, "minecraft:stick"))).toContain("can_always_eat:true,effects:[{effect:{");
    // Una espada no se bebe.
    expect(itemArgument(NOW, own({ effects }))).toBe("minecraft:diamond_sword");
  });

  it("el recuadro se entiende", () => {
    expect(powerText({ id: "movement_speed", amount: 20, percent: true, anywhere: false })).toBe("+20 % Velocidad");
    expect(powerText({ id: "armor", amount: -1.5, percent: false, anywhere: false })).toBe("−1,5 Armadura");
    expect(effectText({ id: "speed", level: 2, seconds: 65 })).toBe("Velocidad 2 (1:05)");
    expect(effectText({ id: "instant_health", level: 1, seconds: 65 })).toBe("Curación instantánea");
  });

  it("los nombres de función valen y no se repiten", () => {
    const taken = new Set<string>();
    expect([slug("§6¡Espada del Rey!", taken), slug("espada del rey", taken), slug("剣", taken)]).toEqual(["espada_del_rey", "espada_del_rey_2", "cosa"]);
  });
});

describe("comerciantes y criaturas", () => {
  const making: Making = {
    items: [own({ name: "Rey" }), { ...own({}), id: "i4" }],
    merchants: [{ ...emptyMerchant("m1"), name: "Ana", trades: [{ buy: { item: "minecraft:emerald", count: 3 }, extra: null, sell: { item: "minecraft:diamond_sword", count: 1, own: "i1" }, limit: 2 }] }],
    creatures: [{ ...emptyCreature("c1"), health: 100, damage: 9, speed: 2, scale: 2, gear: { mainhand: { item: "minecraft:diamond_sword", count: 1, own: "i1" } }, drops: true }],
  };

  it("vende los objetos propios", () => {
    const text = snbt(merchantNbt(NOW, making.merchants[0], making.items));
    expect(text).toContain('sell:{id:"minecraft:diamond_sword",count:1,components:{"minecraft:custom_name":{text:"Rey",italic:false}}},maxUses:2');
    expect(snbt(stackNbt("1.20.1", making.merchants[0].trades[0].sell, making.items))).toBe('{id:"minecraft:diamond_sword",Count:1b,tag:{display:{Name:"{\\"text\\":\\"Rey\\",\\"italic\\":false}"}}}');
  });

  it("cada época guarda el equipo a su manera", () => {
    const c = making.creatures[0];
    const now = snbt(creatureNbt(NOW, c, making.items));
    expect(now).toContain("equipment:{mainhand:{");
    expect(now).toContain("drop_chances:{mainhand:1f}");
    expect(now).toContain('attributes:[{id:"minecraft:max_health",base:100d},{id:"minecraft:attack_damage",base:9d},{id:"minecraft:movement_speed",base:0.46d},{id:"minecraft:scale",base:2d}],Health:100f');
    const old = snbt(creatureNbt("1.20.1", c, making.items));
    expect(old).toContain("ArmorItems:[{},{},{},{}]");
    expect(old).not.toContain("scale");
    expect(old).toContain('Attributes:[{Name:"minecraft:generic.max_health",Base:100d}');
  });

  it("junta todo en funciones", () => {
    const b = build(making, NOW, new Set(["minecraft:villager_spawn_egg"]), {});
    expect(Object.keys(b.functions)).toEqual(["rey", "diamond_sword", "ana", "ana_huevo", "zombie", "todo"]);
    expect(b.names.m1).toEqual({ main: "ana", egg: "ana_huevo" });
    expect(b.functions.ana[0]).toMatch(/^summon minecraft:villager ~ ~ ~ \{CustomName/);
    expect(b.functions.ana_huevo[0]).toMatch(/^give @s minecraft:villager_spawn_egg\[minecraft:custom_name=.*minecraft:entity_data=\{id:"minecraft:villager",/);
    expect(b.functions.todo).toHaveLength(2);
  });

  it("borrar un objeto no estropea a quien lo usa", () => {
    expect(usersOf(making, "i1")).toBe(2);
    const less = removeItem(making, "i1");
    expect(less.items.map((i) => i.id)).toEqual(["i4"]);
    expect(usersOf(less, "i1")).toBe(0);
    expect(less.merchants[0].trades[0].sell.item).toBe("minecraft:diamond_sword");
    expect([nextId(making, "items"), nextId(NOTHING, "creatures")]).toEqual(["i5", "c1"]);
  });

  it("las ideas valen en la versión que toca", () => {
    const everything = { has: () => true } as unknown as Set<string>;
    const names = (v: string) => itemIdeas(v, everything).map((i) => i.item.name);
    expect(names("1.20.1").some((n) => n.includes("gigante"))).toBe(false);
    expect(names(NOW).length).toBeGreaterThan(names("1.20.1").length);
    expect(merchantIdeas(new Set(["minecraft:emerald", "minecraft:bread"]))[0].make.trades).toHaveLength(1);
    for (const c of creatureIdeas(NOW, everything)) expect(CREATURES[c.make.entity.slice(10)], c.make.entity).toBeDefined();
  });
});
