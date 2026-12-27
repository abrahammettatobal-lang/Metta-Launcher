/** Nombre en español de cada sonido, a partir de su identificador. */
import { plainText, pretty, type GameNames } from "../game/gameFiles";
import type { Sound } from "../api/sounds";
import { locale, t as translate } from "../../i18n";

export const GROUPS = [
  { id: "entity", label: "Criaturas" },
  { id: "block", label: "Bloques" },
  { id: "item", label: "Objetos" },
  { id: "music", label: "Música" },
  { id: "ambient", label: "Ambiente y clima" },
  { id: "ui", label: "Menús" },
  { id: "other", label: "Otros" },
] as const;

export type GroupId = (typeof GROUPS)[number]["id"];

export function groupOf(id: string): GroupId {
  const first = id.split(".")[0]!;
  if (first === "music_disc") return "music";
  if (first === "weather") return "ambient";
  return GROUPS.find((g) => g.id === first)?.id ?? "other";
}

/** Qué está pasando, según el final del identificador. */
const ACTIONS: Record<string, string> = {
  ambient: "sonido normal",
  hurt: "al recibir daño",
  death: "al morir",
  step: "pasos",
  break: "al romperse",
  place: "al colocarse",
  hit: "al golpearlo",
  fall: "al caer encima",
  land: "al caer",
  open: "al abrirse",
  close: "al cerrarse",
  eat: "al comer",
  drink: "al beber",
  attack: "al atacar",
  shoot: "al disparar",
  throw: "al lanzarlo",
  use: "al usarlo",
  swim: "al nadar",
  splash: "al salpicar",
  jump: "al saltar",
  scream: "grito",
  angry: "enfadado",
  celebrate: "al celebrar",
  trade: "al comerciar",
  yes: "acepta",
  no: "se niega",
  teleport: "al teletransportarse",
  stare: "te mira fijamente",
  explode: "explosión",
  primed: "a punto de explotar",
  spawn: "al aparecer",
  flap: "aleteo",
  fly: "al volar",
  flying: "al volar",
  swoop: "en picado",
  bite: "mordisco",
  saddle: "al ponerle la silla",
  milk: "al ordeñarlo",
  shear: "al esquilarlo",
  equip: "al ponérselo",
  pickup: "al recogerlo",
  levelup: "al subir de nivel",
  fill: "al llenarse",
  empty: "al vaciarse",
  activate: "al activarse",
  deactivate: "al desactivarse",
  extinguish: "al apagarse",
  trigger: "al dispararse",
  travel: "durante el viaje",
  click_on: "al pulsarlo",
  click_off: "al soltarlo",
  extend: "al estirarse",
  contract: "al recogerse",
  shake: "al sacudirse",
  warn: "aviso",
  warning: "aviso",
  roar: "rugido",
  growl: "gruñido",
  purr: "ronroneo",
  purreow: "ronroneo",
  whine: "gemido",
  pant: "jadeo",
  sleep: "durmiendo",
  convert: "al transformarse",
  cure: "al curarse",
  block: "al bloquear",
  charge: "al cargar",
  burn: "al quemarse",
  thunder: "trueno",
  impact: "impacto",
  riding: "al ir dentro",
  inside: "desde dentro",
  crit: "golpe crítico",
  hurt_drown: "al ahogarse",
  hurt_on_fire: "al quemarse",
  big_fall: "caída grande",
  small_fall: "caída pequeña",
  egg: "al poner un huevo",
  squish: "al aplastarse",
  retrieve: "al recogerse",
  launch: "al despegar",
  blast: "al estallar",
  twinkle: "chispas",
  lava: "lava",
  mood: "de repente",
  additions: "de vez en cuando",
  loop: "de fondo",
};

