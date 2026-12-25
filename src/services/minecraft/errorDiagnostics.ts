/**
 * Diagnóstico de errores de Minecraft.
 *
 * Lee las últimas líneas del registro y el código de salida, y explica qué pasó
 * y qué hacer. Dos cuidados evitan falsos culpables:
 *  - las líneas informativas no cuentan (todas las partidas mencionan OpenGL);
 *  - los fallos de sesión y de red solo se señalan si no hay nada más, porque
 *    con una cuenta offline aparecen siempre.
 */

export interface LaunchDiagnosis {
  title: string;
  cause: string;
  suggestions: string[];
  severity: "fatal" | "warn";
  /** Datos sacados del registro: mods, archivos o la excepción. */
  details: string[];
}

interface Pattern {
  regex: RegExp;
  title: string;
  cause: string | ((m: RegExpExecArray, text: string) => string);
  suggestions: string[];
  details?: (text: string) => string[];
  severity?: LaunchDiagnosis["severity"];
  /** Solo si ningún otro patrón encaja. */
  fallback?: boolean;
}

/** Java que corresponde a una versión de archivo de clase: 61 → 17. */
export const classFileJava = (version: number) => version - 44;

const unique = (list: string[]) => [...new Set(list.map((s) => s.trim()).filter(Boolean))];
const all = (text: string, regex: RegExp, pick: (m: RegExpMatchArray) => string) =>
  unique([...text.matchAll(regex)].map(pick)).slice(0, 8);

/** Dependencias que faltan, con el formato de cada loader. */
export function missingDependencies(text: string): string[] {
  return unique([
    // Fabric: "- Mod 'Sodium Extra' (sodium-extra) 0.5 requires version 0.5 or later of sodium, which is missing!"
    ...all(text, /Mod '([^']+)' \([^)]*\)[^\n]*? requires ([^\n]*?) of (?:mod )?'?([\w -]+?)'?(?: \([\w-]+\))?, which is missing/g, (m) => `${m[1]} necesita ${m[3]} (${m[2]!.replace("any version", "cualquier versión").replace(/^version /, "")})`),
    // Forge: "Mod ID: 'jei', Requested by: 'x', Expected range: '[1,)', Actual version: '[MISSING]'"
    ...all(text, /Mod ID: '([^']+)', Requested by: '([^']+)', Expected range: '([^']*)', Actual version: '\[MISSING\]'/g, (m) => `${m[2]} necesita ${m[1]} ${m[3]}`),
    // NeoForge: "Mod jeresources requires jei 19 or above ... Currently, jei is not installed"
    ...all(text, /Mod §?e?([\w-]+)(?:§r)? requires §?6?([\w-]+)(?:§r)? [^\n]*?\n?[^\n]*?is (?:§o)?not installed/g, (m) => `${m[1]} necesita ${m[2]}`),
  ]);
}

