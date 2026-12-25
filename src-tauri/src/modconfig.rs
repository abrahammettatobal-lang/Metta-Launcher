//! Ajustes de los mods: entiende sus archivos y cambia solo el valor tocado.
//!
//! El resto del archivo, comentarios incluidos, se queda como estaba.

use crate::{db, resolve_under_launcher_root, AppState};
use serde::{Deserialize, Serialize};
use std::hash::{Hash, Hasher};
use std::path::{Component, Path, PathBuf};
use tauri::State;

type Result<T> = std::result::Result<T, String>;
type App<'a> = State<'a, AppState>;

/// Los archivos mayores son datos del mod, no ajustes.
const MAX_FILE: u64 = 512 * 1024;
const FORMATS: [&str; 6] = ["toml", "json", "json5", "properties", "ini", "cfg"];
/// Aquí se guarda el archivo tal como estaba antes del primer cambio.
const ORIGINALS: &str = ".metta/config-original";

#[derive(Debug, Clone, Copy, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
  Bool,
  Int,
  Float,
  Text,
  List,
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum Style {
  /// Textos entre comillas.
  Quoted,
  /// Tal cual hasta el final de la línea.
  Raw,
  /// Un valor por línea entre `<` y `>`.
  Lines,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Setting {
  pub section: Vec<String>,
  pub key: String,
  pub kind: Kind,
  pub value: String,
  pub list: Vec<String>,
  pub comment: String,
  pub default: Option<String>,
  pub min: Option<f64>,
  pub max: Option<f64>,
  pub options: Vec<String>,
  /// Parece una contraseña o una clave.
  pub secret: bool,
  #[serde(skip)]
  span: (usize, usize),
  #[serde(skip)]
  style: Style,
  /// Lista de números o de sí/no, que no llevan comillas.
  #[serde(skip)]
  bare: bool,
}

// ─── Lectura ─────────────────────────────────────────────────────────────────

fn number(text: &str) -> Option<Kind> {
  let clean = text.replace('_', "");
  let digits = clean.trim_start_matches(['+', '-']);
  if !digits.starts_with(|c: char| c.is_ascii_digit() || c == '.') {
    return None;
  }
  if clean.parse::<i128>().is_ok() {
    return Some(Kind::Int);
  }
  clean.parse::<f64>().ok().map(|_| Kind::Float)
}

/// Lee los formatos con estructura: JSON, JSON5 y TOML.
struct Scan<'a> {
  text: &'a str,
  at: usize,
  toml: bool,
  notes: Vec<String>,
  out: Vec<Setting>,
}

