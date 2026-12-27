import { locale } from "../../i18n";

/**
 * Reglas del juego explicadas. Los nombres salen de mundos reales: hasta la
 * 1.21.10 son como `keepInventory` y desde la 1.21.11, `minecraft:keep_inventory`.
 */
export type RuleGroup = "player" | "mobs" | "world" | "drops" | "chat" | "advanced";

export interface RuleInfo {
  legacy?: string;
  modern?: string;
  title: string;
  help: string;
  group: RuleGroup;
  /** La regla antigua dice lo contrario que el título (`disableRaids`). */
  legacyInverted?: boolean;
  unit?: string;
  min?: number;
  max?: number;
}

export const RULE_GROUPS: { id: RuleGroup; label: string }[] = [
  { id: "player", label: "Jugadores" },
  { id: "mobs", label: "Criaturas" },
  { id: "world", label: "Mundo" },
  { id: "drops", label: "Objetos que caen" },
  { id: "chat", label: "Mensajes" },
  { id: "advanced", label: "Avanzado" },
];

export const RULES: RuleInfo[] = [
  // Jugadores
  { legacy: "keepInventory", modern: "keep_inventory", group: "player", title: "Conservar el inventario al morir", help: "Reapareces con tus objetos y tu experiencia en vez de dejarlos caer." },
  { modern: "pvp", legacy: "pvp", group: "player", title: "Los jugadores pueden atacarse", help: "Desactívalo para que nadie pueda hacer daño a otra persona." },
  { legacy: "naturalRegeneration", modern: "natural_health_regeneration", group: "player", title: "Recuperar vida al estar bien alimentado", help: "Si la quitas, solo te curan las pociones, las manzanas doradas y similares." },
  { legacy: "doImmediateRespawn", modern: "immediate_respawn", group: "player", title: "Reaparecer al instante", help: "Se salta la pantalla de «Has muerto»." },
  { legacy: "fallDamage", modern: "fall_damage", group: "player", title: "Daño por caída", help: "Desactívalo para caer desde cualquier altura sin hacerte daño." },
  { legacy: "fireDamage", modern: "fire_damage", group: "player", title: "Daño por fuego y lava", help: "Sin él, el fuego y la lava no te quitan vida." },
  { legacy: "drowningDamage", modern: "drowning_damage", group: "player", title: "Daño por ahogarse", help: "Sin él puedes bucear todo lo que quieras." },
  { legacy: "freezeDamage", modern: "freeze_damage", group: "player", title: "Daño por congelación", help: "El que hace la nieve polvo si te quedas dentro." },
  { legacy: "playersSleepingPercentage", modern: "players_sleeping_percentage", group: "player", title: "Jugadores que deben dormir", help: "Porcentaje de jugadores en la cama para pasar la noche. Con 1 basta con que duerma uno.", unit: "%", min: 0, max: 101 },
  { legacy: "spawnRadius", modern: "respawn_radius", group: "player", title: "Dispersión al aparecer", help: "A cuántos bloques del punto de inicio puedes aparecer si no tienes cama.", unit: "bloques", min: 0, max: 512 },
  { legacy: "locatorBar", modern: "locator_bar", group: "player", title: "Barra para localizar jugadores", help: "Enseña en pantalla hacia dónde están los demás." },
  { legacy: "allowEnteringNetherUsingPortals", modern: "allow_entering_nether_using_portals", group: "player", title: "Entrar al Nether", help: "Si la quitas, los portales no llevan al Nether." },
  { legacy: "enderPearlsVanishOnDeath", modern: "ender_pearls_vanish_on_death", group: "player", title: "Las perlas de ender desaparecen al morir", help: "Las que hayas lanzado dejan de existir si mueres antes de que caigan." },
  { legacy: "doLimitedCrafting", modern: "limited_crafting", group: "player", title: "Fabricar solo recetas descubiertas", help: "Hay que desbloquear cada receta antes de poder usarla." },
  { legacy: "spectatorsGenerateChunks", modern: "spectators_generate_chunks", group: "player", title: "Los espectadores generan terreno", help: "Si la quitas, quien mira en modo espectador no crea zonas nuevas del mundo." },
  // Criaturas
  { legacy: "doMobSpawning", modern: "spawn_mobs", group: "mobs", title: "Aparecen criaturas", help: "Animales y monstruos aparecen solos. No afecta a los generadores ni a los huevos." },
  { legacy: "spawnMonsters", modern: "spawn_monsters", group: "mobs", title: "Aparecen monstruos", help: "Quítala para tener animales pero no monstruos." },
  { legacy: "mobGriefing", modern: "mob_griefing", group: "mobs", title: "Las criaturas rompen el mundo", help: "Los creepers hacen agujeros, los endermen se llevan bloques… También permite que los aldeanos cosechen." },
  { legacy: "doInsomnia", modern: "spawn_phantoms", group: "mobs", title: "Aparecen fantasmas", help: "Los que atacan de noche cuando llevas varios días sin dormir." },
  { legacy: "doPatrolSpawning", modern: "spawn_patrols", group: "mobs", title: "Patrullas de saqueadores", help: "Grupos de saqueadores que aparecen paseando por el mundo." },
  { legacy: "disableRaids", modern: "raids", legacyInverted: true, group: "mobs", title: "Invasiones a aldeas", help: "Permite que los saqueadores ataquen una aldea." },
  { legacy: "doTraderSpawning", modern: "spawn_wandering_traders", group: "mobs", title: "Vendedor ambulante", help: "El que aparece con sus llamas de vez en cuando." },
  { legacy: "doWardenSpawning", modern: "spawn_wardens", group: "mobs", title: "Aparece el Warden", help: "La criatura de las ciudades antiguas cuando haces demasiado ruido." },
  { legacy: "spawnerBlocksEnabled", modern: "spawner_blocks_work", group: "mobs", title: "Funcionan los generadores", help: "Las jaulas de las mazmorras que crean monstruos." },
  { legacy: "forgiveDeadPlayers", modern: "forgive_dead_players", group: "mobs", title: "Perdonan si mueres", help: "Las criaturas enfadadas contigo se calman cuando mueres cerca." },
  { legacy: "universalAnger", modern: "universal_anger", group: "mobs", title: "Enfado contra todos", help: "Las criaturas enfadadas atacan a cualquiera, no solo a quien las provocó." },
  { legacy: "maxEntityCramming", modern: "max_entity_cramming", group: "mobs", title: "Criaturas que caben en un bloque", help: "Si hay más apretadas en el mismo sitio, empiezan a hacerse daño. Con 0 no hay límite.", min: 0, max: 1000 },
  // Mundo
  { legacy: "doDaylightCycle", modern: "advance_time", group: "world", title: "Pasa el tiempo", help: "Si la quitas, se queda siempre la misma hora del día." },
  { legacy: "doWeatherCycle", modern: "advance_weather", group: "world", title: "Cambia el clima", help: "Si la quitas, el tiempo atmosférico se queda como está." },
  { legacy: "doFireTick", group: "world", title: "El fuego se propaga", help: "Desactívalo para que un incendio no queme tu casa." },
  { modern: "fire_spread_radius_around_player", group: "world", title: "Distancia a la que se propaga el fuego", help: "Bloques alrededor de cada jugador donde el fuego avanza. Con 0 no se propaga; con -1, en todas partes.", unit: "bloques", min: -1, max: 1024 },
  { legacy: "allowFireTicksAwayFromPlayer", group: "world", title: "Fuego lejos de los jugadores", help: "El fuego y la lava siguen activos aunque no haya nadie cerca." },
  { legacy: "tntExplodes", modern: "tnt_explodes", group: "world", title: "La TNT explota", help: "Si la quitas, la TNT no se puede encender." },
  { legacy: "randomTickSpeed", modern: "random_tick_speed", group: "world", title: "Velocidad de crecimiento", help: "Cultivos, árboles y hierba. Lo normal es 3; con números altos todo crece enseguida, pero el juego va más lento.", min: 0, max: 4096 },
  { legacy: "doVinesSpread", modern: "spread_vines", group: "world", title: "Las enredaderas crecen", help: "Evita que las enredaderas cubran tus construcciones." },
  { legacy: "snowAccumulationHeight", modern: "max_snow_accumulation_height", group: "world", title: "Capas de nieve", help: "Hasta cuántas capas se acumulan cuando nieva.", unit: "capas", min: 0, max: 8 },
  { legacy: "waterSourceConversion", modern: "water_source_conversion", group: "world", title: "Agua infinita", help: "Permite hacer pozos de agua que no se gastan." },
  { legacy: "lavaSourceConversion", modern: "lava_source_conversion", group: "world", title: "Lava infinita", help: "La lava se comporta como el agua y crea fuentes nuevas." },
  { legacy: "projectilesCanBreakBlocks", modern: "projectiles_can_break_blocks", group: "world", title: "Los proyectiles rompen bloques", help: "Por ejemplo, una flecha que rompe una vasija decorada." },
  // Objetos
  { legacy: "doTileDrops", modern: "block_drops", group: "drops", title: "Los bloques sueltan objetos", help: "Si la quitas, al romper un bloque no obtienes nada." },
  { legacy: "doMobLoot", modern: "mob_drops", group: "drops", title: "Las criaturas sueltan objetos", help: "Carne, huesos, pólvora… y experiencia." },
  { legacy: "doEntityDrops", modern: "entity_drops", group: "drops", title: "Las cosas colocadas sueltan objetos", help: "Vagonetas, barcas, marcos y soportes para armaduras." },
  { legacy: "blockExplosionDropDecay", modern: "block_explosion_drop_decay", group: "drops", title: "Se pierden objetos al explotar camas y anclas", help: "Una parte de los bloques destruidos no suelta nada." },
  { legacy: "mobExplosionDropDecay", modern: "mob_explosion_drop_decay", group: "drops", title: "Se pierden objetos al explotar creepers", help: "Una parte de los bloques destruidos no suelta nada." },
  { legacy: "tntExplosionDropDecay", modern: "tnt_explosion_drop_decay", group: "drops", title: "Se pierden objetos con la TNT", help: "Una parte de los bloques destruidos no suelta nada." },
  // Mensajes
  { legacy: "showDeathMessages", modern: "show_death_messages", group: "chat", title: "Avisar de las muertes", help: "Escribe en el chat cómo ha muerto cada jugador." },
  { legacy: "announceAdvancements", modern: "show_advancement_messages", group: "chat", title: "Avisar de los logros", help: "Escribe en el chat cuando alguien consigue un progreso." },
  { legacy: "globalSoundEvents", modern: "global_sound_events", group: "chat", title: "Sonidos que oye todo el mundo", help: "Como el rugido del Wither o del dragón al aparecer." },
  { legacy: "sendCommandFeedback", modern: "send_command_feedback", group: "chat", title: "Respuesta de los comandos", help: "El texto que sale en el chat después de usar un comando." },
  { legacy: "logAdminCommands", modern: "log_admin_commands", group: "chat", title: "Avisar a los administradores", help: "Los operadores ven qué comandos usan los demás." },
  { legacy: "commandBlockOutput", modern: "command_block_output", group: "chat", title: "Mensajes de los bloques de comandos", help: "Quítala para que no llenen el chat." },
  { legacy: "reducedDebugInfo", modern: "reduced_debug_info", group: "chat", title: "Ocultar coordenadas en F3", help: "La pantalla F3 enseña menos datos." },
  // Avanzado
  { legacy: "commandBlocksEnabled", modern: "command_blocks_work", group: "advanced", title: "Funcionan los bloques de comandos", help: "Necesarios en muchos mapas de aventura." },
  { legacy: "disableElytraMovementCheck", modern: "elytra_movement_check", legacyInverted: true, group: "advanced", title: "Vigilar el vuelo con élitros", help: "El servidor corrige a quien vuela demasiado deprisa. Quítala si a alguien le da tirones hacia atrás." },
  { legacy: "disablePlayerMovementCheck", modern: "player_movement_check", legacyInverted: true, group: "advanced", title: "Vigilar el movimiento", help: "El servidor corrige a quien se mueve demasiado deprisa." },
  { legacy: "playersNetherPortalDefaultDelay", modern: "players_nether_portal_default_delay", group: "advanced", title: "Espera en el portal", help: "Tiempo dentro del portal del Nether antes de viajar. 20 equivalen a un segundo.", unit: "ticks", min: 0, max: 1200 },
  { legacy: "playersNetherPortalCreativeDelay", modern: "players_nether_portal_creative_delay", group: "advanced", title: "Espera en el portal en creativo", help: "Lo mismo, en modo creativo.", unit: "ticks", min: 0, max: 1200 },
  { legacy: "spawnChunkRadius", group: "advanced", title: "Zona siempre cargada", help: "Tamaño de la zona del punto de inicio que nunca se descarga. Más grande consume más.", min: 0, max: 32 },
  { legacy: "minecartMaxSpeed", modern: "max_minecart_speed", group: "advanced", title: "Velocidad de las vagonetas", help: "Solo funciona con las vagonetas experimentales.", min: 1, max: 1000 },
  { legacy: "maxCommandChainLength", modern: "max_command_sequence_length", group: "advanced", title: "Largo de las cadenas de comandos", help: "Límite de comandos seguidos en bloques y funciones.", min: 0, max: 2147483647 },
  { legacy: "maxCommandForkCount", modern: "max_command_forks", group: "advanced", title: "Ramas de un comando", help: "Límite de objetivos de comandos como «execute».", min: 0, max: 2147483647 },
  { legacy: "commandModificationBlockLimit", modern: "max_block_modifications", group: "advanced", title: "Bloques por comando", help: "Cuántos bloques puede cambiar de golpe «fill» o «clone».", unit: "bloques", min: 1, max: 2147483647 },
];

