export type Platform = "windows" | "macos" | "linux" | "unknown";
export type MacArch = "apple-silicon" | "intel" | "unknown";

export interface DetectedPlatform {
  os: Platform;
  /** Solo importa en macOS; en los demás sistemas se queda en "unknown". */
  macArch: MacArch;
}

/**
 * Detecta el sistema del visitante con userAgentData si existe (Chromium moderno)
 * y, si no, con userAgent / platform. Solo se puede llamar en el
 * cliente: durante el SSR devuelve "unknown".
 */
export function detectPlatform(): DetectedPlatform {
  if (typeof navigator === "undefined") {
    return { os: "unknown", macArch: "unknown" };
  }

  const uaData = (
    navigator as Navigator & {
      userAgentData?: { platform?: string };
    }
  ).userAgentData;
  const ua = navigator.userAgent || "";
  const platform = (uaData?.platform || (navigator as Navigator).platform || "")
    .toLowerCase();

  const isWindows = /win/.test(platform) || /windows/i.test(ua);
  const isMac =
    /mac/.test(platform) ||
    /darwin/i.test(ua) ||
    /macintosh/i.test(ua) ||
    /iphone|ipad|ipod/i.test(ua);
  const isLinux =
    /linux/.test(platform) || /linux/i.test(ua) || /x11/i.test(ua);

  let os: Platform = "unknown";
  if (isWindows) os = "windows";
  else if (isMac) os = "macos";
  else if (isLinux) os = "linux";

  let macArch: MacArch = "unknown";
  if (os === "macos") {
    // Los navegadores no dicen qué CPU hay. Los Mac con Apple Silicon pueden seguir
    // diciendo "Intel" en userAgent por compatibilidad. Solo queda deducirlo de
    // userAgentData (Chromium) y de la pantalla táctil que simulan los Mac modernos.
    const arch = (
      navigator as Navigator & {
        userAgentData?: { getHighEntropyValues?: unknown };
      }
    ).userAgentData;
    if (arch && /arm/i.test(ua)) macArch = "apple-silicon";
    else if (/intel/i.test(ua)) macArch = "intel";
  }

  return { os, macArch };
}
