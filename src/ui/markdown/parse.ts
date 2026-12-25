/**
 * Markdown reducido para las descripciones de Modrinth.
 *
 * Produce un árbol, nunca HTML: lo que escriba el autor de un mod no puede
 * inyectar etiquetas ni scripts en el launcher. Las etiquetas HTML sueltas se
 * convierten a su equivalente (`<img>`, `<a>`, `<br>`) o se descartan.
 */

export type Inline =
  | { t: "text"; v: string }
  | { t: "code"; v: string }
  | { t: "strong" | "em" | "del"; c: Inline[] }
  | { t: "link"; href: string; c: Inline[] }
  | { t: "image"; src: string; alt: string }
  | { t: "br" };

export type Block =
  | { t: "heading"; level: number; c: Inline[] }
  | { t: "p"; c: Inline[] }
  | { t: "code"; v: string }
  | { t: "quote"; c: Block[] }
  | { t: "list"; ordered: boolean; start: number; items: Block[][] }
  | { t: "table"; head: Inline[][]; rows: Inline[][][] }
  | { t: "hr" };

/** Solo enlaces web: nada de `javascript:` ni `file:`. */
export function safeUrl(raw: string): string | null {
  const url = raw.trim().replace(/&amp;/g, "&");
  return /^https?:\/\/[^\s<>"]+$/i.test(url) ? url : null;
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
  copy: "©",
  mdash: "—",
  ndash: "–",
  hellip: "…",
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[\da-f]{1,6}|#\d{1,7}|[a-z]+);/gi, (all, code: string) => {
    if (code[0] !== "#") return ENTITIES[code.toLowerCase()] ?? all;
    const n = code[1]?.toLowerCase() === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1));
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
  });
}

const attr = (tag: string, name: string) =>
  new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag)?.slice(1).find((x) => x !== undefined) ?? "";

/** HTML frecuente en las descripciones → Markdown. */
function normalizeHtml(src: string): string {
  return src
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|iframe)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<img\b[^>]*>/gi, (tag) => {
      const url = safeUrl(attr(tag, "src"));
      return url ? `![${attr(tag, "alt").replace(/[[\]]/g, "")}](${url})` : "";
    })
    .replace(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi, (_, attrs: string, body: string) => {
      const url = safeUrl(attr(" " + attrs, "href"));
      return url ? `[${body.trim()}](${url})` : body;
    })
    .replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi, (_, n: string, body: string) => `\n\n${"#".repeat(Number(n))} ${body.trim()}\n\n`)
    .replace(/<(?:b|strong)\b[^>]*>([\s\S]*?)<\/(?:b|strong)\s*>/gi, "**$1**")
    .replace(/<(?:i|em)\b[^>]*>([\s\S]*?)<\/(?:i|em)\s*>/gi, "*$1*")
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<br\s*\/?>/gi, "  \n")
    .replace(/<hr\s*\/?>/gi, "\n\n---\n\n")
    .replace(/<\/?(?:p|div|center|details|summary|ul|ol|table|tr)\b[^>]*>/gi, "\n\n");
}

// ─── En línea ────────────────────────────────────────────────────────────────

/** Posición del cierre que empareja con lo abierto en `at`; -1 si no hay. */
function closing(s: string, open: string, close: string, at: number): number {
  let depth = 0;
  for (let i = at; i < s.length; i++) {
    if (s[i] === "\\") i++;
    else if (s[i] === open) depth++;
    else if (s[i] === close && --depth === 0) return i;
  }
  return -1;
}

