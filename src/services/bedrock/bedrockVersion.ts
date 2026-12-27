import { detectBedrock } from "./bedrockDetector";

/** Versión de Bedrock instalada, o `null` si no está. */
export async function getBedrockVersion(): Promise<string | null> {
  const info = await detectBedrock();
  return info.version;
}

/** Ruta de instalación, o `null` si falta Bedrock. */
export async function getBedrockInstallPath(): Promise<string | null> {
  const info = await detectBedrock();
  return info.installPath;
}
