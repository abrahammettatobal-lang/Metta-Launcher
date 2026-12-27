import { attributeId, EFFECTS, INSTANT, inVersion } from "../making/attributes";
import { summon } from "../making/beings";
import { component, textValue } from "../making/items";
import { byte, ints, quoted, snbt, type Nbt } from "../making/snbt";
import { structureName } from "../map/places";
import { atLeast, giveCommand } from "./give";
import { locale } from "../../i18n";

/** Comandos que se hacen rellenando casillas, con la escritura de cada versión del juego. */

export type Values = Record<string, string | number | boolean>;
interface Option {
  value: string;
  label: string;
  since?: string;
}
interface Base {
  key: string;
  label: string;
  hint?: string;
  since?: string;
  /** Solo se pregunta si hace falta. */
  when?: (v: Values) => boolean;
}
export type FieldDef = Base &
  (
    | { kind: "item" | "block" | "creature" | "biome"; start: string }
    | { kind: "number"; start: number; min: number; max: number; suffix?: string }
    | { kind: "text"; start: string; max: number; placeholder?: string }
    | { kind: "choice"; start: string; options: Option[] }
    | { kind: "switch"; start: boolean }
    | { kind: "color"; start: string }
  );
export interface CommandKind {
  id: string;
  title: string;
  icon: string;
  since?: string;
  fields: FieldDef[];
  make: (version: string, v: Values) => string;
  /** Lo que no funcionaría en el juego. */
  problem?: (v: Values) => string | null;
}

const who = (label = "A quién"): FieldDef[] => [
  { key: "who", label, kind: "choice", start: "@s", options: [{ value: "@s", label: "A mí" }, { value: "@a", label: "A todos los jugadores" }, { value: "@r", label: "A uno al azar" }, { value: "name", label: "A alguien…" }] },
  { key: "player", label: "Su nombre", kind: "text", start: "", max: 16, placeholder: "Eva", when: (v) => v.who === "name" },
];
/** Un nombre de jugador no lleva espacios ni signos. */
const target = (v: Values) => (v.who === "name" ? String(v.player).replace(/[^\w]/g, "") || "@s" : String(v.who));
/** Las que miran desde un jugador se hacen con cada uno. */
const asEach = (t: string, run: string) => (t === "@s" ? `/${run}` : `/execute as ${t} at @s run ${run}`);
const colour: FieldDef = { key: "color", label: "Color", kind: "color", start: "#ffaa00" };
const json = (text: string, color: string) => JSON.stringify(component(text, { color }));
const num = (n: number) => String(Math.round(n * 10000) / 10000);

const CHANGES = [
  { value: "scale", label: "Tamaño", usual: 1, min: 0.0625, max: 16 },
  { value: "movement_speed", label: "Velocidad", usual: 0.1, min: 0, max: 1024 },
  { value: "jump_strength", label: "Salto", usual: 0.42, min: 0, max: 32 },
  { value: "gravity", label: "Gravedad", usual: 0.08, min: -1, max: 1 },
  { value: "max_health", label: "Vida", usual: 20, min: 1, max: 1024 },
  { value: "block_interaction_range", label: "Alcance", usual: 4.5, min: 0, max: 64 },
];

const SOUNDS: Option[] = [
  { value: "ui.toast.challenge_complete", label: "Desafío completado" },
  { value: "entity.player.levelup", label: "Subir de nivel" },
  { value: "item.totem.use", label: "Tótem" },
  { value: "block.bell.use", label: "Campana" },
  { value: "block.note_block.pling", label: "Nota de piano" },
  { value: "block.anvil.land", label: "Yunque al caer" },
  { value: "entity.lightning_bolt.thunder", label: "Trueno" },
  { value: "entity.creeper.primed", label: "Creeper a punto de explotar" },
  { value: "entity.ender_dragon.growl", label: "Rugido del dragón" },
  { value: "entity.wither.spawn", label: "Aparece el Wither" },
  { value: "entity.ghast.scream", label: "Grito de ghast" },
  { value: "entity.cat.ambient", label: "Maullido" },
  { value: "entity.warden.heartbeat", label: "Latido del warden", since: "1.19" },
  { value: "event.raid.horn", label: "Cuerno de invasión" },
];

