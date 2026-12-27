import type { Advancement, PlayerProgress } from "../api/progress";
import { gameName, type GameNames } from "../game/gameFiles";
import { locale } from "../../i18n";

export interface Goal {
  advancement: Advancement;
  done: boolean;
  /** Ya se ha conseguido el anterior, así que toca este. */
  open: boolean;
  /** Grupos cumplidos y en total. */
  have: number;
  total: number;
  /** Lo que falta, ya con su nombre. Vacío si solo hay que hacer una cosa. */
  missing: string[];
  date: Date | null;
}

export interface Branch {
  id: string;
  title: string;
  goals: Goal[];
  done: number;
}

const COATS: Record<string, string> = {
  // Gatos
  all_black: "Negro", british_shorthair: "Británico de pelo corto", calico: "Tricolor", jellie: "Jellie", persian: "Persa", ragdoll: "Ragdoll", red: "Naranja", siamese: "Siamés", tabby: "Atigrado", white: "Blanco",
  // Lobos
  ashen: "Ceniza", chestnut: "Castaño", pale: "Pálido", rusty: "Rojizo", snowy: "Nevado", spotted: "Moteado", striped: "Rayado", woods: "Del bosque",
  // Ranas
  cold: "Fría", temperate: "Templada", warm: "Cálida",
};

/** Nombre en español de una de las cosas que pide un logro. */
export function needName(names: GameNames, advancement: string, need: string): string {
  const trim = /(\w+)_armor_trim_smithing_template/.exec(need)?.[1];
  if (trim) return names[`trim_pattern.minecraft.${trim}`] ?? gameName(names, "item", trim);
  const id = need.replace(/^minecraft:/, "");
  if (/catalogue|whole_pack|frog_variants/.test(advancement)) {
    if (id === "black") return advancement.includes("catalogue") ? "Blanco y negro" : "Negro";
    return COATS[id] ?? gameName(names, "item", id);
  }
  for (const kind of ["biome", "entity", "item", "block"]) {
    const found = names[`${kind}.minecraft.${id}`];
    if (found) return found;
  }
  return gameName(names, "item", id);
}

/** `2026-12-07 18:58:49 -0600` */
export function gameDate(text: string | null): Date | null {
  const m = /^(\S+) (\S+) ([+-]\d\d)(\d\d)$/.exec(text ?? "");
  const d = m ? new Date(`${m[1]}T${m[2]}${m[3]}:${m[4]}`) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
}

/** Los logros por ramas, con lo que lleva hecho ese jugador. */
export function branches(all: Advancement[], player: PlayerProgress | null, names: GameNames): Branch[] {
  const out = new Map<string, Branch>();
  const isDone = (id: string) => player?.advancements[id]?.done ?? false;
  for (const a of all) {
    const id = a.id.split("/")[0]!;
    const branch = out.get(id) ?? { id, title: a.title, goals: [], done: 0 };
    const reached = player?.advancements[a.id];
    const got = new Set(reached?.got);
    const left = a.needs.filter((group) => !group.some((c) => got.has(c)));
    const done = isDone(a.id);
    // Un secreto no se destripa hasta que se consigue.
    if (a.hidden && !done) {
      out.set(id, branch);
      continue;
    }
    branch.goals.push({
      advancement: a,
      done,
      open: !a.parent || isDone(a.parent),
      have: done ? a.needs.length : a.needs.length - left.length,
      total: a.needs.length,
      missing: done || a.needs.length < 2 ? [] : left.map((g) => needName(names, a.id, g[0]!)).sort((x, y) => x.localeCompare(y, locale())),
      date: done ? gameDate(reached?.date ?? null) : null,
    });
    branch.done += Number(done);
    out.set(id, branch);
  }
  // El mismo orden que en el juego; lo de los mods, al final.
  const order = ["story", "nether", "end", "adventure", "husbandry"];
  const at = (b: Branch) => (order.indexOf(b.id) + 1 || 99);
  return [...out.values()].sort((a, b) => at(a) - at(b));
}