impl<'a> Scan<'a> {
  fn rest(&self) -> &'a str {
    &self.text[self.at..]
  }
  fn peek(&self) -> Option<char> {
    self.rest().chars().next()
  }
  fn fail<T>(&self, what: &str) -> Result<T> {
    let line = self.text[..self.at].matches('\n').count() + 1;
    Err(format!("No se entiende la línea {line}: {what}."))
  }
  fn line(&mut self) -> &'a str {
    let rest = self.rest();
    let end = rest.find('\n').unwrap_or(rest.len());
    self.at += end;
    rest[..end].trim_end_matches('\r')
  }

  /// Salta un comentario, si lo hay, y lo apunta.
  fn comment(&mut self) -> bool {
    let rest = self.rest();
    if self.toml && rest.starts_with('#') || !self.toml && rest.starts_with("//") {
      let line = self.line();
      self.notes.push(line.trim_start_matches(['#', '/']).trim().to_string());
      return true;
    }
    if !self.toml && rest.starts_with("/*") {
      let end = rest.find("*/").map_or(rest.len(), |e| e + 2);
      self.at += end;
      let body = rest[..end].trim_start_matches("/*").trim_end_matches("*/");
      self.notes.extend(body.lines().map(|l| l.trim().trim_start_matches('*').trim().to_string()));
      return true;
    }
    false
  }

  fn space(&mut self) {
    loop {
      let rest = self.rest();
      self.at += rest.len() - rest.trim_start_matches(|c: char| c.is_whitespace() || c == '\u{feff}').len();
      if !self.comment() {
        return;
      }
    }
  }

  /// Un comentario en la misma línea, detrás del valor, también es suyo.
  fn trailing(&mut self, first: usize) {
    let rest = self.rest();
    let skip = rest.len() - rest.trim_start_matches([' ', '\t', ',']).len();
    let after = &rest[skip..];
    if self.out.len() != first + 1 || !(self.toml && after.starts_with('#') || !self.toml && after.starts_with("//")) {
      return;
    }
    self.at += skip;
    self.comment();
    let extra = std::mem::take(&mut self.notes);
    explain(&mut self.out[first], &extra);
  }

  fn string(&mut self) -> Result<String> {
    let rest = self.rest();
    let quote = &rest[..1];
    let triple = quote.repeat(3);
    let (open, literal) = if self.toml && rest.starts_with(&triple) { (triple.as_str(), quote == "'") } else { (quote, self.toml && quote == "'") };
    let mut out = String::new();
    let mut chars = rest[open.len()..].char_indices();
    while let Some((i, c)) = chars.next() {
      if rest[open.len() + i..].starts_with(open) {
        self.at += open.len() * 2 + i;
        return Ok(if open.len() == 3 { out.trim_start_matches(['\r', '\n']).to_string() } else { out });
      }
      if c == '\n' && open.len() == 1 {
        break;
      }
      if c != '\\' || literal {
        out.push(c);
        continue;
      }
      match chars.next().map(|(_, c)| c) {
        Some('n') => out.push('\n'),
        Some('t') => out.push('\t'),
        Some('r') => out.push('\r'),
        Some('b') => out.push('\u{8}'),
        Some('f') => out.push('\u{c}'),
        Some(e @ ('u' | 'U' | 'x')) => {
          let len = match e {
            'u' => 4,
            'U' => 8,
            _ => 2,
          };
          let mut read = || (0..len).try_fold(0u32, |n, _| Some(n << 4 | chars.next()?.1.to_digit(16)?));
          let mut code = read();
          // Los emojis van en JSON como dos mitades.
          if let Some(high @ 0xd800..=0xdbff) = code {
            if chars.next().map(|c| c.1) != Some('\\') || chars.next().map(|c| c.1) != Some('u') {
              return self.fail("un carácter está a medias");
            }
            let mut low = || (0..4).try_fold(0u32, |n, _| Some(n << 4 | chars.next()?.1.to_digit(16)?));
            code = low().filter(|l| (0xdc00..0xe000).contains(l)).map(|l| 0x10000 + ((high - 0xd800) << 10) + (l - 0xdc00));
          }
          match code.and_then(char::from_u32) {
            Some(c) => out.push(c),
            None => return self.fail("un carácter no es válido"),
          }
        }
        // Barra al final de la línea: el texto sigue en la siguiente.
        Some('\n') => {}
        Some(c) => out.push(c),
        None => break,
      }
    }
    self.fail("falta cerrar unas comillas")
  }

  fn key(&mut self) -> Result<String> {
    if self.rest().starts_with(['"', '\'']) {
      return self.string();
    }
    let rest = self.rest();
    let ok = |c: char| c.is_alphanumeric() || "_-$".contains(c) || (!self.toml && c == '.');
    let len = rest.len() - rest.trim_start_matches(ok).len();
    if len == 0 {
      return self.fail("falta el nombre de un ajuste");
    }
    self.at += len;
    Ok(rest[..len].to_string())
  }

  /// `a."b c".d`
  fn dotted(&mut self) -> Result<Vec<String>> {
    let mut out = Vec::new();
    loop {
      self.blanks();
      out.push(self.key()?);
      self.blanks();
      if self.peek() != Some('.') {
        return Ok(out);
      }
      self.at += 1;
    }
  }

  fn blanks(&mut self) {
    let rest = self.rest();
    self.at += rest.len() - rest.trim_start_matches([' ', '\t']).len();
  }

  fn push(&mut self, section: &[String], key: &str, kind: Kind, value: String, start: usize, quoted: bool) {
    self.out.push(setting(section, key, kind, value, (start, self.at), if quoted { Style::Quoted } else { Style::Raw }));
  }

  /// Lee un valor. Devuelve `false` si no es algo que se pueda editar.
  fn value(&mut self, section: &[String], key: &str, depth: u8) -> Result<bool> {
    if depth > 40 {
      return self.fail("hay demasiados niveles");
    }
    let start = self.at;
    let inner = || [section, &[key.to_string()]].concat();
    match self.peek() {
      Some('"' | '\'') => {
        let v = self.string()?;
        self.push(section, key, Kind::Text, v, start, true);
        Ok(true)
      }
      Some('{') => {
        self.at += 1;
        let section = if key.is_empty() { section.to_vec() } else { inner() };
        self.members(&section, depth)?;
        Ok(false)
      }
      Some('[') => {
        self.at += 1;
        let (first, inner) = (self.out.len(), inner());
        let (mut count, mut simple) = (0, true);
        loop {
          self.space();
          self.notes.clear();
          match self.peek() {
            Some(']') => break,
            Some(',') if count > 0 => {
              self.at += 1;
              continue;
            }
            None => return self.fail("falta un «]»"),
            _ => {}
          }
          count += 1;
          simple &= self.value(&inner, &count.to_string(), depth + 1)?;
        }
        self.at += 1;
        let quoted = |s: &Setting| s.style == Style::Quoted;
        if !simple {
          return Ok(false);
        }
        let items = self.out.split_off(first);
        // Mezclas de textos y números: mejor no tocarlas.
        if !(items.iter().all(quoted) || !items.iter().any(quoted)) {
          return Ok(false);
        }
        let bare = items.first().is_some_and(|i| !quoted(i));
        self.push(section, key, Kind::List, String::new(), start, true);
        let last = self.out.last_mut().unwrap();
        last.bare = bare;
        last.list = items.into_iter().map(|i| i.value).collect();
        // Dentro de otra lista no es un valor suelto, pero se puede editar por su cuenta.
        Ok(false)
      }
      Some(_) => {
        let rest = self.rest();
        let end = rest.find([',', ']', '}', '\n', '\r', '#']).unwrap_or(rest.len());
        let word = rest[..rest[..end].find("//").filter(|_| !self.toml).unwrap_or(end)].trim_end();
        let kind = if matches!(word, "true" | "false") { Some(Kind::Bool) } else { number(word) };
        if kind.is_none() && !self.toml && !matches!(word, "null" | "NaN" | "Infinity" | "-Infinity") && !word.starts_with("0x") {
          return self.fail("el valor no es válido");
        }
        if word.is_empty() {
          return self.fail("falta el valor");
        }
        self.at += word.len();
        if let Some(kind) = kind {
          self.push(section, key, kind, word.to_string(), start, false);
        }
        Ok(kind.is_some())
      }
      None => self.fail("falta el valor"),
    }
  }

  /// Los ajustes entre llaves.
  fn members(&mut self, section: &[String], depth: u8) -> Result<()> {
    loop {
      self.space();
      match self.peek() {
        Some('}') => {
          self.at += 1;
          self.notes.clear();
          return Ok(());
        }
        Some(',') => {
          self.at += 1;
          continue;
        }
        None => return self.fail("falta un «}»"),
        _ => {}
      }
      let path = if self.toml { self.dotted()? } else { vec![self.key()?] };
      self.space();
      if self.peek() != Some(if self.toml { '=' } else { ':' }) {
        return self.fail("falta el valor de un ajuste");
      }
      self.at += 1;
      self.space();
      self.assign(section, &path, depth)?;
    }
  }

  fn assign(&mut self, section: &[String], path: &[String], depth: u8) -> Result<()> {
    let notes = std::mem::take(&mut self.notes);
    let first = self.out.len();
    let (key, more) = path.split_last().unwrap();
    self.value(&[section, more].concat(), key, depth + 1)?;
    if let (true, Some(s)) = (self.out.len() == first + 1, self.out.get_mut(first)) {
      if s.key == *key {
        explain(s, &notes);
      }
    }
    self.notes.clear();
    self.trailing(first);
    Ok(())
  }

  fn json(mut self) -> Result<Vec<Setting>> {
    self.space();
    if self.peek().is_none() {
      return Ok(Vec::new());
    }
    self.notes.clear();
    if !self.rest().starts_with(['{', '[']) {
      return self.fail("no es un archivo de ajustes");
    }
    let whole = self.rest().starts_with('[');
    self.value(&[], if whole { "Lista" } else { "" }, 0)?;
    self.space();
    if self.peek().is_some() {
      return self.fail("sobra texto al final");
    }
    Ok(self.out)
  }

  fn toml(mut self) -> Result<Vec<Setting>> {
    let mut section: Vec<String> = Vec::new();
    let mut repeated: Vec<(Vec<String>, usize)> = Vec::new();
    loop {
      self.space();
      match self.peek() {
        None => return Ok(self.out),
        Some('[') => {
          let many = self.rest().starts_with("[[");
          self.at += 1 + usize::from(many);
          section = self.dotted()?;
          if !self.rest().starts_with(if many { "]]" } else { "]" }) {
            return self.fail("falta un «]»");
          }
          self.at += 1 + usize::from(many);
          if many {
            let i = repeated.iter().position(|(s, _)| *s == section).unwrap_or_else(|| {
              repeated.push((section.clone(), 0));
              repeated.len() - 1
            });
            repeated[i].1 += 1;
            section.push(repeated[i].1.to_string());
          }
          self.notes.clear();
        }
        Some(_) => {
          let path = self.dotted()?;
          if self.peek() != Some('=') {
            return self.fail("falta un «=»");
          }
          self.at += 1;
          self.blanks();
          self.assign(&section, &path, 0)?;
        }
      }
    }
  }
}

