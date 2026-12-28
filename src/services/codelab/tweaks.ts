/**
 * Ajustes listos del Laboratorio. Cada uno dice, en palabras normales, para qué
 * sirve y qué parte del código cambia. Los valores que se buscan son los del
 * juego original: si una versión no los tiene, el ajuste no se ofrece.
 */
import type { CodeTarget, CodeValue, TweakValue } from "../api/codelab";
import { locale } from "../../i18n";

export type TweakGroup = "limites" | "jugador" | "combate" | "criaturas" | "mundo" | "trabajo" | "imagen";

export type TweakControl =
  | { kind: "toggle" }
  | {
      kind: "range";
      min: number;
      max: number;
      step: number;
      /** Valor del juego original; `null` si no es siempre el mismo. */
      base: number | null;
      format: (v: number) => string;
    }
  /** Número entero que se escribe: para límites enormes, donde una barra no sirve. */
  | { kind: "number"; min: number; max: number; base: number; format: (v: number) => string }
  | { kind: "choice"; base: string; options: [value: string, label: string][] }
  | { kind: "text"; base: string; maxLength: number };

export interface TweakTarget extends CodeTarget {
  /** Refuerza el ajuste donde exista, pero se puede vivir sin él. Con todos así, basta uno. */
  optional?: boolean;
  /** Lo que se escribe en el código a partir de lo que elige el usuario. */
  to: (v: TweakValue) => CodeValue | null;
}

export interface Tweak {
  id: string;
  group: TweakGroup;
  name: string;
  /** Para qué sirve, qué se nota al jugar. */
  what: string;
  /** Qué hace esa parte del código y qué se cambia. */
  how: string;
  /** Algo que conviene saber antes de tocarlo. */
  note?: string;
  control: TweakControl;
  targets: TweakTarget[];
}

export const TWEAK_GROUPS: { id: TweakGroup; label: string; hint: string }[] = [
  { id: "limites", label: "Límites", hint: "Topes que el juego no deja pasar" },
  { id: "jugador", label: "Tu personaje", hint: "Cómo te mueves, comes y resistes" },
  { id: "combate", label: "Combate", hint: "Golpes, arcos y explosiones" },
  { id: "criaturas", label: "Criaturas", hint: "Animales, aldeanos y monstruos" },
  { id: "mundo", label: "Mundo", hint: "Tiempo, clima, plantas y fluidos" },
  { id: "trabajo", label: "Trabajo y máquinas", hint: "Minar, cocinar, encantar y comerciar" },
  { id: "imagen", label: "Imagen y pantalla", hint: "Lo que ves; no cambia el mundo" },
];

const int = (value: number): CodeValue => ({ type: "int", value: Math.round(value) });
const long = (value: number): CodeValue => ({ type: "long", value: String(Math.round(value)) });
const float = (value: number): CodeValue => ({ type: "float", value });
const double = (value: number): CodeValue => ({ type: "double", value });
const text = (value: string): CodeValue => ({ type: "string", value });

/** Cambia un valor concreto, en una o varias apariciones. */
function swap(
  owner: string,
  method: string,
  find: CodeValue,
  to: (v: TweakValue) => CodeValue,
  nth: number[] = [0],
  signature?: string,
): TweakTarget[] {
  return nth.map((n) => ({ class: `net.minecraft.${owner}`, method, signature, find, nth: n, to }));
}

/** Hace que el método responda siempre lo mismo (o nada, si no devuelve nada). */
const answer = (
  owner: string,
  method: string,
  to: (v: TweakValue) => CodeValue | null,
  signature?: string,
): TweakTarget => ({ class: `net.minecraft.${owner}`, method, signature, to });

const nothing = () => null;
const yes = () => int(1);
const no = () => int(0);
const n = (v: TweakValue) => Number(v);

const comma = (v: number, digits = 2) => v.toLocaleString(locale(), { maximumFractionDigits: digits });
const times = (v: number) => (v === 1 ? "Normal" : `×${comma(v)}`);
const seconds = (v: number) => (v < 60 ? `${comma(v)} s` : `${comma(v / 60, 1)} min`);
const minutes = (v: number) => `${comma(v, 1)} min`;
const blocks = (v: number) => `${comma(v)} ${v === 1 ? "bloque" : "bloques"}`;
const days = (v: number) => `${comma(v, 1)} ${v === 1 ? "día" : "días"}`;
const hearts = (v: number) => (v === 0 ? "Nada" : `${comma(v)} ${v === 1 ? "corazón" : "corazones"}`);

const LIVING = "world.entity.LivingEntity";
const PLAYER = "world.entity.player.Player";
const FOOD = "world.food.FoodData";
const SPAWNER = "world.level.BaseSpawner";
const range = (min: number, max: number, step: number, base: number | null, format: (v: number) => string): TweakControl => ({
  kind: "range",
  min,
  max,
  step,
  base,
  format,
});
const toggle: TweakControl = { kind: "toggle" };
const whole = (min: number, max: number, base: number, format: (v: number) => string): TweakControl => ({ kind: "number", min, max, base, format });
const optional = (targets: TweakTarget[]): TweakTarget[] => targets.map((t) => ({ ...t, optional: true }));
/** El mismo ajuste, en los sitios donde ha estado según la versión: vale con que exista uno. */
const either = (...places: TweakTarget[][]): TweakTarget[] => optional(places.flat());
const count = (v: number) => v.toLocaleString(locale());

/** Un límite que vale para los dos lados: −30 000 000 y 30 000 000. */
const bothWays = (owner: string, method: string, make: (v: number) => CodeValue, base: number, nth: number[]): TweakTarget[] => [
  ...swap(owner, method, make(-base), (v) => make(-n(v)), nth),
  ...swap(owner, method, make(base), (v) => make(n(v)), nth),
];
const LEVEL = "world.level.Level";
const CONNECTION = "server.network.ServerGamePacketListenerImpl";

