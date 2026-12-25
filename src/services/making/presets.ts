import { atLeast } from "../tools/give";
import { ATTRIBUTES } from "./attributes";
import { emptyCreature, emptyMerchant, type Creature, type Merchant } from "./beings";
import { emptyItem, type OwnItem, type Power } from "./items";

/** Ideas para empezar. Cada una es un objeto normal con lo suyo puesto encima. */
const p = (id: string, amount: number, percent = false, anywhere = false): Power => ({ id, amount, percent, anywhere });
const ench = (list: string) => list.split(" ").map((x) => ({ id: `minecraft:${x.split("*")[0]}`, level: Number(x.split("*")[1] ?? 1) }));
const fx = (list: string) => list.split(" ").map((x) => ({ id: x.split("*")[0]!, level: Number(x.split("*")[1] ?? 1), seconds: Number(x.split("*")[2] ?? 60) }));
const make = (item: string, name: string, lore: string, rest: Partial<OwnItem>): Omit<OwnItem, "id"> => ({ ...emptyItem("", `minecraft:${item}`), name, lore: lore ? lore.split("|") : [], ...rest });

const ITEMS: { what: string; since?: string; item: Omit<OwnItem, "id"> }[] = [
  { what: "Mucho daño y no se gasta.", item: make("netherite_sword", "§6§lEspada del rey", "Quien la empuña manda.", { enchantments: ench("sharpness*7 looting*5 fire_aspect*2"), powers: [p("attack_damage", 6)], unbreakable: true }) },
  { what: "Rompe casi todo al instante.", item: make("diamond_pickaxe", "§bPico relámpago", "Con cuidado: no avisa.", { enchantments: ench("efficiency*10 fortune*5 unbreaking*5"), unbreakable: true }) },
  { what: "Se salta muy alto sin hacerse daño.", since: "1.20.5", item: make("leather_boots", "§aBotas saltarinas", "Boing.", { color: "#55ff55", powers: [p("jump_strength", 120, true), p("safe_fall_distance", 40), p("step_height", 0.5)] }) },
  { what: "Se corre el doble.", item: make("golden_boots", "§eBotas del viento", "No mires atrás.", { powers: [p("movement_speed", 100, true)], unbreakable: true }) },
  { what: "Te haces enorme al ponértelo.", since: "1.20.5", item: make("golden_helmet", "§cCorona del gigante", "Agáchate en las puertas.", { powers: [p("scale", 200, true), p("max_health", 20), p("entity_interaction_range", 3)] }) },
  { what: "Cabes por cualquier hueco.", since: "1.20.5", item: make("chainmail_helmet", "§dGorro de hormiga", "", { powers: [p("scale", -75, true), p("movement_speed", 30, true)] }) },
  { what: "Un golpe y salen volando.", item: make("stick", "§fPalo de quitar de en medio", "Sin rencores.", { enchantments: ench("knockback*10"), shiny: true }) },
  { what: "Vuela como con élitros, pero con armadura.", since: "1.21.2", item: make("diamond_chestplate", "§9Coraza alada", "Salta y abre los brazos.", { glide: true, unbreakable: true }) },
  { what: "Comerla te hace casi invencible un rato.", since: "1.20.5", item: make("golden_apple", "§6Manzana de los héroes", "Una y no más.", { food: 8, shiny: true, effects: fx("regeneration*4*20 resistance*3*60 strength*3*60 absorption*5*120") }) },
  { what: "Velocidad, salto y visión nocturna a la vez.", item: make("potion", "§bPoción de explorador", "Para noches largas.", { color: "#33ccff", effects: fx("speed*2*480 jump_boost*2*480 night_vision*1*480 slow_falling*1*480") }) },
  { what: "Una nube que envenena y frena.", item: make("lingering_potion", "§2Niebla del pantano", "", { color: "#3a7a2a", effects: fx("poison*2*15 slowness*3*15 weakness*1*15") }) },
  { what: "Dispara cinco flechas, sin parar de cargar.", item: make("crossbow", "§5Lluvia de flechas", "", { enchantments: ench("multishot quick_charge*4 unbreaking*5"), unbreakable: true }) },
  { what: "Alcanza bloques lejísimos.", since: "1.20.5", item: make("stick", "§eMano larga", "Construye sin bajar del andamio.", { shiny: true, powers: [p("block_interaction_range", 20), p("entity_interaction_range", 10)] }) },
  { what: "Protege de casi todo.", item: make("netherite_chestplate", "§4Pecho de dragón", "Ni el fuego ni el acero.", { enchantments: ench("protection*6 thorns*4 fire_protection*6"), powers: [p("max_health", 20), p("knockback_resistance", 1)], unbreakable: true, fireproof: true }) },
  { what: "Se pesca muy rápido y casi siempre algo bueno.", item: make("fishing_rod", "§3Caña del abuelo", "Paciencia no hace falta.", { enchantments: ench("lure*5 luck_of_the_sea*10"), unbreakable: true }) },
];

