import {
  downloadFileCmd,
  extractArchiveCmd,
  javaDetect,
  javaProbe,
  listDirCmd,
  mkdirAllCmd,
  pathExists,
  recommendedJava,
  removeDirRecursive,
  removeFileCmd,
  settingGet,
} from "../bridge";
import { fullPath, simplifyPath } from "../../utils/full-path";
import { detectMcOs } from "./os";
import { getHostPlatform, mapHostArch } from "../platform";
import { isForeignPath, isJavaMajorSuitable, javaMajorForPath, pickBestJava } from "./javaVersion";

export interface JavaEnsureResult {
  javaPath: string;
  wasDownloaded: boolean;
  /** Versión principal (21, 17, 8…); `null` si no se pudo saber. */
  major: number | null;
}

/** Busca java(.exe) dentro de una carpeta extraída (Adoptium anida jdk-21.x/). */
async function findJavaBinary(extractDir: string): Promise<string> {
  const os = detectMcOs();
  const binName = os === "windows" ? "java.exe" : "java";

  async function walk(rel: string, depth: number): Promise<string | null> {
    if (depth > 5) return null;
    const entries = await listDirCmd(rel);
    for (const e of entries) {
      if (!e.isDir && e.name.toLowerCase() === binName.toLowerCase()) {
        return `${rel}/${e.name}`.replace(/\\/g, "/");
      }
    }
    for (const e of entries) {
      if (e.isDir) {
        const sub = `${rel}/${e.name}`.replace(/\\/g, "/");
        const found = await walk(sub, depth + 1);
        if (found) return found;
      }
    }
    return null;
  }

  const found = await walk(extractDir, 0);
  if (!found) {
    throw new Error(
      "[JavaManager] No se encontró java después de extraer el JDK. Borra shared/java e intenta de nuevo.",
    );
  }
  return found;
}

async function normalizeJavaPath(path: string): Promise<string> {
  const trimmed = simplifyPath(path);
  if (/^[a-zA-Z]:\//.test(trimmed) || trimmed.startsWith("/")) {
    return trimmed;
  }
  return fullPath(trimmed);
}

// API de Adoptium Temurin: última versión LTS de esa versión mayor de Java
const ADOPTIUM_API = "https://api.adoptium.net/v3";

/** Sistema de Minecraft → nombre del sistema en Adoptium */
function adoptiumOs(): string {
  const os = detectMcOs();
  if (os === "osx") return "mac";
  return os; // "windows" y "linux" se llaman igual en Adoptium
}

/** process.arch → arquitectura de Adoptium (en macOS, la real que da Rust). */
async function adoptiumArch(): Promise<string> {
  const host = await getHostPlatform();
  const arch = mapHostArch(host.arch);
  return arch === "arm64" ? "aarch64" : "x64";
}

interface JavaDownload {
  url: string;
  name: string;
  /** Carpeta de destino dentro de shared/java. */
  extractDir: string;
}

/** Dirección de descarga de la última Temurin de esa versión mayor de Java. */
async function fetchTemurinUrl(major: number): Promise<JavaDownload> {
  const os = adoptiumOs();
  const arch = await adoptiumArch();
  const imageType = "jdk";
  const url =
    `${ADOPTIUM_API}/assets/latest/${major}/hotspot` +
    `?architecture=${arch}&image_type=${imageType}&os=${os}&vendor=eclipse`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  let data: Array<{ binary: { package: { link: string; name: string } } }>;
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok)
      throw new Error(`[JavaManager] Adoptium API HTTP ${res.status}: ${url}`);
    data = await res.json();
  } finally {
    clearTimeout(timer);
  }

  if (!data || data.length === 0)
    throw new Error("[JavaManager] No Adoptium release found for this platform");

  const pkg = data[0].binary.package;
  return { url: pkg.link, name: pkg.name, extractDir: `temurin-${major}` };
}

/**
 * Amazon Corretto: enlaces fijos a la última versión, sin consultar ninguna API.
 * Se usa cuando Adoptium no responde.
 */
async function correttoDownload(major: number): Promise<JavaDownload> {
  // Corretto no mantiene Java 16; Java 17 también sirve para MC 1.17.
  const release = major === 16 ? 17 : major;
  const os = detectMcOs();
  const arch = await adoptiumArch();
  const osName = os === "osx" ? "macos" : os;
  const ext = os === "windows" ? "zip" : "tar.gz";
  const name = `amazon-corretto-${release}-${arch}-${osName}-jdk.${ext}`;
  return {
    url: `https://corretto.aws/downloads/latest/${name}`,
    name,
    // "jdk-N" en la ruta: así parseJavaMajorFromPath la reconoce en el siguiente arranque.
    extractDir: `corretto-jdk-${release}`,
  };
}

