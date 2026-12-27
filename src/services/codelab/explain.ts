/**
 * Explicaciones en lenguaje normal para quien no sabe programar. Se deducen del
 * nombre que Mojang da a cada cosa, así que orientan; no son una garantía.
 */
import type { CodeLine, CodeValue, MethodSummary } from "../api/codelab";
import { locale } from "../../i18n";

export const shortName = (name: string) => name.split(".").pop()!.replace(/\$/g, " › ");

const WORDS: Record<string, string> = {
  abilities: "habilidades", absorption: "absorción", add: "añadir", advancement: "logro", age: "edad", aggro: "enfado", ai: "inteligencia",
  air: "aire", allow: "permitir", ambient: "ambiental", amount: "cantidad", angle: "ángulo", anger: "enfado", angry: "enfadado", animal: "animal",
  animation: "animación", anvil: "yunque", apply: "aplicar", area: "zona", armor: "armadura", arrow: "flecha", attack: "ataque", attacking: "atacando",
  attribute: "atributo", baby: "cría", bar: "barra", base: "base", beacon: "faro", bed: "cama", bee: "abeja", biome: "bioma", block: "bloque",
  blocks: "bloques", boat: "barca", body: "cuerpo", bonus: "extra", boost: "impulso", boss: "jefe", bow: "arco", box: "caja", break: "romper",
  breath: "respiración", breeding: "cría", brewing: "destilación", bright: "claro", brightness: "brillo", bubble: "burbuja", burn: "quemar", burning: "ardiendo",
  button: "botón", calculate: "calcular", camera: "cámara", can: "puede", cape: "capa", cast: "lanzar", cave: "cueva", center: "centro", chance: "probabilidad",
  change: "cambio", charge: "carga", chat: "chat", check: "comprobar", chest: "cofre", chunk: "zona del mapa", clear: "limpiar", client: "tu pantalla",
  climb: "trepar", close: "cerrar", clouds: "nubes", collision: "choque", color: "color", combat: "combate", command: "comando", cook: "cocinar",
  cooldown: "espera", cost: "coste", count: "cantidad", crafting: "fabricación", create: "crear", creeper: "creeper", critical: "crítico", crop: "cultivo",
  crosshair: "punto de mira", crouch: "agacharse", crouching: "agachado", current: "actual", damage: "daño", dark: "oscuro", darkness: "oscuridad", day: "día",
  dead: "muerto", death: "muerte", decay: "marchitarse", decrease: "reducir", default: "por defecto", delay: "espera", despawn: "desaparición", destroy: "destruir",
  destroyed: "destruido", difficulty: "dificultad", dig: "excavar", dimension: "dimensión", direction: "dirección", distance: "distancia", door: "puerta", double: "doble",
  drag: "rozamiento", dragon: "dragón", draw: "dibujar", drop: "soltar", drops: "objetos soltados", durability: "duración", duration: "duración", eat: "comer",
  effect: "efecto", effects: "efectos", effective: "efectiva", egg: "huevo", elytra: "élitros", emerald: "esmeralda", enchantment: "encantamiento", end: "fin", ender: "ender",
  enderman: "enderman", energy: "energía", enough: "suficiente", entity: "criatura", environment: "entorno", equip: "equipar", equipment: "equipo", exhaustion: "cansancio",
  experience: "experiencia", explode: "explotar", explosion: "explosión", extinguish: "apagar", eye: "ojo", eyes: "ojos", fall: "caída", falling: "cayendo", far: "lejos",
  farm: "tierra arada", fast: "rápido", feet: "pies", field: "campo", finish: "terminar", fire: "fuego", fishing: "pesca", flap: "aletear", flight: "vuelo", flow: "fluir",
  fluid: "líquido", fly: "volar", flying: "vuelo", fog: "niebla", follow: "seguir", food: "comida", fov: "campo de visión", friction: "rozamiento", fuel: "combustible",
  furnace: "horno", fuse: "mecha", game: "juego", generate: "generar", ghast: "ghast", glow: "brillo", glowing: "brillante", goal: "objetivo", golem: "gólem", gravity: "gravedad",
  ground: "suelo", grow: "crecer", growth: "crecimiento", hand: "mano", handle: "gestionar", hard: "difícil", head: "cabeza", heal: "curar", health: "vida", heart: "corazón",
  height: "altura", hidden: "oculto", hit: "golpe", hook: "anzuelo", hopper: "tolva", horizontal: "horizontal", horse: "caballo", hostile: "hostil", hud: "marcadores", hungry: "con hambre",
  hurt: "herir", ice: "hielo", immune: "inmune", impulse: "impulso", in: "en", increase: "aumentar", interact: "interactuar", interaction: "interacción", inventory: "inventario",
  invisible: "invisible", invulnerable: "invulnerable", item: "objeto", items: "objetos", jump: "salto", jumping: "saltando", kill: "matar", knockback: "retroceso", ladder: "escalera de mano",
  land: "aterrizar", launch: "lanzar", lava: "lava", leaves: "hojas", leg: "pierna", level: "nivel", life: "vida", light: "luz", lightning: "rayo", limit: "límite", living: "criatura",
  load: "cargar", local: "local", look: "mirar", looking: "mirando", loot: "botín", love: "amor", luck: "suerte", make: "hacer", max: "máximo", maximum: "máximo", menu: "menú",
  message: "mensaje", min: "mínimo", mine: "minar", minecart: "vagoneta", mob: "criatura", model: "modelo", modifier: "modificador", monster: "monstruo", moon: "luna", mount: "montar",
  move: "mover", movement: "movimiento", moving: "en movimiento", multiplier: "multiplicador", music: "música", name: "nombre", near: "cerca", nearby: "cercano", nearest: "más cercano", next: "siguiente",
  night: "noche", noise: "ruido", number: "número", offset: "desplazamiento", old: "anterior", on: "en", open: "abrir", overlay: "imagen superpuesta", owner: "dueño", oxygen: "oxígeno",
  paint: "pintar", particle: "partícula", particles: "partículas", passenger: "pasajero", path: "camino", pearl: "perla", peaceful: "pacífico", phantom: "fantasma", pick: "elegir", pickup: "recogida",
  place: "colocar", plant: "planta", player: "jugador", players: "jugadores", play: "reproducir", portal: "portal", pose: "postura", position: "posición", potion: "poción", power: "fuerza",
  powered: "cargado", projectile: "proyectil", protection: "protección", pull: "tirar", push: "empujar", radius: "radio", raid: "asalto", rain: "lluvia", raining: "lloviendo", random: "al azar",
  range: "alcance", reach: "alcance", receive: "recibir", recipe: "receta", redstone: "redstone", regen: "regeneración", regeneration: "regeneración", remove: "quitar", render: "dibujar", repair: "reparación",
  reset: "reiniciar", resistance: "resistencia", respawn: "reaparición", rest: "descanso", ride: "montar", riding: "montando", rocket: "cohete", rotation: "giro", run: "ejecutar", saddle: "silla",
  saturation: "saturación", scale: "escala", score: "puntuación", screen: "pantalla", sea: "mar", search: "buscar", seed: "semilla", select: "elegir", selected: "elegido", server: "partida", shadow: "sombra",
  shake: "temblor", shear: "esquilar", shield: "escudo", shoot: "disparar", should: "debe", show: "mostrar", size: "tamaño", skeleton: "esqueleto", sky: "cielo", sleep: "dormir", sleeping: "durmiendo",
  slot: "casilla", slow: "lento", smoke: "humo", sneak: "agacharse", sneaking: "agachado", snow: "nieve", soul: "alma", sound: "sonido", spawn: "aparición", spawner: "generador", spawning: "aparición",
  spectator: "espectador", speed: "velocidad", splash: "salpicadura", spread: "propagación", sprint: "carrera", sprinting: "corriendo", stack: "montón", star: "estrella", stars: "estrellas", start: "empezar",
  state: "estado", step: "paso", stop: "parar", storm: "tormenta", strength: "fuerza", structure: "estructura", sun: "sol", swim: "nadar", swimming: "nadando", swing: "movimiento del brazo", sword: "espada",
  target: "objetivo", teleport: "teletransporte", temperature: "temperatura", text: "texto", texture: "textura", think: "pensar", throw: "lanzar", thrown: "lanzado", thunder: "trueno", thundering: "tronando",
  tick: "instante", ticks: "instantes", time: "tiempo", timer: "contador", title: "título", tnt: "TNT", tool: "herramienta", total: "total", totem: "tótem", touch: "tocar", trade: "comercio", travel: "desplazamiento",
  tree: "árbol", trident: "tridente", trigger: "activar", try: "intentar", under: "bajo", underwater: "bajo el agua", up: "arriba", update: "actualizar", upgrade: "mejora", use: "usar", using: "usando", vertical: "vertical",
  view: "vista", villager: "aldeano", vision: "visión", visible: "visible", volume: "volumen", walk: "andar", walking: "andando", wall: "pared", water: "agua", weapon: "arma", weather: "clima", weight: "peso",
  cause: "causar", killed: "muerto", swell: "hinchazón", swelling: "hinchazón", ignite: "encender", ignited: "encendido", lingering: "persistente", cloud: "nube", additional: "adicional",
  save: "guardar", data: "datos", nutrition: "alimento", needs: "necesita", regenerate: "regenerar", tamed: "domesticado", tame: "domesticar", saddled: "ensillado", leash: "correa", nether: "Nether", redirect: "desviar",
  consume: "consumir", stare: "mirada", stared: "mirado", carried: "que lleva", nearly: "casi", vanish: "desaparecer", bounce: "rebotar", slide: "resbalar", freeze: "congelarse", frozen: "congelado", melt: "derretirse",
  dry: "secarse", moisture: "humedad", honey: "miel", nectar: "néctar", hive: "colmena", nest: "nido", sting: "aguijón", wool: "lana", milk: "leche", ore: "mineral", stone: "piedra", wood: "madera", iron: "hierro", gold: "oro",
  diamond: "diamante", coal: "carbón", bucket: "cubo", bone: "hueso", meal: "polvo", string: "hilo", sand: "arena", rail: "vía", lever: "palanca", piston: "pistón", dispenser: "dispensador", dispense: "dispensar", lamp: "lámpara",
  signal: "señal", hostility: "hostilidad", friendly: "amistoso", neutral: "neutral", wander: "pasear", flee: "huir", avoid: "evitar", panic: "pánico", sit: "sentarse", sitting: "sentado", rider: "jinete", tail: "cola", wing: "ala",
  wet: "mojado", wind: "viento", wither: "wither", wolf: "lobo", world: "mundo", xp: "experiencia", zombie: "zombi",
};

