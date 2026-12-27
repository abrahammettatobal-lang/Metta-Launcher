/** Qué significa cada dato de un mundo, en palabras normales. */
import type { NbtFile, NbtKind, NbtStep } from "../api/nbt";
import { locale } from "../../i18n";

export interface Meaning {
  title: string;
  help?: string;
  /** Es un sí o no, aunque se guarde como número. */
  yesNo?: boolean;
  options?: [value: string, label: string][];
  /** Se guarda en ticks: 20 por segundo. */
  ticks?: boolean;
  /** Cambiarlo puede estropear el mundo. */
  risky?: string;
}

const MODES: [string, string][] = [
  ["0", "Supervivencia"],
  ["1", "Creativo"],
  ["2", "Aventura"],
  ["3", "Espectador"],
];

const LEVEL: Record<string, Meaning> = {
  allowCommands: { title: "Trucos activados", help: "Deja usar comandos como /gamemode.", yesNo: true },
  BorderCenterX: { title: "Centro del borde (X)" },
  BorderCenterZ: { title: "Centro del borde (Z)" },
  BorderDamagePerBlock: { title: "Daño fuera del borde", help: "Por segundo y por cada bloque de distancia." },
  BorderSafeZone: { title: "Margen sin daño", help: "Bloques que se puede salir del borde sin que duela." },
  BorderSize: { title: "Tamaño del borde", help: "Lado del cuadrado, en bloques. Lo normal son 60 millones." },
  BorderSizeLerpTarget: { title: "Tamaño al que va el borde", help: "Solo si se está moviendo." },
  BorderSizeLerpTime: { title: "Tiempo que tarda el borde en moverse", help: "En milésimas de segundo." },
  BorderWarningBlocks: { title: "Aviso por distancia al borde", help: "A cuántos bloques se pone roja la pantalla." },
  BorderWarningTime: { title: "Aviso por tiempo al borde", help: "Segundos antes de que te alcance." },
  clearWeatherTime: { title: "Tiempo despejado asegurado", help: "Mientras quede, no llueve.", ticks: true },
  CustomBossEvents: { title: "Barras de jefe propias", help: "Las creadas con /bossbar." },
  DataPacks: { title: "Paquetes de datos", help: "Cuáles están puestos y cuáles quitados." },
  DataVersion: { title: "Versión de los datos", help: "El juego la usa para saber qué tiene que actualizar.", risky: "Con otro número, el juego puede convertir mal el mundo entero." },
  DayTime: { title: "Hora del mundo", help: "Cada día son 24 000: 0 amanece, 6000 mediodía, 13 000 noche." },
  Difficulty: {
    title: "Dificultad",
    options: [
      ["0", "Pacífico"],
      ["1", "Fácil"],
      ["2", "Normal"],
      ["3", "Difícil"],
    ],
  },
  DifficultyLocked: { title: "Dificultad bloqueada", help: "Quítalo para poder cambiarla desde el juego.", yesNo: true },
  DragonFight: { title: "Pelea con el dragón", help: "Si ya murió, dónde está el portal y las puertas abiertas." },
  DragonKilled: { title: "El dragón está muerto", help: "En «no», volverá a aparecer al entrar en el End.", yesNo: true },
  PreviouslyKilled: { title: "Ya se mató al dragón alguna vez", help: "En «no», la próxima vez suelta de nuevo el huevo y toda la experiencia.", yesNo: true },
  NeedsStateScanning: { title: "Revisar el End al entrar", yesNo: true },
  GameRules: { title: "Reglas del mundo", help: "Más cómodas en «Reglas», dentro de Mundos." },
  game_rules: { title: "Reglas del mundo", help: "Más cómodas en «Reglas», dentro de Mundos." },
  GameType: { title: "Modo de juego inicial", help: "Para quien entra por primera vez.", options: MODES },
  generatorName: { title: "Tipo de terreno", risky: "El terreno nuevo no encajará con el que ya existe." },
  hardcore: { title: "Modo extremo", help: "Si mueres, solo puedes mirar.", yesNo: true },
  initialized: { title: "Mundo ya preparado", yesNo: true, risky: "En «no», el juego vuelve a buscar el punto de aparición." },
  LastPlayed: { title: "Última vez que se jugó", help: "Milésimas de segundo desde 1970. Ordena la lista de mundos." },
  LevelName: { title: "Nombre del mundo", help: "El que sale en la lista del juego." },
  MapFeatures: { title: "Generar estructuras", help: "Aldeas, minas… Solo cuenta en zonas sin explorar.", yesNo: true },
  generate_features: { title: "Generar estructuras", help: "Aldeas, minas… Solo cuenta en zonas sin explorar.", yesNo: true },
  bonus_chest: { title: "Cofre de regalo", help: "Solo cuenta al crear el mundo.", yesNo: true },
  Player: { title: "Tú", help: "Todo lo de quien juega en solitario: posición, inventario, vida…" },
  raining: { title: "Está lloviendo", yesNo: true },
  rainTime: { title: "Tiempo hasta que cambie la lluvia", ticks: true },
  RandomSeed: { title: "Semilla", risky: "El terreno nuevo no encajará con el que ya existe." },
  seed: { title: "Semilla", risky: "El terreno nuevo no encajará con el que ya existe." },
  WorldGenSettings: { title: "Cómo se crea el terreno", help: "Semilla y dimensiones.", risky: "Un error aquí puede impedir que se abra el mundo." },
  dimensions: { title: "Dimensiones", risky: "Un error aquí puede impedir que se abra el mundo." },
  ScheduledEvents: { title: "Funciones programadas", help: "Las pendientes de /schedule." },
  SpawnAngle: { title: "Hacia dónde miras al aparecer", help: "En grados." },
  SpawnX: { title: "Punto de aparición (X)" },
  SpawnY: { title: "Punto de aparición (altura)" },
  SpawnZ: { title: "Punto de aparición (Z)" },
  spawn: { title: "Punto de aparición" },
  thundering: { title: "Hay tormenta", yesNo: true },
  thunderTime: { title: "Tiempo hasta que cambie la tormenta", ticks: true },
  Time: { title: "Tiempo total del mundo", help: "Todo lo que ha estado funcionando.", ticks: true },
  version: { title: "Formato del mundo", help: "19133 en todos los actuales.", risky: "Con otro número el juego no lo abre." },
  Version: { title: "Versión de Minecraft", help: "La última con la que se abrió." },
  WanderingTraderId: { title: "Vendedor ambulante actual" },
  WanderingTraderSpawnChance: { title: "Probabilidad del vendedor ambulante", help: "En tanto por ciento." },
  WanderingTraderSpawnDelay: { title: "Tiempo hasta el vendedor ambulante", ticks: true },
  WasModded: { title: "Se ha abierto con mods", help: "Solo informa.", yesNo: true },
  ServerBrands: { title: "Programas con los que se ha abierto" },
};

