import { pathExists, removeFileCmd, writeTextFile } from "../bridge";

/**
 * Los instaladores de Forge y NeoForge escriben la ficha de la versión antes de
 * generar sus archivos: si se cortan a medias parece que todo está instalado.
 * Mientras trabajan queda esta marca, y si sigue ahí se vuelve a instalar.
 * «Comprobar archivos» también la pone cuando falta algo que solo ellos generan.
 */
const mark = (workRel: string) => `${workRel}/.installing`;

export const installWasInterrupted = (workRel: string): Promise<boolean> => pathExists(mark(workRel));

export async function runInstaller<T>(workRel: string, run: () => Promise<T>): Promise<T> {
  await writeTextFile(mark(workRel), "");
  const result = await run();
  await removeFileCmd(mark(workRel));
  return result;
}