fn setting(section: &[String], key: &str, kind: Kind, value: String, span: (usize, usize), style: Style) -> Setting {
  let low = key.to_lowercase();
  let secret = kind == Kind::Text && ["password", "passwd", "secret", "token", "apikey", "api_key", "api-key"].iter().any(|w| low.contains(w));
  Setting {
    section: section.to_vec(),
    key: key.into(),
    kind,
    value,
    list: Vec::new(),
    comment: String::new(),
    default: None,
    min: None,
    max: None,
    options: Vec::new(),
    secret,
    span,
    style,
    bare: false,
  }
}

/// Saca de los comentarios el valor de fábrica, los límites y las opciones.
fn explain(s: &mut Setting, notes: &[String]) {
  let mut text: Vec<String> = Vec::new();
  for note in notes {
    let low = note.to_ascii_lowercase();
    let after = |words: &[&str]| words.iter().find_map(|w| low.find(w).map(|i| (i, note[i + w.len()..].trim())));
    let mut cut = note.len();
    if let Some((i, v)) = after(&["range:"]) {
      let v = v.trim_start_matches('[');
      let v = v.split([',', ';', ']']).next().unwrap_or("").trim();
      // Los topes de los decimales de Java equivalen a no tener límite.
      let n = |t: &str| t.trim().parse::<f64>().ok().filter(|v| v.abs() < 1e30).map(|v| if v.abs() < 1e-30 { 0.0 } else { v });
      let limits = if let Some((a, b)) = v.split_once('~') {
        (n(a), n(b))
      } else if let Some(a) = v.strip_prefix('>') {
        (n(a.trim_start_matches('=')), None)
      } else if let Some(b) = v.strip_prefix('<') {
        (None, n(b.trim_start_matches('=')))
      } else {
        (None, None)
      };
      if limits != (None, None) {
        (s.min, s.max) = limits;
        cut = cut.min(i);
      }
    }
    if let Some((i, v)) = after(&["default value:", "default:"]) {
      // «[range: 1 ~ 9, default: 5]» o la línea entera.
      let v = if i > 0 && note[..i].contains('[') || low[i..].contains("; range") { v.split([';', ']']).next().unwrap_or("") } else { v };
      let v = v.trim().trim_matches('"');
      if s.kind != Kind::List && v.len() <= 200 {
        s.default = Some(v.to_string());
      }
      cut = cut.min(i);
    }
    if let Some((i, v)) = after(&["allowed values:", "valid values:", "possible values:", "available values:", "options:"]) {
      let all: Vec<String> = v.trim_matches(['[', ']', ' ', '.']).split([',', '|']).map(|o| o.trim().trim_matches(['"', '\'', '`']).to_string()).collect();
      if all.len() > 1 && all.iter().all(|o| !o.is_empty() && o.len() <= 40) && all.iter().any(|o| o.eq_ignore_ascii_case(&s.value)) {
        // Para un sí/no ya hay un interruptor.
        if s.kind == Kind::Text {
          s.options = all;
        }
        cut = cut.min(i);
      }
    }
    let shown = note[..cut].trim().trim_end_matches(['[', '(', ';', ',']).trim();
    if shown.chars().any(char::is_alphanumeric) {
      text.push(shown.to_string());
    }
  }
  if !text.is_empty() {
    let more = text.join("\n");
    s.comment = if s.comment.is_empty() { more } else { format!("{}\n{more}", s.comment) };
  }
}

