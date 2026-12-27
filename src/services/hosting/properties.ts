import { locale } from "../../i18n";

/** Ajustes de `server.properties` explicados sin tecnicismos. */
export type PropGroup = "play" | "access" | "performance" | "advanced";

interface Base {
  key: string;
  title: string;
  help: string;
  group: PropGroup;
  /** Valor que usa Minecraft si no está escrito. */
  fallback: string;
  /** Primera y última versión `1.x.y` que lo entiende. */
  since?: string;
  until?: string;
}
export type PropInfo = Base &
  (
    | { kind: "toggle"; warning?: { when: string; text: string } }
    | { kind: "number"; min: number; max: number; unit?: string }
    | { kind: "text"; placeholder?: string }
    | { kind: "choice"; options: { value: string; label: string }[] }
  );

export const PROP_GROUPS: { id: PropGroup; label: string }[] = [
  { id: "play", label: "Partida" },
  { id: "access", label: "Quién puede entrar" },
  { id: "performance", label: "Rendimiento" },
  { id: "advanced", label: "Avanzado" },
];

export const PROPS: PropInfo[] = [
  { key: "motd", kind: "text", group: "play", title: "Mensaje del servidor", help: "Lo que se lee debajo del nombre en la lista de servidores.", fallback: "A Minecraft Server" },
  { key: "gamemode", kind: "choice", group: "play", title: "Modo de juego", help: "El de los jugadores nuevos. Los que ya entraron conservan el suyo.", fallback: "survival", options: [{ value: "survival", label: "Supervivencia" }, { value: "creative", label: "Creativo" }, { value: "adventure", label: "Aventura" }, { value: "spectator", label: "Espectador" }] },
  { key: "force-gamemode", kind: "toggle", group: "play", title: "Forzar el modo de juego", help: "Todos vuelven a ese modo cada vez que entran.", fallback: "false" },
  { key: "difficulty", kind: "choice", group: "play", title: "Dificultad", help: "En pacífico no hay monstruos ni hambre.", fallback: "easy", options: [{ value: "peaceful", label: "Pacífico" }, { value: "easy", label: "Fácil" }, { value: "normal", label: "Normal" }, { value: "hard", label: "Difícil" }] },
  { key: "hardcore", kind: "toggle", group: "play", title: "Extremo", help: "Quien muere pasa a ser espectador para siempre.", fallback: "false" },
  { key: "pvp", kind: "toggle", group: "play", title: "Los jugadores pueden atacarse", help: "Desactívalo para que nadie pueda hacer daño a otra persona.", fallback: "true", until: "1.21.8" },
  { key: "allow-nether", kind: "toggle", group: "play", title: "Permitir el Nether", help: "Si lo quitas, los portales no funcionan.", fallback: "true", until: "1.21.8" },
  { key: "spawn-monsters", kind: "toggle", group: "play", title: "Aparecen monstruos", help: "Quítalo para tener un mundo sin monstruos.", fallback: "true", until: "1.21.8" },
  { key: "allow-flight", kind: "toggle", group: "play", title: "Permitir volar", help: "Sin esto, el servidor expulsa a quien parece volar. Actívalo si usáis mods con alas o mochilas.", fallback: "false" },
  { key: "spawn-protection", kind: "number", group: "play", title: "Zona protegida del inicio", help: "Alrededor del punto de inicio solo pueden construir los operadores. Con 0 puede cualquiera.", fallback: "16", min: 0, max: 512, unit: "bloques" },
  { key: "online-mode", kind: "toggle", group: "access", title: "Solo cuentas de Microsoft", help: "Comprueba que cada jugador es quien dice ser. Las cuentas locales no pueden entrar.", fallback: "true", warning: { when: "false", text: "Sin esta comprobación cualquiera puede entrar con el nombre de otra persona, también con el tuyo. Usa la lista de invitados y comparte la dirección solo con gente de confianza." } },
  { key: "white-list", kind: "toggle", group: "access", title: "Solo invitados", help: "Entran únicamente los jugadores que añadas en la pestaña Jugadores.", fallback: "false" },
  { key: "enforce-whitelist", kind: "toggle", group: "access", title: "Expulsar a quien no esté invitado", help: "Al cambiar la lista, saca a los que ya no están en ella.", fallback: "false" },
  { key: "max-players", kind: "number", group: "access", title: "Jugadores a la vez", help: "Cuantos más, más memoria e internet necesitas.", fallback: "20", min: 1, max: 1000 },
  { key: "player-idle-timeout", kind: "number", group: "access", title: "Expulsar por inactividad", help: "Minutos sin moverse. Con 0 no se expulsa a nadie.", fallback: "0", min: 0, max: 1440, unit: "minutos" },
  { key: "enforce-secure-profile", kind: "toggle", group: "access", since: "1.19", title: "Exigir chat firmado", help: "Con cuentas locales o mods de chat suele impedir entrar o escribir.", fallback: "true" },
  { key: "enable-status", kind: "toggle", group: "access", since: "1.16", title: "Aparecer como conectado", help: "Si lo quitas, en la lista de servidores se ve apagado aunque se pueda entrar.", fallback: "true" },
  { key: "hide-online-players", kind: "toggle", group: "access", since: "1.18", title: "Ocultar quién está jugando", help: "No enseña los nombres en la lista de servidores.", fallback: "false" },
  { key: "view-distance", kind: "number", group: "performance", title: "Distancia de visión", help: "Lo que más influye en el rendimiento. Entre 6 y 10 va bien en la mayoría de equipos.", fallback: "10", min: 3, max: 32, unit: "chunks" },
  { key: "simulation-distance", kind: "number", group: "performance", since: "1.18", title: "Distancia de simulación", help: "Hasta dónde se mueven las criaturas y crecen los cultivos.", fallback: "10", min: 3, max: 32, unit: "chunks" },
  { key: "entity-broadcast-range-percentage", kind: "number", group: "performance", since: "1.16", title: "Distancia a la que se ven las criaturas", help: "Bájala si a los demás les llega mal la conexión.", fallback: "100", min: 10, max: 1000, unit: "%" },
  { key: "max-tick-time", kind: "number", group: "performance", title: "Tiempo máximo colgado", help: "Si el servidor se queda parado más de esto, se cierra. Con -1 nunca se cierra solo.", fallback: "60000", min: -1, max: 600000, unit: "ms" },
  { key: "network-compression-threshold", kind: "number", group: "performance", title: "Compresión de red", help: "Los paquetes más grandes que esto se comprimen. En una red de casa puedes poner -1.", fallback: "256", min: -1, max: 65536, unit: "bytes" },
  { key: "server-port", kind: "number", group: "advanced", title: "Puerto", help: "El número que va detrás de los dos puntos en la dirección. Cámbialo solo si está ocupado.", fallback: "25565", min: 1024, max: 65535 },
  { key: "level-seed", kind: "text", group: "advanced", title: "Semilla", help: "Solo cuenta al crear el mundo. Para usar otra, empieza un mundo nuevo en la pestaña Mundo.", fallback: "", placeholder: "Al azar" },
  { key: "generate-structures", kind: "toggle", group: "advanced", title: "Generar estructuras", help: "Aldeas, templos, mazmorras… Solo afecta al terreno nuevo.", fallback: "true" },
  { key: "max-world-size", kind: "number", group: "advanced", title: "Tamaño del mundo", help: "Distancia máxima desde el centro. Un mundo más pequeño ocupa menos disco.", fallback: "29999984", min: 1, max: 29999984, unit: "bloques" },
  { key: "enable-command-block", kind: "toggle", group: "advanced", title: "Bloques de comandos", help: "Los necesitan muchos mapas de aventura.", fallback: "false", until: "1.21.8" },
  { key: "op-permission-level", kind: "choice", group: "advanced", title: "Poder de los operadores", help: "Lo que pueden hacer los jugadores con permisos.", fallback: "4", options: [{ value: "1", label: "1 · Construir en la zona protegida" }, { value: "2", label: "2 · Comandos de juego" }, { value: "3", label: "3 · Expulsar jugadores" }, { value: "4", label: "4 · Todo, también apagar" }] },
  { key: "resource-pack", kind: "text", group: "advanced", title: "Paquete de recursos", help: "Enlace directo a un ZIP que se ofrece a cada jugador al entrar.", fallback: "", placeholder: "https://…" },
  { key: "require-resource-pack", kind: "toggle", group: "advanced", since: "1.17", title: "Obligar a usar el paquete", help: "Quien lo rechaza no puede entrar.", fallback: "false" },
];

