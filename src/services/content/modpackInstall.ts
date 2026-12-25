/** Modpacks de Modrinth: crear la instancia, descargar y deshacer si algo falla. */
import { instanceDelete, instanceSave, settingGet, type InstanceRow, type LoaderType } from "../bridge";
import { mrpackDownload, mrpackInspect, mrpackInstall, subscribePackProgress, type PackSummary } from "../api/content";

export type PackSource = { versionId: string } | { path: string };

const LOADERS: LoaderType[] = ["vanilla", "fabric", "forge", "neoforge"];

/** Memoria razonable para un modpack: la de los ajustes, pero nunca menos de 4 GB. */
export function packRam(globalMax: number, files: number): number {
  const wanted = files > 200 ? 8192 : files > 80 ? 6144 : 4096;
  return Math.max(Number.isFinite(globalMax) ? globalMax : 0, wanted);
}

export function packInstance(id: string, name: string, pack: PackSummary, globalMax: number): InstanceRow {
  const loader = pack.loaderType as LoaderType;
  if (!LOADERS.includes(loader)) throw new Error(`El loader «${pack.loaderType}» todavía no se puede instalar.`);
  const now = new Date().toISOString();
  return {
    id,
    name,
    minecraftVersion: pack.minecraftVersion,
    loaderType: loader,
    loaderVersion: pack.loaderVersion,
    instancePath: `instances/${id}`,
    icon: "default",
    minRamMb: 1024,
    maxRamMb: packRam(globalMax, pack.fileCount),
    javaPath: null,
    jvmArgs: "",
    gameArgs: "",
    gameResolution: null,
    customClientJar: null,
    lastPlayedAt: null,
    createdAt: now,
    updatedAt: now,
  };
}

export async function installModrinthPack(
  source: PackSource,
  name: string,
  onStep: (text: string) => void,
): Promise<InstanceRow> {
  onStep("Descargando el modpack…");
  const path = "path" in source ? source.path : await mrpackDownload(source.versionId);
  const pack = await mrpackInspect(path);
  const row = packInstance(crypto.randomUUID(), name, pack, Number(await settingGet("globalMaxRamMb")));
  const off = await subscribePackProgress((p) => {
    if (p.instancePath === row.instancePath) onStep(p.total ? `${p.done} de ${p.total} archivos` : p.detail);
  });
  try {
    await instanceSave(row);
    await mrpackInstall(path, row.instancePath);
    return row;
  } catch (e) {
    // Una instancia a medias en la biblioteca solo confunde: va a la papelera.
    await instanceDelete(row.id).catch(console.warn);
    throw e;
  } finally {
    off();
  }
}