fn guess(value: &str) -> Kind {
  if matches!(value, "true" | "false") { Kind::Bool } else { number(value).unwrap_or(Kind::Text) }
}

/// Un ajuste por línea: `.properties`, `.ini` y el `.cfg` antiguo de Forge.
fn read_lines(text: &str, format: &str) -> Result<Vec<Setting>> {
  let cfg = format == "cfg";
  let mut out: Vec<Setting> = Vec::new();
  let (mut section, mut notes): (Vec<String>, Vec<String>) = (Vec::new(), Vec::new());
  // Lista abierta: su sitio en `out`.
  let mut open = false;
  let mut at = 0;
  for (n, full) in text.split_inclusive('\n').enumerate() {
    let start = at;
    at += full.len();
    let line = full.trim_matches(|c: char| c.is_whitespace() || c == '\u{feff}');
    if open {
      let last = out.last_mut().unwrap();
      if line == ">" {
        // Hasta el principio de la línea que cierra.
        last.span.1 = start;
        open = false;
      } else if !line.is_empty() {
        last.list.push(line.into());
      }
      continue;
    }
    if line.is_empty() {
      // Un comentario suelto no es del ajuste siguiente.
      notes.clear();
    } else if line.starts_with(['#', ';']) || (format == "properties" && line.starts_with('!')) {
      notes.push(line.trim_start_matches(['#', ';', '!']).trim().to_string());
    } else if !cfg && line.starts_with('[') && line.ends_with(']') {
      section = vec![line[1..line.len() - 1].to_string()];
      notes.clear();
    } else if cfg && line.ends_with('{') {
      section.push(line[..line.len() - 1].trim().trim_matches('"').to_string());
      notes.clear();
    } else if cfg && line == "}" {
      section.pop();
      notes.clear();
    } else {
      let (typed, body) = match line.split_once(':') {
        Some((t, rest)) if cfg && t.len() == 1 => (t, rest),
        _ => ("", line),
      };
      if cfg && body.ends_with('<') {
        let key = body[..body.len() - 1].trim().trim_matches('"');
        let mut s = setting(&section, key, Kind::List, String::new(), (at, at), Style::Lines);
        s.bare = matches!(typed, "I" | "D" | "B");
        explain(&mut s, &std::mem::take(&mut notes));
        out.push(s);
        open = true;
        continue;
      }
      // En los cfg el nombre puede llevar un «=» dentro de las comillas.
      let quoted = if cfg && body.starts_with('"') { body[1..].find('"').map_or(0, |e| e + 2) } else { 0 };
      let sep = body[quoted..].find(if format == "properties" { &['=', ':'][..] } else { &['='][..] });
      let Some(sep) = sep.map(|i| i + quoted) else {
        if format == "properties" {
          continue;
        }
        return Err(format!("No se entiende la línea {}.", n + 1));
      };
      let value = body[sep + 1..].trim();
      let end = start + full.trim_end().len();
      let kind = if typed == "S" { Kind::Text } else { guess(value) };
      let mut s = setting(&section, body[..sep].trim().trim_matches('"'), kind, value.into(), (end - value.len(), end), Style::Raw);
      explain(&mut s, &std::mem::take(&mut notes));
      out.push(s);
    }
  }
  if open {
    return Err("Hay una lista sin cerrar.".into());
  }
  Ok(out)
}

fn read(text: &str, format: &str) -> Result<Vec<Setting>> {
  let scan = |toml| Scan { text, at: 0, toml, notes: Vec::new(), out: Vec::new() };
  match format {
    "toml" => scan(true).toml(),
    "json" | "json5" => scan(false).json(),
    // Algunos mods usan «.cfg» para un JSON o un TOML.
    "cfg" if text.trim_start().starts_with('{') => scan(false).json(),
    "cfg" => read_lines(text, format).or_else(|e| scan(true).toml().map_err(|_| e)),
    _ => read_lines(text, format),
  }
}

// ─── Escritura ───────────────────────────────────────────────────────────────

#[derive(Debug, Deserialize)]
#[serde(untagged)]
pub enum NewValue {
  One(String),
  Many(Vec<String>),
}

fn quoted(text: &str) -> String {
  serde_json::to_string(text).unwrap_or_default()
}

