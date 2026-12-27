import {
  downloadFileCmd,
  missingPathsCmd,
  mkdirAllCmd,
  pathExists,
  readTextFile,
  sha1FileCmd,
} from "../bridge";
import { downloadBatch, type BatchFile, type BatchProgress } from "../api/downloads";
import {
  isAssetIndexValidated,
  markAssetIndexValidated,
} from "./launchCache";

export interface AssetIndex {
  objects: Record<string, { hash: string; size: number }>;
}

export async function ensureAssetIndex(
  _root: string,
  indexId: string,
  indexUrl: string,
  expectedSha1: string,
): Promise<AssetIndex> {
  const rel = `shared/assets/indexes/${indexId}.json`;
  const norm = rel.replace(/\\/g, "/");
  if (await pathExists(norm)) {
    const cur = await sha1FileCmd(norm);
    if (cur.toLowerCase() !== expectedSha1.toLowerCase()) {
      await downloadFileCmd(`asset-index-${indexId}`, indexUrl, norm, expectedSha1);
    }
  } else {
    await mkdirAllCmd("shared/assets/indexes");
    await downloadFileCmd(`asset-index-${indexId}`, indexUrl, norm, expectedSha1);
  }
  const text = await readTextFile(norm);
  return JSON.parse(text) as AssetIndex;
}

export async function ensureAssetObjects(
  _root: string,
  index: AssetIndex,
  onProgress?: (done: number, total: number, batch?: BatchProgress) => void,
  indexId?: string,
  indexSha1?: string,
): Promise<void> {
  // Vía rápida: si en un lanzamiento anterior se validaron todos los recursos y
  // el SHA-1 del índice no ha cambiado, se salta el bucle entero de 12 000 archivos.
  if (indexId && indexSha1 && (await isAssetIndexValidated(indexId, indexSha1))) {
    const total = Object.keys(index.objects).length;
    onProgress?.(total, total);
    return;
  }

  const entries = Object.values(index.objects);
  const total = entries.length;
  onProgress?.(0, total);

  const relPaths = entries.map((v) => {
    const p1 = v.hash.slice(0, 2);
    return `shared/assets/objects/${p1}/${v.hash}`.replace(/\\/g, "/");
  });

  // Una sola comprobación nativa por lotes en vez de miles de llamadas al backend.
  const missingSet = new Set(await missingPathsCmd(relPaths));
  onProgress?.(total - missingSet.size, total);

  if (missingSet.size === 0) {
    if (indexId && indexSha1) {
      await markAssetIndexValidated(indexId, indexSha1);
    }
    onProgress?.(total, total);
    return;
  }

  const already = total - missingSet.size;
  const pending: BatchFile[] = [];
  entries.forEach((v, i) => {
    // El índice repite objetos (mismo hash con distintos nombres): bajarlos una vez.
    if (!missingSet.delete(relPaths[i])) return;
    pending.push({
      url: `https://resources.download.minecraft.net/${v.hash.slice(0, 2)}/${v.hash}`,
      path: relPaths[i],
      sha1: v.hash,
      size: v.size,
    });
  });
  await downloadBatch(pending, (p) => onProgress?.(already + p.done, total, p));
  onProgress?.(total, total);

  if (indexId && indexSha1) {
    await markAssetIndexValidated(indexId, indexSha1);
  }
}