/** Materiales y cosas que no tienen nombre propio en el juego. */
const THINGS: Record<string, string> = {
  wood: "Madera",
  stone: "Piedra",
  metal: "Metal",
  glass: "Cristal",
  wool: "Lana",
  sand: "Arena",
  gravel: "Grava",
  grass: "Hierba",
  snow: "Nieve",
  crop: "Cultivos",
  water: "Agua",
  lava: "Lava",
  fire: "Fuego",
  portal: "Portal del Nether",
  end_portal: "Portal del End",
  end_portal_frame: "Marco del portal del End",
  note_block: "Bloque musical",
  wooden_door: "Puerta de madera",
  wooden_trapdoor: "Trampilla de madera",
  fence_gate: "Puerta de valla",
  piston: "Pistón",
  generic: "Cualquier criatura",
  hostile: "Criaturas hostiles",
  player: "Jugador",
  minecart: "Vagoneta",
  boat: "Barca",
  arrow: "Flecha",
  lightning_bolt: "Rayo",
  experience_orb: "Experiencia",
  armor: "Armadura",
  bucket: "Cubo",
  bottle: "Botella",
  shield: "Escudo",
  elytra: "Élitros",
  crossbow: "Ballesta",
  cave: "Cuevas",
  underwater: "Bajo el agua",
  rain: "Lluvia",
  creative: "Modo creativo",
  credits: "Créditos",
  dragon: "Pelea con el dragón",
  menu: "Pantalla de título",
  game: "Durante la partida",
  end: "El End",
  nether: "El Nether",
  overworld: "La superficie",
  under_water: "Bajo el agua",
  button: "Botones",
  toast: "Avisos",
  firework_rocket: "Cohete",
};

export function soundName(names: GameNames, id: string): string {
  const [first = "", ...rest] = id.split(".");
  if (first === "music_disc") return names[`item.minecraft.music_disc_${rest[0]}`] ?? `Disco: ${pretty(rest.join(" "))}`;
  if (!rest.length) return pretty(first);
  if (id === "weather.rain.above") return "Lluvia: en el tejado";
  // «music.overworld.jungle» y «ambient.basalt_deltas.loop» hablan de un bioma.
  const biome = [rest[0], rest[1]].map((r) => r && names[`biome.minecraft.${r}`]).find(Boolean);
  if (biome && (first === "music" || first === "ambient")) return tail(biome, rest.filter((r) => !names[`biome.minecraft.${r}`] && r !== "overworld" && r !== "nether"));
  const [thing = "", ...action] = rest;
  const kinds = first === "entity" ? ["entity"] : first === "item" ? ["item", "block"] : ["block", "item"];
  const own = kinds.map((k) => names[`${k}.minecraft.${thing}`]).find(Boolean) ?? THINGS[thing] ?? pretty(thing);
  return tail(own, action);
}

function tail(name: string, action: string[]): string {
  if (!action.length) return name;
  const last = action.at(-1)!;
  const known = ACTIONS[last];
  const before = action.slice(0, known ? -1 : undefined).map((a) => pretty(a).toLowerCase());
  return `${name}: ${[...before, ...(known ? [known] : [])].join(", ")}`;
}

export interface NamedSound extends Sound {
  name: string;
  group: GroupId;
  find: string;
}

export function nameSounds(sounds: Sound[], names: GameNames): NamedSound[] {
  return sounds
    .map((s) => {
      const name = soundName(names, s.id);
      return { ...s, name, group: groupOf(s.id), find: plainText(`${translate(name)} ${s.text ?? ""} ${s.id.replace(/[._]/g, " ")}`) };
    })
    .sort((a, b) => a.name.localeCompare(b.name, locale()));
}

export function findSounds(sounds: NamedSound[], text: string): NamedSound[] {
  const words = plainText(text).split(/\s+/).filter(Boolean);
  if (!words.length) return sounds;
  const first = words[0]!;
  const starts = (s: NamedSound) => Number(!s.find.startsWith(first));
  return sounds.filter((s) => words.every((w) => s.find.includes(w))).sort((a, b) => starts(a) - starts(b));
}
