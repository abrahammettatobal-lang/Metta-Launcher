/** Tareas automáticas de un servidor propio: textos, ideas y cuándo toca cada una. */
import type { HostTask, TaskAction, TaskWhen } from "../api/hosting";

export const DAYS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];

export function spanText(minutes: number): string {
  const units: [size: number, one: string, many: string][] = [
    [1440, "día", "días"],
    [60, "hora", "horas"],
    [1, "minuto", "minutos"],
  ];
  const parts: string[] = [];
  let rest = minutes;
  for (const [size, one, many] of units) {
    const n = Math.floor(rest / size);
    rest -= n * size;
    if (n) parts.push(`${n} ${n === 1 ? one : many}`);
  }
  const last = parts.pop() ?? "0 minutos";
  return parts.length ? `${parts.join(", ")} y ${last}` : last;
}

function daysText(days: number[]): string {
  const sorted = [...new Set(days)].sort();
  const key = sorted.join("");
  if (!key || key === "0123456") return "Todos los días";
  if (key === "01234") return "De lunes a viernes";
  if (key === "56") return "Los fines de semana";
  const names = sorted.map((d) => (d >= 5 ? `${DAYS[d]}s` : DAYS[d]));
  const last = names.pop();
  return `Los ${names.length ? `${names.join(", ")} y ` : ""}${last}`;
}

export function whenText(w: TaskWhen): string {
  switch (w.kind) {
    case "every":
      return w.minutes === 60 ? "Cada hora" : w.minutes === 1 ? "Cada minuto" : `Cada ${spanText(w.minutes)}`;
    case "daily":
      return `${daysText(w.days)} a las ${w.at}`;
    case "ready":
      return "Al encenderse";
    case "empty":
      return `Tras ${spanText(w.minutes)} sin nadie`;
  }
}

export function actionText(a: TaskAction): string {
  switch (a.kind) {
    case "say":
      return a.lines.length > 1 ? `Mensajes por turnos (${a.lines.length})` : `Mensaje: «${a.lines[0] ?? ""}»`;
    case "commands":
      return a.lines.length > 1 ? `${a.lines.length} órdenes` : `Orden: /${(a.lines[0] ?? "").replace(/^\//, "")}`;
    case "backup":
      return "Guardar una copia";
    case "restart":
      return "Reiniciar el servidor";
    case "stop":
      return "Apagar el servidor";
  }
}

export const ACTIONS: { value: TaskAction["kind"]; label: string }[] = [
  { value: "say", label: "Escribir un mensaje a los jugadores" },
  { value: "commands", label: "Hacer una o varias órdenes" },
  { value: "backup", label: "Guardar una copia del mundo" },
  { value: "restart", label: "Reiniciar el servidor" },
  { value: "stop", label: "Apagar el servidor" },
];

export const WHENS: { value: TaskWhen["kind"]; label: string }[] = [
  { value: "every", label: "Cada cierto tiempo" },
  { value: "daily", label: "A una hora" },
  { value: "ready", label: "Al encenderse" },
  { value: "empty", label: "Cuando se quede vacío" },
];

export function defaultAction(kind: TaskAction["kind"], old?: TaskAction): TaskAction {
  const lines = old && "lines" in old ? old.lines : [];
  const warn = old && "warn" in old ? old.warn : 5;
  if (kind === "say" || kind === "commands") return { kind, lines };
  return kind === "backup" ? { kind } : { kind, warn };
}

export function defaultWhen(kind: TaskWhen["kind"]): TaskWhen {
  switch (kind) {
    case "every":
      return { kind, minutes: 60 };
    case "daily":
      return { kind, at: "05:00", days: [] };
    case "ready":
      return { kind };
    case "empty":
      return { kind, minutes: 30 };
  }
}

export const isLong = (a: TaskAction) => a.kind === "restart" || a.kind === "stop";