async function installJavaArchive(
  { url, name, extractDir: folder }: JavaDownload,
  onStep?: (msg: string) => void,
): Promise<string> {
  const javaDir = "shared/java";
  await mkdirAllCmd(javaDir);

  const archiveRel = `${javaDir}/${name}`;
  const extractDir = `${javaDir}/${folder}`;

  if (!(await pathExists(archiveRel))) {
    onStep?.(`Descargando Java (${name})…`);
    await downloadFileCmd(`java-${folder}`, url, archiveRel, null);
  }

  onStep?.("Descomprimiendo Java…");
  try {
    // Lo que quede de un intento a medias no debe mezclarse.
    if (await pathExists(extractDir)) await removeDirRecursive(extractDir);
    await mkdirAllCmd(extractDir);
    await extractArchiveCmd(archiveRel, extractDir);
  } finally {
    // Ya no hace falta (son unos 200 MB); y si estaba dañado, la próxima vez se baja entero.
    await removeFileCmd(archiveRel).catch(() => {});
  }

  const javaRel = await findJavaBinary(extractDir);
  const javaPath = await fullPath(javaRel);
  onStep?.(`Java listo en ${javaPath}`);
  return javaPath;
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

async function downloadBundledJava(
  major: number,
  onStep?: (msg: string) => void,
): Promise<string> {
  let temurin: JavaDownload | null = null;
  let adoptiumError = "";
  onStep?.(`[Java] Descargando Temurin ${major} LTS desde Adoptium…`);
  try {
    temurin = await fetchTemurinUrl(major);
  } catch (e) {
    adoptiumError = errorText(e);
  }
  if (temurin) return installJavaArchive(temurin, onStep);

  onStep?.(`[Java] Adoptium no responde (${adoptiumError}); usando Amazon Corretto…`);
  try {
    return await installJavaArchive(await correttoDownload(major), onStep);
  } catch (e) {
    throw new Error(
      `No se pudo instalar Java ${major}. Adoptium: ${adoptiumError}. Corretto: ${errorText(e)}. ` +
        "Revisa tu conexión o instala Java a mano y elígelo en Ajustes → Java.",
    );
  }
}

/**
 * Devuelve la ruta de un ejecutable de Java que sirva.
 * Orden de preferencia:
 *  1. El javaPath de la instancia (si es compatible)
 *  2. El ajuste global "javaPath" (si es compatible)
 *  3. El mejor Java del sistema para esta versión de MC
 *  4. Descarga automática: Temurin (Adoptium), o Amazon Corretto si Adoptium está caído
 */
export async function ensureJava(
  instanceJavaPath: string | null,
  minecraftVersion: string,
  onStep?: (msg: string) => void,
): Promise<JavaEnsureResult> {
  const recommendedMajor = await recommendedJava(minecraftVersion);
  onStep?.(`[Java] MC ${minecraftVersion} requiere Java ${recommendedMajor}`);
  const candidates = await javaDetect();
  const majorOf = (path: string) => javaMajorForPath(path, candidates);

  async function tryPath(raw: string, source: string): Promise<string | null> {
    if (isForeignPath(raw, detectMcOs())) {
      onStep?.(`[Java] ${source} apunta a otro sistema operativo (${raw}); se ignora.`);
      return null;
    }
    const javaPath = await normalizeJavaPath(raw);
    // Un Java que la detección no encontró se pregunta directamente al ejecutable.
    if (!candidates.some((c) => c.path.replace(/\\/g, "/") === javaPath)) {
      const found = await javaProbe(javaPath);
      if (!found) {
        onStep?.(`[Java] ${source} no existe o no funciona: ${javaPath}`);
        return null;
      }
      candidates.push(found);
    }
    const major = javaMajorForPath(javaPath, candidates);
    if (!isJavaMajorSuitable(major, recommendedMajor)) {
      const majorLabel = major ?? "?";
      onStep?.(
        `[Java] ${source} (Java ${majorLabel}) no es compatible con MC ${minecraftVersion}; se recomienda Java ${recommendedMajor}.`,
      );
      return null;
    }
    onStep?.(`[Java] Se usa ${source}: ${javaPath}`);
    return javaPath;
  }

  if (instanceJavaPath) {
    const resolved = await tryPath(instanceJavaPath, "el Java de la instancia");
    if (resolved) return { javaPath: resolved, wasDownloaded: false, major: majorOf(resolved) };
  }

  const savedPath = await settingGet("javaPath");
  if (savedPath) {
    const resolved = await tryPath(savedPath, "el Java de Ajustes");
    // Si no vale para esta versión se usa otro, pero la elección de Ajustes no se toca.
    if (resolved) return { javaPath: resolved, wasDownloaded: false, major: majorOf(resolved) };
  }

  onStep?.("Buscando Java en el equipo…");
  const best = pickBestJava(candidates, recommendedMajor);
  if (best) {
    onStep?.(`[Java] Encontrado: ${best.path} (${best.version ?? "versión desconocida"})`);
    return { javaPath: best.path, wasDownloaded: false, major: majorOf(best.path) };
  }

  onStep?.(`No hay un Java compatible: se descarga Java ${recommendedMajor}…`);
  const javaPath = await downloadBundledJava(recommendedMajor, onStep);
  return { javaPath, wasDownloaded: true, major: recommendedMajor };
}
