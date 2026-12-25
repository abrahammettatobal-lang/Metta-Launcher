//! Convierte el código de un método en texto que se puede leer.
//!
//! No es un descompilador completo: sigue la pila de Java y escribe una línea por
//! acción, con los saltos como «si … ir a». Cada constante lleva su número de
//! orden, para poder cambiarla desde la propia línea.

use super::classfile::{ClassFile, Code, Value};
use super::mappings::{simple, split_descriptor};
use serde::Serialize;
use std::collections::{BTreeMap, HashMap};

/// Traduce los nombres de clases y miembros.
pub trait Names {
  fn class(&self, obf: &str) -> String;
  fn method(&self, class: &str, name: &str, desc: &str) -> String;
  fn field(&self, class: &str, name: &str) -> String;
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Token {
  pub text: String,
  /// Número de orden de la constante, si se puede cambiar.
  pub constant: Option<usize>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Line {
  /// Nombre del punto de llegada de un salto.
  pub label: Option<String>,
  pub tokens: Vec<Token>,
}

const OPEN: char = '\u{1}';
const MID: char = '\u{2}';
const CLOSE: char = '\u{3}';

fn number(v: f64, suffix: &str) -> String {
  let text = if v.abs() >= 1e7 || (v != 0.0 && v.abs() < 1e-4) { format!("{v:e}") } else { v.to_string() };
  let text = if text.contains(['.', 'e', 'N', 'i']) { text } else { text + ".0" };
  text + suffix
}

pub fn show(value: &Value) -> String {
  match value {
    Value::Int(v) => v.to_string(),
    Value::Long(v) => format!("{v}L"),
    // Pasar por texto evita que 0.42f salga como 0.41999998688697815.
    Value::Float(v) => number(v.to_string().parse().unwrap_or(0.0), "f"),
    Value::Double(v) => number(*v, ""),
    Value::String(v) => format!("{v:?}"),
  }
}

fn tokens(text: &str) -> Vec<Token> {
  let mut out: Vec<Token> = Vec::new();
  let mut plain = String::new();
  let mut rest = text;
  while let Some(at) = rest.find(OPEN) {
    plain.push_str(&rest[..at]);
    let Some((index, tail)) = rest[at + 1..].split_once(MID) else { break };
    let Some((value, tail)) = tail.split_once(CLOSE) else { break };
    if !plain.is_empty() {
      out.push(Token { text: std::mem::take(&mut plain), constant: None });
    }
    out.push(Token { text: value.into(), constant: index.parse().ok() });
    rest = tail;
  }
  plain.push_str(rest);
  if !plain.is_empty() {
    out.push(Token { text: plain, constant: None });
  }
  out
}

struct Writer<'a> {
  class: &'a ClassFile,
  names: &'a dyn Names,
  stack: Vec<String>,
  lines: Vec<Line>,
  label: Option<String>,
  is_static: bool,
  args: HashMap<usize, String>,
}

impl Writer<'_> {
  fn pop(&mut self) -> String {
    self.stack.pop().unwrap_or_else(|| "…".into())
  }
  fn push(&mut self, v: impl Into<String>) {
    self.stack.push(v.into());
  }
  fn line(&mut self, text: &str) {
    self.lines.push(Line { label: self.label.take(), tokens: tokens(text) });
  }
  fn local(&self, at: usize) -> String {
    if at == 0 && !self.is_static {
      return "this".into();
    }
    self.args.get(&at).cloned().unwrap_or_else(|| format!("v{at}"))
  }
  fn binary(&mut self, op: &str) {
    let (b, a) = (self.pop(), self.pop());
    self.push(format!("({a} {op} {b})"));
  }
  fn args(&mut self, desc: &str) -> String {
    let n = split_descriptor(desc).0.len();
    let at = self.stack.len().saturating_sub(n);
    let mut list = self.stack.split_off(at);
    while list.len() < n {
      list.insert(0, "…".into());
    }
    list.iter().map(|a| bare(a)).collect::<Vec<_>>().join(", ")
  }
  /// Deja el resultado en la pila o, si no devuelve nada, escribe la línea.
  fn result(&mut self, desc: &str, text: String) {
    if desc.ends_with(")V") {
      self.line(&text);
    } else {
      self.push(text);
    }
  }
}

/// Quita los paréntesis que rodean toda la expresión.
fn bare(text: &str) -> &str {
  let Some(inner) = text.strip_prefix('(').and_then(|t| t.strip_suffix(')')) else { return text };
  let mut depth = 0i32;
  for c in inner.chars() {
    depth += match c {
      '(' => 1,
      ')' => -1,
      _ => 0,
    };
    if depth < 0 {
      return text;
    }
  }
  inner
}

const MATH: [&str; 5] = ["+", "-", "*", "/", "%"];
const COMPARE: [&str; 6] = ["==", "!=", "<", ">=", ">", "<="];

