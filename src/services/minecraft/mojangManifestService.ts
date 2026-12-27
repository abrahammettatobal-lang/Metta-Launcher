import { fetchVersionManifest as readVersionManifest } from "./versionManifestService";
import {
  downloadFileCmd,
  mkdirAllCmd,
  pathExists,
  readTextFile,
  writeTextFile,
} from "../bridge";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface MojangVersionEntry {
  id: string;
  type: "release" | "snapshot" | "old_beta" | "old_alpha";
  url: string;
  time: string;
  releaseTime: string;
  sha1?: string;
  complianceLevel?: number;
}

export interface MojangVersionManifest {
  latest: { release: string; snapshot: string };
  versions: MojangVersionEntry[];
}

export interface ArgumentRule {
  action: "allow" | "disallow";
  os?: { name?: string; version?: string; arch?: string };
  features?: Record<string, boolean>;
}

export interface LibraryDownloads {
  artifact?: { path: string; sha1: string; size: number; url: string };
  classifiers?: Record<string, { path: string; sha1: string; size: number; url: string }>;
}

export interface MinecraftLibrary {
  name?: string;
  downloads?: LibraryDownloads;
  rules?: Array<{
    action: "allow" | "disallow";
    os?: { name?: string };
    features?: Record<string, boolean>;
  }>;
  natives?: Record<string, string>;
  url?: string;
}

export interface MinecraftVersionJson {
  id: string;
  type?: string;
  inheritsFrom?: string;
  mainClass?: string;
  minecraftArguments?: string;
  arguments?: {
    game?: Array<string | { rules?: ArgumentRule[]; value: string | string[] }>;
    jvm?: Array<string | { rules?: ArgumentRule[]; value: string | string[] }>;
  };
  libraries?: MinecraftLibrary[];
  downloads?: {
    client?: { sha1: string; size: number; url: string };
    client_mappings?: { sha1: string; size: number; url: string };
  };
  assetIndex?: {
    id: string;
    sha1: string;
    size: number;
    totalSize: number;
    url: string;
  };
  assets?: string;
  javaVersion?: { component: string; majorVersion: number };
  logging?: unknown;
}

export interface ResolvedMinecraftVersion extends MinecraftVersionJson {
  libraries: MinecraftLibrary[];
  resolvedParents: string[];
}

// ─── Manifest ─────────────────────────────────────────────────────────────────

let _manifestCache: MojangVersionManifest | null = null;

/**
 * Descarga (y guarda en memoria) el manifiesto oficial de versiones de Mojang.
 * Nunca lleva escritas las direcciones de cada versión.
 */
export async function getMojangVersionManifest(): Promise<MojangVersionManifest> {
  if (_manifestCache) return _manifestCache;
  console.log("[MojangManifest] Descargando version_manifest_v2.json");
  // Sin conexión vale la lista guardada de la última vez.
  _manifestCache = (await readVersionManifest()) as MojangVersionManifest;
  return _manifestCache;
}

/**
 * Busca en el manifiesto la entrada de una versión de Minecraft.
 * Si no existe, lanza un error que lo explica.
 */
export async function getMinecraftVersionEntry(
  versionId: string
): Promise<MojangVersionEntry> {
  const manifest = await getMojangVersionManifest();
  const entry = manifest.versions.find((v) => v.id === versionId);
  if (!entry) {
    throw new Error(
      `[MojangManifest] Minecraft ${versionId} no existe en el manifest oficial de Mojang. ` +
        `Verifica que el ID de versión sea exacto.`
    );
  }
  console.log(`[MojangManifest] Found Minecraft version ${versionId} at: ${entry.url}`);
  return entry;
}

/**
 * Descarga el JSON de una versión de Minecraft con la dirección EXACTA que da
 * el manifiesto. Nunca se construyen direcciones a mano.
 * Se guarda en: shared/versions/{versionId}/{versionId}.json
 */
export async function downloadVanillaVersionJson(
  versionId: string
): Promise<MinecraftVersionJson> {
  const entry = await getMinecraftVersionEntry(versionId);
  const rel = `shared/versions/${versionId}/${versionId}.json`;
  await mkdirAllCmd(`shared/versions/${versionId}`);
  console.log(
    `[MojangManifest] Downloading version JSON from official URL: ${entry.url}`
  );
  await downloadFileCmd(
    `version-json-${versionId}`,
    entry.url,
    rel,
    entry.sha1 ?? undefined
  );
  const text = await readTextFile(rel);
  return JSON.parse(text) as MinecraftVersionJson;
}

/**
 * Devuelve el JSON de la versión vanilla: del disco si ya está guardado, o
 * descargado de la dirección oficial del manifiesto si no.
 */
export async function ensureVanillaVersionJson(
  versionId: string
): Promise<MinecraftVersionJson> {
  const rel = `shared/versions/${versionId}/${versionId}.json`;
  if (await pathExists(rel)) {
    console.log(`[MojangManifest] Usando el JSON guardado de ${versionId}`);
    const text = await readTextFile(rel);
    const parsed = JSON.parse(text) as MinecraftVersionJson;
    // Si el archivo guardado ya está combinado (sin inheritsFrom), vale tal cual
    return parsed;
  }
  return downloadVanillaVersionJson(versionId);
}

// ─── Inheritance Resolver ─────────────────────────────────────────────────────

/**
 * Resuelve la herencia entre versiones de forma recursiva.
 * - Lee del disco el JSON hijo
 * - Si tiene `inheritsFrom`, descarga el padre de la dirección OFICIAL de Mojang
 * - Combina el padre con el hijo
 * - Detecta ciclos
 */