export const words = (name: string) =>
  name
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .split(/[\s_$.]+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase());

/** Traduce lo que reconoce. `null` si no reconoce casi nada: mejor callar que inventar. */
function gloss(list: string[]): string | null {
  const known = list.filter((w) => WORDS[w]);
  if (!known.length || known.length * 2 < list.length) return null;
  return list.map((w) => WORDS[w] ?? w).join(" · ");
}

/** Nombre de un método para quien no programa. */
export const methodTitle = (name: string) =>
  name === "<init>" ? "Al crear uno" : name === "<clinit>" ? "Valores generales" : name;

const named = (name: string) => {
  const g = gloss(words(name).filter((w) => !/^(get|set|is|has|v|next|int|float|double|of|floor|the|data)$/.test(w)));
  return g ? `«${name}» (${g})` : `«${name}»`;
};

/** Para qué se usa un valor, según la línea en la que está. */
export function explainPlace(line: CodeLine, constant: number): string | null {
  const at = line.tokens.findIndex((t) => t.constant === constant);
  if (at < 0) return null;
  const before = line.tokens.slice(0, at).map((t) => t.text).join("");
  const after = line.tokens.slice(at + 1).map((t) => t.text).join("");
  // Paréntesis abiertos a la izquierda: el valor es un dato de esa función.
  let depth = 0;
  for (let i = before.length - 1; i >= 0; i--) {
    if (before[i] === ")") depth++;
    else if (before[i] === "(" && depth-- === 0) {
      const call = /([A-Za-z_$][\w$]*)$/.exec(before.slice(0, i))?.[1];
      if (call === "nextInt") return "Es el tope de un número al azar: con 7, sale uno entre 0 y 6.";
      if (call && call !== "super" && !/^(si|no|int|long|float|double)$/.test(call)) return `Se le pasa a ${named(call)}.`;
      depth = 0;
    }
  }
  if (/^\s*si\b/.test(before)) {
    const names = `${before}${after}`.match(/[A-Za-z_$][\w$]{2,}/g)?.filter((n) => !/^(this|ir|si|no|float|double|int|long|null)$|^v\d+$|^P\d+$/.test(n));
    const what = names?.at(-1);
    return `Sirve para decidir si el juego sigue o salta${what ? `. Se compara con ${named(what)}` : ""}.`;
  }
  const target = /(?:^|\.)\s*([A-Za-z_$][\w$]*) = /.exec(before)?.[1];
  if (target) return /^v\d+$/.test(target) ? `Se guarda en ${target}, que se usa más abajo.` : `Se guarda en ${named(target)}.`;
  if (/^\s*devolver\b/.test(before)) return "Forma parte de la respuesta que da este método.";
  return null;
}

