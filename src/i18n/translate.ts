/**
 * Los textos se escriben en español en todo el código y se traducen al pintarlos.
 * Cada idioma es un archivo `{ "texto en español": "traducción" }`. Los huecos
 * variables se numeran: `Borrar ${n} mods` se busca como «Borrar {0} mods».
 */
export type Dictionary = Record<string, string>;

interface Pattern {
  test: RegExp;
  /** Número de hueco que captura cada grupo. */
  holes: number[];
  /** Huecos entre comillas: son nombres propios y no se tocan. */
  quoted: Set<number>;
  out: string;
  /** Letras fijas: cuantas más, más fiable es la coincidencia. */
  letters: number;
}

const HOLE = /\{(\d+)\}/g;
const WORD = /[\p{L}\p{N}]+/gu;
const LETTERS = /\p{L}/gu;
/** Marca de un elemento de React dentro de una frase: \uE000, \uE001… */
export const MARK = 0xe000;
const MARKS = /[\uE000-\uEFFF]/;
const CACHE = 6000;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const upperFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function compile(key: string, out: string): { pattern: Pattern; word: string } | null {
  const holes: number[] = [];
  const quoted = new Set<number>();
  const literal = key.replace(HOLE, "\n");
  const words = literal.match(WORD);
  if (!words) return null;
  const source = key.split(HOLE).map((part, i, all) => {
    if (i % 2 === 0) return escape(part);
    const hole = Number(part);
    holes.push(hole);
    if (/[«“"]$/.test(all[i - 1]!) && /^[»”"]/.test(all[i + 1]!)) quoted.add(hole);
    return "(.+?)";
  });
  // Una palabra pegada a un hueco («v{0}») no sale suelta en el texto final.
  const whole = key.split(/\{\d+\}/).flatMap((part, i, all) => {
    const list = part.match(WORD) ?? [];
    if (i > 0 && /^[\p{L}\p{N}]/u.test(part)) list.shift();
    if (i < all.length - 1 && /[\p{L}\p{N}]$/u.test(part)) list.pop();
    return list;
  });
  const word = whole.sort((a, b) => b.length - a.length)[0] ?? "";
  return {
    pattern: { test: new RegExp(`^${source.join("")}$`, "s"), holes, quoted, out, letters: (literal.match(LETTERS) ?? []).length },
    word,
  };
}

export type Translate = (text: string) => string;

export function translator(dictionary: Dictionary): Translate {
  const exact = new Map<string, string>();
  const byWord = new Map<string, Pattern[]>();
  for (const [key, out] of Object.entries(dictionary)) {
    if (!/\{\d+\}/.test(key)) {
      exact.set(key, out);
      continue;
    }
    const made = compile(key, out);
    if (!made) continue;
    const list = byWord.get(made.word);
    if (list) list.push(made.pattern);
    else byWord.set(made.word, [made.pattern]);
  }

  const cache = new Map<string, string | null>();

  /** Frase completa: tal cual, o cambiando solo la mayúscula inicial. */
  const direct = (text: string): string | null => {
    const found = exact.get(text);
    if (found !== undefined) return found;
    const up = upperFirst(text);
    if (up !== text) {
      const other = exact.get(up);
      if (other !== undefined) return lowerFirst(other);
    }
    return null;
  };

  const fill = (text: string, depth: number): string | null => {
    const candidates = [...(byWord.get("") ?? [])];
    for (const word of new Set(text.match(WORD) ?? [])) candidates.push(...(byWord.get(word) ?? []));
    candidates.sort((a, b) => b.letters - a.letters || a.holes.length - b.holes.length);
    for (const p of candidates) {
      const found = p.test.exec(text);
      if (!found) continue;
      const values: string[] = [];
      const known = p.letters >= 5 || (p.holes.length === 1 && text.split(" ").length <= 3);
      let recognized = 0;
      p.holes.forEach((hole, i) => {
        const raw = found[i + 1]!;
        // Entre comillas va el nombre de algo; en minúscula suele ser un «este mundo» de relleno.
        const own = !p.quoted.has(hole) ? look(raw, depth + 1) : /^\p{Ll}/u.test(raw) ? (exact.get(raw) ?? null) : null;
        values[hole] = own ?? raw;
        if (own !== null || /\d/.test(raw) || !/\p{L}{2}/u.test(raw) || MARKS.test(raw)) recognized++;
      });
      // «{0} de {1}» encaja con casi todo: solo vale si se reconoce todo lo de dentro.
      if (known || recognized === p.holes.length) return p.out.replace(HOLE, (_, n: string) => values[Number(n)] ?? "");
    }
    return null;
  };

  const pieces = (text: string, depth: number): string | null => {
    for (const cut of [/(\n+)/, /( · )/, /((?<=[.!?…:»”)]) +(?=[\p{Lu}¿¡«“\d]))/u, /( — )/]) {
      const parts = text.split(cut);
      if (parts.length < 3) continue;
      let changed = false;
      const out = parts.map((part, i) => {
        if (i % 2) return part;
        const own = look(part, depth + 1);
        if (own !== null) changed = true;
        return own ?? part;
      });
      if (changed) return out.join("");
    }
    // «mundos 1,9 GB», «60 días».
    const count = /^(\D+) (\d.*)$/.exec(text) ?? /^(\d[\d.,\s]*) (\D+)$/.exec(text);
    if (count) {
      const [a, b] = [direct(count[1]!), direct(count[2]!)];
      if (a !== null || b !== null) return `${a ?? count[1]} ${b ?? count[2]}`;
    }
    for (const cut of [", ", " y ", ": "]) {
      const parts = text.split(cut);
      if (parts.length < 2) continue;
      const own = parts.map((part) => direct(part.trim()));
      if (own.every((x) => x !== null)) return own.join(cut === " y " ? ", " : cut);
    }
    return null;
  };

  /** `null` si no hay traducción. */
  const look = (text: string, depth = 0): string | null => {
    const key = text.replace(/\s+/g, " ").trim();
    if (key.length < 2 || !/\p{L}{2}/u.test(key)) return null;
    let found = cache.get(key);
    if (found === undefined) {
      found = direct(key) ?? (depth < 4 ? fill(key, depth) ?? pieces(/\n/.test(text) ? text.trim() : key, depth) : null);
      if (cache.size >= CACHE) cache.clear();
      cache.set(key, found);
    }
    if (found === null) return null;
    return /^\s*/.exec(text)![0] + found + /\s*$/.exec(text)![0];
  };

  return (text) => look(text) ?? text;
}