export async function resolveVersionInheritance(
  versionId: string,
  visited: Set<string> = new Set()
): Promise<ResolvedMinecraftVersion> {
  if (visited.has(versionId)) {
    throw new Error(
      `[InheritanceResolver] Cycle detected in inheritance chain: ${[...visited, versionId].join(" → ")}`
    );
  }
  visited.add(versionId);

  console.log(`[InheritanceResolver] Resolviendo la versión ${versionId}`);
  const childJson = await ensureVanillaVersionJson(versionId);

  if (!childJson.inheritsFrom) {
    console.log(`[InheritanceResolver] ${versionId} has no parent, resolution complete`);
    return {
      ...childJson,
      libraries: childJson.libraries ?? [],
      resolvedParents: [],
    };
  }

  const parentId = childJson.inheritsFrom;
  console.log(`[InheritanceResolver] ${versionId} inheritsFrom ${parentId}`);

  // El JSON vanilla del padre se descarga de la dirección oficial del manifiesto
  await ensureVanillaVersionJson(parentId);

  // Resuelve también la herencia del padre
  const resolvedParent = await resolveVersionInheritance(parentId, visited);
  console.log(`[InheritanceResolver] Versión padre ${parentId} resuelta`);

  // Combinación: primero los campos del padre; el hijo los sustituye
  const merged = mergeVersionJsons(resolvedParent, childJson);
  merged.resolvedParents = [parentId, ...resolvedParent.resolvedParents];

  return merged;
}

/**
 * Combina el JSON hijo sobre el padre según las reglas de Mojang:
 * - El hijo sustituye los campos simples (id, mainClass, minecraftArguments)
 * - Las librerías se suman: parent.libraries + child.libraries (sin nombres repetidos)
 * - arguments.game y arguments.jvm se suman: padre + hijo
 * - Los recursos (assetIndex, assets, downloads, javaVersion, logging) salen del padre si el hijo no los define
 */
export function mergeVersionJsons(
  parent: ResolvedMinecraftVersion,
  child: MinecraftVersionJson
): ResolvedMinecraftVersion {
  // Librerías sin repetir por group:artifact:classifier (si chocan versiones, gana la del hijo)
  // Formato: group:artifact:version[:classifier]
  // Clave: group:artifact[:classifier]; así se resuelven los choques de versión sin perder las variantes por clasificador
  const libMap = new Map<string, MinecraftLibrary>();
  
  const getLibKey = (lib: MinecraftLibrary) => {
    if (lib.name) {
      const parts = lib.name.split(":");
      if (parts.length >= 4) {
        // group:artifact:version:classifier → clave = group:artifact:classifier
        return `${parts[0]}:${parts[1]}:${parts[3]}`;
      }
      if (parts.length >= 2) {
        // group:artifact:version → clave = group:artifact
        return `${parts[0]}:${parts[1]}`;
      }
      return lib.name;
    }
    return JSON.stringify(lib);
  };

  for (const lib of parent.libraries ?? []) {
    libMap.set(getLibKey(lib), lib);
  }
  for (const lib of child.libraries ?? []) {
    libMap.set(getLibKey(lib), lib);
  }
  const mergedLibraries = [...libMap.values()];

  // Combina los argumentos
  const mergedGameArgs = [
    ...(parent.arguments?.game ?? []),
    ...(child.arguments?.game ?? []),
  ];
  const mergedJvmArgs = [
    ...(parent.arguments?.jvm ?? []),
    ...(child.arguments?.jvm ?? []),
  ];

  return {
    // Se parte del padre
    ...parent,
    // El hijo sustituye los campos simples
    id: child.id,
    type: child.type ?? parent.type,
    mainClass: child.mainClass ?? parent.mainClass,
    // minecraftArguments antiguo: si el hijo lo define, gana el suyo
    minecraftArguments: child.minecraftArguments ?? parent.minecraftArguments,
    // Argumentos combinados: primero el padre, después el hijo
    arguments:
      mergedGameArgs.length > 0 || mergedJvmArgs.length > 0
        ? { game: mergedGameArgs, jvm: mergedJvmArgs }
        : parent.arguments,
    // Librerías sin repetir
    libraries: mergedLibraries,
    // Descargas: el padre trae los datos de client.jar; el hijo puede sustituirlos
    downloads: { ...parent.downloads, ...child.downloads },
    // Los recursos salen del padre, salvo que el hijo los cambie
    assetIndex: child.assetIndex ?? parent.assetIndex,
    assets: child.assets ?? parent.assets,
    javaVersion: child.javaVersion ?? parent.javaVersion,
    logging: child.logging ?? parent.logging,
    // Conserva los resolvedParents de la resolución del padre
    resolvedParents: parent.resolvedParents,
  };
}

// ─── Legacy compatibility exports ─────────────────────────────────────────────

/** @deprecated Use getMojangVersionManifest() instead */
export async function fetchVersionManifest(): Promise<MojangVersionManifest> {
  return getMojangVersionManifest();
}

/** @deprecated Use getMinecraftVersionEntry(versionId).then(e => e.url) instead */
export async function fetchVersionJsonUrl(
  manifest: MojangVersionManifest,
  versionId: string
): Promise<string> {
  const entry = manifest.versions.find((v) => v.id === versionId);
  if (!entry?.url)
    throw new Error(`La versión ${versionId} no está en el manifiesto de Mojang.`);
  return entry.url;
}

/** Guarda en el disco el JSON de una versión (lo usa el instalador de Fabric) */
export async function saveVersionJson(
  versionId: string,
  json: MinecraftVersionJson
): Promise<void> {
  const rel = `shared/versions/${versionId}/${versionId}.json`;
  await mkdirAllCmd(`shared/versions/${versionId}`);
  await writeTextFile(rel, JSON.stringify(json, null, 2));
}
