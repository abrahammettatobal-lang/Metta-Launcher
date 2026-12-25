/** Cambiar de versión un modpack instalado. */
import { mrpackDownload, subscribePackProgress, type ProjectVersion } from "../api/content";
import { packUpdate, type PackAction, type PackPlan } from "../api/packUpdate";
import { instanceBackup, instanceGet, instanceSave, type InstanceRow, type LoaderType } from "../bridge";

/** Compara `1.21.4` con `1.20.10` número a número. */
export function compareGame(a: string, b: string): number {
  const parts = (v: string) => v.split(/[.-]/).map((p) => Number(p) || 0);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return Math.sign((x[i] ?? 0) - (y[i] ?? 0));
  return 0;
}

/** La que conviene: la estable más nueva para el mismo Minecraft y, si no hay, para otro posterior. */
export function newerVersion(versions: ProjectVersion[], current: string | null): ProjectVersion | null {
  const sorted = [...versions].sort((a, b) => b.datePublished.localeCompare(a.datePublished));
  const mine = sorted.find((v) => v.id === current);
  // Quien ya usa una beta también quiere saber de las betas.
  const allowed = sorted.filter((v) => v.versionType === "release" || (mine && mine.versionType !== "release"));
  const later = allowed.filter((v) => v.id !== current && (!mine || v.datePublished > mine.datePublished));
  // Muchos modpacks publican a la vez para varios Minecraft: no es cosa de saltar de uno a otro sin pedirlo.
  const games = mine?.gameVersions ?? [];
  const top = (v: ProjectVersion) => [...v.gameVersions].sort(compareGame).at(-1) ?? "";
  return later.find((v) => v.gameVersions.some((g) => games.includes(g))) ?? later.find((v) => !games.length || games.every((g) => compareGame(top(v), g) > 0)) ?? null;
}

const TEXT: Record<PackAction, [one: string, many: string]> = {
  add: ["archivo nuevo", "archivos nuevos"],
  replace: ["archivo que cambia", "archivos que cambian"],
  remove: ["archivo que se quita", "archivos que se quitan"],
  keep: ["ajuste tuyo que se respeta", "ajustes tuyos que se respetan"],
  skip: ["cosa que quitaste y no vuelve", "cosas que quitaste y no vuelven"],
};
export const ACTIONS = Object.keys(TEXT) as PackAction[];

export interface PlanGroup {
  action: PackAction;
  text: string;
  paths: string[];
}
export const planGroups = (plan: PackPlan): PlanGroup[] =>
  ACTIONS.map((action) => {
    const paths = plan.steps.filter((s) => s.action === action).map((s) => s.path);
    return { action, paths, text: `${paths.length} ${TEXT[action][paths.length === 1 ? 0 : 1]}` };
  }).filter((g) => g.paths.length);

/** Lo que hay que saber antes de aceptar. */
export function planWarnings(row: Pick<InstanceRow, "minecraftVersion" | "loaderType">, plan: PackPlan): string[] {
  const out: string[] = [];
  const order = compareGame(plan.pack.minecraftVersion, row.minecraftVersion);
  if (order > 0) out.push(`Pasa de Minecraft ${row.minecraftVersion} a ${plan.pack.minecraftVersion}. Tus mundos se convierten al abrirlos y no se pueden volver a abrir en la versión anterior.`);
  if (order < 0) out.push(`Vuelve de Minecraft ${row.minecraftVersion} a ${plan.pack.minecraftVersion}. Los mundos que ya abriste con la nueva pueden estropearse: usa una copia.`);
  if (plan.pack.loaderType !== row.loaderType) out.push("Cambia el cargador de mods. Los mods que añadiste tú pueden dejar de funcionar.");
  return out;
}

/** Copia (si se pide), actualiza los archivos y pone la versión nueva en la instancia. */
export async function changePackVersion(id: string, file: string, backup: boolean, onStep: (text: string) => void): Promise<void> {
  const row = await instanceGet(id);
  if (!row) throw new Error("Esta instancia ya no existe.");
  if (backup) {
    onStep("Haciendo una copia…");
    await instanceBackup(row.instancePath, `${row.name} antes de actualizar`);
  }
  onStep("Preparando el cambio…");
  const off = await subscribePackProgress((p) => {
    if (p.instancePath === row.instancePath) onStep(p.total && p.done < p.total ? `${p.done} de ${p.total} archivos` : p.detail);
  });
  try {
    const pack = await packUpdate(row.instancePath, file);
    // Se vuelve a leer: ha pasado un rato y puede haber cambiado.
    const now = (await instanceGet(id)) ?? row;
    await instanceSave({ ...now, minecraftVersion: pack.minecraftVersion, loaderType: pack.loaderType as LoaderType, loaderVersion: pack.loaderVersion, updatedAt: new Date().toISOString() });
  } finally {
    off();
  }
}

export const downloadPack = mrpackDownload;
