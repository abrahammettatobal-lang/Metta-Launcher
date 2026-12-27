import { invoke } from "@tauri-apps/api/core";
import { logAppend } from "../bridge";

/** Abre Minecraft Bedrock por su alias UWP de AppsFolder. */
export async function launchBedrock(): Promise<void> {
  await logAppend("bedrock", "info", "[Bedrock] Launching Bedrock…");
  await invoke("bedrock_launch");
  await logAppend("bedrock", "info", "[Bedrock] Lanzado");
}

/** Abre la ficha de Minecraft para Windows en Microsoft Store. */
export async function openStorePage(): Promise<void> {
  await logAppend("bedrock", "info", "[Bedrock] Abriendo Microsoft Store…");
  await invoke("bedrock_open_store");
}