export function parseInline(src: string, depth = 0): Inline[] {
  const out: Inline[] = [];
  let text = "";
  const flush = () => {
    if (text) out.push({ t: "text", v: decodeEntities(text) });
    text = "";
  };
  const push = (node: Inline) => {
    flush();
    out.push(node);
  };
  let i = 0;
  while (i < src.length) {
    const rest = src.slice(i);
    const ch = src[i]!;
    if (ch === "\\" && /[\\`*_{}[\]()#+\-.!~|<>]/.test(src[i + 1] ?? "")) {
      text += src[i + 1];
      i += 2;
      continue;
    }
    if (ch === "`") {
      const ticks = /^`+/.exec(rest)![0];
      const end = src.indexOf(ticks, i + ticks.length);
      if (end > 0) {
        push({ t: "code", v: src.slice(i + ticks.length, end).trim() });
        i = end + ticks.length;
        continue;
      }
    }
    if (depth < 8 && (ch === "[" || (ch === "!" && src[i + 1] === "["))) {
      const image = ch === "!";
      const start = image ? i + 1 : i;
      const end = closing(src, "[", "]", start);
      if (end > 0 && src[end + 1] === "(") {
        const stop = closing(src, "(", ")", end + 1);
        if (stop > 0) {
          const target = src.slice(end + 2, stop).trim().replace(/\s+["'(].*$/, "").replace(/^<|>$/g, "");
          const label = src.slice(start + 1, end);
          const url = safeUrl(target);
          if (image) {
            if (url) push({ t: "image", src: url, alt: decodeEntities(label) });
          } else if (url) {
            push({ t: "link", href: url, c: parseInline(label, depth + 1) });
          } else {
            flush();
            out.push(...parseInline(label, depth + 1));
          }
          i = stop + 1;
          continue;
        }
      }
    }
    const mark = /^(\*\*\*|\*\*|__|~~|\*|_)(?=\S)/.exec(rest)?.[1];
    if (mark && depth < 8) {
      // `_` dentro de una palabra (snake_case) no es cursiva.
      const inWord = mark[0] === "_" && /\w/.test(src[i - 1] ?? "");
      let end = inWord ? -1 : src.indexOf(mark, i + mark.length);
      while (end > 0 && (/\s/.test(src[end - 1]!) || (mark === "*" && src[end + 1] === "*"))) {
        end = src.indexOf(mark, end + (src[end + 1] === "*" ? 2 : 1));
      }
      if (end > i + mark.length - 1 && end > 0) {
        const c = parseInline(src.slice(i + mark.length, end), depth + 1);
        if (mark === "***") push({ t: "strong", c: [{ t: "em", c }] });
        else push({ t: mark === "~~" ? "del" : mark.length === 2 ? "strong" : "em", c });
        i = end + mark.length;
        continue;
      }
    }
    if (ch === "<") {
      const auto = /^<(https?:\/\/[^\s>]+)>/i.exec(rest);
      if (auto) {
        push({ t: "link", href: auto[1]!, c: [{ t: "text", v: auto[1]! }] });
        i += auto[0].length;
        continue;
      }
      const tag = /^<\/?[a-z][^>]*>/i.exec(rest);
      if (tag) {
        i += tag[0].length;
        continue;
      }
    }
    const bare = /^https?:\/\/[^\s<>()[\]]+/i.exec(rest);
    if (bare && !/\w/.test(src[i - 1] ?? "")) {
      const url = bare[0].replace(/[.,;:!?'"*_]+$/, "");
      push({ t: "link", href: url, c: [{ t: "text", v: url }] });
      i += url.length;
      continue;
    }
    if (ch === "\n") {
      if (/ {2,}$/.test(text)) {
        text = text.trimEnd();
        push({ t: "br" });
      } else text += " ";
      i++;
      continue;
    }
    text += ch;
    i++;
  }
  flush();
  return out;
}

// ─── Bloques ─────────────────────────────────────────────────────────────────

const BULLET = /^( {0,6})([-*+]|\d{1,9}[.)])\s+(.*)$/;
/** Línea `|---|:-:|` bajo la cabecera: basta un guion por columna, pero hace falta una barra. */
const TABLE_RULE = /^(?=.*\|)\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const FENCE = /^\s{0,3}(`{3,}|~{3,})/;

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split(/(?<!\\)\|/)
    .map((c) => parseInline(c.trim().replace(/\\\|/g, "|")));

function parseLines(lines: string[], depth: number): Block[] {
  const out: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    const c = parseInline(para.join("\n").trim());
    if (c.length) out.push({ t: "p", c });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const fence = FENCE.exec(line)?.[1];
    if (fence) {
      flush();
      const body: string[] = [];
      while (++i < lines.length && !lines[i]!.trim().startsWith(fence)) body.push(lines[i]!);
      out.push({ t: "code", v: body.join("\n") });
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    const heading = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (heading) {
      flush();
      out.push({ t: "heading", level: heading[1]!.length, c: parseInline(heading[2]!) });
      continue;
    }
    if (para.length === 1 && /^\s{0,3}(=+|-{2,})\s*$/.test(line)) {
      const level = line.trim()[0] === "=" ? 1 : 2;
      out.push({ t: "heading", level, c: parseInline(para[0]!.trim()) });
      para = [];
      continue;
    }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) {
      flush();
      out.push({ t: "hr" });
      continue;
    }
    if (depth < 6 && /^\s{0,3}>/.test(line)) {
      flush();
      const body: string[] = [];
      for (; i < lines.length && /^\s{0,3}>/.test(lines[i]!); i++) body.push(lines[i]!.replace(/^\s{0,3}> ?/, ""));
      i--;
      out.push({ t: "quote", c: parseLines(body, depth + 1) });
      continue;
    }
    if (line.includes("|") && TABLE_RULE.test(lines[i + 1] ?? "")) {
      flush();
      const head = cells(line);
      const rows: Inline[][][] = [];
      for (i += 2; i < lines.length && lines[i]!.includes("|"); i++) rows.push(cells(lines[i]!));
      i--;
      out.push({ t: "table", head, rows });
      continue;
    }
    const bullet = BULLET.exec(line);
    if (bullet && depth < 6) {
      flush();
      const indent = bullet[1]!.length;
      const ordered = /\d/.test(bullet[2]!);
      const items: string[][] = [];
      for (; i < lines.length; i++) {
        const cur = lines[i]!;
        const b = BULLET.exec(cur);
        if (b && b[1]!.length <= indent + 1) {
          if (/\d/.test(b[2]!) !== ordered) break;
          items.push([b[3]!]);
        } else if (!cur.trim()) {
          // Una línea en blanco solo continúa la lista si después sigue algo suyo.
          const next = lines[i + 1] ?? "";
          if (!/^\s{2,}\S/.test(next) && !BULLET.test(next)) break;
          items[items.length - 1]!.push("");
        } else if (/^\s{2,}/.test(cur) || items[items.length - 1]!.at(-1) !== "") {
          items[items.length - 1]!.push(cur.replace(new RegExp(`^\\s{0,${indent + 4}}`), ""));
        } else break;
      }
      i--;
      out.push({
        t: "list",
        ordered,
        start: ordered ? parseInt(bullet[2]!, 10) : 1,
        items: items.map((l) => parseLines(l, depth + 1)),
      });
      continue;
    }
    para.push(line);
  }
  flush();
  return out;
}

export function parseMarkdown(src: string): Block[] {
  // Los bloques de código se apartan: ahí el HTML es texto y no se toca.
  const parts = src.replace(/\r\n?/g, "\n").split(/(^\s{0,3}```[\s\S]*?^\s{0,3}```[^\n]*$)/m);
  const clean = parts.map((p, i) => (i % 2 ? p : normalizeHtml(p))).join("");
  return parseLines(clean.split("\n"), 0);
}