const PLAYER: Record<string, Meaning> = {
  abilities: { title: "Habilidades", help: "Volar, no recibir daño, velocidad…" },
  flying: { title: "Está volando", yesNo: true },
  mayfly: { title: "Puede volar", yesNo: true },
  instabuild: { title: "Construcción de creativo", help: "Rompe al instante y no gasta bloques.", yesNo: true },
  invulnerable: { title: "No recibe daño", yesNo: true },
  mayBuild: { title: "Puede construir", yesNo: true },
  flySpeed: { title: "Velocidad al volar", help: "Lo normal es 0,05." },
  walkSpeed: { title: "Velocidad al andar", help: "Lo normal es 0,1." },
  AbsorptionAmount: { title: "Corazones amarillos", help: "Cada corazón son 2." },
  Air: { title: "Aire bajo el agua", help: "300 es todo.", ticks: true },
  Attributes: { title: "Atributos", help: "Vida máxima, velocidad, fuerza…" },
  attributes: { title: "Atributos", help: "Vida máxima, velocidad, fuerza…" },
  active_effects: { title: "Efectos de pociones" },
  ActiveEffects: { title: "Efectos de pociones" },
  Dimension: { title: "Dimensión", help: "minecraft:overworld, minecraft:the_nether o minecraft:the_end." },
  EnderItems: { title: "Cofre de ender" },
  equipment: { title: "Armadura y mano secundaria" },
  fall_distance: { title: "Distancia cayendo", help: "En bloques. Ponla a 0 si apareces cayendo." },
  FallDistance: { title: "Distancia cayendo", help: "En bloques. Ponla a 0 si apareces cayendo." },
  Fire: { title: "Tiempo ardiendo", help: "Negativo si no arde.", ticks: true },
  foodExhaustionLevel: { title: "Cansancio", help: "Al llegar a 4 baja el hambre." },
  foodLevel: { title: "Hambre", help: "20 es la barra llena." },
  foodSaturationLevel: { title: "Saturación", help: "Lo que aguantas antes de que baje el hambre." },
  foodTickTimer: { title: "Contador de comida", ticks: true },
  Health: { title: "Vida", help: "Cada corazón son 2: 20 es lo normal." },
  HurtTime: { title: "Tiempo dolorido", ticks: true },
  Inventory: { title: "Inventario", help: "Más cómodo en «Jugador», dentro de Mundos." },
  LastDeathLocation: { title: "Dónde moriste la última vez" },
  Motion: { title: "Velocidad del movimiento", help: "En X, altura y Z. Ponla a 0 si apareces disparado." },
  OnGround: { title: "Está en el suelo", yesNo: true },
  playerGameType: { title: "Modo de juego", options: MODES },
  previousPlayerGameType: { title: "Modo de juego anterior", options: [["-1", "Ninguno"], ...MODES] },
  PortalCooldown: { title: "Espera para otro portal", ticks: true },
  Pos: { title: "Posición", help: "X, altura y Z." },
  recipeBook: { title: "Libro de recetas", help: "Las que has desbloqueado." },
  respawn: { title: "Dónde reapareces" },
  Rotation: { title: "Hacia dónde miras", help: "Giro y altura de la vista, en grados." },
  Score: { title: "Puntuación al morir" },
  seenCredits: { title: "Ya has visto los créditos", yesNo: true },
  SelectedItemSlot: { title: "Casilla en la mano", help: "De 0 a 8, de izquierda a derecha." },
  SleepTimer: { title: "Tiempo durmiendo", ticks: true },
  SpawnDimension: { title: "Dimensión donde reapareces" },
  SpawnForced: { title: "Reaparecer sin cama", yesNo: true },
  UUID: { title: "Identificador", risky: "El juego dejará de reconocer a quién pertenece." },
  warden_spawn_tracker: { title: "Avisos al warden", help: "Cuántas veces lo has alertado." },
  warning_level: { title: "Nivel de aviso del warden", help: "A la cuarta aparece." },
  XpLevel: { title: "Nivel de experiencia" },
  XpP: { title: "Barra de experiencia", help: "De 0 a 1." },
  XpSeed: { title: "Suerte de la mesa de encantamientos", help: "Con otro número salen otros encantamientos." },
  XpTotal: { title: "Experiencia total" },
  Slot: { title: "Casilla", help: "0–8 barra rápida, 9–35 mochila, 100–103 armadura." },
};