const VERBS: [RegExp, (rest: string | null) => string][] = [
  [/^get$/, (r) => (r ? `Contesta un dato: ${r}` : "Contesta un dato")],
  [/^(is|has|can|should|may|must|does|was|will|needs)$/, (r) => (r ? `Contesta sí o no: ${r}` : "Contesta sí o no")],
  [/^set$/, (r) => (r ? `Guarda un dato: ${r}` : "Guarda un dato")],
  [/^(tick)$/, (r) => `Se ejecuta 20 veces por segundo${r ? `: ${r}` : ""}`],
  [/^(render|draw|extract)$/, (r) => `Dibuja algo en pantalla${r ? `: ${r}` : ""}`],
  [/^(play)$/, (r) => `Reproduce algo${r ? `: ${r}` : ""}`],
  [/^(on)$/, (r) => `Se ejecuta cuando ocurre algo${r ? `: ${r}` : ""}`],
  [/^(create|make|build|new|register|define|init|bootstrap)$/, (r) => `Prepara algo${r ? `: ${r}` : ""}`],
  [/^(save|write|serialize|encode)$/, (r) => `Guarda en el disco${r ? `: ${r}` : ""}`],
  [/^(load|read|parse|decode)$/, (r) => `Lee del disco${r ? `: ${r}` : ""}`],
  [/^(calculate|compute)$/, (r) => `Hace una cuenta${r ? `: ${r}` : ""}`],
];

