import { invoke } from "@tauri-apps/api/core";
import type { McVersionJson } from "../minecraft/libraryService";

/** Prepara los sonidos y texturas como los leen las versiones antiguas; devuelve su carpeta. */
export const prepareOldAssets = (indexId: string | undefined, instancePath: string) => invoke<string>("assets_prepare_old", { indexId: indexId ?? "legacy", instancePath });
/** La configuración de registros sin el fallo Log4Shell. */
export const clientLog4jConfig = () => invoke<string>("client_log4j_config");
/** Forge anterior a la 1.12.2, cuyo instalador necesita ventana; `null` si es de los nuevos. */
export const installOldForge = (installer: string, key: string) => invoke<McVersionJson | null>("forge_old_install", { installer, key });