const COMMON: Record<string, Meaning> = {
  id: { title: "Qué es", help: "Su identificador, por ejemplo minecraft:diamond." },
  Count: { title: "Cantidad" },
  count: { title: "Cantidad" },
  components: { title: "Detalles del objeto", help: "Encantamientos, nombre, desgaste…" },
  tag: { title: "Detalles del objeto", help: "Encantamientos, nombre, desgaste…" },
  Damage: { title: "Desgaste", help: "0 es como nuevo." },
  "minecraft:damage": { title: "Desgaste", help: "0 es como nuevo." },
  "minecraft:enchantments": { title: "Encantamientos" },
  "minecraft:stored_enchantments": { title: "Encantamientos del libro" },
  "minecraft:custom_name": { title: "Nombre puesto en el yunque" },
  "minecraft:unbreakable": { title: "Irrompible" },
  Enchantments: { title: "Encantamientos" },
  lvl: { title: "Nivel" },
  amplifier: { title: "Fuerza del efecto", help: "0 es nivel I, 1 es nivel II…" },
  duration: { title: "Duración", help: "-1 no se acaba nunca.", ticks: true },
  ambient: { title: "Viene de un faro", yesNo: true },
  show_particles: { title: "Se ven las partículas", yesNo: true },
  show_icon: { title: "Se ve el icono", yesNo: true },
  // Mapas y otros datos
  scale: { title: "Escala del mapa", help: "De 0 (cercano) a 4 (lejano)." },
  xCenter: { title: "Centro del mapa (X)" },
  zCenter: { title: "Centro del mapa (Z)" },
  locked: { title: "Bloqueado", yesNo: true },
  trackingPosition: { title: "Enseña a los jugadores", yesNo: true },
  unlimitedTracking: { title: "Enseña a los que están lejos", yesNo: true },
  colors: { title: "Dibujo del mapa", help: "Un número por punto: 128 × 128." },
  banners: { title: "Estandartes marcados" },
  frames: { title: "Marcos donde está puesto" },
  map: { title: "Último mapa creado", help: "El siguiente llevará el número de después." },
  Objectives: { title: "Marcadores", help: "Los creados con /scoreboard." },
  PlayerScores: { title: "Puntos de cada jugador" },
  Teams: { title: "Equipos" },
  DisplaySlots: { title: "Dónde se enseña cada marcador" },
  Raids: { title: "Invasiones en marcha" },
  Forced: { title: "Chunks siempre cargados" },
};

export type FileGroup = "world" | "players" | "maps" | "other";
export const GROUPS: { id: FileGroup; label: string }[] = [
  { id: "world", label: "Mundo" },
  { id: "players", label: "Jugadores" },
  { id: "maps", label: "Mapas" },
  { id: "other", label: "Lo demás" },
];

