import { invoke } from "@tauri-apps/api/core";
import { locale } from "../../i18n";

export interface BedrockWorld {
  path: string;
  name: string;
  /** Imagen incrustada (`data:`). */
  icon: string | null;
  sizeBytes: number;
  lastPlayed: number | null;
  gameMode: string | null;
  difficulty: string | null;
  version: string | null;
  seed: string | null;
  cheats: boolean;
  damaged: boolean;
  packs: number;
}

export interface BedrockBackup {
  fileName: string;
  world: string;
  sizeBytes: number;
  createdAt: string;
}

export interface BedrockImported {
  kind: "world" | "resource" | "behavior" | "skins";
  name: string;
}

export const bedrockWorlds = () => invoke<BedrockWorld[]>("bedrock_worlds");
export const bedrockWorldExport = (path: string, dest: string) => invoke<void>("bedrock_world_export", { path, dest });
export const bedrockWorldBackup = (path: string) => invoke<void>("bedrock_world_backup", { path });
export const bedrockWorldDelete = (path: string) => invoke<void>("bedrock_world_delete", { path });
export const bedrockBackups = () => invoke<BedrockBackup[]>("bedrock_backups");
export const bedrockBackupRestore = (fileName: string) => invoke<BedrockImported[]>("bedrock_backup_restore", { fileName });
export const bedrockBackupDelete = (fileName: string) => invoke<void>("bedrock_backup_delete", { fileName });
export const bedrockImport = (file: string) => invoke<BedrockImported[]>("bedrock_import", { file });

const KINDS: Record<BedrockImported["kind"], [string, string]> = {
  world: ["mundo", "mundos"],
  resource: ["paquete de texturas", "paquetes de texturas"],
  behavior: ["complemento", "complementos"],
  skins: ["paquete de aspectos", "paquetes de aspectos"],
};

/** «1 mundo y 2 complementos» */
export function importedSummary(items: BedrockImported[]): string {
  const parts = (Object.keys(KINDS) as BedrockImported["kind"][])
    .map((kind) => [kind, items.filter((i) => i.kind === kind).length] as const)
    .filter(([, n]) => n > 0)
    .map(([kind, n]) => `${n} ${KINDS[kind][n === 1 ? 0 : 1]}`);
  return new Intl.ListFormat(locale()).format(parts);
}
