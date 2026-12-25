import type { Setting } from "../api/configs";
import { words } from "./groups";

type Entry = [title: string, help?: string];

/** Explicaciones en español de los mods más usados. La clave es la del archivo. */
const KNOWN: Record<string, Record<string, Entry>> = {
  sodium: {
    weather_quality: ["Calidad de la lluvia y la nieve", "«Fast» se ve más simple y va más fluido."],
    leaves_quality: ["Calidad de las hojas", "«Fast» las hace opacas: se nota mucho en los bosques."],
    enable_vignette: ["Oscurecer los bordes de la pantalla"],
    use_closest_point_entity_sort: ["Ordenar criaturas por su punto más cercano", "Corrige transparencias raras a cambio de algo de rendimiento."],
    chunk_builder_threads: ["Hilos para construir el terreno", "0 deja que lo decida solo. Bájalo si el juego da tirones al moverte."],
    chunk_build_defer_mode: ["Esperar a que el terreno esté listo", "«Always» es lo más fluido; «Zero frames» evita que falten bloques un instante."],
    always_defer_chunk_updates_v2: ["No esperar a los cambios del terreno", "Más fluido, pero un bloque puede tardar un instante en aparecer."],
    animate_only_visible_textures: ["Animar solo lo que se ve", "Déjalo activado: mejora el rendimiento sin perder nada."],
    use_entity_culling: ["No dibujar criaturas tapadas", "Mejora el rendimiento."],
    use_fog_occlusion: ["No dibujar lo que tapa la niebla", "Mejora el rendimiento."],
    use_block_face_culling: ["No dibujar las caras ocultas de los bloques", "Mejora el rendimiento."],
    use_no_error_g_l_context: ["Saltarse las comprobaciones del controlador", "Un poco más rápido. Desactívalo si el juego se cierra al abrir."],
    quad_splitting_mode: ["Corte de caras transparentes", "Arregla transparencias que se cruzan, como agua y cristal."],
    enable_memory_tracing: ["Vigilar la memoria de vídeo", "Solo sirve para investigar fallos. Va más lento."],
    use_advanced_staging_buffers: ["Copias rápidas a la gráfica", "Desactívalo solo si ves fallos gráficos."],
    cpu_render_ahead_limit: ["Fotogramas preparados por adelantado", "Más alto es más fluido, pero con más retardo del ratón."],
    has_cleared_donation_button: ["Ocultar el botón de donar"],
    has_seen_donation_prompt: ["Aviso de donación ya visto"],
    terrain_sorting_enabled: ["Ordenar el terreno transparente", "Sin esto, el agua y el cristal se ven mal."],
  },
  iris: {
    enableShaders: ["Usar shaders"],
    shaderPack: ["Paquete de shaders", "Nombre del archivo dentro de «shaderpacks»."],
    maxShadowRenderDistance: ["Distancia de las sombras", "En chunks. Bajarla mejora mucho el rendimiento."],
    disableUpdateMessage: ["No avisar de versiones nuevas"],
    enableDebugOptions: ["Opciones para crear shaders"],
    allowUnknownShaders: ["Permitir shaders sin comprobar", "Pueden verse mal o cerrar el juego."],
    colorSpace: ["Espacio de color", "«sRGB» es lo correcto en casi todas las pantallas."],
  },
  entityculling: {
    renderNametagsThroughWalls: ["Ver los nombres a través de las paredes"],
    tracingDistance: ["Distancia a la que se comprueba", "En bloques. Más lejos solo se oculta lo que queda fuera de la pantalla."],
    tickCulling: ["Parar las animaciones de lo que no se ve"],
    skipEntityCulling: ["No ocultar criaturas", "Actívalo solo si alguna desaparece cuando no debe."],
    skipBlockEntityCulling: ["No ocultar cofres y carteles", "Actívalo solo si alguno desaparece cuando no debe."],
    entityWhitelist: ["Criaturas que siempre se dibujan"],
    blockEntityWhitelist: ["Bloques que siempre se dibujan"],
    debugMode: ["Mostrar datos para investigar fallos"],
    disableF3: ["No añadir datos a la pantalla F3"],
    sleepDelay: ["Descanso entre comprobaciones", "En milisegundos. Más alto gasta menos procesador."],
    hitboxLimit: ["Tamaño máximo que se comprueba"],
  },
  neoforge: {
    showLoadWarnings: ["Avisar de problemas al cargar los mods"],
    experimentalForgeLightPipelineEnabled: ["Iluminación experimental", "Puede verse mejor en algunos modelos de mods, pero va más lento."],
    useCombinedDepthStencilAttachment: ["Modo de profundidad alternativo", "Solo si un mod o tu gráfica lo piden."],
    logUntranslatedConfigurationWarnings: ["Apuntar en el registro los ajustes sin traducir"],
    logUntranslatedItemTagWarnings: ["Apuntar en el registro las etiquetas sin traducir"],
    logLegacyTagWarnings: ["Apuntar en el registro las etiquetas antiguas"],
    removeErroringBlockEntities: ["Borrar los bloques que fallan", "Permite entrar en un mundo que se cierra, pero borra ese bloque y lo que guarde. Haz antes una copia."],
    removeErroringEntities: ["Borrar las criaturas que fallan", "Permite entrar en un mundo que se cierra. Haz antes una copia."],
    fullBoundingBoxLadders: ["Escalar con todo el cuerpo", "Subes la escalera aunque no estés justo en el centro."],
    advertiseDedicatedServerToLan: ["Mostrar el servidor en la red local"],
    permissionHandler: ["Gestor de permisos"],
  },
  fml: {
    earlyWindowControl: ["Ventana de carga temprana", "Desactívala si el juego se queda en negro al arrancar."],
    earlyWindowProvider: ["Tipo de ventana de carga"],
    earlyWindowWidth: ["Ancho de la ventana al arrancar"],
    earlyWindowHeight: ["Alto de la ventana al arrancar"],
    earlyWindowMaximized: ["Arrancar maximizado"],
    earlyWindowFBScale: ["Escala de la ventana de carga"],
    earlyWindowSkipGLVersions: ["Versiones de OpenGL que no se prueban"],
    earlyWindowSquir: ["Ardilla en la pantalla de carga"],
    maxThreads: ["Hilos para cargar los mods", "-1 usa todos los del procesador."],
    versionCheck: ["Buscar versiones nuevas de los mods"],
    disableConfigWatcher: ["No vigilar los cambios de ajustes", "Si lo activas, lo que cambies aquí solo se aplica al reiniciar."],
    disableOptimizedDFU: ["No optimizar la conversión de mundos"],
    defaultConfigPath: ["Carpeta de ajustes de los mundos nuevos"],
    dependencyOverrides: ["Requisitos de mods que se ignoran"],
  },
  jei: {
    enabled: ["Lista de objetos visible"],
    centerSearch: ["Buscador en el centro"],
    lowMemorySlowSearchEnabled: ["Gastar menos memoria al buscar", "La búsqueda va más lenta."],
    cheatToHotbarUsingHotkeysEnabled: ["Darse objetos con las teclas de la barra", "Solo con los trucos activados."],
    addBookmarksToFrontEnabled: ["Favoritos nuevos al principio"],
    lookupFluidContentsEnabled: ["Buscar también por el líquido que contiene"],
    lookupBlockTagsEnabled: ["Incluir etiquetas de bloques"],
    showHiddenIngredients: ["Mostrar objetos ocultos"],
    showTagRecipesEnabled: ["Mostrar las etiquetas como recetas"],
    maxColumns: ["Columnas como máximo"],
    maxRows: ["Filas como máximo"],
    recipeGuiHeight: ["Alto de la ventana de recetas"],
    giveMode: ["Al pulsar un objeto", "«Inventory» lo mete en el inventario; «Mouse pickup» lo deja en el ratón."],
    drawBackground: ["Fondo detrás de la lista"],
    modNameSearchMode: ["Buscar por mod con @"],
    tooltipSearchMode: ["Buscar en la descripción con #"],
    tagSearchMode: ["Buscar por etiqueta con $"],
    colorSearchMode: ["Buscar por color con ^"],
    resourceLocationSearchMode: ["Buscar por identificador con &"],
    creativeTabSearchMode: ["Buscar por pestaña del creativo con %"],
    dragToRearrangeBookmarksEnabled: ["Ordenar favoritos arrastrando"],
    smoothScrollRate: ["Suavidad al desplazar"],
  },
  create: {
    enableTooltips: ["Descripciones de los objetos", "Con Mayús ves para qué sirve y con Ctrl los controles."],
    enableOverstressedTooltip: ["Avisar de máquinas sobrecargadas"],
    explainRenderErrors: ["Apuntar los fallos de dibujado"],
    fanParticleDensity: ["Partículas de los ventiladores", "Bájalo si las fábricas van lentas."],
    filterItemRenderDistance: ["Distancia a la que se ven los filtros", "En bloques."],
    mainMenuConfigButtonRow: ["Fila del botón de Create en el menú", "0 lo quita."],
    ingameMenuConfigButtonRow: ["Fila del botón de Create en la pausa", "0 lo quita."],
    mainMenuConfigButtonOffsetX: ["Desplazar el botón del menú"],
    ingameMenuConfigButtonOffsetX: ["Desplazar el botón de la pausa"],
    ignoreFabulousWarning: ["No avisar de los gráficos fabulosos"],
    rotateWhenSeated: ["Girar la cámara al ir sentado"],
    overlayOffsetX: ["Mover el visor en horizontal"],
    overlayOffsetY: ["Mover el visor en vertical"],
    mountedZoomMultiplier: ["Zoom al conducir un tren"],
    showTrackGraphOnF3: ["Ver la red de vías con F3"],
    showExtendedTrackGraphOnF3: ["Ver la red de vías completa con F3"],
    showTrainMapOverlay: ["Ver los trenes en el mapa", "Necesita un mod de mapa compatible."],
    trainMapColorTheme: ["Colores de las vías en el mapa"],
    enableAmbientSounds: ["Sonido de las máquinas"],
    ambientVolumeCap: ["Volumen máximo de las máquinas"],
    disableWorldGen: ["No generar minerales de Create", "Solo afecta al terreno que aún no has explorado."],
    syncRecipeViewerSearch: ["Compartir la búsqueda con el visor de recetas"],
  },
};
KNOWN.forge = {
  ...KNOWN.neoforge,
  allowMipmapLowering: ["Bajar el suavizado si una textura es pequeña"],
  alwaysSetupTerrainOffThread: ["Preparar el terreno en otro hilo", "Puede ayudar si hay tirones al girar la cámara."],
  calculateAllNormals: ["Calcular la luz de todos los modelos"],
  compressLanIPv6Addresses: ["Acortar direcciones IPv6"],
  stabilizeDirectionGetNearest: ["Orientación estable de los bloques"],
};

