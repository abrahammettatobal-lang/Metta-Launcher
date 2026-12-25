import { modsCheck, type InstanceRow, type ModProblem } from "../bridge";

/** Aviso antes de jugar cuando los mods de la instancia impedirían que arranque. */

const key = (id: string) => `metta-mods-ignored:${id}`;

/** Los mismos problemas en otro orden son la misma situación. */
export const signature = (problems: ModProblem[]) =>
  problems
    .map((p) => `${p.kind}|${p.fileName}|${p.otherId ?? ""}`)
    .sort()
    .join("\n");

export function describeProblems(problems: ModProblem[], limit = 4): string {
  const lines = problems.slice(0, limit).map((p) => `• ${p.message}`);
  const rest = problems.length - limit;
  if (rest > 0) lines.push(`• y ${rest} más`);
  return lines.join("\n");
}

/** Problemas graves que aún no se han dado por buenos. Un fallo al revisar nunca impide jugar. */
export async function blockingProblems(
  row: Pick<InstanceRow, "id" | "instancePath" | "loaderType" | "minecraftVersion">,
): Promise<ModProblem[]> {
  if (!["fabric", "forge", "neoforge"].includes(row.loaderType)) return [];
  try {
    const all = await modsCheck(row.instancePath, row.loaderType, row.minecraftVersion);
    const errors = all.filter((p) => p.severity === "error");
    return errors.length && localStorage.getItem(key(row.id)) !== signature(errors) ? errors : [];
  } catch (e) {
    console.warn("[Metta] revisión de mods:", e);
    return [];
  }
}

/** «Jugar igualmente»: no se vuelve a preguntar mientras los problemas sean los mismos. */
export function acceptProblems(instanceId: string, problems: ModProblem[]): void {
  localStorage.setItem(key(instanceId), signature(problems));
}