/** Las ideas que existen en una versión. Si alguna capacidad no existe todavía, se quita. */
export const itemIdeas = (version: string, items: Set<string>) =>
  ITEMS.filter((i) => items.has(i.item.item) && (!i.since || atLeast(version, i.since))).map((i) => ({
    what: i.what,
    item: { ...i.item, powers: i.item.powers.filter((x) => atLeast(version, ATTRIBUTES.find((a) => a.id === x.id)?.since ?? "1.0")) },
  }));

const stack = (text: string) => ({ item: `minecraft:${text.split("*")[0]}`, count: Number(text.split("*")[1] ?? 1) });
/** `esmeralda*5 > diamante` y, con dos pagos, `a + b > c`. */
const trades = (list: string): Merchant["trades"] =>
  list.split("|").map((line) => {
    const [pay, sell] = line.split(">").map((s) => s.trim());
    const [buy, extra] = pay!.split("+").map((s) => s.trim());
    return { buy: stack(buy!), extra: extra ? stack(extra) : null, sell: stack(sell!), limit: null };
  });

const MERCHANTS: { what: string; make: Omit<Merchant, "id"> }[] = [
  { what: "Lo básico para empezar.", make: { ...emptyMerchant(""), name: "§eTienda del pueblo", profession: "farmer", trades: trades("emerald > bread*6|emerald > torch*16|emerald*2 > oak_log*32|emerald*3 > white_wool*8|emerald*4 > iron_ingot*4|emerald*8 > saddle") } },
  { what: "Cambia lo que sobra por esmeraldas.", make: { ...emptyMerchant(""), name: "§aChatarrero", profession: "toolsmith", trades: trades("cobblestone*64 > emerald|rotten_flesh*32 > emerald|bone*24 > emerald|string*24 > emerald|gunpowder*16 > emerald|iron_ingot*8 > emerald*3|gold_ingot*6 > emerald*4") } },
  { what: "Piezas difíciles de encontrar.", make: { ...emptyMerchant(""), name: "§5Mercader misterioso", profession: "cleric", biome: "swamp", trades: trades("emerald*16 > ender_pearl*4|emerald*24 > blaze_rod*4|emerald*32 > name_tag|emerald*48 > golden_apple*2|emerald*64 + diamond*8 > totem_of_undying|emerald_block*32 + nether_star > elytra") } },
  { what: "Materiales para construir sin parar.", make: { ...emptyMerchant(""), name: "§bMaestro de obras", profession: "mason", trades: trades("emerald > stone_bricks*32|emerald > glass*16|emerald > white_concrete*16|emerald > terracotta*16|emerald*2 > quartz_block*16|emerald*2 > sea_lantern*8|emerald > lantern*4") } },
];

export const merchantIdeas = (items: Set<string>) =>
  MERCHANTS.map((m) => ({ what: m.what, make: { ...m.make, trades: m.make.trades.filter((t) => items.has(t.buy.item) && items.has(t.sell.item) && (!t.extra || items.has(t.extra.item))) } })).filter((m) => m.make.trades.length > 0);

const beast = (entity: string, name: string, rest: Partial<Creature>): Omit<Creature, "id"> => ({ ...emptyCreature(""), entity: `minecraft:${entity}`, name, ...rest });
const worn = (list: string): Creature["gear"] => Object.fromEntries(list.split(" ").map((x) => [x.split("=")[0], { item: `minecraft:${x.split("=")[1]}`, count: 1 }]));

const CREATURES: { what: string; since?: string; make: Omit<Creature, "id"> }[] = [
  { what: "Enorme, lento y con mucha vida.", since: "1.20.5", make: beast("zombie", "§4§lRey zombi", { health: 300, damage: 14, speed: 0.8, scale: 3, glowing: true, gear: worn("mainhand=netherite_axe head=golden_helmet chest=netherite_chestplate"), effects: [{ id: "fire_resistance", level: 1, seconds: 0 }] }) },
  { what: "Pequeña, rápida y muy molesta.", make: beast("zombie", "§cEl Mocoso", { health: 30, damage: 6, speed: 1.8, baby: true, gear: worn("mainhand=iron_sword head=leather_helmet") }) },
  { what: "Un arquero que no falla.", make: beast("skeleton", "§fEl Tirador", { health: 80, gear: worn("mainhand=bow head=diamond_helmet chest=chainmail_chestplate"), effects: [{ id: "strength", level: 2, seconds: 0 }, { id: "resistance", level: 1, seconds: 0 }] }) },
  { what: "Casi no se la ve venir.", make: beast("cave_spider", "§5Sombra", { health: 40, damage: 8, speed: 1.4, quiet: true, effects: [{ id: "invisibility", level: 1, seconds: 0 }] }) },
  { what: "Un amigo grandullón que protege.", make: beast("iron_golem", "§aGuardián del pueblo", { health: 400, damage: 30, effects: [{ id: "regeneration", level: 2, seconds: 0 }] }) },
  { what: "Para llevar de paseo.", since: "1.20.5", make: beast("cow", "§dVaca de bolsillo", { scale: 0.35, safe: true }) },
];

export const creatureIdeas = (version: string, items: Set<string>) => CREATURES.filter((c) => (!c.since || atLeast(version, c.since)) && items.has(`${c.make.entity}_spawn_egg`));