pub fn lines(class: &ClassFile, method: usize, code: &Code, names: &dyn Names) -> Vec<Line> {
  let m = &class.methods[method];
  let is_static = m.access & 8 != 0;
  let mut args = HashMap::new();
  let mut slot = usize::from(!is_static);
  let mut used: HashMap<String, usize> = HashMap::new();
  for a in split_descriptor(&class.utf8(m.desc)).0 {
    let kind = match a.trim_start_matches('[') {
      "Z" => "opcion".into(),
      "I" | "J" | "S" | "B" | "C" => "numero".into(),
      "F" | "D" => "decimal".into(),
      other => {
        let name = names.class(other.trim_start_matches('L').trim_end_matches(';'));
        let mut chars = simple(&name).chars();
        chars.next().map(|c| c.to_lowercase().collect::<String>() + chars.as_str()).unwrap_or_default()
      }
    };
    let n = used.entry(kind.clone()).or_insert(0);
    *n += 1;
    args.insert(slot, if *n == 1 { kind } else { format!("{kind}{n}") });
    slot += if a == "J" || a == "D" { 2 } else { 1 };
  }
  let labels: BTreeMap<usize, String> =
    code.labels().into_iter().enumerate().map(|(i, pc)| (pc, format!("P{}", i + 1))).collect();
  let label = |pc: usize| labels.get(&pc).cloned().unwrap_or_else(|| "?".into());
  let constants: HashMap<usize, (usize, Value)> =
    class.constants(code).into_iter().enumerate().map(|(i, (pc, v))| (pc, (i, v))).collect();
  let mut w = Writer { class, names, stack: vec![], lines: vec![], label: None, is_static, args };
  // Pila con la que se llega a cada punto desde un salto anterior.
  let mut waiting: HashMap<usize, Vec<String>> = HashMap::new();
  let mut falls = true;
  let b = &code.bytes;
  for i in code.instructions() {
    let op = b[i.pc];
    let u1 = || b.get(i.pc + 1).copied().unwrap_or(0) as usize;
    let u2 = || u16::from_be_bytes([b.get(i.pc + 1).copied().unwrap_or(0), b.get(i.pc + 2).copied().unwrap_or(0)]);
    if let Some(name) = labels.get(&i.pc) {
      if w.label.is_some() {
        w.line("");
      }
      match (waiting.remove(&i.pc), falls) {
        (Some(saved), false) => w.stack = saved,
        // Dos caminos dejan un valor distinto: es un «si … o si no …».
        (Some(saved), true) if saved.len() == w.stack.len() && saved != w.stack => {
          let merged = saved.iter().zip(&w.stack).map(|(a, b)| if a == b { a.clone() } else { format!("({a} o {b})") });
          w.stack = merged.collect();
        }
        (None, false) => w.stack.clear(),
        _ => {}
      }
      if code.exceptions.iter().any(|e| e[2] as usize == i.pc) {
        w.stack = vec!["error".into()];
      }
      w.label = Some(name.clone());
    }
    falls = true;
    if let Some((index, value)) = constants.get(&i.pc) {
      w.push(format!("{OPEN}{index}{MID}{}{CLOSE}", show(value)));
      continue;
    }
    match op {
      0x00 => {}
      0x01 => w.push("null"),
      0x12 | 0x13 => {
        let at = if op == 0x12 { u1() as u16 } else { u2() };
        let name = names.class(&class.class_name(at));
        w.push(format!("{}.class", simple(&name)));
      }
      0x15..=0x19 => {
        let v = w.local(u1());
        w.push(v);
      }
      0x1a..=0x2d => {
        let v = w.local((op as usize - 0x1a) % 4);
        w.push(v);
      }
      0x2e..=0x35 => {
        let (at, list) = (w.pop(), w.pop());
        w.push(format!("{list}[{}]", bare(&at)));
      }
      0x36..=0x3a | 0x3b..=0x4e => {
        let at = if op <= 0x3a { u1() } else { (op as usize - 0x3b) % 4 };
        let v = w.pop();
        let name = w.local(at);
        w.line(&format!("{name} = {}", bare(&v)));
      }
      0x4f..=0x56 => {
        let (v, at, list) = (w.pop(), w.pop(), w.pop());
        w.line(&format!("{list}[{}] = {}", bare(&at), bare(&v)));
      }
      0x57 | 0x58 => {
        let v = w.pop();
        if v.contains('(') {
          w.line(bare(&v));
        }
      }
      0x59 => {
        let v = w.pop();
        w.push(v.clone());
        w.push(v);
      }
      0x5a | 0x5b => {
        let (a, b) = (w.pop(), w.pop());
        for v in [a.clone(), b, a] {
          w.push(v);
        }
      }
      0x5c => {
        // Con un `long` o un `double` duplica un valor; aquí no se distingue.
        let v = w.pop();
        w.push(v.clone());
        w.push(v);
      }
      0x5d | 0x5e => {
        let (a, b) = (w.pop(), w.pop());
        for v in [a.clone(), b, a] {
          w.push(v);
        }
      }
      0x5f => {
        let (a, b) = (w.pop(), w.pop());
        w.push(a);
        w.push(b);
      }
      0x60..=0x73 => w.binary(MATH[(op as usize - 0x60) / 4]),
      0x74..=0x77 => {
        let v = w.pop();
        w.push(format!("-{v}"));
      }
      0x78 | 0x79 => w.binary("<<"),
      0x7a | 0x7b => w.binary(">>"),
      0x7c | 0x7d => w.binary(">>>"),
      0x7e | 0x7f => w.binary("&"),
      0x80 | 0x81 => w.binary("|"),
      0x82 | 0x83 => w.binary("^"),
      0x84 => {
        let name = w.local(u1());
        let by = b.get(i.pc + 2).copied().unwrap_or(0) as i8;
        w.line(&format!("{name} = {name} + {by}"));
      }
      0x85..=0x93 => {
        let v = w.pop();
        let to = match op {
          0x86 | 0x89 | 0x90 => "float",
          0x87 | 0x8a | 0x8d => "double",
          0x85 | 0x8c | 0x8f => "long",
          0x91 => "byte",
          0x92 => "char",
          0x93 => "short",
          _ => "int",
        };
        w.push(format!("({to}) {v}"));
      }
      0x94..=0x98 => w.binary("⋚"),
      0x99..=0xa6 | 0xc6 | 0xc7 => {
        let text = match op {
          0x99..=0x9e => {
            let sign = COMPARE[op as usize - 0x99];
            let v = w.pop();
            match bare(&v).split_once(" ⋚ ") {
              Some((a, b)) => format!("{a} {sign} {b}"),
              None if sign == "!=" && v.ends_with(')') => bare(&v).to_string(),
              None if sign == "==" && v.ends_with(')') => format!("no {v}"),
              None => format!("{} {sign} 0", bare(&v)),
            }
          }
          0x9f..=0xa6 => {
            let sign = COMPARE[(op as usize - 0x9f) % 6];
            let (b, a) = (w.pop(), w.pop());
            format!("{a} {sign} {b}")
          }
          _ => format!("{} {} null", w.pop(), if op == 0xc6 { "==" } else { "!=" }),
        };
        let to = code.targets(i)[0];
        waiting.entry(to).or_insert_with(|| w.stack.clone());
        w.line(&format!("si {text} → ir a {}", label(to)));
      }
      0xa7 | 0xc8 => {
        let to = code.targets(i)[0];
        if w.stack.is_empty() {
          w.line(&format!("ir a {}", label(to)));
        }
        waiting.entry(to).or_insert_with(|| w.stack.clone());
        falls = false;
      }
      0xaa | 0xab => {
        let v = w.pop();
        let to = code.targets(i);
        for (key, t) in code.switch_keys(i).iter().zip(&to[1..]) {
          if t != &to[0] {
            w.line(&format!("si {} == {key} → ir a {}", bare(&v), label(*t)));
          }
        }
        w.line(&format!("si no → ir a {}", label(to[0])));
        for t in to {
          waiting.entry(t).or_insert_with(|| w.stack.clone());
        }
        falls = false;
      }
      0xac..=0xb0 => {
        let v = w.pop();
        w.line(&format!("devolver {}", bare(&v)));
        falls = false;
      }
      0xb1 => {
        w.line("terminar");
        falls = false;
      }
      0xb2..=0xb5 => {
        let (owner, name, _) = w.class.member_ref(u2()).unwrap_or_default();
        let field = w.names.field(&owner, &name);
        let value = (op == 0xb3 || op == 0xb5).then(|| w.pop());
        let target = if op <= 0xb3 { simple(&w.names.class(&owner)).to_string() } else { w.pop() };
        match value {
          Some(v) => w.line(&format!("{target}.{field} = {}", bare(&v))),
          None => w.push(format!("{target}.{field}")),
        }
      }
      0xb6..=0xb9 => {
        let (owner, name, desc) = w.class.member_ref(u2()).unwrap_or_default();
        let args = w.args(&desc);
        let method = w.names.method(&owner, &name, &desc);
        let target = if op == 0xb8 { simple(&w.names.class(&owner)).to_string() } else { w.pop() };
        if name == "<init>" {
          let made = target.strip_prefix("new ").map(|c| format!("new {c}({args})"));
          match made {
            // `new` y `dup` dejaron dos copias: la que queda recibe los argumentos.
            Some(text) if w.stack.last() == Some(&target) => {
              w.pop();
              w.push(text);
            }
            Some(text) => w.line(&text),
            None => w.line(&format!("super({args})")),
          }
        } else {
          let target = if op == 0xb7 && target == "this" { "super".into() } else { target };
          w.result(&desc, format!("{target}.{method}({args})"));
        }
      }
      0xba => {
        let (_, name, desc) = w.class.member_ref(u2()).unwrap_or_default();
        let args = w.args(&desc);
        let text = if name == "makeConcatWithConstants" { format!("texto({args})") } else { format!("función({args})") };
        w.push(text);
      }
      0xbb => {
        let name = w.names.class(&w.class.class_name(u2()));
        w.push(format!("new {}", simple(&name)));
      }
      0xbc | 0xbd => {
        let n = w.pop();
        let name = if op == 0xbd { simple(&w.names.class(&w.class.class_name(u2()))).to_string() } else { "lista".into() };
        w.push(format!("new {name}[{}]", bare(&n)));
      }
      0xbe => {
        let v = w.pop();
        w.push(format!("{v}.length"));
      }
      0xbf => {
        let v = w.pop();
        w.line(&format!("lanzar {v}"));
        falls = false;
      }
      0xc0 => {} // Un cambio de tipo no dice nada a quien lee.
      0xc1 => {
        let v = w.pop();
        let name = w.names.class(&w.class.class_name(u2()));
        w.push(format!("({v} es {})", simple(&name)));
      }
      0xc2 | 0xc3 => {
        w.pop();
      }
      0xc4 => {
        let at = u16::from_be_bytes([b[i.pc + 2], b[i.pc + 3]]) as usize;
        match b[i.pc + 1] {
          0x15..=0x19 => {
            let v = w.local(at);
            w.push(v);
          }
          0x36..=0x3a => {
            let v = w.pop();
            let name = w.local(at);
            w.line(&format!("{name} = {}", bare(&v)));
          }
          _ => {}
        }
      }
      0xc5 => {
        for _ in 0..b.get(i.pc + 3).copied().unwrap_or(1) {
          w.pop();
        }
        w.push("new lista");
      }
      _ => {}
    }
  }
  w.lines
}

