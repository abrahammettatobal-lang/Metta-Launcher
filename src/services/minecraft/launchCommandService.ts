import type { McOs } from "./os";
import type { McVersionJson } from "./libraryService";

export interface LaunchReplacements {
  auth_player_name: string;
  auth_uuid: string;
  auth_access_token: string;
  /** Identificador de Xbox en cuentas de Microsoft; vacío en offline. */
  auth_xuid: string;
  /** `--versionType` de Mojang (p. ej. release, snapshot). */
  version_type: string;
  user_type: string;
  version_name: string;
  game_directory: string;
  assets_root: string;
  assets_index_name: string;
  /** Los sonidos con su nombre, como los leen las versiones anteriores a la 1.7.3. */
  game_assets?: string;
  launcher_name: string;
  launcher_version: string;
  classpath: string;
  /** Si se omite, lo pone buildLaunchCommand. */
  classpath_separator?: string;
  library_directory: string;
  natives_directory: string;
  primary_jar: string;
  clientid: string;
  /**
   * Versión vanilla de Minecraft (1.21.1). El ignoreList del JSON de Forge/NeoForge
   * usa `${version_name}.jar`; Prism pone ahí esta versión para que se ignore 1.21.1.jar.
   */
  minecraft_version?: string;
}

type ArgRule = {
  action: string;
  os?: { name?: string; arch?: string };
  features?: Record<string, boolean>;
};

type ArgPiece = string | { rules?: ArgRule[]; value: string | string[] };

function ruleOk(
  rules: ArgRule[] | undefined,
  os: McOs,
  features: Record<string, boolean>,
): boolean {
  if (!rules?.length) return true;
  let allowed = false;
  for (const r of rules) {
    let ok = true;
    if (r.os?.name && r.os.name !== os) ok = false;
    // Lo de 32 bits (`-Xss1M`) pisaría el valor que haya puesto la persona.
    if (r.os?.arch === "x86") ok = false;
    if (r.features) {
      for (const [k, need] of Object.entries(r.features)) {
        if (!!features[k] !== need) ok = false;
      }
    }
    if (!ok) continue;
    if (r.action === "allow") allowed = true;
    if (r.action === "disallow") return false;
  }
  return allowed;
}

function flatten(parts: ArgPiece[] | undefined, os: McOs, feats: Record<string, boolean>): string[] {
  if (!parts) return [];
  const out: string[] = [];
  for (const p of parts) {
    if (typeof p === "string") {
      out.push(p);
      continue;
    }
    if (!ruleOk(p.rules, os, feats)) continue;
    if (Array.isArray(p.value)) out.push(...p.value);
    else out.push(p.value);
  }
  return out;
}

const COLLECTOR = /^-XX:\+Use\w+GC$/;
/** Ajustes que solo entiende un recolector concreto. */
const FAMILIES: [collector: string, tuning: RegExp][] = [
  ["-XX:+UseG1GC", /^-XX:[+-]?G1/],
  ["-XX:+UseZGC", /^-XX:[+-]?Z[A-Z]/],
  ["-XX:+UseShenandoahGC", /^-XX:[+-]?Shenandoah/],
];

/**
 * Un solo recolector de memoria: con dos, Java no arranca. Manda el último que
 * eligió la persona (el de la instancia va detrás del global) y el de Mojang se
 * aparta. Si no eligió ninguno, se respeta lo que diga la versión.
 */
export function resolveCollector(extraJvm: string[], versionJvm: string[]): { extra: string[]; version: string[] } {
  const extra = extraJvm.map((a) => a.trim()).filter(Boolean);
  const collector = extra.filter((a) => COLLECTOR.test(a)).pop();
  if (!collector) return { extra, version: versionJvm };
  const foreign = (a: string) => COLLECTOR.test(a) || FAMILIES.some(([owner, tuning]) => owner !== collector && tuning.test(a));
  return {
    extra: [collector, ...extra.filter((a) => !foreign(a))],
    version: versionJvm.filter((a) => !foreign(a)),
  };
}

function normalizeJvmFlag(s: string): string {
  const trimmed = s.trim();
  if (trimmed.startsWith("-D") && trimmed.includes("=")) {
    const eq = trimmed.indexOf("=");
    const key = trimmed.slice(0, eq).trimEnd();
    const val = trimmed.slice(eq + 1).trim();
    return `${key}=${val}`;
  }
  return trimmed;
}

function jarFileName(p: string): string {
  const n = p.replace(/\\/g, "/").split("/").pop() ?? "";
  return n.toLowerCase();
}

function stripClasspathFlags(args: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "-cp" || a === "-classpath") {
      i += 1;
      continue;
    }
    out.push(a);
  }
  return out;
}

