/**
 * Opciones de `options.txt` que se pueden cambiar desde el launcher.
 * Solo se muestran las que el archivo ya tiene: así cada versión de Minecraft
 * enseña las suyas y nunca se escribe una clave que no entienda.
 */
import type { OptionsMap } from "../api/library";

export type OptionDef = {
  key: string;
  label: string;
  hint?: string;
} & (
  | { kind: "toggle" }
  | { kind: "choice"; choices: [value: string, label: string][] }
  | {
      kind: "range";
      min: number;
      max: number;
      step: number;
      /** Del valor guardado al que se enseña, y al revés. */
      read?: (raw: number) => number;
      write?: (shown: number) => number;
      format: (shown: number) => string;
      integer?: boolean;
    }
);

export interface OptionSection {
  title: string;
  options: OptionDef[];
}

const percent = (v: number) => `${Math.round(v * 100)} %`;
const volume = (key: string, label: string): OptionDef => ({
  key: `soundCategory_${key}`,
  label,
  kind: "range",
  min: 0,
  max: 1,
  step: 0.05,
  format: (v) => (v === 0 ? "Silencio" : percent(v)),
});

export const OPTION_SECTIONS: OptionSection[] = [
  {
    title: "Imagen",
    options: [
      { key: "renderDistance", label: "Distancia de renderizado", hint: "Lo que más afecta al rendimiento", kind: "range", min: 2, max: 32, step: 1, integer: true, format: (v) => `${v} chunks` },
      { key: "simulationDistance", label: "Distancia de simulación", hint: "Hasta dónde se mueven animales y máquinas", kind: "range", min: 5, max: 32, step: 1, integer: true, format: (v) => `${v} chunks` },
      { key: "maxFps", label: "Límite de FPS", kind: "range", min: 10, max: 260, step: 10, integer: true, format: (v) => (v >= 260 ? "Sin límite" : `${v} FPS`) },
      { key: "enableVsync", label: "Sincronización vertical", hint: "Evita cortes en la imagen", kind: "toggle" },
      { key: "fullscreen", label: "Pantalla completa", kind: "toggle" },
      { key: "graphicsMode", label: "Gráficos", kind: "choice", choices: [["0", "Rápidos"], ["1", "Detallados"], ["2", "Fabulosos"]] },
      { key: "fancyGraphics", label: "Gráficos detallados", kind: "toggle" },
      { key: "ao", label: "Iluminación suave", kind: "toggle" },
      { key: "particles", label: "Partículas", kind: "choice", choices: [["0", "Todas"], ["1", "Reducidas"], ["2", "Mínimas"]] },
      { key: "renderClouds", label: "Nubes", kind: "choice", choices: [['"true"', "Detalladas"], ['"fast"', "Rápidas"], ['"false"', "Ninguna"]] },
      { key: "entityShadows", label: "Sombras de entidades", kind: "toggle" },
      { key: "entityDistanceScaling", label: "Distancia de entidades", kind: "range", min: 0.5, max: 5, step: 0.25, format: percent },
      { key: "biomeBlendRadius", label: "Mezcla de biomas", kind: "range", min: 0, max: 7, step: 1, integer: true, format: (v) => (v === 0 ? "No" : `${v * 2 + 1} × ${v * 2 + 1}`) },
      { key: "mipmapLevels", label: "Suavizado de texturas", kind: "range", min: 0, max: 4, step: 1, integer: true, format: (v) => (v === 0 ? "No" : String(v)) },
      { key: "gamma", label: "Brillo", kind: "range", min: 0, max: 1, step: 0.05, format: percent },
      { key: "fov", label: "Campo de visión", kind: "range", min: 30, max: 110, step: 1, read: (v) => Math.round(70 + v * 40), write: (v) => (v - 70) / 40, format: (v) => (v === 70 ? "Normal" : v === 110 ? "Quake Pro" : `${v}°`) },
      { key: "guiScale", label: "Tamaño de la interfaz", kind: "range", min: 0, max: 8, step: 1, integer: true, format: (v) => (v === 0 ? "Automático" : String(v)) },
    ],
  },
  {
    title: "Control",
    options: [
      { key: "mouseSensitivity", label: "Sensibilidad del ratón", kind: "range", min: 0, max: 1, step: 0.01, format: (v) => percent(v * 2) },
      { key: "mouseWheelSensitivity", label: "Sensibilidad de la rueda", kind: "range", min: 0.01, max: 10, step: 0.01, format: (v) => v.toFixed(2) },
      { key: "invertYMouse", label: "Invertir eje vertical", kind: "toggle" },
      { key: "rawMouseInput", label: "Entrada directa del ratón", hint: "Sin la aceleración del sistema", kind: "toggle" },
      { key: "autoJump", label: "Salto automático", kind: "toggle" },
      { key: "toggleCrouch", label: "Agacharse", kind: "choice", choices: [["false", "Mantener"], ["true", "Alternar"]] },
      { key: "toggleSprint", label: "Correr", kind: "choice", choices: [["false", "Mantener"], ["true", "Alternar"]] },
      { key: "bobView", label: "Balanceo al caminar", kind: "toggle" },
    ],
  },
  {
    title: "Sonido",
    options: [
      volume("master", "General"),
      volume("music", "Música"),
      volume("record", "Tocadiscos"),
      volume("weather", "Clima"),
      volume("block", "Bloques"),
      volume("hostile", "Criaturas hostiles"),
      volume("neutral", "Criaturas amistosas"),
      volume("player", "Jugadores"),
      volume("ambient", "Ambiente"),
      volume("voice", "Voces"),
      volume("ui", "Interfaz"),
      { key: "showSubtitles", label: "Subtítulos", kind: "toggle" },
    ],
  },
  {
    title: "Accesibilidad",
    options: [
      { key: "narrator", label: "Narrador", kind: "choice", choices: [["0", "Apagado"], ["1", "Todo"], ["2", "Chat"], ["3", "Sistema"]] },
      { key: "darkMojangStudiosBackground", label: "Pantalla de carga oscura", kind: "toggle" },
      { key: "hideLightningFlashes", label: "Ocultar destellos de los rayos", kind: "toggle" },
      { key: "screenEffectScale", label: "Efectos de distorsión", kind: "range", min: 0, max: 1, step: 0.05, format: percent },
      { key: "fovEffectScale", label: "Efectos en el campo de visión", kind: "range", min: 0, max: 1, step: 0.05, format: percent },
      { key: "highContrast", label: "Alto contraste", kind: "toggle" },
      { key: "chatScale", label: "Tamaño del chat", kind: "range", min: 0, max: 1, step: 0.05, format: percent },
    ],
  },
];