export interface RuleRow {
  key: string;
  /** Valor tal como se enseña (ya sin invertir). */
  value: string;
  kind: "toggle" | "number";
  title: string;
  help: string;
  group: RuleGroup | "mods";
  unit?: string;
  min: number;
  max: number;
  inverted: boolean;
}

const strip = (key: string) => key.replace(/^minecraft:/, "");
const flip = (v: string) => (v === "true" ? "false" : "true");

/** Texto que entiende el juego para el valor que se ve en pantalla. */
export const rawValue = (row: Pick<RuleRow, "inverted">, shown: string) => (row.inverted ? flip(shown) : shown);

export function describeRules(rules: Record<string, string>): RuleRow[] {
  const known = new Map<string, { info: RuleInfo; index: number; legacy: boolean }>();
  RULES.forEach((info, index) => {
    if (info.modern) known.set(info.modern, { info, index, legacy: false });
    if (info.legacy) known.set(info.legacy, { info, index, legacy: info.legacy !== info.modern });
  });
  return Object.entries(rules)
    .map(([key, raw]) => {
      const hit = known.get(strip(key));
      const toggle = raw === "true" || raw === "false";
      const inverted = !!hit?.info.legacyInverted && hit.legacy;
      const row: RuleRow = {
        key,
        value: inverted && toggle ? flip(raw) : raw,
        kind: toggle ? "toggle" : "number",
        title: hit?.info.title ?? readable(key),
        help: hit?.info.help ?? "La añade un mod o una versión que el launcher aún no conoce.",
        group: hit?.info.group ?? "mods",
        unit: hit?.info.unit,
        min: hit?.info.min ?? -2147483648,
        max: hit?.info.max ?? 2147483647,
        inverted,
      };
      return { row, order: hit?.index ?? RULES.length };
    })
    .sort((a, b) => a.order - b.order || a.row.title.localeCompare(b.row.title, locale()))
    .map((x) => x.row);
}