/** Mods que el propio juego señala como culpables. */
export function blamedMods(text: string): string[] {
  return unique([
    ...all(text, /provided by '([\w-]+)'/g, (m) => m[1]!),
    ...all(text, /Mixin apply for mod ([\w-]+) failed/g, (m) => m[1]!),
    ...all(text, /Mixin apply failed ([\w.-]+?)\.(?:mixins?\.)?(?:refmap\.)?json/g, (m) => m[1]!),
    ...all(text, /Mod File: (?:\S*\/)?([^\s/]+\.jar)/g, (m) => m[1]!),
    ...all(text, /Failure message: ([^\n(]+?)(?: \([\w-]+\))? (?:has failed|encountered)/g, (m) => m[1]!),
  ]);
}

/** Lo que cada mod dice que le pasa, en los informes de Forge y NeoForge. */
export function modMessages(text: string): string[] {
  return all(text, /Failure message: ([^\n]+)/g, (m) => m[1]!.replace(/§./g, "").trim()).filter((m) => !/has failed to load correctly|encountered an error/.test(m));
}

/**
 * Parte del informe que habla del error. Lo que viene detrás (datos del equipo,
 * bibliotecas cargadas, lista de mods) menciona de todo y daría culpables falsos.
 */
export function relevantLines(lines: string[]): string[] {
  const isReport = lines.some((l) => /^---- Minecraft Crash Report ----|^# A fatal error has been detected|^# There is insufficient memory/.test(l));
  if (!isReport) return lines;
  const out: string[] = [];
  let skipping = false;
  for (const l of lines) {
    if (/^-- (?:System Details|Thread Dump) --|^Dynamic libraries:|^-{10,}\s+P R O C E S S/.test(l)) skipping = true;
    // En la consola, tras el informe siguen saliendo líneas normales.
    else if (skipping && /^\[\d{2}:\d{2}|^---- Minecraft Crash Report|^#@!@#/.test(l)) skipping = false;
    if (!skipping) out.push(l);
  }
  return out;
}

const PATTERNS: Pattern[] = [
  {
    regex: /Error: Watchdog(?: \(Client shutdown|[\s\S]*Description: Client shutdown)|Description: Client shutdown/,
    title: "Tardó demasiado en cerrarse",
    cause: "Ya estabas saliendo del juego y algo no terminó a tiempo, así que se cerró a la fuerza. Tu mundo ya estaba guardado.",
    suggestions: ["Si pasa siempre, actualiza el mod señalado.", "Si solo pasó una vez, no hace falta hacer nada."],
    severity: "warn",
  },
  {
    regex: /A single server tick took|ServerHangWatchdog|Description: Watching Server/,
    title: "El mundo se quedó congelado",
    cause: "Algo del mundo tardó más de un minuto en calcularse y el juego se cerró para no quedarse bloqueado.",
    suggestions: ["Baja la distancia de simulación.", "Si pasa siempre en el mismo sitio, revisa las granjas o máquinas de esa zona."],
    details: blamedMods,
  },
  {
    regex: /UnsupportedClassVersionError|compiled by a more recent version of the Java Runtime/i,
    title: "Java demasiado antiguo",
    cause: (_, text) => {
      const n = /class file version (\d+)/.exec(text)?.[1];
      return n
        ? `Algo de esta instancia necesita Java ${classFileJava(Number(n))} y se abrió con uno anterior.`
        : "Algo de esta instancia necesita un Java más nuevo que el que se usó.";
    },
    suggestions: [
      "En Editar → Java, elige «Automático»: Metta descarga la versión correcta.",
      "Si solo pasa con un mod, puede ser de una versión de Minecraft más nueva.",
    ],
  },
  {
    regex: /Conflicting collector combinations|Multiple garbage collectors selected/i,
    title: "Dos recolectores de memoria a la vez",
    cause: "Los argumentos de Java eligen más de un recolector.",
    suggestions: ["En Editar → Java, escoge un solo ajuste de rendimiento.", "Revisa también los argumentos globales en Ajustes."],
  },
  {
    regex: /Unrecognized (?:VM )?option:? ?'?([^\s']+)/i,
    title: "Java no admite un argumento",
    cause: (m) => `Este Java no conoce «${m[1]}».`,
    suggestions: ["Quita ese argumento en Editar → Java o en Ajustes.", "O usa una versión de Java más nueva."],
  },
  {
    regex: /Could not reserve enough space|Invalid maximum heap size|insufficient memory for the Java Runtime|os::commit_memory/i,
    title: "No hay memoria libre suficiente",
    cause: "Se pidió más memoria de la que el equipo tiene libre en este momento.",
    suggestions: ["Baja la memoria máxima de la instancia.", "Cierra otros programas antes de jugar."],
  },
  {
    regex: /Could not create the Java Virtual Machine/i,
    title: "Java no pudo arrancar",
    cause: "Alguno de sus argumentos no es válido.",
    suggestions: ["En Editar → Java, vuelve al ajuste «Predeterminado».", "Vacía también los argumentos globales en Ajustes."],
  },
  {
    regex: /OutOfMemoryError|Java heap space|GC overhead limit/i,
    title: "Se acabó la memoria",
    cause: "Minecraft necesitó más memoria de la que tiene asignada.",
    suggestions: ["Sube la memoria máxima de la instancia: 6 u 8 GB en modpacks grandes.", "Baja la distancia de renderizado."],
  },
  {
    regex: /which is missing!|Missing or unsupported mandatory dependencies|Could not find required mod|is (?:§o)?not installed/i,
    title: "Falta un mod",
    cause: "Un mod necesita otro que no está instalado, o que tiene una versión distinta.",
    suggestions: ["Abre Contenido: los mods con problemas salen marcados y puedes instalar lo que falta."],
    details: missingDependencies,
  },
  {
    regex: /Incompatible mods? (?:set|found)|is incompatible with|breaks? (?:any )?version|ModResolutionException/i,
    title: "Mods que no se llevan bien",
    cause: "Hay dos mods incompatibles, o uno en una versión que otro no acepta.",
    suggestions: ["Abre Contenido y busca actualizaciones.", "Desactiva uno de los dos y vuelve a probar."],
    details: (text) => unique([...blamedMods(text), ...all(text, /Mod '([^']+)' \([^)]*\)[^\n]*is incompatible with/g, (m) => m[1]!)]),
  },
  {
    regex: /Duplicate mods? found|Found (?:a )?duplicate mod|duplicate mods/i,
    title: "Mod repetido",
    cause: "Hay dos archivos del mismo mod.",
    suggestions: ["Abre Contenido: los repetidos salen marcados. Borra el más antiguo."],
  },
  {
    regex: /Mixin apply (?:for mod|failed)|MixinApplyError|InvalidMixinException|InjectionError|MixinTransformerError/i,
    title: "Un mod no encaja con esta versión",
    cause: "Un mod intentó modificar el juego y no encontró lo que esperaba.",
    suggestions: ["Actualiza o desactiva el mod señalado.", "Si no hay ninguno, usa la búsqueda paso a paso."],
    details: blamedMods,
  },
  {
    regex: /LayerInstantiationException|java\.lang\.module\.ResolutionException|export package .+ to module|in both module/i,
    title: "Dos módulos contienen lo mismo",
    cause: "Forge o NeoForge encontró el mismo paquete en dos archivos, normalmente dos mods que incluyen la misma biblioteca.",
    suggestions: ["Busca mods repetidos en Contenido.", "Si no tienes mods, repara la instancia desde Editar."],
    details: (text) => all(text, /Modules? ([\w.]+) and ([\w.]+) export package/g, (m) => `${m[1]} y ${m[2]}`),
  },
  {
    regex: /NoSuchMethodError.*GameRules\.bootstrap/i,
    title: "client.jar modificado incompatible",
    cause: "Tu client.jar no coincide con las clases de esta versión de Minecraft.",
    suggestions: ["Restaura el JAR original y repite el cambio sobre él.", "Para reglas del juego basta con /gamerule."],
  },
  {
    regex: /ClassNotFoundException: net\.minecraft\.client\.main\.Main|clase principal net\.minecraft|main class net\.minecraft/i,
    title: "Faltan los archivos del juego",
    cause: "Java no encontró la clase principal de Minecraft.",
    suggestions: ["Repara la instancia desde Editar y vuelve a jugar."],
  },
  {
    regex: /ZipException|Invalid or corrupt jarfile|zip file is empty|zip END header not found/i,
    title: "Archivo dañado",
    cause: "Un archivo .jar está a medias o corrupto.",
    suggestions: ["Repara la instancia desde Editar.", "Si es un mod, bórralo y vuelve a instalarlo."],
    details: (text) => all(text, /([^\s/\\"']+\.jar)\b(?=[^\n]*(?:corrupt|zip|empty))/gi, (m) => m[1]!),
  },
  {
    regex: /GLFW error 6554[23]|WGL: The driver does not appear to support OpenGL|Pixel format not accelerated|[Cc]ould not create (?:GL )?context|Failed to create (?:the )?(?:GLFW )?window|(?:EXCEPTION_ACCESS_VIOLATION|SIGSEGV|SIGBUS|SIGABRT)[\s\S]{0,900}(?:nvoglv|atio6axx|atig\w*|ig\w*icd|libnvidia|libgallium|radeonsi|iris_dri|libGLX|libEGL_mesa)/,
    title: "Problema con la tarjeta gráfica",
    cause: "El controlador de la tarjeta gráfica falló o no pudo abrir la ventana del juego.",
    suggestions: [
      "Actualiza el controlador de tu tarjeta gráfica.",
      "Si tienes dos tarjetas, usa la dedicada.",
      "Desactiva los shaders y los mods de gráficos.",
    ],
  },
  {
    regex: /libGL|libglfw|UnsatisfiedLinkError|no lwjgl\w* in java\.library\.path/i,
    title: "Falta una biblioteca del sistema",
    cause: "Java no pudo cargar una biblioteca nativa.",
    suggestions: ["Repara la instancia desde Editar.", "En Linux, instala los controladores de Mesa o los de NVIDIA."],
    details: (text) => all(text, /UnsatisfiedLinkError: ([^\n]{1,140})/g, (m) => m[1]!),
  },
  {
    regex: /No space left on device|There is not enough space on the disk|espacio en disco insuficiente/i,
    title: "Disco lleno",
    cause: "No queda espacio para guardar los archivos del juego.",
    suggestions: ["Abre Almacenamiento para ver qué ocupa más y liberar espacio."],
  },
  {
    regex: /session\.lock|already locked \(possibly by other Minecraft instance/i,
    title: "El mundo ya está abierto",
    cause: "Otra partida está usando ese mundo.",
    suggestions: ["Cierra la otra ventana de Minecraft y vuelve a entrar."],
  },
  {
    regex: /Access is denied|Permission denied|AccessDeniedException|Operation not permitted/i,
    title: "Sin permiso para usar un archivo",
    cause: "El sistema no deja leer o escribir en la carpeta del juego.",
    suggestions: ["Comprueba que la carpeta del launcher es tuya y se puede escribir en ella.", "En Windows, añade la carpeta a las exclusiones del antivirus."],
    details: (text) => all(text, /AccessDeniedException: ([^\n]{1,160})/g, (m) => m[1]!),
  },
  {
    regex: /Mod Loading has failed|Mod loading error has occurred|Mod loading failures? ha|ModLoadingException|LoaderException|ModLoadingCrashException|has failed to load correctly|Could not execute entrypoint/i,
    title: "Un mod falló al cargar",
    cause: "Uno o más mods no son compatibles con esta versión, o entre ellos.",
    suggestions: ["Actualiza o desactiva el mod señalado.", "Si no hay ninguno, usa la búsqueda paso a paso."],
    details: (text) => unique([...modMessages(text), ...blamedMods(text)]),
  },
  {
    regex: /ClassNotFoundException|NoClassDefFoundError|NoSuchMethodError|NoSuchFieldError|AbstractMethodError/,
    title: "Un mod busca algo que no existe",
    cause: "Suele pasar cuando un mod es de otra versión de Minecraft o le falta una dependencia.",
    suggestions: ["Abre Contenido y busca actualizaciones.", "Si no tienes mods, repara la instancia desde Editar."],
    details: (text) => unique([...blamedMods(text), ...all(text, /(?:NoClassDefFoundError|ClassNotFoundException|NoSuchMethodError): ([^\n]{1,120})/g, (m) => m[1]!)]).slice(0, 4),
  },
  {
    fallback: true,
    regex: /Failed to retrieve profile key pair|InvalidCredentialsException|Invalid session|Status: 401/i,
    title: "Sesión no válida",
    cause: "Los servidores de Minecraft no aceptaron tu sesión.",
    suggestions: ["En Perfiles, cierra la sesión de Microsoft y vuelve a entrar.", "Con un perfil offline no se puede entrar en servidores que verifican la cuenta."],
  },
  {
    fallback: true,
    regex: /ConnectException|SocketTimeoutException|UnknownHostException|authentication servers are down/,
    title: "Sin conexión con los servidores",
    cause: "Minecraft no pudo conectarse a internet.",
    suggestions: ["Comprueba tu conexión en Diagnóstico.", "Si usas una VPN, prueba sin ella."],
  },
];

const INFO = /^\[[^\]]*\]\s*\[[^\]]*\/(?:INFO|DEBUG|TRACE)\]/;

/** Última excepción que aparece en el texto, para el caso sin explicación. */
function lastException(text: string): string | null {
  const found = [...text.matchAll(/^(?:Caused by: |Exception in thread "[^"]*" )?((?:[\w$]+\.)+[\w$]*(?:Exception|Error)(?::[^\n]*)?)/gm)];
  return found.at(-1)?.[1]?.slice(0, 200) ?? null;
}

/** Explica un cierre inesperado; `null` si no hubo error. En un informe guardado no hay código de salida: `"report"`. */
export function diagnoseLaunchFailure(lines: string[], exitCode: number | "report" | null): LaunchDiagnosis | null {
  const text = relevantLines(lines).filter((l) => !INFO.test(l)).join("\n");
  const explain = (p: Pattern, m: RegExpExecArray): LaunchDiagnosis => ({
    title: p.title,
    cause: typeof p.cause === "string" ? p.cause : p.cause(m, text),
    suggestions: p.suggestions,
    severity: p.severity ?? "fatal",
    details: p.details?.(text) ?? [],
  });
  for (const fallback of [false, true]) {
    for (const p of PATTERNS) {
      if (!!p.fallback !== fallback) continue;
      const m = p.regex.exec(text);
      if (m) return explain(p, m);
    }
  }
  if (exitCode === null || exitCode === 0) return null;
  const killed = exitCode === 137 || exitCode === 9;
  const exception = lastException(text);
  return {
    title: killed ? "El sistema cerró Minecraft" : exitCode === "report" ? "Un error cerró el juego" : `Se cerró solo (código ${exitCode})`,
    cause: killed
      ? "Suele pasar cuando el equipo se queda sin memoria."
      : "No es un error conocido.",
    suggestions: killed
      ? ["Baja la memoria máxima de la instancia.", "Cierra otros programas antes de jugar."]
      : [...(exitCode === "report" ? [] : ["Abre Registros → Archivos y mira el último informe de error."]), "Si tienes mods, prueba a desactivar los que añadiste hace poco."],
    severity: "fatal",
    details: exception ? [exception] : [],
  };
}