export function explainMethod(m: Pick<MethodSummary, "name" | "returns">): string {
  if (m.name === "<init>") return "Se ejecuta al crear uno nuevo. Aquí están sus valores de partida.";
  if (m.name === "<clinit>") return "Se ejecuta una vez, al arrancar el juego. Aquí están los valores generales.";
  const [first = "", ...rest] = words(m.name);
  const verb = VERBS.find(([re]) => re.test(first));
  if (verb) return `${verb[1](gloss(rest))}.`;
  const all = gloss([first, ...rest]);
  if (m.returns === "boolean") return all ? `Contesta sí o no: ${all}.` : "Contesta sí o no.";
  return all ? `${all.charAt(0).toUpperCase()}${all.slice(1)}.` : "Sin una explicación clara por su nombre.";
}

const PLACES: [prefix: string, text: string][] = [
  ["net.minecraft.world.entity.animal", "Un animal o algo relacionado con ellos."],
  ["net.minecraft.world.entity.monster", "Un monstruo o algo relacionado con ellos."],
  ["net.minecraft.world.entity.boss", "Un jefe final."],
  ["net.minecraft.world.entity.npc", "Aldeanos y comerciantes."],
  ["net.minecraft.world.entity.projectile", "Algo que se lanza o se dispara."],
  ["net.minecraft.world.entity.vehicle", "Barcas y vagonetas."],
  ["net.minecraft.world.entity.player", "Tu personaje."],
  ["net.minecraft.world.entity.ai", "Cómo piensan las criaturas."],
  ["net.minecraft.world.entity.item", "Objetos sueltos en el mundo: TNT encendida, cosas tiradas…"],
  ["net.minecraft.world.entity", "Criaturas y cosas que se mueven."],
  ["net.minecraft.world.level.block.entity", "Bloques que guardan cosas o trabajan: hornos, cofres, tolvas…"],
  ["net.minecraft.world.level.block", "Cómo se comporta un bloque."],
  ["net.minecraft.world.level.levelgen", "Cómo se genera el mundo. Cambiarlo afecta a las zonas nuevas."],
  ["net.minecraft.world.level.biome", "Biomas: clima y criaturas de cada zona."],
  ["net.minecraft.world.level.material", "Agua y lava."],
  ["net.minecraft.world.level.storage", "Cómo se guarda tu mundo. Mejor no tocarlo."],
  ["net.minecraft.world.level.chunk", "Trozos del mapa. Mejor no tocarlo."],
  ["net.minecraft.world.level", "El mundo y sus reglas."],
  ["net.minecraft.world.item.crafting", "Recetas de fabricación."],
  ["net.minecraft.world.item.enchantment", "Encantamientos."],
  ["net.minecraft.world.item.alchemy", "Pociones."],
  ["net.minecraft.world.item", "Cómo se comporta un objeto."],
  ["net.minecraft.world.inventory", "Las ventanas con casillas: inventario, yunque, cofres…"],
  ["net.minecraft.world.food", "Hambre y comida."],
  ["net.minecraft.world.effect", "Efectos de pociones."],
  ["net.minecraft.world.damagesource", "Tipos de daño."],
  ["net.minecraft.client.renderer", "Cómo se dibuja el mundo. No cambia la partida."],
  ["net.minecraft.client.gui", "Menús y marcadores de la pantalla."],
  ["net.minecraft.client.model", "La forma de criaturas y objetos."],
  ["net.minecraft.client.particle", "Partículas."],
  ["net.minecraft.client.player", "Tu personaje, visto desde tu ordenador."],
  ["net.minecraft.client.sounds", "Sonidos."],
  ["net.minecraft.client.resources", "Sonidos, texturas y textos."],
  ["net.minecraft.client", "El programa que ves en pantalla."],
  ["net.minecraft.server.commands", "Comandos como /give o /tp."],
  ["net.minecraft.server", "La parte que lleva la partida, también en un jugador."],
  ["net.minecraft.network", "Comunicación con servidores. Si lo cambias, no podrás conectarte."],
  ["net.minecraft.data", "Herramientas internas de Mojang. Cambiarlo no se nota al jugar."],
  ["net.minecraft.gametest", "Pruebas internas de Mojang. Cambiarlo no se nota al jugar."],
  ["net.minecraft.util", "Utilidades que usa todo el juego. Mejor no tocarlas."],
  ["net.minecraft.core", "Piezas básicas que usa todo el juego. Mejor no tocarlas."],
  ["com.mojang", "Piezas técnicas de Mojang. Mejor no tocarlas."],
];