/// Cómo se escribe el valor nuevo, después de comprobar que tiene sentido.
fn write_value(s: &Setting, new: &NewValue, text: &str) -> Result<String> {
  let name = &s.key;
  match new {
    NewValue::Many(items) => {
      if s.kind != Kind::List {
        return Err(format!("«{name}» no es una lista."));
      }
      if items.iter().any(|i| i.contains('\n')) || (s.bare && items.iter().any(|i| guess(i) == Kind::Text)) {
        return Err(format!("Hay algo en la lista «{name}» que no vale."));
      }
      let items: Vec<String> = if s.style == Style::Quoted && !s.bare { items.iter().map(|i| quoted(i)).collect() } else { items.clone() };
      let old = &text[s.span.0..s.span.1];
      // La sangría de la línea donde empieza.
      let line = text[..s.span.0].rfind('\n').map_or(0, |i| i + 1);
      if s.style == Style::Lines {
        let around = text[..s.span.0].trim_end().rfind('\n').map_or(0, |i| i + 1);
        let indent: String = text[around..].chars().take_while(|c| matches!(c, ' ' | '\t')).collect();
        let end = if text.contains("\r\n") { "\r\n" } else { "\n" };
        return Ok(items.iter().map(|i| format!("{indent}    {i}{end}")).collect());
      }
      if old.contains('\n') && !items.is_empty() {
        let indent: String = text[line..].chars().take_while(|c| matches!(c, ' ' | '\t')).collect();
        let step = if indent.contains('\t') { "\t" } else { "  " };
        return Ok(format!("[\n{indent}{step}{}\n{indent}]", items.join(&format!(",\n{indent}{step}"))));
      }
      Ok(format!("[{}]", items.join(", ")))
    }
    NewValue::One(v) => {
      let v = if s.kind == Kind::Text { v.as_str() } else { v.trim() };
      match s.kind {
        Kind::List => return Err(format!("«{name}» es una lista.")),
        Kind::Bool if !matches!(v, "true" | "false") => return Err(format!("«{name}» solo puede ser sí o no.")),
        Kind::Int if number(v) != Some(Kind::Int) => return Err(format!("«{name}» tiene que ser un número entero.")),
        Kind::Float if number(v).is_none() => return Err(format!("«{name}» tiene que ser un número.")),
        _ => {}
      }
      if matches!(s.kind, Kind::Int | Kind::Float) {
        let n: f64 = v.replace('_', "").parse().map_err(|_| "Número no válido.")?;
        if s.min.is_some_and(|m| n < m) || s.max.is_some_and(|m| n > m) {
          return Err(format!("«{name}» se sale de lo que admite el mod."));
        }
      }
      if s.style == Style::Quoted {
        return Ok(quoted(v));
      }
      if v.contains(['\n', '\r']) {
        return Err(format!("«{name}» tiene que ir en una sola línea."));
      }
      // Algunos mods exigen los decimales aunque sean cero.
      Ok(if s.kind == Kind::Float && number(v) == Some(Kind::Int) { format!("{v}.0") } else { v.into() })
    }
  }
}

/// Cambia los valores indicados (por su posición) y comprueba que el resultado se vuelve a leer igual.
fn edit(text: &str, format: &str, changes: &[(usize, NewValue)]) -> Result<String> {
  let settings = read(text, format)?;
  let mut spots = Vec::new();
  for (i, new) in changes {
    let s = settings.get(*i).ok_or("Ese ajuste ya no está en el archivo.")?;
    spots.push((s.span, write_value(s, new, text)?));
  }
  spots.sort_by_key(|(span, _)| std::cmp::Reverse(span.0));
  let mut out = text.to_string();
  for ((from, to), value) in spots {
    out.replace_range(from..to, &value);
  }
  let again = read(&out, format)?;
  let kept = again.len() == settings.len()
    && again.iter().zip(&settings).enumerate().all(|(i, (a, b))| {
      a.key == b.key && a.section == b.section && (changes.iter().any(|(c, _)| *c == i) || (&a.value, &a.list) == (&b.value, &b.list))
    });
  kept.then_some(out).ok_or_else(|| "Ese cambio estropearía el archivo y no se ha guardado.".into())
}