const SECTIONS: Record<string, string> = {
  quality: "Calidad",
  advanced: "Avanzado",
  performance: "Rendimiento",
  notifications: "Avisos",
  debug: "Investigar fallos",
  general: "General",
  client: "En tu juego",
  common: "General",
  server: "Servidor",
  search: "Búsqueda",
  appearance: "Apariencia",
  cheating: "Trucos",
  bookmarks: "Favoritos",
  tooltips: "Descripciones",
  input: "Ratón y teclado",
  lookups: "Consultas",
  recipes: "Recetas",
  sorting: "Orden",
  rendering: "Gráficos",
  graphics: "Gráficos",
  gameplay: "Juego",
  mobs: "Criaturas",
  items: "Objetos",
  blocks: "Bloques",
  world: "Mundo",
  other: "Otros",
  misc: "Otros",
  colors: "Colores",
  sound: "Sonido",
  worldgen: "Generación del mundo",
  goggles: "Gafas de ingeniero",
  trains: "Trenes",
};

/** Título y explicación: en español si se conoce el ajuste; si no, lo que diga el mod. */
export function explainSetting(group: string, s: Setting): { title: string; help: string } {
  const known = KNOWN[group]?.[s.key];
  if (known) return { title: known[0], help: known[1] ?? "" };
  // Algunos mods apuntan el nombre bonito en el comentario.
  const name = /^\s*name:\s*(.+)$/im.exec(s.comment)?.[1];
  const help = s.comment
    .replace(/^\s*name:.*$/im, "")
    .replace(/^\s*description:\s*/gim, "")
    .trim();
  return { title: name ? words(name) : words(s.key), help };
}

export const sectionTitle = (title: string) =>
  title
    .split(" › ")
    .map((t) => SECTIONS[t.toLowerCase().replace(/ /g, "")] ?? t)
    .join(" › ");
