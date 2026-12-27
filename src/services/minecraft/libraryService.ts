import { getJson } from "../../utils/net";
import { pathExists, readTextFile } from "../bridge";
import type { McArch, McOs } from "./os";
import { fetchVersionManifest } from "./versionManifestService";

export interface LibraryDownloads {
  artifact?: { path: string; sha1: string; size: number; url: string };
  classifiers?: Record<string, { path: string; sha1: string; size: number; url: string }>;
}

export interface LibraryEntry {
  name?: string;
  /** Repositorio Maven de origen (Fabric: https://maven.fabricmc.net/). */
  url?: string;
  sha1?: string;
  downloads?: LibraryDownloads;
  rules?: Array<{
    action: "allow" | "disallow";
    os?: { name?: string };
    features?: Record<string, boolean>;
  }>;
  natives?: Record<string, string>;
}

export interface McVersionJson {
  id: string;
  /** Viene en los manifiestos de Mojang (release, snapshot…). */
  type?: string;
  inheritsFrom?: string;
  mainClass: string;
  minecraftArguments?: string;
  arguments?: {
    game?: Array<string | { rules: LibraryEntry["rules"]; value: string | string[] }>;
    jvm?: Array<string | { rules: LibraryEntry["rules"]; value: string | string[] }>;
  };
  libraries: LibraryEntry[];
  assetIndex?: { id: string; sha1: string; size: number; totalSize: number; url: string };
  assets?: string;
  downloads?: { client?: { sha1: string; size: number; url: string } };
  /** Forge lo deja vacío para usar la suya. */
  logging?: { client?: { file?: { id: string } } };
}