/** Por qué no se puede guardar, o `null`. Las mismas normas que comprueba el launcher al guardar. */
export function taskProblem(t: HostTask): string | null {
  const { when: w, action: a } = t;
  if (w.kind === "every") {
    const least = isLong(a) ? 30 : 1;
    if (!Number.isInteger(w.minutes) || w.minutes < least || w.minutes > 10_080) return isLong(a) ? "Entre uno y otro tiene que pasar al menos media hora." : "El intervalo va de 1 minuto a 7 días.";
  }
  if (w.kind === "daily" && !/^([01]\d|2[0-3]):[0-5]\d$/.test(w.at)) return "Escribe la hora, por ejemplo 05:00.";
  if (w.kind === "ready" && isLong(a)) return "Reiniciar o apagar justo al encenderse no acabaría nunca.";
  if (w.kind === "empty" && !(Number.isInteger(w.minutes) && w.minutes >= 1 && w.minutes <= 1440)) return "El rato sin nadie va de 1 minuto a un día.";
  if (w.kind === "empty" && t.onlyWithPlayers) return "Sin nadie conectado y solo con alguien conectado se contradicen.";
  if ("lines" in a) {
    const lines = a.lines.filter((l) => l.trim());
    if (!lines.length) return a.kind === "say" ? "Escribe el mensaje." : "Escribe la orden.";
    if (lines.length > 30 || lines.some((l) => l.length > 500)) return "Son 30 líneas como mucho, de hasta 500 letras.";
  }
  if ("warn" in a && !(Number.isInteger(a.warn) && a.warn >= 0 && a.warn <= 25)) return "El aviso va de 0 a 25 minutos.";
  return null;
}

/** Quita líneas vacías y la barra de las órdenes. */
export function tidyTask(t: HostTask): HostTask {
  const a = t.action;
  if (!("lines" in a)) return t;
  const lines = a.lines.map((l) => (a.kind === "commands" ? l.trim().replace(/^\//, "") : l.trim())).filter(Boolean);
  return { ...t, action: { ...a, lines } };
}

export interface TaskIdea {
  title: string;
  help: string;
  task: Omit<HostTask, "id">;
}

export const IDEAS: TaskIdea[] = [
  {
    title: "Reinicio de madrugada",
    help: "Libera memoria cada noche, avisando 5 minutos antes.",
    task: { enabled: true, onlyWithPlayers: false, when: { kind: "daily", at: "05:00", days: [] }, action: { kind: "restart", warn: 5 } },
  },
  {
    title: "Apagar si no hay nadie",
    help: "Tras media hora vacío se apaga y deja de gastar memoria.",
    task: { enabled: true, onlyWithPlayers: false, when: { kind: "empty", minutes: 30 }, action: { kind: "stop", warn: 0 } },
  },
  {
    title: "Consejos en el chat",
    help: "Un mensaje distinto cada 20 minutos.",
    task: {
      enabled: true,
      onlyWithPlayers: true,
      when: { kind: "every", minutes: 20 },
      action: { kind: "say", lines: ["Duerme en una cama para guardar dónde reapareces.", "Respeta lo que construyen los demás.", "¿Te has perdido? F3 enseña tus coordenadas."] },
    },
  },
  {
    title: "Limpiar objetos del suelo",
    help: "Avisa y borra lo tirado cada hora, para que vaya más fluido.",
    task: { enabled: true, onlyWithPlayers: true, when: { kind: "every", minutes: 60 }, action: { kind: "commands", lines: ["say Se limpian los objetos del suelo.", "kill @e[type=item]"] } },
  },
  {
    title: "Amanecer despejado",
    help: "Quita la lluvia cada dos horas.",
    task: { enabled: true, onlyWithPlayers: true, when: { kind: "every", minutes: 120 }, action: { kind: "commands", lines: ["weather clear"] } },
  },
  {
    title: "Copia los domingos",
    help: "Además de las copias automáticas normales.",
    task: { enabled: true, onlyWithPlayers: false, when: { kind: "daily", at: "20:00", days: [6] }, action: { kind: "backup" } },
  },
];