function modulePathJarNames(jvmArgs: string[], cpSep: string): Set<string> {
  const names = new Set<string>();
  for (let i = 0; i < jvmArgs.length; i++) {
    if (jvmArgs[i] !== "-p" && jvmArgs[i] !== "--module-path") continue;
    const value = jvmArgs[i + 1];
    if (!value) continue;
    for (const part of value.split(cpSep)) {
      const name = jarFileName(part);
      if (name) names.add(name);
    }
  }
  return names;
}

/** Los clientes vanilla llamados 1.21.1.jar se vuelven módulos automáticos `_1._21._1`. */
function isVanillaClientJarName(name: string): boolean {
  return /^\d+(?:\.\d+)+(?:-rc\d+|-pre\d+)?\.jar$/i.test(name);
}

/** Mantiene el jar del cliente fuera de JPMS; el módulo `minecraft` lo crean Forge/NeoForge. */
function removeVersionJarFromModulePath(
  jvmArgs: string[],
  cpSep: string,
  versionJar: string,
): string[] {
  const versionName = jarFileName(versionJar);
  const out = [...jvmArgs];
  for (let i = 0; i < out.length; i++) {
    if (out[i] !== "-p" && out[i] !== "--module-path") continue;
    const value = out[i + 1];
    if (!value) continue;
    out[i + 1] = value
      .split(cpSep)
      .filter((part) => {
        const name = jarFileName(part);
        if (!name) return false;
        if (versionName && name === versionName) return false;
        if (isVanillaClientJarName(name)) return false;
        return true;
      })
      .join(cpSep);
  }
  return out;
}

function classpathWithoutModuleJars(
  classpath: string,
  cpSep: string,
  moduleJarNames: Set<string>,
  versionJar: string,
): string {
  const parts = classpath.split(cpSep).filter(Boolean);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    const name = jarFileName(part);
    if (moduleJarNames.has(name)) continue;
    const key = part.replace(/\\/g, "/").toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(part);
  }
  const versionKey = versionJar.replace(/\\/g, "/").toLowerCase();
  if (versionJar && !seen.has(versionKey)) {
    out.push(versionJar);
  }
  return out.join(cpSep);
}

/**
 * BootstrapLauncher 2.0.2 ignora los jar del classpath cuyo *nombre* empieza por una
 * entrada de ignoreList. NeoForge trae `-DignoreList=client-extra,${version_name}.jar`.
 * Metta ponía version_name a `neoforge-21.1.265`, ignoreList no veía `1.21.1.jar` y
 * su módulo automático `_1._21._1` chocaba con los paquetes de `minecraft`.
 * Prism pone en --version / version_name la versión de MC, y así el JSON ya coincide.
 */
function collectIgnoreJarNames(
  versionJar: string,
  classpath: string,
  cpSep: string,
  minecraftVersion?: string,
): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  const add = (raw: string) => {
    const n = raw.trim();
    if (!n) return;
    const key = n.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    names.push(n);
  };
  add(jarFileName(versionJar));
  const mc = minecraftVersion?.replace(/[/\\]/g, "").trim();
  if (mc) add(`${mc}.jar`);
  for (const part of classpath.split(cpSep)) {
    const n = jarFileName(part);
    if (isVanillaClientJarName(n)) add(n);
  }
  return names;
}

function appendJarsToIgnoreList(jvmArgs: string[], extraNames: string[]): string[] {
  if (!extraNames.length) return jvmArgs;
  let found = false;
  const mapped = jvmArgs.map((arg) => {
    if (!arg.startsWith("-DignoreList=")) return arg;
    found = true;
    const current = arg.slice("-DignoreList=".length);
    const parts = current.split(",").map((s) => s.trim()).filter(Boolean);
    const lower = new Set(parts.map((p) => p.toLowerCase()));
    for (const name of extraNames) {
      if (!lower.has(name.toLowerCase())) {
        parts.push(name);
        lower.add(name.toLowerCase());
      }
    }
    return `-DignoreList=${parts.join(",")}`;
  });
  if (found) return mapped;
  const usesForgeModules = jvmArgs.some((a) => a === "-p" || a === "--module-path");
  if (!usesForgeModules) return jvmArgs;
  return [
    `-DignoreList=bootstraplauncher,securejarhandler,asm,client-extra,forge-,${extraNames.join(",")}`,
    ...jvmArgs,
  ];
}

function substitute(s: string, rep: LaunchReplacements): string {
  const token = rep.auth_access_token;
  const values: Record<string, string | undefined> = {
    ...rep,
    // Hasta la 1.7.2 la sesión iba en una sola palabra.
    auth_session: token && token !== "0" ? `token:${token}:${rep.auth_uuid.replace(/-/g, "")}` : "-",
    game_assets: rep.game_assets ?? rep.assets_root,
    // De la 1.7.3 a la 1.8.9 el juego lo lee como JSON.
    user_properties: "{}",
    classpath_separator: rep.classpath_separator ?? ";",
  };
  return s.replace(/\$\{(\w+)\}/g, (whole, key: string) => values[key] ?? whole);
}