/** Compara `1.x.y`; las versiones con la numeración nueva (26.x) son posteriores. */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) => (/^\d+(\.\d+)*/.exec(v)?.[0] ?? "9999").split(".").map(Number);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

export function propsFor(version: string): PropInfo[] {
  return PROPS.filter(
    (p) => (!p.since || compareVersions(version, p.since) >= 0) && (!p.until || compareVersions(version, p.until) <= 0),
  );
}

/** Las versiones antiguas guardan dificultad y modo como números. */
const NUMERIC: Record<string, string[]> = {
  difficulty: ["peaceful", "easy", "normal", "hard"],
  gamemode: ["survival", "creative", "adventure", "spectator"],
};

export function shownValue(p: PropInfo, props: Record<string, string>): string {
  const raw = props[p.key] ?? p.fallback;
  return NUMERIC[p.key]?.[Number(raw || NaN)] ?? raw;
}

/** Antes de la 1.14 esos dos ajustes solo se entienden como número. */
export function storedValue(key: string, value: string, version: string): string {
  const at = NUMERIC[key]?.indexOf(value) ?? -1;
  return at >= 0 && compareVersions(version, "1.14") < 0 ? String(at) : value;
}

/** Mensaje de error, o `null` si el valor vale. */
export function checkValue(p: PropInfo, value: string): string | null {
  if (p.kind !== "number") return null;
  if (!/^-?\d+$/.test(value.trim())) return "Escribe un número entero.";
  const n = Number(value);
  return n < p.min || n > p.max ? `Tiene que estar entre ${p.min.toLocaleString(locale())} y ${p.max.toLocaleString(locale())}.` : null;
}

/** Memoria razonable para un servidor, dejando sitio al juego y al sistema. */
export function suggestedMemory(kind: string, totalMb: number | null): number {
  const wanted = ["fabric", "forge", "neoforge"].includes(kind) ? 4096 : 3072;
  const room = totalMb ? Math.floor((totalMb * 0.4) / 512) * 512 : wanted;
  return Math.max(1024, Math.min(wanted, room));
}