/** `doRatSpawning` → «do rat spawning»: peor que una traducción, mejor que nada. */
function readable(key: string): string {
  const words = strip(key)
    .replace(/[._:/-]+/g, " ")
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export interface RulePreset {
  id: string;
  title: string;
  help: string;
  /** Con los nombres nuevos y el sentido del título. */
  values: Record<string, string>;
}

export const RULE_PRESETS: RulePreset[] = [
  { id: "calm", title: "Tranquilo", help: "No pierdes tus cosas y las criaturas no rompen nada.", values: { keep_inventory: "true", mob_griefing: "false", spawn_phantoms: "false", fire_spread_radius_around_player: "0", doFireTick: "false" } },
  { id: "build", title: "Para construir", help: "Siempre es de día, no llueve y no aparecen monstruos.", values: { advance_time: "false", advance_weather: "false", spawn_mobs: "false", mob_griefing: "false", spread_vines: "false", fire_spread_radius_around_player: "0", doFireTick: "false" } },
  { id: "friends", title: "Con amigos", help: "Basta con que duerma uno y nadie puede atacar a nadie.", values: { players_sleeping_percentage: "1", pvp: "false", keep_inventory: "true" } },
  { id: "hard", title: "Reto", help: "La vida solo se recupera con pociones y manzanas.", values: { natural_health_regeneration: "false", keep_inventory: "false", universal_anger: "true", forgive_dead_players: "false" } },
];

/** Cambios de un ajuste rápido que de verdad existen en este mundo. */
export function presetChanges(preset: RulePreset, rows: RuleRow[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(preset.values)) {
    const info = RULES.find((r) => r.modern === name || r.legacy === name);
    const row = rows.find((r) => [name, info?.modern, info?.legacy].includes(strip(r.key)));
    if (row && row.value !== value) out[row.key] = value;
  }
  return out;
}
