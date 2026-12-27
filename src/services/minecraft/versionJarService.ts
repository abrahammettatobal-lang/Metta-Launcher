import { pathExists, ensureLaunchableClientJar } from "../bridge";
import type { McVersionJson } from "./libraryService";

function abs(root: string, rel: string): string {
  const a = root.replace(/\\/g, "/").replace(/\/+$/, "");
  const b = rel.replace(/\\/g, "/").replace(/^\/+/, "");
  return `${a}/${b}`;
}

function normalizePath(p: string): string {
  return p.replace(/\\/g, "/").toLowerCase();
}

export interface ClientJarResolution {
  absPath: string;
  /** Explicación para el usuario si se eligió un jar distinto del configurado. */
  fallbackNote?: string;
}

/**
 * Busca el JAR del cliente o de la versión para el classpath y ${primary_jar}.
 * Forge/NeoForge antiguos (<1.20) traen un jar parcheado en `versions/{loaderId}/`.
 * NeoForge moderno hereda el jar vanilla de `versions/{mcVersion}/`.
 */
export async function resolveVersionJarRel(
  merged: McVersionJson,
  minecraftVersion: string,
  loaderType: string,
): Promise<string> {
  const candidates: string[] = [];

  if (loaderType === "vanilla" || loaderType === "fabric") {
    // El cliente oficial de Mojang está en shared/versions/. No se usa
    // versions/{mc}/: NeoForge deja ahí un jar empaquetado que rompe el Main vanilla.
    candidates.push(
      `shared/versions/${minecraftVersion}/${minecraftVersion}.jar`,
      `shared/versions/${merged.id}/${merged.id}.jar`,
    );
  } else if (loaderType === "forge" || loaderType === "neoforge") {
    candidates.push(
      `versions/${merged.id}/${merged.id}.jar`,
      `shared/versions/${merged.id}/${merged.id}.jar`,
      `shared/versions/${minecraftVersion}/${minecraftVersion}.jar`,
      `versions/${minecraftVersion}/${minecraftVersion}.jar`,
    );
  } else {
    candidates.push(
      `shared/versions/${minecraftVersion}/${minecraftVersion}.jar`,
      `shared/versions/${merged.id}/${merged.id}.jar`,
      `versions/${minecraftVersion}/${minecraftVersion}.jar`,
      `versions/${merged.id}/${merged.id}.jar`,
    );
  }

  const seen = new Set<string>();
  for (const rel of candidates) {
    if (seen.has(rel)) continue;
    seen.add(rel);
    if (await pathExists(rel)) return rel;
  }

  throw new Error(
    `No se encontró client.jar para ${loaderType} (${merged.id}, MC ${minecraftVersion}). ` +
      "Reinstala el loader o la versión base de Minecraft.",
  );
}

async function resolveCustomClientJar(
  _root: string,
  _minecraftVersion: string,
  customClientJar: string,
): Promise<ClientJarResolution> {
  const normalized = customClientJar.replace(/\\/g, "/");
  const checkPath = normalized;
  if (!(await pathExists(checkPath))) {
    throw new Error(`No se encontró el client.jar personalizado: ${customClientJar}`);
  }

  const launchable = await ensureLaunchableClientJar(checkPath);
  return {
    absPath: launchable.absPath,
    fallbackNote: launchable.note ?? undefined,
  };
}

/** Ruta absoluta del JAR del cliente, incluidos los modificados. */
export async function resolveClientJarAbs(
  root: string,
  minecraftVersion: string,
  loaderType: string,
  merged: McVersionJson,
  customClientJar?: string | null,
): Promise<string> {
  const resolved = await resolveClientJarResolution(
    root,
    minecraftVersion,
    loaderType,
    merged,
    customClientJar,
  );
  return resolved.absPath;
}

export async function resolveClientJarResolution(
  root: string,
  minecraftVersion: string,
  loaderType: string,
  merged: McVersionJson,
  customClientJar?: string | null,
): Promise<ClientJarResolution> {
  if (loaderType === "custom") {
    const jar = customClientJar?.trim();
    if (!jar) {
      throw new Error(
        "Esta instancia usa un client.jar personalizado pero no tiene ruta configurada.",
      );
    }
    return resolveCustomClientJar(root, minecraftVersion, jar);
  }

  const rel = await resolveVersionJarRel(merged, minecraftVersion, loaderType);
  return { absPath: abs(root, rel) };
}

/** `true` si las dos rutas son el mismo archivo (en Windows no distingue mayúsculas). */
export function sameClientJarPath(a: string, b: string): boolean {
  return normalizePath(a) === normalizePath(b);
}
