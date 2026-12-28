/**
 * Saca de la interfaz y del backend todos los textos en español que puede ver
 * el usuario. Son las claves de src/i18n/locales/*.json.
 *
 * Uso: node scripts/extract-texts.cjs            lista lo que falta por traducir
 *      node scripts/extract-texts.cjs --json     escribe todas las claves en la salida
 *
 * Los huecos variables se numeran: `Borrar ${n} mods` → "Borrar {0} mods".
 */
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

const ROOT = path.resolve(__dirname, "..");
const HOLE = "\u0000"; // valor variable
const NODE = "\u0001"; // elemento de React
const MAX = 32;

const walk = (dir, ok) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p, ok) : ok(p) ? [p] : [];
  });

/** Clases de CSS, listas de identificadores del juego y nombres de archivo. */
const NOISE = /(^|\s)(btn|pill|font-mono|rounded|border|inline-flex|text|bg|h|mt|skin-stage|skin)-[a-z0-9[]\S*(\s|$)|^(pill|time set|weather) |(^|\s)[a-z]+_[a-z_]+(\s|$)|"Geist|^xMid|^[a-z-]*\{0\}[\w.{}-]*$|^(fabric-profile|amazon-corretto|metta)-/;
/** Avisos para quien programa y textos de prueba. */
const IGNORE = new Set([
  "zombie skeleton spider", "carrot potato beetroot wheat", "cow sheep pig chicken", "piston repeater comparator observer hopper",
  "/attribute @s minecraft:scale base set 100", "useUpdater requiere UpdateProvider", "useToast debe usarse dentro de ToastProvider", "[InheritanceResolver] Cycle detected in inheritance chain: {0}",
  "ñandú €", "«clave oculta»", "Mi Casita Ñoña", "siempre hay un número libre",
]);

const found = new Map();
const add = (text, file) => {
  let i = 0;
  let key = text.replace(/\s+/g, " ").trim();
  // Los elementos de los extremos (iconos, etiquetas) no forman parte de la frase.
  key = key.replace(/^[\u0001\s]+|[\u0001\s]+$/g, "");
  key = key.replace(/[\u0000\u0001]+/g, () => `{${i++}}`);
  if (!/\p{L}{2}/u.test(key.replace(/\{\d+\}/g, ""))) return;
  if (NOISE.test(key) || IGNORE.has(key)) return;
  if (!found.has(key)) found.set(key, path.relative(ROOT, file).replace(/\\/g, "/"));
};

const cross = (parts) => {
  let out = [""];
  for (const options of parts) {
    out = out.flatMap((a) => options.map((b) => a + b));
    if (out.length > MAX) return null;
  }
  return out;
};

const isJsx = (n) => ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isJsxFragment(n);
const isPlural = (n) => ts.isCallExpression(n) && n.arguments.length === 3 && n.arguments.slice(1).every((a) => ts.isStringLiteralLike(a)) && !/^(replace|invoke|setAttribute|join)/.test(n.expression.getText().split(".").pop());

/** Todas las formas que puede tomar una expresión de texto. */
function forms(n) {
  if (ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isNonNullExpression(n)) return forms(n.expression);
  if (ts.isStringLiteralLike(n)) return [n.text];
  if (isJsx(n)) return [NODE];
  if (ts.isTemplateExpression(n)) {
    const spans = [[n.head.text], ...n.templateSpans.flatMap((s) => [forms(s.expression), [s.literal.text]])];
    return cross(spans) ?? cross([[n.head.text], ...n.templateSpans.flatMap((s) => [[HOLE], [s.literal.text]])]);
  }
  if (ts.isConditionalExpression(n)) return [...new Set([...forms(n.whenTrue), ...forms(n.whenFalse)])];
  if (ts.isBinaryExpression(n)) {
    const op = n.operatorToken.kind;
    if (op === ts.SyntaxKind.PlusToken) return cross([forms(n.left), forms(n.right)]) ?? [HOLE];
    if (op === ts.SyntaxKind.QuestionQuestionToken || op === ts.SyntaxKind.BarBarToken) return [...new Set([...forms(n.left), ...forms(n.right)])];
    if (op === ts.SyntaxKind.AmpersandAmpersandToken) return ["", ...forms(n.right)];
  }
  if (isPlural(n)) return n.arguments.slice(1).map((a) => `${HOLE} ${a.text}`);
  if (n.kind === ts.SyntaxKind.NullKeyword) return [""];
  return [HOLE];
}

/** Texto de JSX tal como lo deja el compilador: sin los saltos de línea del código. */
const cooked = (text) =>
  text
    .split("\n")
    .map((l, i, all) => (all.length === 1 ? l : i === 0 ? l.trimEnd() : i === all.length - 1 ? l.trimStart() : l.trim()))
    .filter(Boolean)
    .join(" ")
    .replace(/&nbsp;/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");

const SPANISH = /[áéíóúñü¿¡«»…]/i;
const SKIP_ATTR = new Set(["className", "to", "key", "type", "role", "href", "rel", "target", "viewBox", "d", "id", "name", "htmlFor", "fill", "stroke", "layoutId", "autoComplete", "src", "style"]);
const TEXT_ATTR = new Set(["title", "placeholder", "alt", "label", "aria-label", "help", "hint", "description", "subtitle"]);
const SKIP_CALL = /^(invoke|listen|emit|console\.\w+|settingGet|settingSet|document\.\w+|localStorage\.\w+|classList\.\w+|querySelector(All)?|addEventListener|removeEventListener|startsWith|endsWith|includes|split|cx|require|closest|useLiveSetting|useSetting|dispatchEvent|CustomEvent|has|get)$/;

/** ¿Es un texto para leer o un identificador? */
function reads(text) {
  const t = text.replace(/[\u0000\u0001]/g, " ").trim();
  if (!/\p{L}{2}/u.test(t)) return false;
  if (SPANISH.test(t)) return true;
  if (/^(https?:|\/|\.|#|@|--?|minecraft:|[MmLlHhVvCcZz][\d. -]+$|M\d|rgb|var\(|url\(|calc)/.test(t)) return false;
  if (/^[\w.:/#-]+$/.test(t)) return /^\p{Lu}\p{Ll}+$/u.test(t);
  if (/[{}<>=;]|\w\(|::|\\/.test(t)) return false;
  return /^\p{Lu}/u.test(t) || /\p{L}{3,} \p{L}{2,}/u.test(t) || /[\u0000\u0001]/.test(text);
}

function visit(n, file) {
  if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n) || ts.isTypeNode(n) || ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n)) return;
  if (ts.isJsxElement(n) || ts.isJsxFragment(n)) {
    const parts = [];
    let text = false;
    for (const c of n.children) {
      if (ts.isJsxText(c)) {
        const t = c.containsOnlyTriviaWhiteSpaces ? (c.text.includes("\n") ? "" : " ") : cooked(c.text);
        if (/\p{L}/u.test(t)) text = true;
        parts.push([t]);
      } else if (ts.isJsxExpression(c)) {
        if (!c.expression) continue;
        const f = forms(c.expression);
        if (f.some((x) => reads(x))) text = true;
        parts.push(f);
      } else parts.push([NODE]);
    }
    if (text) {
      const all = cross(parts) ?? cross(parts.map((p) => (p.length > 1 ? [p.some((x) => x.includes(NODE)) ? NODE : HOLE] : p)));
      for (const t of all ?? []) {
        add(t, file);
        // {children} o {icono} en un extremo puede ser un elemento: entonces no cuenta.
        if (/^\u0000 /.test(t) === false && /^\u0000/.test(t)) add(t.slice(1), file);
        if (/[^ ]\u0000$/.test(t)) add(t.slice(0, -1), file);
      }
    }
  } else if (ts.isStringLiteralLike(n) || ts.isTemplateExpression(n) || isPlural(n) || (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.PlusToken)) {
    const p = n.parent;
    const attr = ts.isJsxAttribute(p) ? p.name.getText() : ts.isJsxExpression(p) && ts.isJsxAttribute(p.parent) ? p.parent.name.getText() : "";
    const call = ts.isCallExpression(p) || ts.isNewExpression(p) ? p.expression.getText().replace(/^.*\.(?=\w+$)/, (m) => (/^(console|document|localStorage|classList)\.$/.test(m) ? m : "")) : "";
    const isKey = (ts.isPropertyAssignment(p) && p.name === n) || ts.isElementAccessExpression(p) || ts.isCaseClause(p) || ts.isLiteralTypeNode(p) || (ts.isBinaryExpression(p) && /^[!=]==?$/.test(p.operatorToken.getText()));
    const inside = ts.isTemplateSpan(p) || (ts.isBinaryExpression(p) && p.operatorToken.kind === ts.SyntaxKind.PlusToken);
    if (!SKIP_ATTR.has(attr) && !SKIP_CALL.test(call) && !isKey && !inside)
      for (const t of forms(n)) if (reads(t) || (TEXT_ATTR.has(attr) && /\p{L}{2}/u.test(t))) add(t, file);
    if (isPlural(n)) return;
  }
  ts.forEachChild(n, (c) => visit(c, file));
}

for (const file of walk(path.join(ROOT, "src"), (p) => /\.tsx?$/.test(p) && !/\.test\.|[\\/]i18n[\\/]|\.d\.ts$/.test(p)))
  visit(ts.createSourceFile(file, fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n"), ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS), file);

// Backend: los mensajes llevan casi siempre una mayúscula y un espacio, o acentos.
for (const file of walk(path.join(ROOT, "src-tauri/src"), (p) => p.endsWith(".rs"))) {
  const code = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n").split(/#\[cfg\(test\)\]\s*\n\s*mod /)[0];
  const clean = code.replace(/^\s*\/\/.*$/gm, "");
  for (const [, raw] of clean.matchAll(/(?<![\w'\\])"((?:[^"\\]|\\[\s\S])*)"/g)) {
    const text = raw.replace(/\\\n\s*/g, "").replace(/\\n/g, "\n").replace(/\\"/g, '"').replace(/\{\{|\}\}/g, "").replace(/\{[^{}]*\}/g, HOLE);
    if (/SELECT |INSERT |UPDATE |DELETE |CREATE |PRAGMA /.test(text)) continue;
    const words = text.replace(HOLE, " ");
    if (SPANISH.test(words) ? /\p{L}{3}/u.test(words) && !/^[\w.:/#-]+$/.test(words) : /^\p{Lu}\p{Ll}+ \p{Ll}+/u.test(words) && /\b(de|la|el|en|no|se|que|con|los|las|un|una|al|del|para|por)\b/.test(words)) add(text, file);
  }
}

const locales = path.join(ROOT, "src/i18n/locales");
if (process.argv.includes("--json")) process.stdout.write(JSON.stringify([...found], null, 0));
else if (require.main === module) {
  let bad = 0;
  for (const f of fs.readdirSync(locales)) {
    const have = JSON.parse(fs.readFileSync(path.join(locales, f), "utf8"));
    const missing = [...found.keys()].filter((k) => !(k in have));
    const extra = Object.keys(have).filter((k) => !found.has(k));
    bad += missing.length;
    console.log(`${f}: faltan ${missing.length}, sobran ${extra.length}`);
    for (const k of missing.slice(0, 10)) console.log(`  ${k}  (${found.get(k)})`);
  }
  process.exitCode = bad ? 1 : 0;
}