const PARTICLES: Option[] = [
  { value: "heart", label: "Corazones" },
  { value: "flame", label: "Llamas" },
  { value: "soul_fire_flame", label: "Llamas azules", since: "1.16" },
  { value: "happy_villager", label: "Brillos verdes" },
  { value: "end_rod", label: "Estrellas blancas" },
  { value: "totem_of_undying", label: "Tótem" },
  { value: "portal", label: "Portal" },
  { value: "note", label: "Notas musicales" },
  { value: "cloud", label: "Nubes" },
  { value: "snowflake", label: "Nieve", since: "1.17" },
  { value: "explosion", label: "Explosión" },
  { value: "firework", label: "Chispas" },
];

const LOCATABLE = [
  "#village", "stronghold", "trial_chambers", "ancient_city", "mansion", "monument", "pillager_outpost", "desert_pyramid", "jungle_pyramid", "igloo", "swamp_hut", "trail_ruins", "#shipwreck",
  "buried_treasure", "#mineshaft", "#ruined_portal", "#ocean_ruin", "fortress", "bastion_remnant", "end_city",
];
const NEWER: Record<string, string> = { trial_chambers: "1.21", trail_ruins: "1.20" };
const NAMED: Record<string, string> = { "#ruined_portal": "Portal en ruinas", "#ocean_ruin": "Ruina oceánica" };

const BURSTS: (Option & { old: number })[] = [
  { value: "large_ball", label: "Bola grande", old: 1 },
  { value: "small_ball", label: "Bola pequeña", old: 0 },
  { value: "star", label: "Estrella", old: 2 },
  { value: "creeper", label: "Cara de creeper", old: 3 },
  { value: "burst", label: "Ráfaga", old: 4 },
];

/** Cuántos bloques a cada lado, contando el de en medio. */
const span = (n: number): [string, string] => {
  const low = Math.floor((n - 1) / 2);
  return [low ? `~-${low}` : "~", n - 1 - low ? `~${n - 1 - low}` : "~"];
};

