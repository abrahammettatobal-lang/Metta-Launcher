/**
 * Caché de validación del lanzamiento.
 *
 * Guarda una pequeña marca JSON por instancia para ahorrarse las comprobaciones
 * lentas en los siguientes lanzamientos si no ha cambiado nada.
 *
 * Son archivos JSON normales: `shared/assets/indexes/{id}.validated`
 * y `instances/{instanceId}/.launch-cache.json`. Se pueden borrar en
 * cualquier momento: el launcher los rehace.
 */

import { pathExists, readTextFile, writeTextFile } from "../bridge";

export interface AssetCacheEntry {
  /** SHA-1 del JSON del índice de recursos. Si coincide, están todos los objetos. */
  indexSha1: string;
  validatedAt: string;
}

export interface LaunchCacheEntry {
  /** Versión de MC y loader: si cambian, la caché deja de valer. */
  mcVersion: string;
  loaderType: string;
  loaderVersion: string;
  /** Última ruta de Java que funcionó. */
  javaPath: string;
  javaValidatedAt: string;
  /** Fecha ISO del último lanzamiento completado con éxito. */
  lastSuccessfulLaunch: string | null;
}

// ─── Asset index cache ────────────────────────────────────────────────────────

/** Ruta de la marca de validación de cada índice. */
function assetCachePath(indexId: string): string {
  return `shared/assets/indexes/${indexId}.validated`;
}

/** `true` si ya están en el disco todos los recursos de este índice. */
export async function isAssetIndexValidated(
  indexId: string,
  indexSha1: string,
): Promise<boolean> {
  const p = assetCachePath(indexId);
  if (!(await pathExists(p))) return false;
  try {
    const entry = JSON.parse(await readTextFile(p)) as AssetCacheEntry;
    return entry.indexSha1.toLowerCase() === indexSha1.toLowerCase();
  } catch {
    return false;
  }
}

/** Escribe la marca de validación tras una comprobación completa con éxito. */
export async function markAssetIndexValidated(
  indexId: string,
  indexSha1: string,
): Promise<void> {
  const entry: AssetCacheEntry = {
    indexSha1: indexSha1.toLowerCase(),
    validatedAt: new Date().toISOString(),
  };
  await writeTextFile(assetCachePath(indexId), JSON.stringify(entry, null, 2));
}

// ─── Per-instance launch cache ────────────────────────────────────────────────

function launchCachePath(instancePath: string): string {
  return `${instancePath}/.launch-cache.json`;
}

/** Lee la caché de una instancia, o null si no existe o su formato es antiguo. */
export async function readLaunchCache(
  instancePath: string,
): Promise<LaunchCacheEntry | null> {
  const p = launchCachePath(instancePath);
  if (!(await pathExists(p))) return null;
  try {
    return JSON.parse(await readTextFile(p)) as LaunchCacheEntry;
  } catch {
    return null;
  }
}

/** Guarda la caché de lanzamiento de una instancia. */
export async function writeLaunchCache(
  instancePath: string,
  entry: LaunchCacheEntry,
): Promise<void> {
  await writeTextFile(launchCachePath(instancePath), JSON.stringify(entry, null, 2));
}

/**
 * Ruta de Java guardada, si vale para la versión de MC y el loader actuales.
 * Devuelve null si no hay caché, está anticuada o es de otra versión.
 */
export async function getCachedJavaPath(
  instancePath: string,
  mcVersion: string,
  loaderType: string,
  loaderVersion: string,
): Promise<string | null> {
  const c = await readLaunchCache(instancePath);
  if (!c) return null;
  if (
    c.mcVersion !== mcVersion ||
    c.loaderType !== loaderType ||
    c.loaderVersion !== loaderVersion
  ) {
    return null;
  }
  return c.javaPath || null;
}
