/** Filtros, resumen y texto del diario de partidas. */
import type { DiaryEvent, DiarySession, EventKind } from "../api/diary";
import { locale } from "../../i18n";

export type DiaryFilter = "all" | "chat" | "advancement" | "death" | "screenshot" | "place";

export const FILTERS: { value: DiaryFilter; label: string }[] = [
  { value: "all", label: "Todo" },
  { value: "chat", label: "Conversaciones" },
  { value: "advancement", label: "Logros" },
  { value: "death", label: "Muertes" },
  { value: "place", label: "Coordenadas" },
  { value: "screenshot", label: "Capturas" },
];

/** Lo que se dijo: se enseña aparte porque puede ser muchísimo. */
const TALK: EventKind[] = ["chat", "message", "join", "leave"];
export const isTalk = (e: DiaryEvent) => TALK.includes(e.kind);

const NUM = String.raw`(-?\d{1,8}(?:[.,]\d+)?)`;
const SEP = String.raw`[\s,;/|]+`;
const COORDS = new RegExp(String.raw`(?:^|[^\w.:-])(?:x\s*[:=]?\s*)?${NUM}${SEP}(?:y\s*[:=]?\s*)?${NUM}${SEP}(?:z\s*[:=]?\s*)?${NUM}(?![\w:]|\.\d)`, "i");

/** El primer sitio que se nombra, como «120 64 -300»; `null` si no hay ninguno. */
export function placeIn(text: string): string | null {
  const m = COORDS.exec(text);
  if (!m || /\d{1,2}\/\d{1,2}\/(?:19|20)\d\d$/.test(m[0])) return null;
  const [x, y, z] = m.slice(1, 4).map((n) => Math.floor(Number(n.replace(",", ".")))) as [number, number, number];
  // Fuera de la altura del mundo es una hora o una lista de números.
  if (y < -64 || y > 320 || Math.abs(x) > 3e7 || Math.abs(z) > 3e7) return null;
  if (Math.abs(x) < 10 && Math.abs(z) < 10) return null;
  return `${x} ${y} ${z}`;
}

/** Dimensión de unas coordenadas escritas en el chat; si no lo dicen, el mundo normal. */
export function dimensionIn(text: string): string {
  const id = /minecraft:(overworld|the_nether|the_end)\b/.exec(text)?.[1];
  return `minecraft:${id ?? (/\bnether\b|\binfierno\b/i.test(text) ? "the_nether" : "overworld")}`;
}

/** Mundo en el que se estaba al pasar algo; `null` en un servidor o en los menús. */
export function worldAt(session: DiarySession, event: DiaryEvent): string | null {
  let world: string | null = null;
  for (const e of session.events) {
    if (e === event) return world;
    if (e.kind === "world") world = e.text || null;
    else if (e.kind === "server") world = null;
  }
  return null;
}

const fold = (text: string) => text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

function passes(e: DiaryEvent, filter: DiaryFilter): boolean {
  if (filter === "all") return true;
  if (filter === "place") return isTalk(e) && placeIn(e.text) !== null;
  if (filter === "chat") return e.kind === "chat";
  return e.kind === filter;
}

export interface Shown {
  session: DiarySession;
  events: DiaryEvent[];
}

/** Partidas con lo que se busca. Sin buscar nada, todas las que llegaron a algo. */
export function find(sessions: DiarySession[], query: string, filter: DiaryFilter): Shown[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return sessions
    .map((session) => ({
      session,
      events: session.events.filter((e) => {
        if (!passes(e, filter)) return false;
        if (!words.length) return true;
        const text = fold(`${e.who ?? ""} ${e.text}`);
        return words.every((w) => text.includes(w));
      }),
    }))
    .filter((s) => s.events.length > 0);
}

/** Dónde se jugó, sin repetir y en orden. */
export function placesOf(session: DiarySession): string[] {
  const names = session.events.filter((e) => e.kind === "world" || e.kind === "server").map((e) => e.text || "Un mundo");
  return [...new Set(names)];
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** «3 logros · 2 muertes»: solo lo de quien jugaba; en un servidor pasan muchas cosas. */
export function summary(session: DiarySession): string {
  const count = (kind: EventKind) => session.events.filter((e) => e.kind === kind && e.mine).length;
  const parts: [number, string, string][] = [
    [count("advancement"), "logro", "logros"],
    [count("death"), "muerte", "muertes"],
    [count("screenshot"), "captura", "capturas"],
  ];
  return parts.filter(([n]) => n > 0).map(([n, one, many]) => plural(n, one, many)).join(" · ");
}

export interface Totals {
  sessions: number;
  advancements: number;
  deaths: number;
  /** De qué se muere más, quitando el nombre: «cayó desde muy alto». */
  worst: { text: string; count: number } | null;
}

export function totals(sessions: DiarySession[]): Totals {
  const mine = sessions.flatMap((s) => s.events.filter((e) => e.mine));
  const deaths = mine.filter((e) => e.kind === "death");
  const ways = new Map<string, number>();
  for (const d of deaths) {
    const text = d.who && d.text.startsWith(d.who) ? d.text.slice(d.who.length).trim() : d.text;
    ways.set(text, (ways.get(text) ?? 0) + 1);
  }
  const [worst] = [...ways].sort((a, b) => b[1] - a[1]);
  return {
    sessions: sessions.filter((s) => s.events.length).length,
    advancements: mine.filter((e) => e.kind === "advancement").length,
    deaths: deaths.length,
    worst: worst && worst[1] > 1 ? { text: worst[0], count: worst[1] } : null,
  };
}

/** Segundos que duró; los relojes del registro van sin zona horaria. */
export const lasted = (s: DiarySession) => Math.max(0, (Date.parse(s.end) - Date.parse(s.start)) / 1000);

export function eventText(e: DiaryEvent): string {
  switch (e.kind) {
    case "chat":
      return `${e.who}: ${e.text}`;
    case "world":
      return e.text ? `Entraste en «${e.text}»` : "Entraste en un mundo";
    case "server":
      return `Te conectaste a ${e.text}`;
    case "screenshot":
      return `Hiciste una captura: ${e.text}`;
    default:
      return e.text;
  }
}

/** Para guardarlo en un archivo de texto. */
export function asText(title: string, shown: Shown[]): string {
  const days = shown.map(({ session, events }) => {
    const head = `${new Date(session.start).toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long", year: "numeric" })}${placesOf(session).length ? ` · ${placesOf(session).join(", ")}` : ""}`;
    return [head, ...events.map((e) => `  ${e.at.slice(11, 16)}  ${eventText(e)}`)].join("\n");
  });
  return `${title}\n\n${days.join("\n\n")}\n`;
}