export function explainClass(name: string): string {
  return PLACES.find(([p]) => name === p || name.startsWith(p + "."))?.[1] ?? "Una pieza del juego.";
}

/** Sitios en los que un cambio puede dejar el mundo o el juego sin funcionar. */
export const isDelicate = (name: string) =>
  /^(com\.mojang|net\.minecraft\.(network|util|core|world\.level\.(storage|chunk)))\b/.test(name);

const near = (a: number, b: number) => Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b));

/** Qué suele significar un número o un texto. */
export function explainValue(v: CodeValue): string | null {
  if (v.type === "string") {
    if (/\.png$/.test(v.value)) return "La ruta de una imagen del juego. Si no existe, verás cuadros morados.";
    if (/^[a-z_]+(\.[a-zA-Z_\d]+)+$/.test(v.value)) return "La clave de un texto que cambia según tu idioma. Si la cambias, se verá tal cual la escribas.";
    if (/^[a-z_/]+$/.test(v.value)) return "Parece un nombre interno. Cambiarlo puede hacer que algo deje de encontrarse.";
    return "Un texto que usa el juego.";
  }
  const value = Number(v.value);
  if (near(value, Math.PI) || near(value, Math.PI * 2) || near(value, Math.PI / 180) || near(value, 180 / Math.PI))
    return "Un número para calcular ángulos. Mejor no tocarlo.";
  if (v.type === "int" || v.type === "long") {
    if (value === 0 || value === 1) return "Puede ser una cantidad, o un sí (1) o no (0).";
    if (value === 2147483647) return "El número más grande posible: significa «sin límite».";
    if (value === 24000) return "24 000 instantes son un día completo del juego (20 minutos).";
    if (value >= 20 && value <= 1_728_000 && value % 20 === 0) {
      const s = value / 20;
      return `Si es un tiempo, equivale a ${s < 60 ? `${s} s` : `${(s / 60).toLocaleString(locale(), { maximumFractionDigits: 1 })} min`} (20 instantes por segundo).`;
    }
    if (Math.abs(value) > 0xffffff) return "Un número tan grande suele ser un color o un código interno.";
    return null;
  }
  if (value === 1) return "Suele ser «lo normal»: 2 sería el doble y 0,5 la mitad.";
  if (value > 0 && value < 1) return "Puede ser una probabilidad o un multiplicador: 0,25 es un 25 %.";
  return null;
}

