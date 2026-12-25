import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { isLaunchAborted, onLaunchAbort } from "../launchProgress";

export interface BatchFile {
  url: string;
  /** Relativa a la carpeta del launcher. */
  path: string;
  sha1?: string | null;
  size?: number;
}

export interface BatchProgress {
  id: string;
  done: number;
  total: number;
  bytes: number;
  totalBytes: number;
}

export const ABORTED = "Lanzamiento cancelado por el usuario";

/** Descarga muchos archivos a la vez. «Cancelar» la detiene en el momento. */
export async function downloadBatch(files: BatchFile[], onProgress?: (p: BatchProgress) => void): Promise<void> {
  if (!files.length) return;
  if (isLaunchAborted()) throw new Error(ABORTED);
  const id = crypto.randomUUID();
  const unlisten = await listen<BatchProgress>("download://batch", (e) => {
    if (e.payload.id === id) onProgress?.(e.payload);
  });
  const offAbort = onLaunchAbort(() => void invoke("download_cancel", { id }).catch(console.warn));
  try {
    await invoke("download_batch", {
      id,
      files: files.map((f) => ({ url: f.url, path: f.path, sha1: f.sha1 ?? null, size: f.size ?? 0 })),
      curseforgeApiKey: null,
    });
  } catch (e) {
    throw isLaunchAborted() ? new Error(ABORTED) : e;
  } finally {
    offAbort();
    unlisten();
  }
}