/** Lo que falta: antes lo que está empezado, luego lo que ya se puede hacer. */
export function pending(goals: Goal[]): Goal[] {
  const order = (g: Goal) => (g.have > 0 ? 0 : g.open ? 1 : 2);
  return goals.filter((g) => !g.done).sort((a, b) => order(a) - order(b) || b.have / b.total - a.have / a.total);
}

/** Los conseguidos, los últimos primero. */
export const achieved = (goals: Goal[]) => goals.filter((g) => g.done).sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0));

// ─── Estadísticas ────────────────────────────────────────────────────────────

const es = (n: number, digits = 0) => n.toLocaleString(locale(), { maximumFractionDigits: digits });

/** El juego cuenta en ticks (20 por segundo), centímetros y décimas de medio corazón. */
export function statValue(id: string, n: number): string {
  if (id.endsWith("_one_cm")) return n < 100_000 ? `${es(n / 100)} m` : `${es(n / 100_000, 1)} km`;
  if (/_time$|time_since|^play_time/.test(id)) {
    const minutes = Math.round(n / 1200);
    if (minutes < 60) return `${minutes} min`;
    return `${es(Math.floor(minutes / 60))} h ${minutes % 60} min`;
  }
  if (id.startsWith("damage_")) return `${es(n / 20, 1)} corazones`;
  return es(n);
}

const MAIN = ["play_time", "deaths", "mob_kills", "jump"];
const TOPICS: [title: string, match: (id: string) => boolean][] = [
  ["Tiempo", (id) => /time/.test(id)],
  ["Distancias", (id) => id.endsWith("_one_cm")],
  ["Combate", (id) => /^damage_|kills|deaths|raid|target/.test(id)],
  ["Lo demás", () => true],
];

export interface StatRow {
  id: string;
  name: string;
  value: string;
}

export function statTopics(stats: PlayerProgress["stats"], names: GameNames): { main: StatRow[]; topics: { title: string; rows: StatRow[] }[] } {
  const custom = Object.entries(stats["minecraft:custom"] ?? {}).map(([full, n]) => ({ id: full.replace(/^minecraft:/, ""), n }));
  const row = ({ id, n }: { id: string; n: number }): StatRow => ({ id, name: names[`stat.minecraft.${id}`] ?? gameName(names, "item", id), value: statValue(id, n) });
  const topics = TOPICS.map(([title]) => ({ title, rows: [] as (StatRow & { n: number })[] }));
  for (const s of custom) topics[TOPICS.findIndex(([, match]) => match(s.id))]!.rows.push({ ...row(s), n: s.n });
  for (const t of topics) t.rows.sort((a, b) => b.n - a.n);
  return { main: MAIN.map((id) => row(custom.find((c) => c.id === id) ?? { id, n: 0 })), topics: topics.filter((t) => t.rows.length) };
}

export const RANKINGS: { stat: string; title: string; creature?: boolean }[] = [
  { stat: "minecraft:mined", title: "Lo que más has picado" },
  { stat: "minecraft:crafted", title: "Lo que más has fabricado" },
  { stat: "minecraft:used", title: "Lo que más has usado" },
  { stat: "minecraft:killed", title: "Lo que más has matado", creature: true },
  { stat: "minecraft:killed_by", title: "Lo que más te ha matado", creature: true },
  { stat: "minecraft:broken", title: "Herramientas gastadas" },
];

export const ranking = (stats: PlayerProgress["stats"], stat: string, max = 8) =>
  Object.entries(stats[stat] ?? {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, max);

export const creatureName = (names: GameNames, id: string) => names[`entity.${id.replace(":", ".")}`] ?? gameName(names, "item", id);

export const progressLink = (p: { world: string; name: string; version: string }) => `/progress?${new URLSearchParams(p)}`;
