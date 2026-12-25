/** Escribe datos en el formato de los comandos de Minecraft (SNBT). */

/** Un número con su tipo: `5b`, `0.5d`… */
export class Num {
  constructor(readonly text: string) {}
}
/** Los números en coma flotante se escriben sin colas como 0.30000000000000004. */
const tidy = (n: number) => String(Math.round(n * 1e6) / 1e6);
export const byte = (n: number | boolean) => new Num(`${Number(n)}b`);
export const short = (n: number) => new Num(`${Math.round(n)}s`);
export const float = (n: number) => new Num(`${tidy(n)}f`);
export const double = (n: number) => new Num(`${tidy(n)}d`);
export const ints = (list: number[]) => new Num(`[I;${list.map(Math.round).join(",")}]`);

export type Nbt = string | number | boolean | Num | Nbt[] | { [key: string]: Nbt | undefined };

export const quoted = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n")}"`;

export function snbt(value: Nbt): string {
  if (value instanceof Num) return value.text;
  if (typeof value === "string") return quoted(value);
  if (typeof value === "number") return tidy(value);
  if (typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return `[${value.map(snbt).join(",")}]`;
  return `{${Object.entries(value)
    .filter((e): e is [string, Nbt] => e[1] !== undefined)
    .map(([k, v]) => `${/^[A-Za-z0-9_]+$/.test(k) ? k : quoted(k)}:${snbt(v)}`)
    .join(",")}}`;
}
