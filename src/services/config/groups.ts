import type { ConfigFile, Setting } from "../api/configs";
import { locale } from "../../i18n";

export interface ConfigGroup {
  id: string;
  name: string;
  files: { file: ConfigFile; label: string }[];
}

/** Cómo se escriben de verdad algunos nombres. */
const NAMES: Record<string, string> = {
  jei: "JEI",
  emi: "EMI",
  rei: "REI",
  fml: "Arranque de Forge",
  forge: "Forge",
  neoforge: "NeoForge",
  modmenu: "Mod Menu",
  entityculling: "Entity Culling",
  ferritecore: "FerriteCore",
  modernfix: "ModernFix",
  immediatelyfast: "ImmediatelyFast",
  worldedit: "WorldEdit",
  yacl: "YACL",
  dynamicfps: "Dynamic FPS",
  distanthorizons: "Distant Horizons",
  ponder: "Ponder",
};

/** Partes del nombre que dicen para qué es el archivo. */
const ROLES: Record<string, string> = { client: "En tu juego", common: "General", server: "En cada mundo", startup: "Al arrancar" };
const TAILS = /[-_.](client|common|server|startup|options|option|config|configs|settings|properties|mixins?|renderer)$/i;

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** `sodium_extra-options` → «Sodium extra options». */
export function words(name: string): string {
  const text = name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/[_\-.]+/g, " ")
    .trim();
  // Las siglas (FPS, HUD) se respetan; el resto, en minúscula.
  return capital(
    text
      .split(/\s+/)
      .map((w) => (w.length > 1 && w === w.toUpperCase() && w.length <= 4 && /[A-Z]/.test(w) && text !== text.toUpperCase() ? w : w.toLowerCase()))
      .join(" "),
  );
}

/** Junta los archivos de cada mod, estén sueltos o en su carpeta. */
export function groupFiles(files: ConfigFile[]): ConfigGroup[] {
  const groups = new Map<string, ConfigGroup>();
  for (const file of files) {
    const parts = file.path.split("/").slice(file.world ? 3 : 1);
    const last = parts.pop() ?? "";
    const stem = last.replace(/\.[^.]+$/, "");
    const folder = parts[0];
    const role = TAILS.exec(stem)?.[1]?.toLowerCase() ?? "";
    let base = folder ?? stem;
    while (TAILS.test(base)) base = base.replace(TAILS, "");
    // «client.json» dentro de una carpeta: es la parte de cliente de ese mod.
    const id = plain(base) || plain(stem);
    const group = groups.get(id) ?? { id, name: NAMES[id] ?? words(base), files: [] };
    const own = folder ? [...parts.slice(1), stem].map((p) => ROLES[p.toLowerCase()] ?? words(p)).join(" › ") : (ROLES[role] ?? (role ? words(role) : "General"));
    const nicer = folder && ROLES[role] && plain(stem.replace(TAILS, "")) === id ? ROLES[role]! : own;
    group.files.push({ file, label: file.world ? `Mundo ${file.world}` : nicer });
    groups.set(id, group);
  }
  for (const g of groups.values()) {
    // Dos archivos con el mismo nombre se distinguen por su ruta.
    const seen = new Map<string, number>();
    for (const f of g.files) seen.set(f.label, (seen.get(f.label) ?? 0) + 1);
    for (const f of g.files) if ((seen.get(f.label) ?? 0) > 1) f.label += ` (${f.file.path.split("/").pop()})`;
  }
  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name, locale()));
}

/** Ajustes seguidos de la misma sección, con su título. */
export function bySection(settings: Setting[]): { title: string; items: { index: number; setting: Setting }[] }[] {
  const out: { key: string; title: string; items: { index: number; setting: Setting }[] }[] = [];
  settings.forEach((setting, index) => {
    const key = setting.section.join("\u0000");
    let s = out.find((o) => o.key === key);
    if (!s) out.push((s = { key, title: setting.section.map((p) => (/^\d+$/.test(p) ? `n.º ${p}` : words(p))).join(" › "), items: [] }));
    s.items.push({ index, setting });
  });
  return out;
}

/** El valor de fábrica, si se conoce y es distinto del actual. */
export function factoryValue(s: Setting): string | null {
  if (s.default === null || s.kind === "list") return null;
  if (s.kind === "bool" && !/^(true|false)$/.test(s.default)) return null;
  if (s.kind === "int" || s.kind === "float") return Number(s.default) === Number(s.value) || !Number.isFinite(Number(s.default)) || !s.default ? null : s.default;
  return s.default === s.value ? null : s.default;
}

/** Límites que se pueden enseñar: los topes de Java no dicen nada. */
export function limits(s: Setting): { min: number | null; max: number | null; slider: boolean } {
  const real = (n: number | null) => (n !== null && Math.abs(n) < 2147483647 ? n : null);
  const [min, max] = [real(s.min), real(s.max)];
  return { min, max, slider: min !== null && max !== null && max > min && max - min <= 1000 };
}

/** Qué falla en lo escrito, o `null` si vale. */
export function numberProblem(s: Setting, text: string): string | null {
  const v = text.trim().replace(",", ".");
  if (!v || !Number.isFinite(Number(v))) return "Escribe un número.";
  if (s.kind === "int" && !/^[+-]?\d+$/.test(v)) return "Tiene que ser un número entero.";
  const n = Number(v);
  const { min, max } = limits(s);
  if (s.min !== null && n < s.min) return `El mínimo es ${min ?? s.min}.`;
  if (s.max !== null && n > s.max) return `El máximo es ${max ?? s.max}.`;
  return null;
}
