import { RECORDING_ENABLED } from "../config/features";
import { isWindowsClient } from "../services/bedrock";
import type { SpriteName } from "./sprites";

export interface Destination {
  to: string;
  label: string;
  sprite: SpriteName;
}

/** Los nueve huecos de la barra: se abren también con las teclas 1 a 9. */
export const hotbar: Destination[] = [
  { to: "/", label: "Inicio", sprite: "home" },
  { to: "/instances", label: "Instancias", sprite: "instances" },
  { to: "/explore", label: "Explorar", sprite: "explore" },
  { to: "/mods", label: "Contenido", sprite: "content" },
  { to: "/worlds", label: "Mundos", sprite: "worlds" },
  { to: "/servers", label: "Servidores", sprite: "servers" },
  { to: "/hosting", label: "Mi servidor", sprite: "hosting" },
  { to: "/screenshots", label: "Capturas", sprite: "screenshots" },
  { to: "/settings", label: "Ajustes", sprite: "settings" },
];

/** Todo lo que no cabe en la barra. */
export const backpack: { label: string; items: Destination[] }[] = [
  {
    label: "Jugar",
    items: [
      { to: "/create", label: "Nueva instancia", sprite: "create" },
      ...(isWindowsClient() ? [{ to: "/bedrock", label: "Bedrock", sprite: "bedrock" as const }] : []),
      { to: "/guide", label: "Ayudas para jugar", sprite: "guide" },
      { to: "/blueprints", label: "Planos", sprite: "blueprints" },
      { to: "/accounts", label: "Perfiles", sprite: "accounts" },
    ],
  },
  {
    label: "Personalizar",
    items: [
      { to: "/skins", label: "Skins", sprite: "skins" },
      { to: "/textures", label: "Texturas", sprite: "textures" },
      { to: "/sounds", label: "Sonidos", sprite: "sounds" },
      { to: "/texts", label: "Textos del juego", sprite: "texts" },
      { to: "/configs", label: "Ajustes de los mods", sprite: "configs" },
      { to: "/lab", label: "Laboratorio", sprite: "lab" },
    ],
  },
  {
    label: "Tu historial y el equipo",
    items: [
      ...(RECORDING_ENABLED ? [{ to: "/recording", label: "Grabación", sprite: "recording" as const }] : []),
      { to: "/history", label: "Actividad", sprite: "history" },
      { to: "/history?tab=diary", label: "Diario y chat", sprite: "diary" },
      { to: "/storage", label: "Almacenamiento", sprite: "storage" },
      { to: "/logs", label: "Registros", sprite: "logs" },
      { to: "/diagnostics", label: "Diagnóstico", sprite: "diagnostics" },
    ],
  },
];

export const destinations: Destination[] = [...hotbar, ...backpack.flatMap((group) => group.items)];
