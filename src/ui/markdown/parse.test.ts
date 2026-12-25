import { describe, expect, it } from "vitest";
import { decodeEntities, parseInline, parseMarkdown, safeUrl, type Block, type Inline } from "./parse";

const flat = (nodes: Inline[]): string =>
  nodes.map((n) => ("v" in n ? n.v : "c" in n ? flat(n.c) : n.t === "image" ? n.alt : "\n")).join("");
const kinds = (b: Block[]) => b.map((x) => x.t);

describe("safeUrl", () => {
  it("solo admite enlaces web", () => {
    expect(safeUrl("https://a.com/x?y=1&amp;z=2")).toBe("https://a.com/x?y=1&z=2");
    for (const bad of ["javascript:alert(1)", "file:///etc/passwd", "data:text/html,x", "//a.com", "https://a b"]) {
      expect(safeUrl(bad)).toBeNull();
    }
  });
});

describe("en línea", () => {
  it("negrita, cursiva y tachado anidados", () => {
    const [strong] = parseInline("**hola _mundo_**");
    expect(strong).toEqual({ t: "strong", c: [{ t: "text", v: "hola " }, { t: "em", c: [{ t: "text", v: "mundo" }] }] });
    expect(parseInline("~~no~~")[0]!.t).toBe("del");
    expect(parseInline("***ya***")[0]).toMatchObject({ t: "strong", c: [{ t: "em" }] });
  });
  it("no confunde snake_case ni asteriscos sueltos", () => {
    expect(parseInline("mi_mod_id y 2 * 3 * 4")).toEqual([{ t: "text", v: "mi_mod_id y 2 * 3 * 4" }]);
    expect(flat(parseInline("**sin cerrar"))).toBe("**sin cerrar");
  });
  it("enlaces con paréntesis, título e imagen dentro", () => {
    expect(parseInline("[a](https://x.com/b_(c))")[0]).toMatchObject({ t: "link", href: "https://x.com/b_(c)" });
    expect(parseInline('[a](https://x.com "t")')[0]).toMatchObject({ href: "https://x.com" });
    expect(parseInline("[![i](https://x.com/i.png)](https://x.com)")[0]).toMatchObject({
      t: "link",
      c: [{ t: "image", src: "https://x.com/i.png", alt: "i" }],
    });
  });
  it("un enlace peligroso se queda en texto", () => {
    expect(parseInline("[pulsa](javascript:alert(1))")).toEqual([{ t: "text", v: "pulsa" }]);
  });
  it("URL suelta sin la puntuación final", () => {
    const [, link, end] = parseInline("mira https://x.com/a.");
    expect(link).toMatchObject({ t: "link", href: "https://x.com/a" });
    expect(end).toEqual({ t: "text", v: "." });
  });
  it("código literal", () => {
    expect(parseInline("usa `**esto**`")[1]).toEqual({ t: "code", v: "**esto**" });
  });
  it("entidades", () => {
    expect(decodeEntities("&lt;b&gt; &#241; &#xF1; &nada;")).toBe("<b> ñ ñ &nada;");
  });
});

describe("bloques", () => {
  it("títulos, párrafos y líneas", () => {
    expect(kinds(parseMarkdown("# A\ntexto\nseguido\n\nB\n===\n\n---\n"))).toEqual(["heading", "p", "heading", "hr"]);
  });
  it("listas anidadas y numeradas", () => {
    const [list] = parseMarkdown("- uno\n  - dentro\n- dos\n");
    expect(list).toMatchObject({ t: "list", ordered: false });
    if (list?.t !== "list") throw new Error();
    expect(list.items).toHaveLength(2);
    expect(kinds(list.items[0]!)).toEqual(["p", "list"]);
    expect(parseMarkdown("3. a\n4. b")[0]).toMatchObject({ t: "list", ordered: true, start: 3 });
  });
  it("tablas", () => {
    const [table] = parseMarkdown("| A | B |\n|---|:-:|\n| 1 | 2 \\| 3 |\nfin");
    expect(table).toMatchObject({ t: "table" });
    if (table?.t !== "table") throw new Error();
    expect(flat(table.rows[0]![1]!)).toBe("2 | 3");
  });
  it("el código conserva el HTML y las marcas", () => {
    expect(parseMarkdown("```html\n<b>**x**</b>\n\n<br>\n```")).toEqual([{ t: "code", v: "<b>**x**</b>\n\n<br>" }]);
  });
  it("una valla sin cerrar no pierde el texto", () => {
    expect(parseMarkdown("```\nabc")).toEqual([{ t: "code", v: "abc" }]);
  });
  it("HTML: convierte lo útil y tira los scripts", () => {
    const out = parseMarkdown('<center><h2>Hola</h2><img src="https://x.com/a.png" alt="f"></center><script>alert(1)</script>');
    expect(kinds(out)).toEqual(["heading", "p"]);
    expect(JSON.stringify(out)).not.toContain("alert");
  });
  it("citas", () => {
    expect(parseMarkdown("> a\n> - b\n\nc")).toMatchObject([{ t: "quote", c: [{ t: "p" }, { t: "list" }] }, { t: "p" }]);
  });
  it("termina con entradas raras", () => {
    const odd = ["", "\n\n", "*".repeat(400), "[".repeat(400), "> ".repeat(200) + "x", "- ".repeat(200), "|", "`", "_a*b_c*", "<", "![", "****", "** **"];
    for (const s of odd) expect(Array.isArray(parseMarkdown(s))).toBe(true);
  });
});
