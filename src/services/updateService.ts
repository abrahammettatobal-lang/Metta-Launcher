import { check, type DownloadEvent, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { getBundleType, getVersion } from "@tauri-apps/api/app";
import { launcherCheckUpdate, type LauncherUpdateInfo } from "./bridge";

export interface AppUpdateStatus {
  /** Updater nativo de Tauri (descarga e instala in-app). */
  native: Update | null;
  /** Fallback vía GitHub Releases API (solo abre enlace). */
  fallback: LauncherUpdateInfo | null;
  currentVersion: string;
  updateAvailable: boolean;
  latestVersion: string | null;
  notes: string | null;
  releaseUrl: string | null;
}

/**
 * ¿La versión publicada trae algo que se pueda instalar encima de esta?
 * Quien instaló el .deb o el .rpm necesita ese mismo formato: con el AppImage,
 * que es lo que se ofrece si no hay otra cosa, se descargaría todo para fallar.
 */
export function canInstallOver(bundle: string | null, manifest: Record<string, unknown>): boolean {
  if (bundle !== "deb" && bundle !== "rpm") return true;
  const platforms = manifest.platforms;
  return !!platforms && typeof platforms === "object" && Object.keys(platforms).some((k) => k.startsWith("linux-") && k.endsWith(`-${bundle}`));
}

export async function checkAppUpdate(): Promise<AppUpdateStatus> {
  const currentVersion = await getVersion().catch(() => "0.0.0");

  try {
    const native = await check();
    const bundle = await getBundleType().catch(() => null);
    if (native && !canInstallOver(bundle, native.rawJson)) {
      await native.close();
      const info = await launcherCheckUpdate();
      return {
        native: null,
        fallback: info,
        currentVersion,
        updateAvailable: true,
        latestVersion: native.version,
        notes: native.body ?? null,
        releaseUrl: info.releaseUrl,
      };
    }
    if (native) {
      return {
        native,
        fallback: null,
        currentVersion,
        updateAvailable: true,
        latestVersion: native.version,
        notes: native.body ?? null,
        releaseUrl: null,
      };
    }
    return {
      native: null,
      fallback: null,
      currentVersion,
      updateAvailable: false,
      latestVersion: null,
      notes: null,
      releaseUrl: null,
    };
  } catch {
    /* builds de desarrollo o sin firma: usar comprobación GitHub */
  }

  const fallback = await launcherCheckUpdate();
  if (!fallback.latestVersion) throw new Error("No se pudo consultar la versión publicada.");
  return {
    native: null,
    fallback,
    currentVersion: fallback.currentVersion,
    updateAvailable: fallback.updateAvailable,
    latestVersion: fallback.latestVersion,
    notes: fallback.changelog,
    releaseUrl: fallback.releaseUrl,
  };
}

export async function installAppUpdate(
  update: Update,
  onProgress?: (percent: number) => void,
): Promise<void> {
  let downloaded = 0;
  let contentLength = 0;
  await update.downloadAndInstall((event: DownloadEvent) => {
    if (!onProgress) return;
    switch (event.event) {
      case "Started":
        contentLength = event.data.contentLength ?? 0;
        onProgress(0);
        break;
      case "Progress":
        downloaded += event.data.chunkLength;
        if (contentLength > 0) {
          onProgress(Math.min(99, Math.round((downloaded / contentLength) * 100)));
        }
        break;
      case "Finished":
        onProgress(100);
        break;
    }
  });
  await relaunch();
}