export const TWEAKS: Tweak[] = [
  // ─── Límites ───────────────────────────────────────────────────────────────
  {
    id: "cramming",
    group: "limites",
    name: "Criaturas en un solo bloque",
    what: "Cuántas criaturas caben apretadas en el mismo sitio antes de empezar a hacerse daño.",
    how: "El juego compara cuántas hay con la regla max_entity_cramming, que vale 24. Aquí se desplaza esa comparación.",
    note: "Está pensado para la regla en 24. Si en tu mundo tiene otro número, el límite se mueve lo mismo. Con miles de criaturas juntas el juego irá lento.",
    control: whole(1, 1_000_000, 24, (v) => (v === 1 ? "Una criatura" : `Hasta ${count(v)} criaturas`)),
    // «hay más de regla − 1»: ese 1 pasa a ser 25 − lo elegido.
    targets: swap(LIVING, "pushEntities", int(1), (v) => int(25 - n(v)), [0, 1]),
  },
  {
    id: "worldLimit",
    group: "limites",
    name: "Hasta dónde puedes teletransportarte",
    what: "Lo lejos que puedes llegar con /tp o andando, en bloques desde el centro del mundo.",
    how: "El juego rechaza cualquier sitio a más de 30 000 000 de bloques. Se cambia ese número donde se comprueba.",
    note: "No se puede pasar de 33 500 000: a partir de 33 554 431 el juego no sabe escribir la posición de un bloque. Más allá del borde del mundo recibes daño; se quita con /worldborder damage amount 0.",
    control: whole(1000, 33_500_000, 30_000_000, blocks),
    targets: [
      ...bothWays(LEVEL, "isInWorldBoundsHorizontal", int, 30_000_000, [0, 1]),
      ...optional(bothWays(CONNECTION, "clampHorizontal", double, 3e7, [0])),
      ...optional(bothWays("world.entity.Entity", "absSnapTo", double, 3e7, [0, 1])),
      ...optional(bothWays("world.entity.Entity", "absMoveTo", double, 3e7, [0, 1])),
      // El juego te devuelve un bloque antes del límite.
      ...optional([
        ...swap(PLAYER, "tick", double(-29_999_999), (v) => double(1 - n(v)), [0, 1]),
        ...swap(PLAYER, "tick", double(29_999_999), (v) => double(n(v) - 1), [0, 1]),
      ]),
    ],
  },
  {
    id: "heightLimit",
    group: "limites",
    name: "Altura máxima del teletransporte",
    what: "Hasta qué altura (y profundidad) te deja llegar /tp.",
    how: "El juego rechaza alturas de más de 20 000 000 de bloques, hacia arriba o hacia abajo.",
    note: "Ahí arriba no hay bloques ni se pueden poner: solo cielo. Muy por debajo del mundo mueres por el vacío.",
    control: whole(1000, 2_000_000_000, 20_000_000, blocks),
    targets: [
      ...bothWays(LEVEL, "isOutsideSpawnableHeight", int, 20_000_000, [0]),
      ...optional(bothWays(CONNECTION, "clampVertical", double, 2e7, [0])),
    ],
  },
  {
    id: "giveLimit",
    group: "limites",
    name: "Cantidad máxima con /give",
    what: "Cuántos montones de un objeto puedes darte de una vez.",
    how: "El comando se niega a dar más de 100 montones: 6400 bloques, por ejemplo.",
    note: "Lo que no cabe en el inventario cae al suelo. Con cantidades enormes el juego se puede quedar parado.",
    control: whole(1, 100_000, 100, (v) => (v === 1 ? "Un montón" : `Hasta ${count(v)} montones`)),
    targets: swap("server.commands.GiveCommand", "giveItem", int(100), (v) => int(n(v))),
  },
  {
    id: "renameLimit",
    group: "limites",
    name: "Letras al poner nombre en el yunque",
    what: "Lo largo que puede ser el nombre de un objeto.",
    how: "El yunque admite 50 letras. Hay que cambiarlo en la partida y en la ventana del yunque.",
    control: whole(1, 1000, 50, (v) => (v === 1 ? "Una letra" : `Hasta ${count(v)} letras`)),
    targets: [
      ...swap("world.inventory.AnvilMenu", "validateName", int(50), (v) => int(n(v))),
      ...swap("client.gui.screens.inventory.AnvilScreen", "subInit", int(50), (v) => int(n(v))),
    ],
  },
  {
    id: "spawnDistance",
    group: "limites",
    name: "Distancia mínima de los monstruos",
    what: "Lo cerca de ti que puede aparecer una criatura.",
    how: "El juego no crea criaturas a menos de 24 bloques de un jugador.",
    note: "Con valores bajos aparecerán a tu lado.",
    control: range(0, 64, 4, 24, blocks),
    targets: swap("world.level.NaturalSpawner", "isRightDistanceToPlayerAndSpawnPoint", double(576), (v) => double(n(v) ** 2)),
  },

  // ─── Tu personaje ──────────────────────────────────────────────────────────
  {
    id: "jump",
    group: "jugador",
    name: "Fuerza del salto",
    what: "Cuánto subes al saltar. Con ×1,5 pasas por encima de dos bloques.",
    how: "Al saltar, el juego multiplica el impulso por 1. Aquí cambias ese 1.",
    note: "También saltan más las criaturas. Si te pasas, la caída hace daño.",
    control: range(0.5, 4, 0.1, 1, times),
    targets: either(...[1, 0.42].map((base) => swap(LIVING, "getJumpPower", float(base), (v) => float(base * n(v)), [0], ""))),
  },
  {
    id: "gravity",
    group: "jugador",
    name: "Gravedad",
    what: "Con qué fuerza tira el suelo de ti y de las criaturas. La Luna está en ×0,17.",
    how: "El juego consulta la gravedad de cada criatura, que normalmente es 0,08. Aquí responde siempre con tu número.",
    note: "Los objetos, las flechas y la arena siguen cayendo igual.",
    control: range(0.1, 2, 0.05, 1, times),
    targets: either([answer(LIVING, "getDefaultGravity", (v) => double(0.08 * n(v)))], swap(LIVING, "travel", double(0.08), (v) => double(0.08 * n(v)))),
  },
  {
    id: "noFallDamage",
    group: "jugador",
    name: "Sin daño por caída",
    what: "Puedes caer desde cualquier altura sin perder vida.",
    how: "Hay un cálculo que convierte la altura en daño. Aquí el resultado es siempre 0.",
    note: "Las criaturas tampoco se hacen daño al caer, así que las granjas que las matan por caída dejan de funcionar.",
    control: toggle,
    targets: [answer(LIVING, "calculateFallDamage", no)],
  },
  {
    id: "stepUp",
    group: "jugador",
    name: "Altura que subes andando",
    what: "Con 1 bloque subes cuestas sin saltar, como a caballo.",
    how: "El juego pregunta qué escalón puedes subir sin saltar. Normalmente contesta 0,6 bloques.",
    note: "Vale también para las criaturas, que podrán pasar vallas si lo subes a 1,5 o más.",
    control: range(0.6, 3, 0.1, 0.6, blocks),
    targets: [answer(LIVING, "maxUpStep", (v) => float(n(v)))],
  },
  {
    id: "sprint",
    group: "jugador",
    name: "Velocidad al correr",
    what: "Cuánto más rápido vas al correr que al andar.",
    how: "Correr suma un 30 % a tu velocidad de andar. Aquí cambias ese porcentaje.",
    control: range(10, 200, 5, 30, (v) => `+${v} %`),
    targets: swap(LIVING, "<clinit>", double(0.30000001192092896), (v) => double(n(v) / 100)),
  },
  {
    id: "airControl",
    group: "jugador",
    name: "Control en el aire",
    what: "Cuánto puedes corregir el rumbo mientras saltas o caes.",
    how: "En el aire el juego usa dos velocidades muy bajas: una si corres y otra si no. Aquí se multiplican las dos.",
    control: range(1, 5, 0.25, 1, times),
    targets: [
      ...swap(PLAYER, "getFlyingSpeed", float(0.025999999), (v) => float(0.025999999 * n(v))),
      ...swap(PLAYER, "getFlyingSpeed", float(0.02), (v) => float(0.02 * n(v))),
    ],
  },
  {
    id: "climb",
    group: "jugador",
    name: "Velocidad al trepar",
    what: "Lo rápido que subes por escaleras de mano, enredaderas y andamios.",
    how: "Mientras trepas, el juego te mueve 0,2 bloques hacia arriba en cada instante.",
    control: range(1, 5, 0.25, 1, times),
    targets: swap(LIVING, "handleRelativeFrictionAndCalculateMovement", double(0.2), (v) => double(0.2 * n(v))),
  },
  {
    id: "swim",
    group: "jugador",
    name: "Velocidad al nadar",
    what: "Avanzas más rápido dentro del agua.",
    how: "Dentro del agua, cada paso te empuja muy poco (0,02). Aquí se multiplica ese empuje.",
    note: "También nadan mejor las criaturas terrestres.",
    control: range(1, 5, 0.25, 1, times),
    targets: either(...["travelInWater", "travelInFluid", "travel"].map((m) => swap(LIVING, m, float(0.02), (v) => float(0.02 * n(v))))),
  },
  {
    id: "breath",
    group: "jugador",
    name: "Aire bajo el agua",
    what: "Cuánto aguantas buceando antes de ahogarte.",
    how: "El juego te da 300 instantes de aire, que son 15 segundos.",
    control: range(5, 300, 5, 15, seconds),
    targets: [answer("world.entity.Entity", "getMaxAirSupply", (v) => int(n(v) * 20))],
  },
  {
    id: "walkOnWater",
    group: "jugador",
    name: "Caminar sobre el agua",
    what: "El agua y la lava quietas te sostienen como si fueran suelo.",
    how: "El juego pregunta si una criatura puede apoyarse en un líquido. Solo los lavagantes decían que sí.",
    note: "La lava quema igual aunque estés encima. Las criaturas también caminarán sobre el agua.",
    control: toggle,
    targets: [answer(LIVING, "canStandOnFluid", yes)],
  },
  {
    id: "hunger",
    group: "jugador",
    name: "Aguante del hambre",
    what: "Con más aguante, la barra de comida baja más despacio.",
    how: "Al moverte acumulas cansancio. Cada 4 puntos se gasta un poco de comida; aquí cambias ese 4.",
    control: range(1, 10, 0.5, 1, times),
    targets: swap(FOOD, "tick", float(4), (v) => float(4 * n(v)), [0, 1]),
  },
  {
    id: "noHunger",
    group: "jugador",
    name: "Nunca tener hambre",
    what: "La barra de comida deja de bajar.",
    how: "Se vacía la función que suma cansancio al correr, saltar o luchar.",
    control: toggle,
    targets: [answer(FOOD, "addExhaustion", nothing)],
  },
  {
    id: "alwaysEat",
    group: "jugador",
    name: "Comer siempre",
    what: "Puedes comer aunque tengas la barra llena.",
    how: "El juego pregunta si tienes hambre antes de dejarte comer. Ahora contesta siempre que sí.",
    control: toggle,
    targets: [answer(PLAYER, "canEat", yes)],
  },
  {
    id: "regen",
    group: "jugador",
    name: "Recuperación de vida",
    what: "Cada cuánto recuperas medio corazón con la comida casi llena.",
    how: "Un contador espera 80 instantes (4 segundos) entre cada medio corazón.",
    note: "Curarse gasta comida: si lo aceleras, comerás más.",
    control: range(0.5, 20, 0.5, 4, seconds),
    targets: swap(FOOD, "tick", int(80), (v) => int(n(v) * 20)),
  },
  {
    id: "xpLevel",
    group: "jugador",
    name: "Experiencia por nivel",
    what: "Todos los niveles cuestan lo mismo, en vez de costar cada vez más.",
    how: "Hay una fórmula que pide 7 puntos al principio y más de 100 a partir del nivel 30. Se cambia por un número fijo.",
    control: range(1, 100, 1, null, (v) => `${v} ${v === 1 ? "punto" : "puntos"}`),
    targets: [answer(PLAYER, "getXpNeededForNextLevel", (v) => int(n(v)))],
  },
  {
    id: "pearlDamage",
    group: "jugador",
    name: "Daño de la perla de ender",
    what: "La vida que pierdes al teletransportarte con una perla.",
    how: "Al llegar, el juego te quita 5 puntos de vida, que son dos corazones y medio.",
    control: range(0, 10, 0.5, 2.5, hearts),
    targets: swap("world.entity.projectile.throwableitemprojectile.ThrownEnderpearl", "onHit", float(5), (v) => float(n(v) * 2)),
  },
  {
    id: "pearlSpeed",
    group: "jugador",
    name: "Alcance de la perla de ender",
    what: "Lanzas las perlas con más fuerza y te teletransportas más lejos.",
    how: "Una perla sale a velocidad 1,5. Aquí se multiplica.",
    note: "Si va muy lejos, puede perderse en zonas del mapa que no están cargadas.",
    control: range(0.5, 10, 0.5, 1, times),
    // Según la versión, el número está en la función o aparte.
    targets: either(...["use", "<clinit>"].map((m) => swap("world.item.EnderpearlItem", m, float(1.5), (v) => float(1.5 * n(v))))),
  },
  {
    id: "lavaDamage",
    group: "jugador",
    name: "Daño de la lava",
    what: "La vida que quita cada quemadura al tocar lava.",
    how: "Cada vez que la lava te quema pierdes 4 puntos de vida, que son dos corazones.",
    note: "Vale también para las criaturas. Seguirás ardiendo al salir.",
    control: range(0, 10, 0.5, 2, hearts),
    targets: swap("world.entity.Entity", "lavaHurt", float(4), (v) => float(n(v) * 2)),
  },
  {
    id: "lightningDamage",
    group: "jugador",
    name: "Daño de los rayos",
    what: "La vida que pierdes si te cae un rayo.",
    how: "Un rayo quita 5 puntos de vida: dos corazones y medio.",
    note: "Vale también para las criaturas.",
    control: range(0, 20, 0.5, 2.5, hearts),
    targets: swap("world.entity.Entity", "thunderHit", float(5), (v) => float(n(v) * 2)),
  },
  {
    id: "sleepTime",
    group: "jugador",
    name: "Tiempo durmiendo",
    what: "Lo que tarda en hacerse de día al acostarte.",
    how: "Hay que llevar 100 instantes en la cama (5 segundos) para que cuente como dormido.",
    control: range(0.5, 10, 0.5, 5, seconds),
    targets: swap(PLAYER, "isSleepingLongEnough", int(100), (v) => int(n(v) * 20)),
  },
  {
    id: "sleepNearMonsters",
    group: "jugador",
    name: "Dormir con monstruos cerca",
    what: "Desaparece el «No puedes descansar: hay monstruos cerca».",
    how: "Cada monstruo contesta si te impide dormir. Ahora contestan siempre que no.",
    note: "Siguen ahí mientras duermes.",
    control: toggle,
    targets: [answer("world.entity.monster.Monster", "isPreventingPlayerRest", no)],
  },

  // ─── Combate ───────────────────────────────────────────────────────────────
  {
    id: "attackReach",
    group: "combate",
    name: "Alcance de los golpes",
    what: "Desde qué distancia puedes golpear o usar una criatura.",
    how: "El juego consulta tu alcance, que normalmente es de 3 bloques.",
    note: "Es el cambio que antes detecta un servidor. Úsalo solo en tus mundos.",
    control: range(1, 12, 0.5, 3, blocks),
    targets: [answer(PLAYER, "entityInteractionRange", (v) => double(n(v)))],
  },
  {
    id: "noCooldown",
    group: "combate",
    name: "Golpes sin espera",
    what: "Combate como en la 1.8: cada clic pega con toda la fuerza.",
    how: "Tras cada golpe el arma tarda en recargarse. Se reduce esa espera casi a cero.",
    control: toggle,
    targets: swap(PLAYER, "getCurrentItemAttackStrengthDelay", double(20), () => double(0.1)),
  },
  {
    id: "critical",
    group: "combate",
    name: "Daño de los golpes críticos",
    what: "Cuánto más pegas si golpeas mientras caes.",
    how: "Un golpe crítico multiplica el daño por 1,5.",
    control: range(1, 5, 0.25, 1.5, (v) => `×${comma(v)}`),
    targets: swap(PLAYER, "attack", float(1.5), (v) => float(n(v))),
  },
  {
    id: "arrowDamage",
    group: "combate",
    name: "Daño de las flechas",
    what: "Multiplica el daño de todas las flechas, las tuyas y las de los esqueletos.",
    how: "Cada flecha nace con 2 puntos de daño base, que luego se multiplican por su velocidad.",
    control: range(0.5, 5, 0.25, 1, times),
    targets: swap("world.entity.projectile.arrow.AbstractArrow", "<init>", double(2), (v) => double(2 * n(v))),
  },
  {
    id: "bowSpeed",
    group: "combate",
    name: "Tiempo para tensar el arco",
    what: "Lo que tardas en cargar un disparo completo.",
    how: "El arco llega a su fuerza máxima en 20 instantes, que es 1 segundo.",
    control: range(0.1, 2, 0.1, 1, seconds),
    targets: swap("world.item.BowItem", "getPowerForTime", float(20), (v) => float(n(v) * 20)),
  },
  {
    id: "bowRange",
    group: "combate",
    name: "Fuerza del arco",
    what: "Las flechas salen más rápido, llegan más lejos y hacen más daño.",
    how: "Un disparo completo lanza la flecha a velocidad 3. Aquí se multiplica.",
    control: range(0.5, 4, 0.25, 1, times),
    targets: swap("world.item.BowItem", "releaseUsing", float(3), (v) => float(3 * n(v))),
  },
  {
    id: "tridentDamage",
    group: "combate",
    name: "Daño del tridente lanzado",
    what: "La vida que quita un tridente al dar en el blanco.",
    how: "Un tridente lanzado hace 8 puntos de daño: cuatro corazones.",
    control: range(0, 50, 0.5, 4, hearts),
    targets: swap("world.entity.projectile.arrow.ThrownTrident", "onHitEntity", float(8), (v) => float(n(v) * 2)),
  },
  {
    id: "tntPower",
    group: "combate",
    name: "Potencia de la TNT",
    what: "El tamaño del agujero que deja la dinamita.",
    how: "La TNT explota con potencia 4. Con 0 hace ruido, pero no rompe nada.",
    note: "Por encima de 15 el juego puede quedarse parado unos segundos.",
    control: range(0, 25, 1, 4, String),
    targets: either(
      swap("world.entity.item.PrimedTnt", "<init>", float(4), (v) => float(n(v))),
      swap("world.entity.item.PrimedTnt", "explode", float(4), (v) => float(n(v)), [0, 1]),
    ),
  },
  {
    id: "tntFuse",
    group: "combate",
    name: "Mecha de la TNT",
    what: "El tiempo que tienes para alejarte después de encenderla.",
    how: "La mecha dura 80 instantes, que son 4 segundos.",
    control: range(0.5, 30, 0.5, 4, seconds),
    targets: swap("world.entity.item.PrimedTnt", "<init>", int(80), (v) => int(n(v) * 20)),
  },
  {
    id: "creeperPower",
    group: "combate",
    name: "Explosión del creeper",
    what: "El tamaño de la explosión. Con 0 dan el susto, pero no rompen nada.",
    how: "Cada creeper nace con un radio de explosión de 3.",
    note: "Los creepers que ya estaban en tu mundo conservan su fuerza anterior.",
    control: range(0, 15, 1, 3, String),
    targets: swap("world.entity.monster.Creeper", "<init>", int(3), (v) => int(n(v))),
  },
  {
    id: "creeperFuse",
    group: "combate",
    name: "Mecha del creeper",
    what: "El tiempo entre el siseo y la explosión.",
    how: "Un creeper se hincha durante 30 instantes, que es segundo y medio.",
    note: "Los creepers que ya estaban en tu mundo conservan su mecha anterior.",
    control: range(0.25, 10, 0.25, 1.5, seconds),
    targets: swap("world.entity.monster.Creeper", "<init>", int(30), (v) => int(n(v) * 20)),
  },

  // ─── Criaturas ─────────────────────────────────────────────────────────────
  {
    id: "monsterCap",
    group: "criaturas",
    name: "Cantidad de monstruos",
    what: "Cuántos monstruos pueden aparecer a la vez alrededor de ti.",
    how: "El juego deja de crear monstruos al llegar a 70 por jugador.",
    note: "Con más de 200 el juego puede ir lento.",
    control: range(0, 300, 10, 70, (v) => (v === 0 ? "Ninguno" : `Hasta ${v}`)),
    targets: swap("world.entity.MobCategory", "<clinit>", int(70), (v) => int(n(v))),
  },
  {
    id: "noSunBurn",
    group: "criaturas",
    name: "Los no muertos aguantan el sol",
    what: "Zombis y esqueletos no arden al amanecer.",
    how: "Cada criatura comprueba si el sol la quema. Ahora la respuesta es siempre que no.",
    control: toggle,
    targets: [answer("world.entity.Mob", "isSunBurnTick", no)],
  },
  {
    id: "noPhantoms",
    group: "criaturas",
    name: "Sin fantasmas",
    what: "Los fantasmas no aparecen aunque lleves días sin dormir.",
    how: "Se vacía la función que los hace aparecer.",
    control: toggle,
    targets: [answer("world.level.levelgen.PhantomSpawner", "tick", nothing)],
  },
  {
    id: "phantomDays",
    group: "criaturas",
    name: "Noches sin dormir hasta los fantasmas",
    what: "Cuánto puedes pasar despierto antes de que aparezcan.",
    how: "El juego empieza a enviarlos a los 72 000 instantes, que son 3 días del juego.",
    control: range(1, 30, 1, 3, days),
    targets: swap("world.level.levelgen.PhantomSpawner", "tick", int(72000), (v) => int(n(v) * 24000)),
  },
  {
    id: "endermanCalm",
    group: "criaturas",
    name: "Endermen tranquilos",
    what: "Puedes mirarlos a los ojos sin que se enfaden.",
    how: "El enderman comprueba si lo estás mirando. Ahora cree que nunca lo miras.",
    note: "Si les pegas, se defienden igual.",
    control: toggle,
    targets: either(["isBeingStaredBy", "isLookingAtMe"].map((m) => answer("world.entity.monster.EnderMan", m, no))),
  },
  {
    id: "endermanTeleport",
    group: "criaturas",
    name: "Salto de los endermen",
    what: "Hasta dónde se teletransporta un enderman de una vez.",
    how: "Elige un punto al azar en un cuadrado de 64 bloques de lado: hasta 32 en cada dirección.",
    control: range(0, 128, 4, 32, blocks),
    targets: swap("world.entity.monster.EnderMan", "teleport", double(64), (v) => double(n(v) * 2), [0, 1], ""),
  },
  {
    id: "babyGrowth",
    group: "criaturas",
    name: "Crecimiento de las crías",
    what: "Lo que tarda una cría en hacerse adulta.",
    how: "Las crías nacen con edad −24 000 y suman 1 en cada instante hasta llegar a 0: 20 minutos.",
    note: "Solo afecta a las crías que nazcan a partir de ahora.",
    control: range(0.5, 60, 0.5, 20, minutes),
    targets: either(
      swap("world.entity.AgeableMob", "setBaby", int(-24000), (v) => int(n(v) * -1200)),
      swap("world.entity.AgeableMob", "finalizeSpawn", int(-24000), (v) => int(n(v) * -1200)),
      [answer("world.entity.AgeableMob", "getBabyStartAge", (v) => int(n(v) * -1200))],
    ),
  },
  {
    id: "breedCooldown",
    group: "criaturas",
    name: "Descanso entre crías",
    what: "Cuánto esperan los animales antes de poder criar otra vez.",
    how: "Después de tener una cría, los dos padres esperan 6000 instantes: 5 minutos.",
    control: range(0.5, 20, 0.5, 5, minutes),
    targets: swap("world.entity.animal.Animal", "finalizeSpawnChildFromBreeding", int(6000), (v) => int(n(v) * 1200), [0, 1]),
  },
  {
    id: "eggs",
    group: "criaturas",
    name: "Huevos de las gallinas",
    what: "Cada cuánto pone un huevo cada gallina.",
    how: "Entre huevo y huevo pasan 6000 instantes más otros 6000 al azar: de 5 a 10 minutos.",
    control: range(0.5, 20, 0.5, 5, (v) => `De ${comma(v)} a ${comma(v * 2)} min`),
    targets: swap("world.entity.animal.chicken.Chicken", "aiStep", int(6000), (v) => int(n(v) * 1200), [0, 1]),
  },
  {
    id: "spawnerSpeed",
    group: "criaturas",
    name: "Velocidad de los generadores",
    what: "Los bloques generadores de monstruos trabajan más deprisa.",
    how: "Entre oleada y oleada esperan de 200 a 800 instantes. Se divide entre tu número.",
    note: "Los generadores que ya estaban en tu mundo conservan su ritmo.",
    control: range(1, 20, 1, 1, times),
    targets: [
      ...swap(SPAWNER, "<init>", int(200), (v) => int(200 / n(v))),
      ...swap(SPAWNER, "<init>", int(800), (v) => int(800 / n(v))),
    ],
  },
  {
    id: "spawnerRange",
    group: "criaturas",
    name: "Alcance de los generadores",
    what: "A qué distancia tienes que estar para que un generador funcione.",
    how: "Solo trabajan si hay un jugador a menos de 16 bloques.",
    note: "Los generadores que ya estaban en tu mundo conservan su alcance.",
    control: range(4, 64, 4, 16, blocks),
    targets: swap(SPAWNER, "<init>", int(16), (v) => int(n(v))),
  },

  // ─── Mundo ─────────────────────────────────────────────────────────────────
  {
    id: "daySpeed",
    group: "mundo",
    name: "Velocidad del día",
    what: "Hace que el sol y la luna avancen más deprisa, o los detiene.",
    how: "El reloj del mundo avanza de 1 en 1. Aquí eliges cuánto avanza cada vez.",
    control: range(0, 20, 1, 1, (v) => (v === 0 ? "Parado" : v === 1 ? "Normal" : `×${v} (día de ${comma(20 / v, 1)} min)`)),
    targets: swap("server.level.ServerLevel", "tickTime", long(1), (v) => long(n(v)), [1]),
  },
  {
    id: "cropGrowth",
    group: "mundo",
    name: "Crecimiento de los cultivos",
    what: "Trigo, zanahorias, patatas, remolachas, melones y calabazas crecen antes.",
    how: "Cada planta tiene una probabilidad de crecer calculada a partir del número 25. Cuanto más bajo, más probable.",
    control: range(1, 25, 1, 1, times),
    targets: [
      ...swap("world.level.block.CropBlock", "randomTick", float(25), (v) => float(25 / n(v))),
      ...swap("world.level.block.StemBlock", "randomTick", float(25), (v) => float(25 / n(v))),
    ],
  },
  {
    id: "saplings",
    group: "mundo",
    name: "Crecimiento de los árboles",
    what: "Los brotes se convierten en árbol más deprisa.",
    how: "Un brote crece 1 de cada 7 veces que el juego lo revisa.",
    control: {
      kind: "choice",
      base: "7",
      options: [["14", "Lento"], ["7", "Normal"], ["3", "Rápido"], ["1", "Muy rápido"]],
    },
    targets: swap("world.level.block.SaplingBlock", "randomTick", int(7), (v) => int(n(v))),
  },
  {
    id: "caneHeight",
    group: "mundo",
    name: "Altura de la caña de azúcar",
    what: "Hasta dónde crece sola la caña.",
    how: "La caña deja de crecer cuando mide 3 bloques.",
    control: range(1, 16, 1, 3, blocks),
    targets: swap("world.level.block.SugarCaneBlock", "randomTick", int(3), (v) => int(n(v))),
  },
  {
    id: "noTrample",
    group: "mundo",
    name: "No pisar los cultivos",
    what: "Puedes saltar sobre la tierra arada sin estropearla.",
    how: "La función que convierte la tierra arada en tierra normal al pisarla deja de hacer nada.",
    note: "La tierra arada tampoco se secará sola.",
    control: toggle,
    targets: either([answer("world.level.block.FarmBlock", "turnToDirt", nothing), answer("world.level.block.FarmlandBlock", "turnToBaseBlock", nothing)]),
  },
  {
    id: "waterSpeed",
    group: "mundo",
    name: "Velocidad del agua",
    what: "Lo rápido que se extiende el agua.",
    how: "El agua avanza un bloque cada 5 instantes.",
    control: range(1, 40, 1, 5, (v) => `Un bloque cada ${comma(v / 20)} s`),
    targets: [answer("world.level.material.WaterFluid", "getTickDelay", (v) => int(n(v)))],
  },
  {
    id: "lavaSpeed",
    group: "mundo",
    name: "Velocidad de la lava",
    what: "Lo rápido que se extiende la lava, igual en todas las dimensiones.",
    how: "La lava avanza un bloque cada 30 instantes, o cada 10 en el Nether.",
    control: range(2, 100, 2, 30, (v) => `Un bloque cada ${comma(v / 20)} s`),
    targets: [answer("world.level.material.LavaFluid", "getTickDelay", (v) => int(n(v)))],
  },
  {
    id: "fireSpeed",
    group: "mundo",
    name: "Velocidad del fuego",
    what: "Cada cuánto intenta el fuego propagarse.",
    how: "El fuego espera 30 instantes, más un poco al azar, entre intento e intento.",
    control: range(0.25, 10, 0.25, 1.5, seconds),
    targets: swap("world.level.block.FireBlock", "getFireTickDelay", int(30), (v) => int(n(v) * 20)),
  },
  {
    id: "lightning",
    group: "mundo",
    name: "Rayos en las tormentas",
    what: "Cuántos rayos caen cuando truena.",
    how: "En cada instante, cada zona del mapa tiene una posibilidad entre 100 000 de recibir un rayo.",
    control: range(1, 100, 1, 1, times),
    targets: either(...["tickThunder", "tickChunk"].map((m) => swap("server.level.ServerLevel", m, int(100000), (v) => int(100000 / n(v))))),
  },
  {
    id: "itemLife",
    group: "mundo",
    name: "Tiempo de los objetos en el suelo",
    what: "Lo que tardan en desaparecer las cosas que se te caen, por ejemplo al morir.",
    how: "Un objeto tirado desaparece a los 6000 instantes: 5 minutos.",
    control: range(1, 120, 1, 5, minutes),
    targets: swap("world.entity.item.ItemEntity", "tick", int(6000), (v) => int(n(v) * 1200)),
  },
  {
    id: "xpMagnet",
    group: "mundo",
    name: "Imán de experiencia",
    what: "Desde qué distancia vienen hacia ti los orbes de experiencia.",
    how: "Un orbe busca jugadores a 8 bloques o menos. Hay que cambiar la distancia en tres sitios.",
    control: range(2, 48, 2, 8, blocks),
    targets: either(
      ...["followNearbyPlayer", "tick"].map((m) => swap("world.entity.ExperienceOrb", m, double(64), (v) => double(n(v) ** 2))),
      ...["followNearbyPlayer", "tick", "scanForEntities"].map((m) => swap("world.entity.ExperienceOrb", m, double(8), (v) => double(n(v)), [0, 1])),
    ),
  },
  {
    id: "minecart",
    group: "mundo",
    name: "Velocidad de las vagonetas",
    what: "Lo rápido que puede ir una vagoneta por las vías.",
    how: "Una vagoneta avanza como mucho 0,4 bloques en cada instante: 8 por segundo.",
    note: "A más de 20 bloques por segundo puede salirse en las curvas.",
    control: range(4, 30, 1, 8, (v) => `${v} bloques/s`),
    targets: either(
      swap("world.entity.vehicle.minecart.OldMinecartBehavior", "getMaxSpeed", double(0.4), (v) => double(n(v) / 20)),
      swap("world.entity.vehicle.AbstractMinecart", "getMaxSpeed", double(8), (v) => double(n(v))),
    ),
  },
  {
    id: "boat",
    group: "mundo",
    name: "Velocidad de las barcas",
    what: "Con cuánta fuerza avanza la barca al remar.",
    how: "Cada remada empuja 0,04. Aquí se multiplica.",
    control: range(1, 5, 0.25, 1, times),
    targets: either(...["world.entity.vehicle.boat.AbstractBoat", "world.entity.vehicle.Boat"].map((c) => swap(c, "controlBoat", float(0.04), (v) => float(0.04 * n(v))))),
  },
  {
    id: "rocket",
    group: "mundo",
    name: "Empuje de los cohetes con élitros",
    what: "La velocidad que alcanzas al usar cohetes mientras planeas.",
    how: "Mientras arde, el cohete te lleva hacia una velocidad de 1,5 en la dirección en que miras.",
    note: "Si vas muy rápido, el mapa puede tardar en cargar.",
    control: range(0.5, 4, 0.25, 1, times),
    targets: swap("world.entity.projectile.FireworkRocketEntity", "tick", double(1.5), (v) => double(1.5 * n(v)), [1, 2, 3]),
  },

  // ─── Trabajo y máquinas ────────────────────────────────────────────────────
  {
    id: "beaconRange",
    group: "trabajo",
    name: "Alcance de los faros",
    what: "A qué distancia te llegan los efectos de un faro.",
    how: "Alcanza 10 bloques por cada piso de la pirámide, más otros 10. Aquí se multiplica.",
    control: range(1, 20, 1, 1, times),
    targets: swap("world.level.block.entity.BeaconBlockEntity", "applyEffects", int(10), (v) => int(10 * n(v)), [0, 1]),
  },
  {
    id: "blockReach",
    group: "trabajo",
    name: "Alcance para construir",
    what: "Desde qué distancia puedes colocar y romper bloques.",
    how: "El juego consulta tu alcance, que normalmente es de 4,5 bloques.",
    control: range(2, 24, 0.5, 4.5, blocks),
    targets: [answer(PLAYER, "blockInteractionRange", (v) => double(n(v)))],
  },
  {
    id: "mining",
    group: "trabajo",
    name: "Velocidad al minar",
    what: "Rompes cualquier bloque más deprisa, con o sin herramienta.",
    how: "El avance al picar se divide entre 30, o entre 100 si no llevas la herramienta adecuada. Se reducen esos números.",
    control: range(1, 30, 1, 1, times),
    targets: [
      ...swap("world.level.block.state.BlockBehaviour", "getDestroyProgress", int(30), (v) => int(Math.max(1, 30 / n(v)))),
      ...swap("world.level.block.state.BlockBehaviour", "getDestroyProgress", int(100), (v) => int(Math.max(1, 100 / n(v)))),
    ],
  },
  {
    id: "anyTool",
    group: "trabajo",
    name: "Cualquier herramienta sirve",
    what: "Los bloques siempre sueltan su objeto, aunque los rompas con la mano.",
    how: "El juego comprueba si llevas la herramienta correcta. Ahora la respuesta es siempre que sí.",
    control: toggle,
    targets: [answer(PLAYER, "hasCorrectToolForDrops", yes)],
  },
  {
    id: "unbreakable",
    group: "trabajo",
    name: "Las cosas no se gastan",
    what: "Herramientas, armas y armaduras duran para siempre.",
    how: "Cada uso calcula cuánto desgaste sufre el objeto. Ahora siempre es 0.",
    control: toggle,
    targets: either(["processDurabilityChange", "hurt"].map((m) => answer("world.item.ItemStack", m, no))),
  },
  {
    id: "furnace",
    group: "trabajo",
    name: "Velocidad de los hornos",
    what: "Hornos, ahumadores y altos hornos terminan antes.",
    how: "En cada instante el horno suma 1 al avance, hasta llegar a 200 (o a 100 en los rápidos).",
    note: "Gastan el mismo combustible por segundo, así que cunde más.",
    control: {
      kind: "choice",
      base: "1",
      options: [["1", "Normal"], ["2", "×2"], ["5", "×5"], ["10", "×10"], ["50", "×50"], ["100", "Al instante"]],
    },
    targets: swap("world.level.block.entity.AbstractFurnaceBlockEntity", "serverTick", int(1), (v) => int(n(v)), [7]),
  },
  {
    id: "brewing",
    group: "trabajo",
    name: "Tiempo de las pociones",
    what: "Lo que tarda el soporte para pociones en cada paso.",
    how: "Cada paso dura 400 instantes: 20 segundos.",
    control: range(1, 60, 1, 20, seconds),
    targets: either(
      swap("world.level.block.entity.BrewingStandBlockEntity", "serverTick", int(400), (v) => int(n(v) * 20)),
      swap("world.level.block.entity.BrewingStandBlockEntity", "serverTick", float(400), (v) => float(n(v) * 20)),
    ),
  },
  {
    id: "hopper",
    group: "trabajo",
    name: "Velocidad de las tolvas",
    what: "Cuántos objetos pasa cada tolva por segundo.",
    how: "Después de mover un objeto, la tolva descansa 8 instantes.",
    note: "Puede desajustar máquinas de redstone que cuentan con el ritmo normal.",
    control: {
      kind: "choice",
      base: "8",
      options: [["20", "1 por segundo"], ["8", "Normal (2,5)"], ["4", "5 por segundo"], ["2", "10 por segundo"], ["1", "20 por segundo"]],
    },
    targets: swap("world.level.block.entity.HopperBlockEntity", "tryMoveItems", int(8), (v) => int(n(v))),
  },
  {
    id: "anvilLimit",
    group: "trabajo",
    name: "Yunque sin «demasiado caro»",
    what: "Puedes seguir combinando y reparando objetos por muchos niveles que cueste.",
    how: "El yunque se niega cuando el precio llega a 40 niveles. El límite pasa a ser un millón.",
    control: toggle,
    targets: [
      ...swap("world.inventory.AnvilMenu", "createResult", int(40), () => int(1_000_000), [1, 2]),
      ...either(...["renderLabels", "extractLabels"].map((m) => swap("client.gui.screens.inventory.AnvilScreen", m, int(40), () => int(1_000_000)))),
    ],
  },
  {
    id: "trades",
    group: "trabajo",
    name: "Comercio sin límite",
    what: "Los aldeanos nunca se quedan sin existencias.",
    how: "Cada oferta comprueba si se ha agotado. Ahora la respuesta es siempre que no.",
    control: toggle,
    targets: [answer("world.item.trading.MerchantOffer", "isOutOfStock", no)],
  },
  {
    id: "fishing",
    group: "trabajo",
    name: "Espera al pescar",
    what: "Lo máximo que tarda en acercarse un pez.",
    how: "El juego sortea una espera de entre 100 y 600 instantes: de 5 a 30 segundos.",
    control: range(1, 60, 1, 30, (v) => `Hasta ${seconds(v)}`),
    targets: [
      ...swap("world.entity.projectile.FishingHook", "catchingFish", int(100), (v) => int(Math.max(1, (n(v) * 20) / 6))),
      ...swap("world.entity.projectile.FishingHook", "catchingFish", int(600), (v) => int(n(v) * 20)),
    ],
  },
  {
    id: "pickup",
    group: "trabajo",
    name: "Espera para recoger objetos",
    what: "Lo que tardas en poder recoger lo que suelta un bloque.",
    how: "Un objeto recién soltado espera 10 instantes: medio segundo.",
    control: range(0, 3, 0.1, 0.5, (v) => (v === 0 ? "Al momento" : seconds(v))),
    targets: swap("world.entity.item.ItemEntity", "setDefaultPickUpDelay", int(10), (v) => int(n(v) * 20)),
  },

  // ─── Imagen y pantalla ─────────────────────────────────────────────────────
  {
    id: "nightVision",
    group: "imagen",
    name: "Ver en la oscuridad",
    what: "Aclara las cuevas y la noche, como con una poción de visión nocturna.",
    how: "El juego calcula cuánta visión nocturna tienes. Si no has bebido la poción, es 0.",
    control: range(0, 100, 5, 0, (v) => (v === 0 ? "No" : `${v} %`)),
    targets: either(
      swap("client.renderer.LightTexture", "updateLightTexture", float(0), (v) => float(n(v) / 100), [1]),
      swap("client.renderer.LightmapRenderStateExtractor", "extract", float(0), (v) => float(n(v) / 100), [2]),
    ),
  },
  {
    id: "lowFire",
    group: "imagen",
    name: "Fuego más bajo en pantalla",
    what: "Cuando ardes, las llamas tapan menos la vista.",
    how: "Las llamas se dibujan 0,3 por debajo del centro. Aquí se bajan más.",
    control: range(0, 100, 10, 0, (v) => (v === 0 ? "Normal" : v === 100 ? "Casi oculto" : `${v} % más bajo`)),
    targets: swap("client.renderer.ScreenEffectRenderer", "renderFire", float(-0.3), (v) => float(-0.3 - n(v) * 0.004)),
  },
  {
    id: "noVignette",
    group: "imagen",
    name: "Sin bordes oscuros",
    what: "Quita la sombra de las esquinas de la pantalla.",
    how: "Se vacía la función que dibuja ese marco oscuro.",
    note: "Tampoco verás el aviso rojo al acercarte al borde del mundo.",
    control: toggle,
    targets: either([answer("client.gui.Gui", "renderVignette", nothing), answer("client.gui.Hud", "extractVignette", nothing)]),
  },
  {
    id: "noOverlay",
    group: "imagen",
    name: "Sin calabaza ni escarcha en la vista",
    what: "Llevar una calabaza en la cabeza o congelarte ya no tapa la pantalla.",
    how: "Se vacía la función que dibuja imágenes por encima de toda la vista.",
    control: toggle,
    targets: either([answer("client.gui.Gui", "renderTextureOverlay", nothing), answer("client.gui.Hud", "extractTextureOverlay", nothing)]),
  },
  {
    id: "lavaVision",
    group: "imagen",
    name: "Ver dentro de la lava",
    what: "A qué distancia ves si caes en lava. Ayuda a encontrar la salida.",
    how: "Dentro de la lava, la niebla lo tapa todo a 1 bloque.",
    control: range(1, 32, 1, 1, blocks),
    targets: swap("client.renderer.fog.environment.LavaFogEnvironment", "setupFog", float(1), (v) => float(n(v))),
  },
  {
    id: "nameDistance",
    group: "imagen",
    name: "Distancia de los nombres",
    what: "Desde qué distancia ves los nombres de criaturas y jugadores.",
    how: "Los nombres dejan de dibujarse a partir de 64 bloques.",
    control: range(8, 256, 8, 64, blocks),
    targets: either(
      swap("client.renderer.entity.EntityRenderer", "extractRenderState", double(4096), (v) => double(n(v) ** 2)),
      swap("client.renderer.entity.EntityRenderer", "renderNameTag", double(4096), (v) => double(n(v) ** 2)),
      swap("client.renderer.entity.EntityRenderer", "extractNameTags", double(64), (v) => double(n(v))),
    ),
  },
  {
    id: "sunSize",
    group: "imagen",
    name: "Tamaño del sol",
    what: "Un sol más grande o más pequeño en el cielo.",
    how: "El sol se dibuja con tamaño 30.",
    control: range(0.5, 6, 0.25, 1, times),
    targets: either(swap("client.renderer.SkyRenderer", "renderSun", float(30), (v) => float(30 * n(v)), [0, 1])),
  },
  {
    id: "moonSize",
    group: "imagen",
    name: "Tamaño de la luna",
    what: "Una luna enorme para tus capturas.",
    how: "La luna se dibuja con tamaño 20.",
    control: range(0.5, 8, 0.25, 1, times),
    targets: either(swap("client.renderer.SkyRenderer", "renderMoon", float(20), (v) => float(20 * n(v)), [0, 1])),
  },
  {
    id: "stars",
    group: "imagen",
    name: "Cantidad de estrellas",
    what: "Cuántas estrellas hay en el cielo nocturno.",
    how: "Al arrancar, el juego reparte 1500 estrellas. El número aparece en dos sitios y se cambian los dos.",
    control: range(0, 10000, 500, 1500, (v) => (v === 0 ? "Ninguna" : v.toLocaleString(locale()))),
    // Con cero estrellas no habría nada que dibujar y el juego fallaría.
    targets: swap("client.renderer.SkyRenderer", "buildStars", int(1500), (v) => int(Math.max(1, n(v))), [0, 1]),
  },
  {
    id: "chatHistory",
    group: "imagen",
    name: "Mensajes guardados en el chat",
    what: "Hasta dónde puedes subir para leer mensajes antiguos.",
    how: "El chat borra los más viejos al pasar de 100 líneas.",
    control: range(100, 5000, 100, 100, (v) => `${v.toLocaleString(locale())} líneas`),
    targets: swap("client.gui.components.ChatComponent", "addMessageToDisplayQueue", int(100), (v) => int(n(v))),
  },
  {
    id: "windowTitle",
    group: "imagen",
    name: "Título de la ventana",
    what: "El nombre que aparece arriba en la ventana del juego.",
    how: "El título empieza por la palabra «Minecraft», seguida de la versión.",
    control: { kind: "text", base: "Minecraft", maxLength: 40 },
    targets: swap("client.Minecraft", "createTitle", text("Minecraft"), (v) => text(String(v))),
  },
];

