import type { LaunchHistoryRow } from "../bridge";
import { formatDuration } from "../../utils/format";

/** Compara la semana con la anterior, en palabras. */
export function weekTrend(week: number, previous: number): string {
  const diff = week - previous;
  if (!previous) return week ? "Nada la semana anterior" : "Sin jugar en 14 días";
  if (Math.abs(diff) < 60) return "Igual que la anterior";
  return `${formatDuration(Math.abs(diff))} ${diff > 0 ? "más" : "menos"} que la anterior`;
}

/** Segundos de la partida; `null` si sigue abierta o no se sabe cuándo acabó. */
export function sessionSeconds(r: Pick<LaunchHistoryRow, "startedAt" | "finishedAt">): number | null {
  if (!r.finishedAt) return null;
  const s = (Date.parse(r.finishedAt) - Date.parse(r.startedAt)) / 1000;
  return Number.isFinite(s) && s > 0 ? s : null;
}

export function sessionOutcome(r: LaunchHistoryRow): { text: string; tone: "live" | "ok" | "bad" } {
  if (!r.finishedAt) return { text: "En curso", tone: "live" };
  if (r.success) return { text: "Terminada", tone: "ok" };
  if (r.exitCode !== null) return { text: `Error (código ${r.exitCode})`, tone: "bad" };
  return { text: "Interrumpida", tone: "bad" };
}
