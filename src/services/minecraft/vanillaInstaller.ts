import {
  downloadFileCmd,
  missingPathsCmd,
  mkdirAllCmd,
  pathExists,
  readTextFile,
  writeTextFile,
} from "../bridge";
import { downloadBatch, type BatchFile } from "../api/downloads";
import { ensureAssetIndex, ensureAssetObjects } from "./assetService";
import {
  libraryArtifactRef,
  mergeInheritedVersionJson,
  type McVersionJson,
} from "./libraryService";
import { extractNativesForVersion } from "./nativesService";
import type { McOs } from "./os";
import { fetchVersionJsonUrl, fetchVersionManifest } from "./versionManifestService";

function versionJsonRel(minecraftVersion: string): string {
  return `shared/versions/${minecraftVersion}/${minecraftVersion}.json`;
}

export async function loadMergedVersionJson(
  minecraftVersion: string,
): Promise<McVersionJson | null> {
  const vRel = versionJsonRel(minecraftVersion);
  if (!(await pathExists(vRel))) return null;
  try {
    const raw = JSON.parse(await readTextFile(vRel)) as McVersionJson;
    return await mergeInheritedVersionJson(raw);
  } catch {
    return null;
  }
}

/** La ficha de la versión: la guardada o, si falta o está rota, la de Mojang. */
export async function ensureVersionJson(minecraftVersion: string, onStep?: (msg: string) => void): Promise<McVersionJson> {
  const saved = await loadMergedVersionJson(minecraftVersion);
  if (saved) {
    onStep?.("Ficha de la versión al día");
    return saved;
  }
  const vRel = versionJsonRel(minecraftVersion);
  await mkdirAllCmd(`shared/versions/${minecraftVersion}`);
  onStep?.("Buscando la versión…");
  const url = await fetchVersionJsonUrl(await fetchVersionManifest(), minecraftVersion);
  onStep?.("Descargando la ficha de la versión…");
  await downloadFileCmd(`version-json-${minecraftVersion}`, url, vRel, undefined);
  const merged = await mergeInheritedVersionJson(JSON.parse(await readTextFile(vRel)) as McVersionJson);
  await writeTextFile(vRel, JSON.stringify(merged, null, 2));
  return merged;
}

export async function installVanillaSide(
  minecraftVersion: string,
  os: McOs,
  nativesRel: string,
  onStep?: (msg: string, done?: number, total?: number) => void,
  options?: { skipClientJar?: boolean },
): Promise<McVersionJson> {
  const merged = await ensureVersionJson(minecraftVersion, onStep);

  const client = merged.downloads?.client;
  if (!client?.url && !options?.skipClientJar) {
    throw new Error("La ficha de esta versión no trae el enlace de Minecraft. Repara la instancia.");
  }
  const jarRel = `shared/versions/${minecraftVersion}/${minecraftVersion}.jar`;
  if (options?.skipClientJar) {
    onStep?.("Client.jar personalizado: omitiendo descarga oficial…");
  } else if (!(await pathExists(jarRel))) {
    onStep?.("Descargando Minecraft…");
    await downloadFileCmd(`client-${minecraftVersion}`, client!.url, jarRel, client!.sha1);
  } else {
    onStep?.("Minecraft al día");
  }

  await ensureLibrariesDownloaded(merged, os, onStep);

  onStep?.("Preparando nativos…");
  const nativeCount = await extractNativesForVersion(merged.libraries, os, "", nativesRel);
  onStep?.(`${nativeCount} paquetes de nativos listos`);

  const idx = merged.assetIndex;
  if (!idx) throw new Error("La ficha de esta versión no trae la lista de recursos. Repara la instancia.");
  onStep?.("Lista de recursos…");
  const indexData = await ensureAssetIndex("", idx.id, idx.url, idx.sha1);
  onStep?.("Comprobando recursos…");
  await ensureAssetObjects(
    "",
    indexData,
    (d, t, batch) => onStep?.(batch?.totalBytes ? `assets ${d}/${t} ${batch.bytes}/${batch.totalBytes}` : `assets ${d}/${t}`),
    idx.id,
    idx.sha1,
  );

  return merged;
}

/** Paso repetido muchas veces por segundo: se enseña, pero no se guarda en los registros. */
export const LIBRARY_STEP = "Descargando librerías…";

/** Descarga las librerías de un JSON de versión ya combinado que aún no estén en el disco. */
export async function ensureLibrariesDownloaded(
  merged: McVersionJson,
  os: McOs,
  onStep?: (msg: string, done?: number, total?: number) => void,
): Promise<void> {
  const wanted = new Map<string, BatchFile>();
  for (const lib of merged.libraries) {
    const art = libraryArtifactRef(lib, os);
    if (!art?.url) continue;
    const path = `shared/libraries/${art.relPath}`.replace(/\\/g, "/");
    wanted.set(path, { url: art.url, path, sha1: art.sha1 });
  }
  const missing = new Set(await missingPathsCmd([...wanted.keys()]));
  const pending = [...wanted.values()].filter((f) => missing.has(f.path));
  if (pending.length === 0) {
    onStep?.("Librerías al día");
    return;
  }
  onStep?.(`Descargando ${pending.length} librerías…`, 0, pending.length);
  await downloadBatch(pending, (p) => onStep?.(LIBRARY_STEP, p.done, p.total));
}
