import { invoke } from "@tauri-apps/api/core";
import type { BedrockInstallation } from "../../types/bedrock";

/**
 * Busca la instalación UWP de Bedrock. Se puede llamar en cualquier sistema:
 * fuera de Windows el backend devuelve `platformSupported = false`.
 */
export async function detectBedrock(): Promise<BedrockInstallation> {
  return invoke<BedrockInstallation>("bedrock_detect");
}

/** Pista para ocultar la interfaz de Bedrock fuera de Windows. */
export function isWindowsClient(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  const plat = (navigator.platform || "").toLowerCase();
  return /windows/i.test(ua) || plat.startsWith("win");
}