export const KINDS: CommandKind[] = [
  {
    id: "give",
    title: "Dar un objeto",
    icon: "chest",
    fields: [
      { key: "item", label: "Objeto", kind: "item", start: "minecraft:diamond" },
      { key: "count", label: "Cuántos", kind: "number", start: 1, min: 1, max: 6400 },
      { key: "name", label: "Nombre propio", kind: "text", start: "", max: 50, placeholder: "El de siempre" },
      { key: "unbreakable", label: "Irrompible", hint: "No se gasta con el uso.", kind: "switch", start: false },
      ...who(),
    ],
    make: (version, v) => giveCommand(version, { id: String(v.item), count: Number(v.count), name: String(v.name), unbreakable: !!v.unbreakable, enchantments: [] }).replace("@s", target(v)),
  },
  {
    id: "summon",
    title: "Hacer aparecer una criatura",
    icon: "zombie_spawn_egg",
    fields: [
      { key: "creature", label: "Criatura", kind: "creature", start: "minecraft:cat" },
      { key: "name", label: "Nombre", kind: "text", start: "", max: 50, placeholder: "Sin nombre" },
      { key: "baby", label: "Pequeña", hint: "Una cría, si esa criatura las tiene.", kind: "switch", start: false },
      { key: "still", label: "Quieta", hint: "Ni se mueve ni ataca.", kind: "switch", start: false },
      { key: "safe", label: "Invencible", kind: "switch", start: false },
      { key: "quiet", label: "En silencio", kind: "switch", start: false },
      { key: "glow", label: "Con contorno", hint: "Se ve a través de las paredes.", kind: "switch", start: false },
    ],
    make: (version, v) => {
      const name = String(v.name).trim();
      const tags: Record<string, Nbt | undefined> = {
        CustomName: name ? textValue(version, name) : undefined,
        // Con nombre no desaparece al alejarse, como con una etiqueta.
        PersistenceRequired: name ? byte(true) : undefined,
        Age: v.baby ? -24000 : undefined,
        IsBaby: v.baby ? byte(true) : undefined,
        NoAI: v.still ? byte(true) : undefined,
        Invulnerable: v.safe ? byte(true) : undefined,
        Silent: v.quiet ? byte(true) : undefined,
        Glowing: v.glow ? byte(true) : undefined,
      };
      return `/${Object.values(tags).some((t) => t !== undefined) ? summon(String(v.creature), tags) : `summon ${String(v.creature)}`}`;
    },
  },
  {
    id: "effect",
    title: "Poner un efecto",
    icon: "potion",
    fields: [
      { key: "effect", label: "Efecto", kind: "choice", start: "speed", options: EFFECTS.map((e) => ({ value: e.id, label: e.label, since: e.since })) },
      { key: "level", label: "Nivel", kind: "number", start: 1, min: 1, max: 100 },
      { key: "forever", label: "Sin límite de tiempo", kind: "switch", start: false, since: "1.19.4", when: (v) => !INSTANT.includes(String(v.effect)) },
      { key: "seconds", label: "Cuánto dura", kind: "number", start: 60, min: 1, max: 1000000, suffix: "segundos", when: (v) => !v.forever && !INSTANT.includes(String(v.effect)) },
      { key: "hide", label: "Sin burbujas", hint: "No se ven partículas alrededor.", kind: "switch", start: false },
      ...who(),
    ],
    make: (_, v) => {
      const time = INSTANT.includes(String(v.effect)) ? 1 : v.forever ? "infinite" : Number(v.seconds);
      return `/effect give ${target(v)} minecraft:${String(v.effect)} ${time} ${Number(v.level) - 1}${v.hide ? " true" : ""}`;
    },
  },
  {
    id: "self",
    title: "Cambiar de tamaño, vida, salto…",
    icon: "rabbit_foot",
    since: "1.20.5",
    fields: [
      { key: "what", label: "Qué cambia", kind: "choice", start: "scale", options: CHANGES },
      { key: "times", label: "Cuántas veces lo normal", hint: "Con 1, vuelve a como era.", kind: "number", start: 2, min: 0.05, max: 100 },
      ...who(),
    ],
    make: (version, v) => {
      const c = CHANGES.find((x) => x.value === v.what) ?? CHANGES[0]!;
      const value = Math.min(c.max, Math.max(c.min, c.usual * Number(v.times)));
      return asEach(target(v), `attribute @s ${attributeId(version, c.value)} base set ${num(value)}`);
    },
  },
  {
    id: "tp",
    title: "Ir a un sitio",
    icon: "ender_pearl",
    fields: [
      { key: "x", label: "X", kind: "number", start: 0, min: -29999984, max: 29999984 },
      { key: "y", label: "Altura (Y)", kind: "number", start: 100, min: -64, max: 2000 },
      { key: "z", label: "Z", kind: "number", start: 0, min: -29999984, max: 29999984 },
      { key: "dim", label: "Dimensión", kind: "choice", start: "", options: [{ value: "", label: "En la que esté" }, { value: "overworld", label: "Mundo normal" }, { value: "the_nether", label: "Nether" }, { value: "the_end", label: "El End" }] },
      ...who("Quién va"),
    ],
    make: (_, v) => {
      const at = [v.x, v.y, v.z].map((n) => num(Number(n))).join(" ");
      return v.dim ? `/execute in minecraft:${String(v.dim)} run tp ${target(v)} ${at}` : `/tp ${target(v)} ${at}`;
    },
  },
  {
    id: "locate",
    title: "Encontrar algo",
    icon: "compass",
    since: "1.19",
    fields: [
      { key: "of", label: "Qué buscas", kind: "choice", start: "structure", options: [{ value: "structure", label: "Una estructura" }, { value: "biome", label: "Un bioma" }] },
      { key: "structure", label: "Estructura", kind: "choice", start: "#village", when: (v) => v.of === "structure", options: LOCATABLE.map((s) => ({ value: s, label: NAMED[s] ?? structureName(s.replace("#", "")), since: NEWER[s] })) },
      { key: "biome", label: "Bioma", kind: "biome", start: "minecraft:cherry_grove", when: (v) => v.of === "biome" },
    ],
    make: (_, v) => (v.of === "biome" ? `/locate biome ${String(v.biome)}` : `/locate structure ${String(v.structure).replace(/^(#?)/, "$1minecraft:")}`),
  },
  {
    id: "fill",
    title: "Rellenar una zona",
    icon: "bricks",
    fields: [
      { key: "block", label: "Con qué bloque", kind: "block", start: "minecraft:stone_bricks" },
      { key: "wide", label: "Ancho", kind: "number", start: 9, min: 1, max: 256 },
      { key: "high", label: "Alto", kind: "number", start: 5, min: 1, max: 256 },
      { key: "deep", label: "Fondo", kind: "number", start: 9, min: 1, max: 256 },
      {
        key: "mode",
        label: "Cómo",
        kind: "choice",
        start: "hollow",
        options: [{ value: "hollow", label: "Hueca, como una habitación" }, { value: "", label: "Maciza" }, { value: "outline", label: "Solo las paredes, sin tocar lo de dentro" }, { value: "keep", label: "Solo donde haya aire" }, { value: "replace", label: "Solo en lugar de otro bloque" }],
      },
      { key: "old", label: "Qué bloque se cambia", kind: "block", start: "minecraft:stone", when: (v) => v.mode === "replace" },
      { key: "air", label: "Vaciar en vez de rellenar", hint: "Quita los bloques de esa zona.", kind: "switch", start: false, when: (v) => v.mode === "" || v.mode === "replace" },
    ],
    make: (_, v) => {
      const [x1, x2] = span(Number(v.wide));
      const [z1, z2] = span(Number(v.deep));
      const high = Number(v.high);
      const empty = v.air && (v.mode === "" || v.mode === "replace");
      const tail = v.mode === "replace" ? ` replace ${String(v.old)}` : v.mode ? ` ${String(v.mode)}` : "";
      return `/fill ${x1} ~-1 ${z1} ${x2} ${high === 1 ? "~-1" : high === 2 ? "~" : `~${high - 2}`} ${z2} ${empty ? "minecraft:air" : String(v.block)}${tail}`;
    },
    problem: (v) => {
      const total = Number(v.wide) * Number(v.high) * Number(v.deep);
      return total > 32768 ? `Son ${total.toLocaleString(locale())} bloques y el juego solo cambia 32.768 de una vez. Hazlo más pequeño o en varias partes.` : null;
    },
  },
  {
    id: "title",
    title: "Mostrar un mensaje",
    icon: "oak_sign",
    fields: [
      { key: "text", label: "Mensaje", kind: "text", start: "¡Hola a todos!", max: 100 },
      { key: "place", label: "Dónde", kind: "choice", start: "title", options: [{ value: "title", label: "En grande, en medio de la pantalla" }, { value: "actionbar", label: "Encima de la barra de objetos" }, { value: "chat", label: "En el chat" }] },
      colour,
      ...who("Quién lo ve").map((f) => (f.key === "who" ? ({ ...f, start: "@a" } as FieldDef) : f)),
    ],
    make: (_, v) => {
      const text = json(String(v.text), String(v.color));
      return v.place === "chat" ? `/tellraw ${target(v)} ${text}` : `/title ${target(v)} ${String(v.place)} ${text}`;
    },
    problem: (v) => (String(v.text).trim() ? null : "Escribe el mensaje."),
  },
  {
    id: "sign",
    title: "Cartel flotante",
    icon: "item_frame",
    since: "1.19.4",
    fields: [
      { key: "text", label: "Qué pone", kind: "text", start: "Bienvenidos", max: 120 },
      colour,
      { key: "size", label: "Tamaño", kind: "number", start: 1, min: 0.2, max: 20, suffix: "veces" },
      { key: "through", label: "Se ve a través de las paredes", kind: "switch", start: false },
    ],
    make: (version, v) => {
      const s = Number(v.size);
      const size = [s, s, s].map((n) => `${num(n)}f`).join(",");
      const tags = [
        'billboard:"center"',
        `text:${snbt(textValue(version, String(v.text), { color: String(v.color) }))}`,
        ...(v.through ? ["see_through:1b"] : []),
        ...(s !== 1 ? [`transformation:{left_rotation:[0f,0f,0f,1f],right_rotation:[0f,0f,0f,1f],translation:[0f,0f,0f],scale:[${size}]}`] : []),
      ];
      return `/summon minecraft:text_display ~ ~2 ~ {${tags.join(",")}}`;
    },
    problem: (v) => (String(v.text).trim() ? null : "Escribe qué pone el cartel."),
  },
  {
    id: "firework",
    title: "Lanzar fuegos artificiales",
    icon: "firework_rocket",
    fields: [
      { key: "shape", label: "Forma", kind: "choice", start: "large_ball", options: BURSTS },
      { key: "color", label: "Color", kind: "color", start: "#ff5555" },
      { key: "fade", label: "Se apaga en", kind: "color", start: "#ffff55" },
      { key: "trail", label: "Con estela", kind: "switch", start: true },
      { key: "twinkle", label: "Con chispas", kind: "switch", start: true },
    ],
    make: (version, v) => {
      const rgb = (hex: string | number | boolean | undefined) => ints([parseInt(String(hex).slice(1), 16) || 0]);
      const shape = BURSTS.find((b) => b.value === v.shape) ?? BURSTS[0]!;
      const star = { shape: shape.value, colors: rgb(v.color), fade_colors: rgb(v.fade), has_trail: byte(!!v.trail), has_twinkle: byte(!!v.twinkle) };
      const old = { Type: byte(shape.old), Colors: rgb(v.color), FadeColors: rgb(v.fade), Trail: byte(!!v.trail), Flicker: byte(!!v.twinkle) };
      const item: Nbt = atLeast(version, "1.20.5")
        ? { id: "minecraft:firework_rocket", count: 1, components: { "minecraft:fireworks": { explosions: [star] } } }
        : { id: "minecraft:firework_rocket", Count: byte(1), tag: { Fireworks: { Explosions: [old] } } };
      return `/${summon("minecraft:firework_rocket", { LifeTime: 25, FireworksItem: item })}`;
    },
  },
  {
    id: "sound",
    title: "Hacer sonar algo",
    icon: "note_block",
    fields: [{ key: "sound", label: "Sonido", kind: "choice", start: "ui.toast.challenge_complete", options: SOUNDS }, ...who("Quién lo oye").map((f) => (f.key === "who" ? ({ ...f, start: "@a" } as FieldDef) : f))],
    make: (_, v) => asEach(target(v), `playsound minecraft:${String(v.sound)} master @s`),
  },
  {
    id: "particle",
    title: "Partículas",
    icon: "blaze_powder",
    fields: [
      { key: "particle", label: "Cuál", kind: "choice", start: "heart", options: PARTICLES },
      { key: "count", label: "Cuántas", kind: "number", start: 30, min: 1, max: 2000 },
      { key: "spread", label: "Repartidas en", kind: "number", start: 1, min: 0, max: 20, suffix: "bloques" },
    ],
    make: (_, v) => `/particle minecraft:${String(v.particle)} ~ ~1 ~ ${Array(3).fill(num(Number(v.spread))).join(" ")} 0.02 ${Number(v.count)}`,
  },
  {
    id: "clean",
    title: "Quitar criaturas cercanas",
    icon: "iron_sword",
    fields: [
      { key: "of", label: "Qué quitar", kind: "choice", start: "creature", options: [{ value: "creature", label: "Una criatura" }, { value: "item", label: "Objetos del suelo" }, { value: "experience_orb", label: "Orbes de experiencia" }, { value: "text_display", label: "Carteles flotantes", since: "1.19.4" }] },
      { key: "creature", label: "Criatura", kind: "creature", start: "minecraft:creeper", when: (v) => v.of === "creature" },
      { key: "near", label: "Hasta", kind: "number", start: 50, min: 1, max: 1000, suffix: "bloques" },
    ],
    make: (_, v) => `/kill @e[type=${v.of === "creature" ? String(v.creature) : `minecraft:${String(v.of)}`},distance=..${num(Number(v.near))}]`,
  },
  {
    id: "xp",
    title: "Dar experiencia",
    icon: "experience_bottle",
    fields: [
      { key: "amount", label: "Cuánta", hint: "En negativo, la quita.", kind: "number", start: 30, min: -100000, max: 100000 },
      { key: "unit", label: "En", kind: "choice", start: "levels", options: [{ value: "levels", label: "Niveles" }, { value: "points", label: "Puntos" }] },
      ...who(),
    ],
    make: (_, v) => `/experience add ${target(v)} ${Math.round(Number(v.amount))} ${String(v.unit)}`,
  },
  {
    id: "mode",
    title: "Cambiar el modo de juego",
    icon: "grass_block",
    fields: [{ key: "mode", label: "Modo", kind: "choice", start: "creative", options: [{ value: "creative", label: "Creativo" }, { value: "survival", label: "Supervivencia" }, { value: "adventure", label: "Aventura" }, { value: "spectator", label: "Espectador" }] }, ...who()],
    make: (_, v) => `/gamemode ${String(v.mode)} ${target(v)}`,
  },
];

export const kindsFor = (version: string) => inVersion(KINDS, version);
export const startOf = (k: CommandKind): Values => Object.fromEntries(k.fields.map((f) => [f.key, f.start]));
export const fieldsFor = (k: CommandKind, version: string, v: Values) => inVersion(k.fields, version).filter((f) => !f.when || f.when(v));
export const optionsFor = (f: FieldDef, version: string) => (f.kind === "choice" ? inVersion(f.options, version) : []);

/** Un bloque de comandos ya escrito: al pulsarlo con un botón, o sin parar. */
export function inBlock(version: string, command: string, nonstop: boolean): string {
  const id = nonstop ? "minecraft:repeating_command_block" : "minecraft:command_block";
  const text = quoted(command.replace(/^\//, ""));
  if (atLeast(version, "1.20.5")) return `/give @s ${id}[block_entity_data={id:"minecraft:command_block",Command:${text}${nonstop ? ",auto:1b" : ""}}]`;
  return `/give @s ${id}{BlockEntityTag:{Command:${text}${nonstop ? ",auto:1b" : ""}}}`;
}
