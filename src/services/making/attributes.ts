import { atLeast } from "../tools/give";

export interface AttributeInfo {
  id: string;
  label: string;
  what: string;
  /** Cuánto se pone al elegirlo. */
  start: number;
  /** Empieza como porcentaje. */
  percent?: boolean;
  since?: string;
  /** Antes de la 1.21.2 los del jugador iban aparte. */
  player?: boolean;
  min: number;
  max: number;
}

const a = (id: string, label: string, what: string, start: number, extra: Partial<AttributeInfo> = {}): AttributeInfo => ({ id, label, what, start, min: -1024, max: 1024, ...extra });

export const ATTRIBUTES: AttributeInfo[] = [
  a("attack_damage", "Daño", "Cada 2 son un corazón más por golpe.", 4),
  a("attack_speed", "Velocidad de ataque", "Se recupera antes entre golpe y golpe.", 1),
  a("max_health", "Vida", "Cada 2 son un corazón más.", 4),
  a("armor", "Armadura", "Cada punto quita algo de daño. El máximo es 30.", 4),
  a("armor_toughness", "Dureza de armadura", "Aguanta mejor los golpes muy fuertes.", 2),
  a("movement_speed", "Velocidad", "Se camina y se corre más deprisa.", 20, { percent: true }),
  a("jump_strength", "Salto", "Se salta más alto.", 50, { percent: true, since: "1.20.5" }),
  a("safe_fall_distance", "Caída sin daño", "Bloques de más que se puede caer sin hacerse daño.", 10, { since: "1.20.5" }),
  a("scale", "Tamaño", "Hace al jugador más grande o más pequeño.", 50, { percent: true, since: "1.20.5" }),
  a("gravity", "Gravedad", "Con menos, se cae más despacio.", -50, { percent: true, since: "1.20.5" }),
  a("step_height", "Altura de paso", "Sube bloques enteros sin saltar.", 0.5, { since: "1.20.5" }),
  a("block_interaction_range", "Alcance con bloques", "Se rompen y ponen bloques desde más lejos.", 3, { since: "1.20.5", player: true, max: 64 }),
  a("entity_interaction_range", "Alcance al golpear", "Se golpea desde más lejos.", 2, { since: "1.20.5", player: true, max: 64 }),
  a("block_break_speed", "Velocidad al picar", "Se rompen antes los bloques.", 100, { percent: true, since: "1.20.5", player: true }),
  a("mining_efficiency", "Eficiencia", "Como el encantamiento, con la herramienta adecuada.", 10, { since: "1.21", player: true }),
  a("knockback_resistance", "Aguante a empujones", "Con el 100 %, los golpes no mueven.", 0.5, { max: 1 }),
  a("attack_knockback", "Empujón", "Los golpes lanzan más lejos.", 2, { max: 5 }),
  a("explosion_knockback_resistance", "Aguante a explosiones", "Las explosiones empujan menos.", 0.5, { since: "1.21", max: 1 }),
  a("sweeping_damage_ratio", "Barrido", "El golpe de lado hace más daño a los de al lado.", 0.5, { since: "1.21", player: true, max: 1 }),
  a("oxygen_bonus", "Aire bajo el agua", "Se aguanta más sin respirar.", 5, { since: "1.21" }),
  a("water_movement_efficiency", "Moverse en el agua", "El agua frena menos.", 0.5, { since: "1.21", max: 1 }),
  a("submerged_mining_speed", "Picar bajo el agua", "Se rompe antes estando sumergido.", 0.8, { since: "1.21", player: true, max: 20 }),
  a("movement_efficiency", "Terreno difícil", "La arena de almas y la telaraña frenan menos.", 0.5, { since: "1.21", max: 1 }),
  a("sneaking_speed", "Velocidad agachado", "Se avanza más rápido estando agachado.", 0.3, { since: "1.21", player: true, max: 1 }),
  a("burning_time", "Tiempo ardiendo", "Con menos, el fuego se apaga antes.", -50, { percent: true, since: "1.21" }),
  a("luck", "Suerte", "Mejora lo que sale al pescar.", 2),
];

export const attributeInfo = (id: string) => ATTRIBUTES.find((x) => x.id === id) ?? a(id, id, "", 1);

/** El nombre que le da cada versión. */
export function attributeId(version: string, id: string): string {
  if (atLeast(version, "1.21.2")) return `minecraft:${id}`;
  return `minecraft:${attributeInfo(id).player ? "player" : "generic"}.${id}`;
}

export interface EffectInfo {
  id: string;
  label: string;
  since?: string;
  bad?: boolean;
}

const e = (id: string, label: string, extra: Partial<EffectInfo> = {}): EffectInfo => ({ id, label, ...extra });
/** En el orden del juego: hasta la 1.20.1 se guardaban por su número. */
export const EFFECTS: EffectInfo[] = [
  e("speed", "Velocidad"), e("slowness", "Lentitud", { bad: true }), e("haste", "Prisa minera"), e("mining_fatigue", "Fatiga minera", { bad: true }), e("strength", "Fuerza"),
  e("instant_health", "Curación instantánea"), e("instant_damage", "Daño instantáneo", { bad: true }), e("jump_boost", "Salto"), e("nausea", "Náuseas", { bad: true }), e("regeneration", "Regeneración"),
  e("resistance", "Resistencia"), e("fire_resistance", "Resistencia al fuego"), e("water_breathing", "Respiración acuática"), e("invisibility", "Invisibilidad"), e("blindness", "Ceguera", { bad: true }),
  e("night_vision", "Visión nocturna"), e("hunger", "Hambre", { bad: true }), e("weakness", "Debilidad", { bad: true }), e("poison", "Veneno", { bad: true }), e("wither", "Wither", { bad: true }),
  e("health_boost", "Vida extra"), e("absorption", "Absorción"), e("saturation", "Saturación"), e("glowing", "Brillo"), e("levitation", "Levitación", { bad: true }),
  e("luck", "Suerte"), e("unluck", "Mala suerte", { bad: true }), e("slow_falling", "Caída lenta"), e("conduit_power", "Poder de canalizador"), e("dolphins_grace", "Gracia del delfín"),
  e("bad_omen", "Mal presagio", { bad: true }), e("hero_of_the_village", "Héroe de la aldea"), e("darkness", "Oscuridad", { bad: true, since: "1.19" }), e("trial_omen", "Presagio de prueba", { bad: true, since: "1.21" }), e("raid_omen", "Presagio de invasión", { bad: true, since: "1.21" }),
  e("wind_charged", "Carga de viento", { bad: true, since: "1.21" }), e("weaving", "Tejido", { bad: true, since: "1.21" }), e("oozing", "Supuración", { bad: true, since: "1.21" }), e("infested", "Infestación", { bad: true, since: "1.21" }),
];
/** Actúan de golpe: no duran. */
export const INSTANT = ["instant_health", "instant_damage", "saturation"];
export const effectName = (id: string) => EFFECTS.find((x) => x.id === id)?.label ?? id;
export const effectNumber = (id: string) => EFFECTS.findIndex((x) => x.id === id) + 1;

export const inVersion = <T extends { since?: string }>(list: T[], version: string) => list.filter((x) => !x.since || atLeast(version, x.since));