const FILES: Record<string, string> = {
  "level.dat": "Datos del mundo",
  scoreboard: "Marcadores y equipos",
  raids: "Invasiones",
  raids_end: "Invasiones del End",
  random_sequences: "Sorteos del juego",
  idcounts: "Número del último mapa",
  chunks: "Chunks siempre cargados",
  chunk_tickets: "Chunks siempre cargados",
  world_border: "Borde del mundo",
  Fortress: "Fortalezas del Nether",
  Village: "Aldeas",
  Mineshaft: "Minas",
  Stronghold: "Fortalezas del End",
  Temple: "Templos",
  Monument: "Monumentos",
  Mansion: "Mansiones",
};

const stem = (path: string) => path.split("/").at(-1)!.replace(/\.(dat|nbt)$/, "");

export function groupOf(path: string): FileGroup {
  if (path === "level.dat") return "world";
  if (/^players?(data)?\//.test(path)) return "players";
  if (/^map_\d+$/.test(stem(path)) || /\/maps\/\d+\.dat$/.test(path)) return "maps";
  return "other";
}

export function fileName(f: Pick<NbtFile, "path" | "player">): string {
  if (f.path === "level.dat") return FILES["level.dat"]!;
  const name = stem(f.path);
  const map = /^(?:map_)?(\d+)$/.exec(name);
  if (groupOf(f.path) === "players") return f.player ?? `Jugador ${name.slice(0, 8)}`;
  if (groupOf(f.path) === "maps" && map) return `Mapa n.º ${map[1]}`;
  const known = FILES[name];
  const words = known ?? name.replace(/[_-]+/g, " ");
  const where = /^DIM-1\/|the_nether/.test(f.path) ? " (Nether)" : /^DIM1\/|the_end/.test(f.path) ? " (End)" : "";
  return words.charAt(0).toUpperCase() + words.slice(1) + (words.endsWith("del End") ? "" : where);
}

/** Explicación de un dato según dónde está, o `null` si no se conoce. */
export function meaningOf(path: NbtStep[], file: string): Meaning | null {
  const key = path.at(-1);
  if (typeof key === "number") return spot(path);
  if (key === undefined) return null;
  const player = groupOf(file) === "players" || path.includes("Player");
  // Dentro de un objeto, `Slot` o `id` no son del jugador ni del mundo.
  const inside = path.length > (path[0] === "Data" ? 2 : 1);
  const tables = player && path.at(-1) !== "Player" ? [PLAYER, COMMON] : inside ? [COMMON, LEVEL] : [LEVEL, COMMON];
  for (const t of tables) if (Object.hasOwn(t, key)) return t[key]!;
  return null;
}

/** Números sin nombre que se entienden por su sitio. */
function spot(path: NbtStep[]): Meaning | null {
  const names: Record<string, string[]> = { Pos: ["X", "Altura", "Z"], Motion: ["Hacia X", "Hacia arriba", "Hacia Z"], Rotation: ["Giro", "Arriba y abajo"], pos: ["X", "Altura", "Z"] };
  const title = names[String(path.at(-2))]?.[path.at(-1) as number];
  return title ? { title } : null;
}

export const KIND_NAME: Record<NbtKind, string> = {
  byte: "Número muy pequeño o sí/no (byte)",
  short: "Número pequeño (short)",
  int: "Número entero (int)",
  long: "Número entero grande (long)",
  float: "Número con decimales (float)",
  double: "Número con decimales y más precisión (double)",
  string: "Texto (string)",
  list: "Lista",
  compound: "Grupo de datos",
  byteArray: "Serie de números muy pequeños",
  intArray: "Serie de números",
  longArray: "Serie de números grandes",
};

export const isBox = (k: NbtKind) => k === "compound" || k === "list";

export function sizeText(kind: NbtKind, size: number | null): string {
  const n = size ?? 0;
  if (kind === "compound") return n === 1 ? "1 dato" : `${n.toLocaleString(locale())} datos`;
  if (kind === "list") return n === 0 ? "vacía" : n === 1 ? "1 cosa" : `${n.toLocaleString(locale())} cosas`;
  return n === 1 ? "1 número" : `${n.toLocaleString(locale())} números`;
}

/** «12 min 30 s» para los valores que se guardan en ticks. */
export function ticksText(value: string): string | null {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 20) return null;
  const s = Math.round(n / 20);
  const parts = [
    [Math.floor(s / 86_400), "d"],
    [Math.floor(s / 3600) % 24, "h"],
    [Math.floor(s / 60) % 60, "min"],
    [s % 60, "s"],
  ].filter(([v]) => v) as [number, string][];
  return parts
    .slice(0, 2)
    .map(([v, u]) => `${v} ${u}`)
    .join(" ");
}

/** El mismo archivo puede tener miles de sitios: así se lee uno. */
export const pathText = (path: NbtStep[], file: string) => path.map((s, i) => (typeof s === "number" ? (spot(path.slice(0, i + 1))?.title ?? `n.º ${s + 1}`) : (meaningOf(path.slice(0, i + 1), file)?.title ?? s))).join(" › ");