// ─── Archivos ────────────────────────────────────────────────────────────────

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigFile {
  /// Desde la carpeta de la instancia.
  pub path: String,
  /// Ajustes que solo valen para ese mundo.
  pub world: Option<String>,
  /// Hay una copia de cómo estaba antes de tocarlo.
  pub changed: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigContent {
  pub settings: Vec<Setting>,
  /// Para no pisar lo que otro programa haya cambiado mientras tanto.
  pub stamp: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigHit {
  pub path: String,
  pub index: usize,
  pub section: Vec<String>,
  pub key: String,
  pub comment: String,
}

fn format_of(path: &Path) -> Option<String> {
  let ext = path.extension()?.to_str()?.to_ascii_lowercase();
  FORMATS.contains(&ext.as_str()).then_some(ext)
}

fn stamp(text: &str) -> String {
  let mut h = std::collections::hash_map::DefaultHasher::new();
  text.hash(&mut h);
  format!("{:x}", h.finish())
}

fn load(path: &Path) -> Result<String> {
  if path.metadata().map_err(|_| "Ese archivo ya no existe.")?.len() > MAX_FILE {
    return Err("El archivo es demasiado grande para ser de ajustes.".into());
  }
  String::from_utf8(std::fs::read(path).map_err(|e| e.to_string())?).map_err(|_| "El archivo no es de texto.".into())
}

/// Las carpetas donde los mods guardan ajustes, con el mundo al que pertenecen.
fn folders(root: &Path) -> Vec<(PathBuf, Option<String>)> {
  let mut out = vec![(root.join("config"), None)];
  for w in std::fs::read_dir(root.join("saves")).into_iter().flatten().flatten() {
    let dir = w.path().join("serverconfig");
    if dir.is_dir() {
      out.push((dir, Some(w.file_name().to_string_lossy().into())));
    }
  }
  out
}

fn list(root: &Path) -> Vec<ConfigFile> {
  fn walk(dir: &Path, depth: u8, out: &mut Vec<PathBuf>) {
    for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
      let (path, name) = (e.path(), e.file_name().to_string_lossy().to_string());
      let Ok(kind) = e.file_type() else { continue };
      if name.starts_with('.') || kind.is_symlink() {
        continue;
      }
      if kind.is_dir() && depth < 6 {
        walk(&path, depth + 1, out);
      } else if kind.is_file() && format_of(&path).is_some() && e.metadata().is_ok_and(|m| m.len() <= MAX_FILE && m.len() > 2) {
        out.push(path);
      }
    }
  }
  let mut out = Vec::new();
  for (dir, world) in folders(root) {
    let mut files = Vec::new();
    walk(&dir, 0, &mut files);
    files.sort();
    for f in files {
      let Ok(rel) = f.strip_prefix(root) else { continue };
      let path = rel.to_string_lossy().replace('\\', "/");
      let changed = root.join(ORIGINALS).join(rel).is_file();
      out.push(ConfigFile { path, world: world.clone(), changed });
    }
  }
  out
}

/// Comprueba que la ruta es de un archivo de ajustes de esa instancia.
fn inside(root: &Path, rel: &str) -> Result<PathBuf> {
  let p = Path::new(rel);
  let parts: Vec<_> = p.components().collect();
  let plain = parts.iter().all(|c| matches!(c, Component::Normal(_)));
  let at = |i: usize| parts.get(i).map(|c| c.as_os_str().to_string_lossy().to_string()).unwrap_or_default();
  let place = at(0) == "config" || (at(0) == "saves" && at(2) == "serverconfig");
  if !plain || !place || format_of(p).is_none() {
    return Err("Ese archivo no es de ajustes.".into());
  }
  Ok(root.join(p))
}

fn save(root: &Path, rel: &str, expected: &str, changes: &[(usize, NewValue)]) -> Result<ConfigContent> {
  let path = inside(root, rel)?;
  let text = load(&path)?;
  if stamp(&text) != expected {
    return Err("El archivo cambió mientras lo editabas. Vuelve a abrirlo.".into());
  }
  let format = format_of(&path).unwrap_or_default();
  let new = edit(&text, &format, changes)?;
  let original = root.join(ORIGINALS).join(rel);
  if !original.exists() {
    crate::paths::write_atomic(&original, text.as_bytes())?;
  }
  crate::paths::write_atomic(&path, new.as_bytes())?;
  Ok(ConfigContent { settings: read(&new, &format)?, stamp: stamp(&new) })
}

fn undo(root: &Path, rel: &str) -> Result<()> {
  let path = inside(root, rel)?;
  let original = root.join(ORIGINALS).join(rel);
  let text = std::fs::read_to_string(&original).map_err(|_| "No hay ninguna copia de ese archivo.")?;
  crate::paths::write_atomic(&path, text.as_bytes())?;
  std::fs::remove_file(original).map_err(|e| e.to_string())
}

fn search(root: &Path, words: &str) -> Vec<ConfigHit> {
  let words: Vec<String> = words.to_lowercase().split_whitespace().map(String::from).collect();
  let mut out = Vec::new();
  if words.is_empty() {
    return out;
  }
  for f in list(root) {
    let path = root.join(&f.path);
    let Some(settings) = load(&path).ok().and_then(|t| read(&t, &format_of(&path)?).ok()) else { continue };
    let place = f.path.to_lowercase();
    for (index, s) in settings.into_iter().enumerate() {
      // «renderDistance», «render_distance» y «render distance» son lo mismo.
      let spaced = s.key.chars().flat_map(|c| if c.is_uppercase() { vec![' ', c] } else { vec![c] }).collect::<String>().replace(['_', '-'], " ");
      let all = format!("{place} {} {} {} {}", s.section.join(" "), s.key, spaced, s.comment).to_lowercase();
      if words.iter().all(|w| all.contains(w)) {
        out.push(ConfigHit { path: f.path.clone(), index, section: s.section, key: s.key, comment: s.comment });
        if out.len() == 200 {
          return out;
        }
      }
    }
  }
  out
}

fn instance(state: &AppState, path: &str) -> Result<PathBuf> {
  resolve_under_launcher_root(&state.db, path)
}

#[tauri::command(async)]
pub fn config_files(state: App<'_>, instance_path: String) -> Result<Vec<ConfigFile>> {
  Ok(list(&instance(&state, &instance_path)?))
}

#[tauri::command(async)]
pub fn config_read(state: App<'_>, instance_path: String, file: String) -> Result<ConfigContent> {
  let path = inside(&instance(&state, &instance_path)?, &file)?;
  let text = load(&path)?;
  Ok(ConfigContent { settings: read(&text, &format_of(&path).unwrap_or_default())?, stamp: stamp(&text) })
}

#[tauri::command(async)]
pub fn config_save(state: App<'_>, instance_path: String, file: String, stamp: String, changes: Vec<(usize, NewValue)>) -> Result<ConfigContent> {
  ensure_known(&state, &instance_path)?;
  save(&instance(&state, &instance_path)?, &file, &stamp, &changes)
}

#[tauri::command(async)]
pub fn config_undo(state: App<'_>, instance_path: String, file: String) -> Result<()> {
  ensure_known(&state, &instance_path)?;
  undo(&instance(&state, &instance_path)?, &file)
}

#[tauri::command(async)]
pub fn config_search(state: App<'_>, instance_path: String, text: String) -> Result<Vec<ConfigHit>> {
  Ok(search(&instance(&state, &instance_path)?, &text))
}

/// Solo se escribe dentro de una instancia de verdad.
fn ensure_known(state: &AppState, path: &str) -> Result<()> {
  let known = db::instances_list(&state.db)?.into_iter().any(|i| i.instance_path == path);
  known.then_some(()).ok_or_else(|| "Esa instancia ya no existe.".into())
}

#[cfg(test)]
mod tests {
  use super::*;

  fn one(v: &str) -> NewValue {
    NewValue::One(v.into())
  }
  fn many(v: &[&str]) -> NewValue {
    NewValue::Many(v.iter().map(|s| s.to_string()).collect())
  }
  fn brief(s: &[Setting]) -> Vec<(String, &str, Kind)> {
    s.iter().map(|s| ([s.section.join("."), s.key.clone()].join("/"), s.value.as_str(), s.kind)).collect()
  }

  const TOML: &str = "#.\n#Client-only settings\n[client]\n\t#.\n\t#Higher density means more.\n\t# Default: 0.5\n\t# Range: 0.0 ~ 1.0\n\tdensity = 0.5 # ojo\n\t#Allowed Values: LOW, HIGH\n\tmode = \"LOW\"\n\ton = true\n\t[client.\"a b\"]\n\t\tnames = [\"x\", \"y\"]\n\t\tsize = -4\n\t\t#Range: > 0\n\t\tbig = 1_000\n";

  #[test]
  fn reads_forge_toml_with_its_comments() {
    let s = read(TOML, "toml").unwrap();
    assert_eq!(
      brief(&s),
      [
        ("client/density".into(), "0.5", Kind::Float),
        ("client/mode".into(), "LOW", Kind::Text),
        ("client/on".into(), "true", Kind::Bool),
        ("client.a b/names".into(), "", Kind::List),
        ("client.a b/size".into(), "-4", Kind::Int),
        ("client.a b/big".into(), "1_000", Kind::Int),
      ]
    );
    assert_eq!((s[0].min, s[0].max, s[0].default.as_deref()), (Some(0.0), Some(1.0), Some("0.5")));
    assert_eq!(s[0].comment, "Higher density means more.\nojo");
    assert_eq!(s[1].options, ["LOW", "HIGH"]);
    assert_eq!(s[3].list, ["x", "y"]);
    assert_eq!((s[5].min, s[5].max), (Some(0.0), None));
  }

  #[test]
  fn changes_only_the_values() {
    let out = edit(TOML, "toml", &[(0, one("1")), (1, one("HIGH")), (3, many(&["x", "di \"hola\""])), (2, one("false"))]).unwrap();
    let want = TOML.replace("density = 0.5", "density = 1.0").replace("\"LOW\"\n", "\"HIGH\"\n").replace("on = true", "on = false").replace("\"y\"]", "\"di \\\"hola\\\"\"]");
    assert_eq!(out, want);
    assert!(edit(TOML, "toml", &[(0, one("7"))]).unwrap_err().contains("se sale"));
    assert!(edit(TOML, "toml", &[(4, one("1.5"))]).is_err());
    assert!(edit(TOML, "toml", &[(2, one("quizá"))]).is_err());
    assert!(edit(TOML, "toml", &[(99, one("1"))]).is_err());
  }

  #[test]
  fn reads_tricky_toml() {
    let t = "a.b = 'C:\\ruta'\r\ntext = \"\"\"\nuna\ndos\"\"\"\r\nwhen = 2024-01-02\r\npoint = { x = 1, y = 2.5 }\r\n[[rule]]\r\nid = 1\r\n[[rule]]\r\nid = 2\r\nmulti = [\r\n  1,\r\n  2, # dos\r\n]\r\n";
    let s = read(t, "toml").unwrap();
    assert_eq!(
      brief(&s).iter().map(|b| (b.0.as_str(), b.1)).collect::<Vec<_>>(),
      [("a/b", "C:\\ruta"), ("/text", "una\ndos"), ("point/x", "1"), ("point/y", "2.5"), ("rule.1/id", "1"), ("rule.2/id", "2"), ("rule.2/multi", "")]
    );
    assert_eq!(s[6].list, ["1", "2"]);
    // Los números de una lista no llevan comillas.
    let out = edit(t, "toml", &[(6, many(&["5"]))]).unwrap();
    assert!(out.contains("multi = [\n  5\n]"), "{out}");
    assert!(edit(t, "toml", &[(6, many(&["cinco"]))]).is_err());
  }

  #[test]
  fn reads_json_and_json5() {
    let t = "{\n  // Distancia a la que se ve\n  \"far\": 12, // en bloques\n  /* Varias\n   * líneas */\n  name: 'It\\'s',\n  \"list\": [\"a\"],\n  \"none\": null,\n  \"empty\": {},\n  \"rules\": [{\"on\": true}, {\"on\": false}],\n  \"face\": \"\\ud83d\\ude00\",\n}\n";
    let s = read(t, "json5").unwrap();
    assert_eq!(
      brief(&s).iter().map(|b| (b.0.as_str(), b.1)).collect::<Vec<_>>(),
      [("/far", "12"), ("/name", "It's"), ("/list", ""), ("rules.1/on", "true"), ("rules.2/on", "false"), ("/face", "😀")]
    );
    assert_eq!(s[0].comment, "Distancia a la que se ve\nen bloques");
    assert_eq!(s[1].comment, "Varias\nlíneas");
    let out = edit(t, "json5", &[(1, one("Otro")), (4, one("true"))]).unwrap();
    assert_eq!(out, t.replace("'It\\'s'", "\"Otro\"").replace("\"on\": false", "\"on\": true"));
    for bad in ["{\"a\": }", "{\"a\": 1", "{\"a\": \"x}", "hola", "{\"a\" 1}", "{} {}"] {
      assert!(read(bad, "json").is_err(), "{bad}");
    }
    assert!(read("", "json").unwrap().is_empty());
  }

  #[test]
  fn reads_old_forge_cfg() {
    let t = "# Archivo\n\ngeneral {\n    # If available. [default: true]\n    B:\"Enable = GUI\"=true\n\n    # How many [range: 1 ~ 64, default: 12]\n    I:count=20\n    S:\"Hidden\" <\n        a:b\n        c:d\n     >\n\n    inner {\n        S:name=5\n    }\n}\n";
    let s = read(t, "cfg").unwrap();
    assert_eq!(
      brief(&s),
      [("general/Enable = GUI".into(), "true", Kind::Bool), ("general/count".into(), "20", Kind::Int), ("general/Hidden".into(), "", Kind::List), ("general.inner/name".into(), "5", Kind::Text)]
    );
    assert_eq!((s[1].min, s[1].max, s[1].default.as_deref(), s[1].comment.as_str()), (Some(1.0), Some(64.0), Some("12"), "How many"));
    assert_eq!((s[0].default.as_deref(), s[0].comment.as_str()), (Some("true"), "If available."));
    assert_eq!(s[2].list, ["a:b", "c:d"]);
    let out = edit(t, "cfg", &[(2, many(&["x:y"])), (0, one("false"))]).unwrap();
    assert_eq!(out, t.replace("=true", "=false").replace("        a:b\n        c:d\n", "        x:y\n"));
    assert!(edit(&out, "cfg", &[(2, many(&[]))]).unwrap().contains("<\n     >"));
  }

  #[test]
  fn reads_properties_and_ini() {
    let s = read("#Mon Jan 1\nenableShaders=true\ncolor: rojo vivo\nempty=\n", "properties").unwrap();
    assert_eq!(brief(&s), [("/enableShaders".into(), "true", Kind::Bool), ("/color".into(), "rojo vivo", Kind::Text), ("/empty".into(), "", Kind::Text)]);
    let t = "[search]\n\t# Description: Search mode.\n\t# Valid Values: [ENABLED, DISABLED]\n\t# Default Value: DISABLED\n\tMode = ENABLED\n";
    let s = read(t, "ini").unwrap();
    assert_eq!((s[0].options.len(), s[0].default.as_deref()), (2, Some("DISABLED")));
    assert_eq!(edit(t, "ini", &[(0, one("DISABLED"))]).unwrap(), t.replace("= ENABLED", "= DISABLED"));
    assert!(edit(t, "ini", &[(0, one("a\nb = 1"))]).is_err());
    assert_eq!(edit("empty=\r\nx=1\r\n", "properties", &[(0, one("algo"))]).unwrap(), "empty=algo\r\nx=1\r\n");
  }

  #[test]
  fn saves_with_a_way_back() {
    let root = std::env::temp_dir().join(format!("metta-config-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(root.join("config/.cache")).unwrap();
    std::fs::create_dir_all(root.join("saves/Casa/serverconfig")).unwrap();
    std::fs::write(root.join("config/mod-client.toml"), "renderDistance = 3\nclave_token = \"x\"\n").unwrap();
    std::fs::write(root.join("config/.cache/no.json"), "{\"a\":1}").unwrap();
    std::fs::write(root.join("saves/Casa/serverconfig/mod-server.toml"), "a = 1\n").unwrap();
    let files = list(&root);
    assert_eq!(files.iter().map(|f| (f.path.as_str(), f.world.as_deref())).collect::<Vec<_>>(), [("config/mod-client.toml", None), ("saves/Casa/serverconfig/mod-server.toml", Some("Casa"))]);
    let rel = "config/mod-client.toml";
    let first = stamp(&load(&root.join(rel)).unwrap());
    let after = save(&root, rel, &first, &[(0, one("8"))]).unwrap();
    assert_eq!(after.settings[0].value, "8");
    assert!(after.settings[1].secret);
    // Guardar otra vez sobre lo que ya cambió no se permite.
    assert!(save(&root, rel, &first, &[(0, one("9"))]).unwrap_err().contains("cambió"));
    save(&root, rel, &after.stamp, &[(0, one("9"))]).unwrap();
    assert!(list(&root)[0].changed);
    undo(&root, rel).unwrap();
    assert!(std::fs::read_to_string(root.join(rel)).unwrap().starts_with("renderDistance = 3"));
    assert!(!list(&root)[0].changed && undo(&root, rel).is_err());
    assert_eq!(search(&root, "render distance").len(), 1);
    for bad in ["../x.json", "config/../../x.json", "options.txt", "mods/x.json", "/etc/x.json", "saves/x.json"] {
      assert!(inside(&root, bad).is_err(), "{bad}");
    }
    std::fs::remove_dir_all(root).unwrap();
  }

  /// Lee los ajustes reales y comprueba, en memoria, que cambiar cada valor no toca nada más.
  #[test]
  #[ignore]
  fn live_configs() {
    let (mut files, mut total, mut bad) = (0, 0, Vec::new());
    for i in std::fs::read_dir(std::env::var("METTA_WORLDS").unwrap()).unwrap().flatten() {
      for f in list(&i.path()) {
        let path = i.path().join(&f.path);
        let Ok(text) = load(&path) else { continue };
        let format = format_of(&path).unwrap();
        files += 1;
        let name = path.file_name().unwrap().to_string_lossy().to_string();
        match read(&text, &format) {
          Err(e) => bad.push(format!("{name}: {e}")),
          Ok(s) => {
            total += s.len();
            for (n, x) in s.iter().enumerate().take(400) {
              let new = match x.kind {
                Kind::Bool => one(if x.value == "true" { "false" } else { "true" }),
                Kind::List => many(&[]),
                Kind::Text => one("prueba"),
                _ => one(&x.value),
              };
              if let Err(e) = edit(&text, &format, &[(n, new)]) {
                bad.push(format!("{name} [{}]: {e}", x.key));
                break;
              }
            }
          }
        }
      }
    }
    println!("ajustes: {files} archivos, {total} ajustes, {} con problemas", bad.len());
    bad.iter().take(40).for_each(|b| println!("ajustes: {b}"));
  }
}
