import { downloadFileCmd, mkdirAllCmd, pathExists } from "../bridge";
import { ensureVersionJson } from "./vanillaInstaller";

type Piece = "client" | "client_mappings";
type Downloads = Partial<Record<Piece, { url: string; sha1?: string }>>;

/** Descarga de Mojang el juego de una versión, o sus nombres, si aún no están. */
export async function ensureGameFiles(version: string, pieces: Piece[]): Promise<void> {
  const dir = `shared/versions/${version}`;
  const paths: Record<Piece, string> = { client: `${dir}/${version}.jar`, client_mappings: `${dir}/client_mappings.txt` };
  const downloads = ((await ensureVersionJson(version)) as { downloads?: Downloads }).downloads ?? {};
  await mkdirAllCmd(dir);
  for (const piece of pieces) {
    const file = downloads[piece];
    if (file && !(await pathExists(paths[piece]))) await downloadFileCmd(`code-${piece}-${version}`, file.url, paths[piece], file.sha1);
  }
}