/** Tipos cuyo resultado se puede fijar sin romper el juego. */
export function resultKind(returns: string): CodeValue["type"] | "boolean" | "void" | null {
  switch (returns) {
    case "void":
    case "boolean":
    case "int":
    case "long":
    case "float":
    case "double":
      return returns;
    case "byte":
    case "short":
    case "char":
      return "int";
    default:
      return null;
  }
}

const LIMITS = { int: [-2147483648, 2147483647], byte: [-128, 127], short: [-32768, 32767], char: [0, 65535] } as const;

/** Convierte lo escrito en un valor del código, o explica qué falla. */
export function parseValue(type: CodeValue["type"], raw: string, exact?: string): { value: CodeValue } | { error: string } {
  if (type === "string") return raw.length > 2000 ? { error: "El texto es demasiado largo." } : { value: { type, value: raw } };
  const clean = raw.trim().replace(",", ".");
  if (type === "long") {
    if (!/^-?\d{1,19}$/.test(clean)) return { error: "Escribe un número entero." };
    const big = BigInt(clean);
    if (big > 9223372036854775807n || big < -9223372036854775808n) return { error: "El número es demasiado grande." };
    return { value: { type, value: big.toString() } };
  }
  if (!/^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(clean)) return { error: "Escribe un número." };
  const value = Number(clean);
  if (type === "int") {
    const [min, max] = LIMITS[(exact ?? "int") as keyof typeof LIMITS] ?? LIMITS.int;
    if (!Number.isInteger(value)) return { error: "Aquí solo cabe un número entero, sin decimales." };
    if (value < min || value > max) return { error: `Tiene que estar entre ${min.toLocaleString(locale())} y ${max.toLocaleString(locale())}.` };
  }
  if (!Number.isFinite(type === "float" ? Math.fround(value) : value)) return { error: "El número es demasiado grande." };
  return { value: { type, value } as CodeValue };
}

export const showValue = (v: CodeValue | null): string =>
  v === null ? "no hace nada" : v.type === "string" ? `«${v.value}»` : String(v.value).replace(".", ",");
