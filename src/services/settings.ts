/** Ajustes generales del launcher: leer todos, saber qué ha cambiado y guardar solo eso. */
import { settingGet, settingSet } from "./bridge";

export interface Settings {
  javaPath: string;
  globalMinRamMb: number;
  globalMaxRamMb: number;
  globalJvmArgs: string;
  closeOnLaunch: boolean;
  verboseGameLogs: boolean;
  autoCheckUpdates: boolean;
  autoInstallUpdates: boolean;
  autoBackupWorlds: boolean;
  autoBackupKeep: number;
  /** Otra carpeta donde guardar también las copias; vacío si no se usa. */
  backupMirrorDir: string;
  microsoftClientId: string;
  curseforgeApiKey: string;
}

export const DEFAULTS: Settings = {
  javaPath: "",
  globalMinRamMb: 1024,
  globalMaxRamMb: 4096,
  globalJvmArgs: "",
  closeOnLaunch: false,
  verboseGameLogs: true,
  autoCheckUpdates: true,
  autoInstallUpdates: true,
  autoBackupWorlds: false,
  autoBackupKeep: 5,
  backupMirrorDir: "",
  microsoftClientId: "",
  curseforgeApiKey: "",
};

const KEYS = Object.keys(DEFAULTS) as (keyof Settings)[];

/** El tipo sale del valor de fábrica; lo que no se entiende se queda en él. */
export function parseSetting<K extends keyof Settings>(key: K, raw: string | null): Settings[K] {
  const base = DEFAULTS[key];
  if (raw === null || (raw === "" && typeof base !== "string")) return base;
  if (typeof base === "boolean") return (raw === "true" ? true : raw === "false" ? false : base) as Settings[K];
  if (typeof base === "number") return (Number.isInteger(Number(raw)) && Number(raw) > 0 ? Number(raw) : base) as Settings[K];
  return raw as Settings[K];
}

export async function loadSettings(): Promise<Settings> {
  const values = await Promise.all(KEYS.map(async (k) => [k, parseSetting(k, await settingGet(k))] as const));
  return Object.fromEntries(values) as unknown as Settings;
}

const clean = (s: Settings): Settings => ({
  ...s,
  javaPath: s.javaPath.trim(),
  microsoftClientId: s.microsoftClientId.trim(),
  curseforgeApiKey: s.curseforgeApiKey.trim(),
});

export function changedKeys(before: Settings, after: Settings): (keyof Settings)[] {
  const next = clean(after);
  return KEYS.filter((k) => before[k] !== next[k]);
}

/** Guarda solo lo que ha cambiado y devuelve lo que queda guardado. */
export async function saveSettings(before: Settings, after: Settings): Promise<Settings> {
  const next = clean(after);
  for (const k of changedKeys(before, after)) await settingSet(k, String(next[k]));
  window.dispatchEvent(new Event("metta-settings-changed"));
  return next;
}