/**
 * Log4Shell: de la 1.7 a la 1.18, un mensaje del chat podía ejecutar programas en el
 * equipo de quien jugaba. Mojang lo tapa con otra configuración de registros.
 */
export function needsLog4jPatch(version: string, logging: McVersionJson["logging"]): boolean {
  if (!logging?.client?.file) return false;
  const m = /^(\d+)\.(\d+)(?:\.(\d+))?/.exec(version);
  // Las de prueba no dicen de cuándo son; ponerlo de más no molesta.
  if (!m) return /^client-1\.(7|12)\.xml$/.test(logging.client.file.id);
  const [major, minor, patch] = [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)];
  return major === 1 && (minor < 18 || (minor === 18 && patch === 0));
}

export function buildLaunchCommand(
  v: McVersionJson,
  os: McOs,
  rep: LaunchReplacements,
  extraJvm: string[],
  extraGame: string[],
  minMb: number,
  maxMb: number,
): string[] {
  const cpSep = os === "windows" ? ";" : ":";
  const rep2 = {
    ...rep,
    classpath: rep.classpath.split(cpSep).filter(Boolean).join(cpSep),
    classpath_separator: cpSep,
  };
  const jvm: string[] = [];
  // Con un mínimo mayor que el máximo, Java no arranca.
  jvm.push(`-Xms${Math.min(minMb, maxMb)}M`);
  jvm.push(`-Xmx${maxMb}M`);

  let jvmPieces =
    v.arguments?.jvm && v.arguments.jvm.length > 0
      ? flatten(v.arguments.jvm as ArgPiece[], os, { has_custom_resolution: false }).map((part) =>
          normalizeJvmFlag(substitute(part, rep2)),
        )
      : [];

  const chosen = resolveCollector(extraJvm, jvmPieces);
  jvm.push(...chosen.extra);
  jvmPieces = chosen.version;

  /*
   * Prism/CurseForge: el `-p` de Forge solo lleva los jar de arranque y ModLauncher.
   * El jar de la versión de Minecraft (1.20.1.jar) se queda en `-cp` para que Java 17+
   * no lo convierta en módulo automático (paquetes repetidos con el módulo `minecraft`,
   * que rompen Sinytra Connector). Lo que ya está en `-p` no puede estar también en `-cp`.
   */
  jvmPieces = stripClasspathFlags(jvmPieces);
  jvmPieces = removeVersionJarFromModulePath(jvmPieces, cpSep, rep.primary_jar);
  const moduleJars = modulePathJarNames(jvmPieces, cpSep);
  const classpath = classpathWithoutModuleJars(
    rep2.classpath,
    cpSep,
    moduleJars,
    rep.primary_jar,
  );
  jvmPieces = appendJarsToIgnoreList(
    jvmPieces,
    collectIgnoreJarNames(rep.primary_jar, classpath, cpSep, rep.minecraft_version),
  );

  if (jvmPieces.length > 0) {
    jvm.push(...jvmPieces);
  } else {
    jvm.push(`-Djava.library.path=${rep.natives_directory}`);
  }
  jvm.push("-cp", classpath);
  jvm.push(v.mainClass);
  const game: string[] = [];
  if (v.minecraftArguments) {
    game.push(
      // Primero se separa y luego se sustituye: las rutas pueden llevar espacios.
      ...v.minecraftArguments
        .split(" ")
        .filter(Boolean)
        .map((part) => substitute(part, rep2)),
    );
  } else if (v.arguments?.game) {
    for (const part of flatten(v.arguments.game as ArgPiece[], os, { has_custom_resolution: false })) {
      // Un valor vacío se manda igual: sin él, la opción se comería el argumento siguiente.
      game.push(substitute(part, rep2));
    }
  }
  game.push(...extraGame);
  return [...jvm, ...game];
}

/** Quita los argumentos que esta versión de Java no conoce: con uno solo no arranca. */
export function filterLaunchArgsForJava(argv: string[], major: number | null): string[] {
  const known: [prefix: string, from: number, until?: number][] = [
    ["--sun-misc-unsafe-memory-access", 23],
    ["--enable-native-access", 17],
    // Desde Java 24 es el único modo de ZGC y la opción desapareció.
    ["-XX:+ZGenerational", 21, 23],
    ["-XX:+UseCompactObjectHeaders", 24],
  ];
  const java = major ?? 21;
  return argv.filter((arg) => !known.some(([prefix, from, until = Infinity]) => arg.startsWith(prefix) && (java < from || java > until)));
}