export const sectionsFor = (options: OptionsMap): OptionSection[] =>
  OPTION_SECTIONS.map((s) => ({ ...s, options: s.options.filter((o) => o.key in options) })).filter((s) => s.options.length);

export function shownValue(def: OptionDef & { kind: "range" }, raw: string): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return def.min;
  return Math.min(def.max, Math.max(def.min, def.read ? def.read(n) : n));
}

/** Como lo escribe Minecraft: los decimales llevan punto aunque sean enteros. */
export function storedValue(def: OptionDef & { kind: "range" }, shown: number): string {
  const n = def.write ? def.write(shown) : shown;
  if (def.integer) return String(Math.round(n));
  const text = String(Number(n.toFixed(4)));
  return text.includes(".") ? text : text + ".0";
}

export interface QuickProfile {
  id: string;
  label: string;
  description: string;
  values: Record<string, string>;
}

export const QUICK_PROFILES: QuickProfile[] = [
  {
    id: "fast",
    label: "Máximo rendimiento",
    description: "Para equipos modestos",
    values: { renderDistance: "6", simulationDistance: "5", graphicsMode: "0", fancyGraphics: "false", ao: "false", particles: "2", renderClouds: '"false"', entityShadows: "false", entityDistanceScaling: "0.5", biomeBlendRadius: "0", mipmapLevels: "0", enableVsync: "false", maxFps: "260" },
  },
  {
    id: "balanced",
    label: "Equilibrado",
    description: "Se ve bien y va fluido",
    values: { renderDistance: "12", simulationDistance: "8", graphicsMode: "1", fancyGraphics: "true", ao: "true", particles: "1", renderClouds: '"fast"', entityShadows: "true", entityDistanceScaling: "1.0", biomeBlendRadius: "2", mipmapLevels: "4", maxFps: "120" },
  },
  {
    id: "pretty",
    label: "Máxima calidad",
    description: "Para equipos potentes",
    values: { renderDistance: "24", simulationDistance: "12", graphicsMode: "1", fancyGraphics: "true", ao: "true", particles: "0", renderClouds: '"true"', entityShadows: "true", entityDistanceScaling: "1.5", biomeBlendRadius: "5", mipmapLevels: "4", maxFps: "260" },
  },
];

/** Cambios de un perfil, solo en las claves que esta versión conoce. */
export const profileChanges = (profile: QuickProfile, options: OptionsMap): [string, string][] =>
  Object.entries(profile.values).filter(([k, v]) => k in options && options[k] !== v);