#[cfg(test)]
mod tests {
  use super::super::classfile::{tests::sample, Const};
  use super::*;

  struct Raw;
  impl Names for Raw {
    fn class(&self, obf: &str) -> String {
      obf.into()
    }
    fn method(&self, _: &str, name: &str, _: &str) -> String {
      name.into()
    }
    fn field(&self, _: &str, name: &str) -> String {
      name.into()
    }
  }

  fn read(desc: &str, bytes: Vec<u8>, extra: Vec<Const>) -> Vec<String> {
    let c = sample(desc, bytes, None, extra);
    lines(&c, 0, &c.code(0).unwrap(), &Raw)
      .iter()
      .map(|l| {
        let text: String = l.tokens.iter().map(|t| t.constant.map_or(t.text.clone(), |n| format!("<{n}:{}>", t.text))).collect();
        l.label.as_ref().map_or(text.clone(), |n| format!("{n}: {text}"))
      })
      .collect()
  }

  #[test]
  fn conditions_and_results() {
    let bytes = vec![0x1a, 0x9a, 0x00, 0x05, 0x04, 0xac, 0x05, 0xac];
    assert_eq!(read("(I)I", bytes, vec![]), ["si numero != 0 → ir a P1", "devolver <0:1>", "P1: devolver <1:2>"]);
  }

