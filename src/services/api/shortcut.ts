import { invoke } from "@tauri-apps/api/core";

export const shortcutCreate = (instanceId: string, desktop: boolean) => invoke<string>("shortcut_create", { instanceId, desktop });
/** Instancia que ha pedido un acceso directo; solo se entrega una vez. */
export const takeWantedInstance = () => invoke<string | null>("take_wanted_instance");
