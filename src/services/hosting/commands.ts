import { locale } from "../../i18n";

/** Órdenes de la consola: ayuda al escribir y acciones de un clic. */
export interface CommandInfo {
  name: string;
  usage: string;
  help: string;
}

export const COMMANDS: CommandInfo[] = [
  { name: "say", usage: "say <mensaje>", help: "Escribe un mensaje que ven todos." },
  { name: "list", usage: "list", help: "Dice quién está conectado." },
  { name: "tp", usage: "tp <jugador> <destino>", help: "Lleva a un jugador con otro o a unas coordenadas." },
  { name: "give", usage: "give <jugador> <objeto> [cantidad]", help: "Da un objeto." },
  { name: "gamemode", usage: "gamemode <modo> <jugador>", help: "Cambia el modo de juego de un jugador." },
  { name: "difficulty", usage: "difficulty <peaceful|easy|normal|hard>", help: "Cambia la dificultad." },
  { name: "time", usage: "time set <day|noon|night|midnight>", help: "Cambia la hora del día." },
  { name: "weather", usage: "weather <clear|rain|thunder>", help: "Cambia el clima." },
  { name: "gamerule", usage: "gamerule <regla> <valor>", help: "Cambia una regla. Más fácil en la pestaña Reglas." },
  { name: "op", usage: "op <jugador>", help: "Da permisos de operador." },
  { name: "deop", usage: "deop <jugador>", help: "Quita los permisos de operador." },
  { name: "kick", usage: "kick <jugador> [motivo]", help: "Saca a un jugador; puede volver a entrar." },
  { name: "ban", usage: "ban <jugador> [motivo]", help: "Expulsa a un jugador para siempre." },
  { name: "pardon", usage: "pardon <jugador>", help: "Perdona a un expulsado." },
  { name: "whitelist", usage: "whitelist <on|off|add|remove|list> [jugador]", help: "Lista de invitados." },
  { name: "effect", usage: "effect give <jugador> <efecto> [segundos]", help: "Da un efecto de poción." },
  { name: "xp", usage: "xp add <jugador> <cantidad> [levels|points]", help: "Da experiencia." },
  { name: "kill", usage: "kill <objetivo>", help: "Elimina a un jugador o criatura." },
  { name: "summon", usage: "summon <criatura> [x y z]", help: "Hace aparecer una criatura." },
  { name: "setworldspawn", usage: "setworldspawn <x y z>", help: "Cambia el punto de inicio del mundo." },
  { name: "worldborder", usage: "worldborder set <tamaño>", help: "Pone un límite al mundo." },
  { name: "locate", usage: "locate structure <estructura>", help: "Busca la estructura más cercana." },
  { name: "seed", usage: "seed", help: "Enseña la semilla del mundo." },
  { name: "save-all", usage: "save-all", help: "Guarda el mundo ahora." },
  { name: "tick", usage: "tick query", help: "Mide la fluidez del servidor (desde 1.20.3)." },
  { name: "stop", usage: "stop", help: "Guarda y apaga el servidor." },
  { name: "help", usage: "help", help: "Lista todas las órdenes." },
];

/** Sugerencias para lo escrito: órdenes al principio y jugadores después. */
export function suggest(text: string, players: string[]): { value: string; hint: string }[] {
  const input = text.replace(/^\//, "");
  const words = input.split(" ");
  const last = words[words.length - 1]!.toLowerCase();
  if (words.length === 1) {
    if (!last) return [];
    return COMMANDS.filter((c) => c.name.startsWith(last) && c.name !== last)
      .slice(0, 6)
      .map((c) => ({ value: c.name + " ", hint: c.help }));
  }
  const command = COMMANDS.find((c) => c.name === words[0]!.toLowerCase());
  if (!command) return [];
  const spec = command.usage.split(" ").slice(1)[words.length - 2] ?? "";
  const head = words.slice(0, -1).join(" ") + " ";
  const options = /jugador|destino|objetivo/.test(spec) ? players : /^<[a-z|-]+>$/i.test(spec) && spec.includes("|") ? spec.slice(1, -1).split("|") : [];
  return options
    .filter((o) => o.toLowerCase().startsWith(last) && o.toLowerCase() !== last)
    .slice(0, 6)
    .map((o) => ({ value: head + o + " ", hint: command.usage }));
}

export interface QuickAction {
  label: string;
  command: string;
}
export const QUICK_ACTIONS: QuickAction[] = [
  { label: "De día", command: "time set day" },
  { label: "De noche", command: "time set night" },
  { label: "Despejar", command: "weather clear" },
  { label: "Llover", command: "weather rain" },
  { label: "Guardar mundo", command: "save-all" },
  { label: "Quién está", command: "list" },
];

export type LineTone = "error" | "warn" | "chat" | "join" | "metta" | "info";

export interface ParsedLine {
  time: string;
  tone: LineTone;
  text: string;
}

/** Separa la hora y el nivel del mensaje en los formatos de Vanilla, Paper y los antiguos. */
export function parseLine(text: string, at: number): ParsedLine {
  const time = new Date(at).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
  if (text.startsWith("[Metta] ")) return { time, tone: "metta", text: text.slice(8) };
  const m = /^\[[^\]]*?(\d{1,2}:\d{2}:\d{2})[^\]]*?(?:\s(INFO|WARN|ERROR|FATAL))?\](?:\s*\[[^\]]*?(?:\/(INFO|WARN|ERROR|FATAL|DEBUG))?\])*\s*:?\s?(.*)$/.exec(text);
  const body = m ? m[4]! : text;
  const level = m?.[2] ?? m?.[3] ?? /\/(WARN|ERROR|FATAL)\]/.exec(text)?.[1];
  const tone: LineTone =
    level === "ERROR" || level === "FATAL" || /^(\s+at |Caused by:|Exception in )/.test(text)
      ? "error"
      : level === "WARN"
        ? "warn"
        : /^(\[Not Secure\] )?<[^>]+> /.test(body)
          ? "chat"
          : /^\S+ (joined|left) the game$/.test(body)
            ? "join"
            : "info";
  return { time: m?.[1] ?? time, tone, text: body };
}