export const tweakById = new Map(TWEAKS.map((t) => [t.id, t]));

/** Conjuntos pensados para empezar con un clic. */
export interface TweakPack {
  id: string;
  name: string;
  what: string;
  tweaks: Record<string, TweakValue>;
}

export const TWEAK_PACKS: TweakPack[] = [
  { id: "moon", name: "Vivir en la Luna", what: "Poca gravedad, saltos largos y un cielo lleno de estrellas.", tweaks: { gravity: 0.2, noFallDamage: true, airControl: 2, stars: 6000 } },
  { id: "calm", name: "Partida tranquila", what: "Creepers que no rompen, sin fantasmas y sin caídas mortales.", tweaks: { creeperPower: 0, noPhantoms: true, noFallDamage: true, endermanCalm: true, itemLife: 30 } },
  { id: "farm", name: "Granja rápida", what: "Cultivos, árboles, crías y huevos sin esperas.", tweaks: { cropGrowth: 8, saplings: "1", babyGrowth: 2, breedCooldown: 1, eggs: 1, noTrample: true } },
  { id: "builder", name: "Constructor", what: "Más alcance, subes escalones andando y picas deprisa.", tweaks: { blockReach: 10, stepUp: 1, mining: 5, unbreakable: true, noFallDamage: true } },
  { id: "classic", name: "Combate clásico", what: "Golpes sin espera y arco rápido, como antes de la 1.9.", tweaks: { noCooldown: true, bowSpeed: 0.7 } },
  { id: "boom", name: "Todo explota", what: "TNT y creepers gigantes, con más monstruos. Haz una copia del mundo.", tweaks: { tntPower: 12, creeperPower: 8, monsterCap: 150, lightning: 20 } },
  { id: "factory", name: "Fábrica veloz", what: "Hornos, tolvas y pociones a toda máquina.", tweaks: { furnace: "10", hopper: "2", brewing: 4, trades: true } },
];
