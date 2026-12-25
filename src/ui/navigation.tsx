import { RECORDING_ENABLED } from "../config/features";
import { isWindowsClient } from "../services/bedrock";
import {
  IconActivity,
  IconBedrock,
  IconBlueprint,
  IconBook,
  IconBrush,
  IconChart,
  IconCompass,
  IconCubes,
  IconDisk,
  IconFlask,
  IconGlobe,
  IconHome,
  IconHost,
  IconImage,
  IconPlus,
  IconPuzzle,
  IconRecord,
  IconServer,
  IconSliders,
  IconTerminal,
  IconUser,
} from "./icons";

export const sections = [
  {
    label: "Jugar",
    items: [
      { to: "/", label: "Inicio", icon: IconHome },
      { to: "/instances", label: "Instancias", icon: IconCubes },
      { to: "/explore", label: "Explorar", icon: IconCompass },
      { to: "/mods", label: "Contenido", icon: IconPuzzle },
      { to: "/worlds", label: "Mundos", icon: IconGlobe },
      { to: "/servers", label: "Servidores", icon: IconServer },
      { to: "/hosting", label: "Mi servidor", icon: IconHost },
      { to: "/screenshots", label: "Capturas", icon: IconImage },
      ...(isWindowsClient()
        ? [{ to: "/bedrock", label: "Bedrock", icon: IconBedrock }]
        : []),
    ],
  },
  {
    label: "Herramientas",
    items: [
      ...(RECORDING_ENABLED
        ? [{ to: "/recording", label: "Grabación", icon: IconRecord }]
        : []),
      { to: "/guide", label: "Ayudas para jugar", icon: IconBook },
      { to: "/blueprints", label: "Planos", icon: IconBlueprint },
      { to: "/lab", label: "Laboratorio", icon: IconFlask },
      { to: "/history", label: "Actividad", icon: IconChart },
      { to: "/storage", label: "Almacenamiento", icon: IconDisk },
      { to: "/logs", label: "Registros", icon: IconTerminal },
      { to: "/diagnostics", label: "Diagnóstico", icon: IconActivity },
    ],
  },
  {
    label: "Cuenta y ajustes",
    items: [
      { to: "/accounts", label: "Perfiles", icon: IconUser },
      { to: "/settings", label: "Ajustes", icon: IconSliders },
    ],
  },
];
export const destinations = [
  ...sections.flatMap((section) => section.items),
  { to: "/create", label: "Nueva instancia", icon: IconPlus },
  { to: "/history?tab=diary", label: "Diario y chat", icon: IconChart },
  { to: "/textures", label: "Texturas", icon: IconBrush },
  { to: "/sounds", label: "Sonidos", icon: IconBrush },
  { to: "/texts", label: "Textos del juego", icon: IconBrush },
  { to: "/skins", label: "Skins", icon: IconBrush },
  { to: "/configs", label: "Ajustes de los mods", icon: IconSliders },
];