  #[test]
  fn decimals_are_written_as_people_write_them() {
    // return arg * 0.42f
    let bytes = vec![0x22, 0x12, 9, 0x6a, 0xae];
    assert_eq!(read("(F)F", bytes, vec![Const::Float(0.42f32.to_bits())]), ["devolver decimal * <0:0.42f>"]);
    assert_eq!(show(&Value::Double(1e-7)), "1e-7");
    assert_eq!(show(&Value::Double(3.0)), "3.0");
    assert_eq!(show(&Value::String("a\"b".into())), "\"a\\\"b\"");
  }

  #[test]
  fn a_choice_keeps_both_values() {
    // return arg != 0 ? 1 : 2
    let bytes = vec![0x1a, 0x99, 0x00, 0x07, 0x04, 0xa7, 0x00, 0x04, 0x05, 0xac];
    assert_eq!(read("(I)I", bytes, vec![]).last().unwrap(), "P2: devolver <0:1> o <1:2>");
  }

  #[test]
  fn broken_code_never_panics() {
    for seed in 0..2000u32 {
      let bytes: Vec<u8> = (0..24).map(|i| (seed.wrapping_mul(2654435761).rotate_left(i) >> 13) as u8).collect();
      let _ = read("(IF)V", bytes, vec![]);
    }
  }
}