function ruleApplies(
  rules: LibraryEntry["rules"] | undefined,
  os: McOs,
  features: Record<string, boolean>,
): boolean {
  if (!rules?.length) return true;
  let allowed = false;
  for (const r of rules) {
    let ok = true;
    if (r.os?.name && r.os.name !== os) ok = false;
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

export function libraryAllowed(lib: LibraryEntry, os: McOs): boolean {
  return ruleApplies(lib.rules, os, { has_custom_resolution: false });
}

/** MC ≤1.12: algunas entradas solo publican classifiers (natives), sin artefacto principal. */
export function isNativesOnlyLibrary(lib: LibraryEntry): boolean {
  return !!lib.natives && !lib.downloads?.artifact;
}

/** Librerías cuyo artefacto es solo natives (MC 1.20.5+ / 26.x), no van al classpath. */
export function isNativeLibraryName(name: string | undefined): boolean {
  return !!name && name.includes(":natives-");
}

function nativeSuffixFor(os: McOs, arch: McArch): string {
  if (os === "windows") {
    if (arch === "arm64") return ":natives-windows-arm64";
    if (arch === "x86") return ":natives-windows-x86";
    return ":natives-windows";
  }
  if (os === "osx") {
    if (arch === "arm64") return ":natives-macos-arm64";
    return ":natives-macos";
  }
  if (arch === "arm64") return ":natives-linux-arm64";
  return ":natives-linux";
}

function mavenPathFromName(name: string): string {
  const parts = name.split(":");
  if (parts.length < 3) throw new Error(`Nombre de librería inválido: ${name}`);
  const [group, artifact, version, classifierMaybe, extMaybe] = parts;
  const groupPath = group.replace(/\./g, "/");
  const ext = extMaybe || "jar";
  if (classifierMaybe) {
    return `${groupPath}/${artifact}/${version}/${artifact}-${version}-${classifierMaybe}.${ext}`;
  }
  return `${groupPath}/${artifact}/${version}/${artifact}-${version}.${ext}`;
}

function artifactUrlForMavenName(name: string, repoBase?: string): string {
  const rel = mavenPathFromName(name);
  const base = repoBase?.trim().replace(/\/+$/, "");
  if (base) return `${base}/${rel}`;
  return `https://libraries.minecraft.net/${rel}`;
}

export function libraryArtifactRef(
  lib: LibraryEntry,
  os: McOs,
): { relPath: string; sha1?: string; url?: string } | null {
  if (!libraryAllowed(lib, os)) return null;
  if (isNativeLibraryName(lib.name) && !lib.downloads?.artifact) return null;
  if (isNativesOnlyLibrary(lib)) return null;
  if (lib.downloads?.artifact) {
    return {
      relPath: lib.downloads.artifact.path,
      sha1: lib.downloads.artifact.sha1,
      url: lib.downloads.artifact.url,
    };
  }
  if (lib.name) {
    const rel = mavenPathFromName(lib.name);
    return {
      relPath: rel,
      sha1: lib.sha1,
      url: artifactUrlForMavenName(lib.name, lib.url),
    };
  }
  return null;
}

export function nativeStandaloneArtifactForOs(
  lib: LibraryEntry,
  os: McOs,
  arch: McArch,
): { relPath: string; sha1?: string; url?: string } | null {
  if (!libraryAllowed(lib, os) || !lib.downloads?.artifact) return null;
  const name = lib.name ?? "";
  if (!isNativeLibraryName(name)) return null;
  if (!name.endsWith(nativeSuffixFor(os, arch))) return null;
  return {
    relPath: lib.downloads.artifact.path,
    sha1: lib.downloads.artifact.sha1,
    url: lib.downloads.artifact.url,
  };
}

/** Formato clásico: librería con `natives` + `classifiers`. */
export function nativeArtifactForOs(
  lib: LibraryEntry,
  os: McOs,
): { relPath: string; sha1?: string; url?: string } | null {
  if (!lib.natives || !libraryAllowed(lib, os)) return null;
  const key = os === "windows" ? "windows" : os === "osx" ? "osx" : "linux";
  const classifierKey = lib.natives[key];
  if (!classifierKey) return null;
  const ck = classifierKey.replace("${arch}", "64");
  if (!lib.downloads && lib.name) {
    // Las fichas del Forge antiguo no traen enlaces: salen del nombre.
    const name = `${lib.name}:${ck}`;
    return { relPath: mavenPathFromName(name), url: artifactUrlForMavenName(name, lib.url) };
  }
  if (!lib.downloads?.classifiers) return null;
  const c = lib.downloads.classifiers[ck];
  if (!c) return null;
  return { relPath: c.path, sha1: c.sha1, url: c.url };
}

/** Cualquier artefacto native aplicable a esta plataforma. */
export function nativeArtifactsForOs(
  lib: LibraryEntry,
  os: McOs,
  arch: McArch,
): { relPath: string; sha1?: string; url?: string } | null {
  return nativeArtifactForOs(lib, os) ?? nativeStandaloneArtifactForOs(lib, os, arch);
}

/**
 * Clave para detectar la misma librería en distintas versiones:
 * `group:artifact[:classifier][@ext]` (sin la versión). Así `asm:9.6` y `asm:9.10.1`
 * chocan, pero `lwjgl` y `lwjgl:natives-windows` no.
 */
export function libraryDedupKey(lib: LibraryEntry): string | null {
  if (!lib.name) return null;
  let name = lib.name;
  let ext = "";
  const at = name.indexOf("@");
  if (at >= 0) {
    ext = name.slice(at);
    name = name.slice(0, at);
  }
  const parts = name.split(":");
  if (parts.length < 3) return null;
  const [group, artifact, , classifier] = parts;
  return `${group}:${artifact}${classifier ? `:${classifier}` : ""}${ext}`;
}

/**
 * Herencia estilo Prism: si el hijo (loader) declara una librería que el padre (vanilla)
 * ya tenía en otra versión, gana la del hijo. Fabric Loader aborta si hay dos ASM en el
 * classpath ("duplicate ASM classes found on classpath").
 */
function mergeLibraries(parent: LibraryEntry[], child: LibraryEntry[]): LibraryEntry[] {
  const childKeys = new Set<string>();
  for (const lib of child) {
    const k = libraryDedupKey(lib);
    if (k) childKeys.add(k);
  }
  const keptParent = parent.filter((lib) => {
    const k = libraryDedupKey(lib);
    return !k || !childKeys.has(k);
  });
  return [...keptParent, ...child];
}

async function loadInheritedVersionJson(pid: string): Promise<McVersionJson> {
  for (const rel of [
    `versions/${pid}/${pid}.json`,
    `shared/versions/${pid}/${pid}.json`,
  ]) {
    if (!(await pathExists(rel))) continue;
    return JSON.parse(await readTextFile(rel)) as McVersionJson;
  }

  const manifest = await fetchVersionManifest();
  const ref = manifest.versions.find((v) => v.id === pid);
  if (!ref) {
    throw new Error(
      `No se pudo resolver herencia ${pid}: la versión no existe en el manifest de Mojang. ` +
        `Revisa que tu instancia use una versión de Minecraft válida (ej. 1.21.1).`,
    );
  }
  return getJson<McVersionJson>(ref.url, "Mojang");
}

export async function mergeInheritedVersionJson(
  base: McVersionJson,
): Promise<McVersionJson> {
  let cur: McVersionJson = { ...base };
  const chain: McVersionJson[] = [cur];
  while (cur.inheritsFrom) {
    const pid = cur.inheritsFrom;
    const parent = await loadInheritedVersionJson(pid);
    chain.push(parent);
    cur = parent;
  }
  const merged: McVersionJson = { ...chain[chain.length - 1] };
  for (let i = chain.length - 2; i >= 0; i--) {
    const ch = chain[i];
    merged.id = ch.id;
    merged.mainClass = ch.mainClass;
    merged.minecraftArguments = ch.minecraftArguments ?? merged.minecraftArguments;
    merged.arguments = {
      jvm: [...(merged.arguments?.jvm ?? []), ...(ch.arguments?.jvm ?? [])],
      game: [...(merged.arguments?.game ?? []), ...(ch.arguments?.game ?? [])],
    };
    merged.libraries = mergeLibraries(merged.libraries ?? [], ch.libraries ?? []);
    merged.downloads = { ...merged.downloads, ...ch.downloads };
    if (ch.assetIndex) merged.assetIndex = ch.assetIndex;
    if (ch.assets) merged.assets = ch.assets;
    if (ch.logging) merged.logging = ch.logging;
  }
  return merged;
}
