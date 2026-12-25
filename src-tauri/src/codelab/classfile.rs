//! Lectura y edición de archivos `.class`: constantes, instrucciones y métodos.
//!
//! Cambiar una constante puede alargar una instrucción (`iconst_1` ocupa un byte
//! y `ldc_w` tres). Por eso, al reescribir un método se recolocan los saltos, los
//! `switch`, las excepciones, las líneas y los marcos del verificador de Java.

use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Clone, PartialEq)]
pub enum Const {
  /// Segundo hueco de `long` y `double`, y la posición 0.
  Empty,
  Utf8(Vec<u8>),
  Int(i32),
  Float(u32),
  Long(i64),
  Double(u64),
  Class(u16),
  Str(u16),
  Field(u16, u16),
  Method(u16, u16),
  InterfaceMethod(u16, u16),
  NameType(u16, u16),
  MethodHandle(u8, u16),
  MethodType(u16),
  Dynamic(u16, u16),
  InvokeDynamic(u16, u16),
  Module(u16),
  Package(u16),
}

/// Valor que el código escribe tal cual.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", content = "value", rename_all = "lowercase")]
pub enum Value {
  Int(i32),
  /// Como texto: un `long` no cabe en un número de JavaScript.
  Long(String),
  Float(f32),
  Double(f64),
  String(String),
}

impl Value {
  fn kind(&self) -> u8 {
    match self {
      Self::Int(_) => 0,
      Self::Long(_) => 1,
      Self::Float(_) => 2,
      Self::Double(_) => 3,
      Self::String(_) => 4,
    }
  }
  pub fn same_kind(&self, other: &Self) -> bool {
    self.kind() == other.kind()
  }
}

#[derive(Debug, Clone)]
pub struct Attribute {
  pub name: u16,
  pub data: Vec<u8>,
}

#[derive(Debug, Clone)]
pub struct Member {
  pub access: u16,
  pub name: u16,
  pub desc: u16,
  pub attributes: Vec<Attribute>,
}

pub struct ClassFile {
  version: [u8; 4],
  pub pool: Vec<Const>,
  pub access: u16,
  this: u16,
  super_class: u16,
  interfaces: Vec<u16>,
  pub fields: Vec<Member>,
  pub methods: Vec<Member>,
  attributes: Vec<Attribute>,
}

type Res<T> = Result<T, String>;

struct Reader<'a> {
  data: &'a [u8],
  at: usize,
}

impl<'a> Reader<'a> {
  fn take(&mut self, n: usize) -> Res<&'a [u8]> {
    let end = self.at.checked_add(n).filter(|e| *e <= self.data.len()).ok_or("Archivo .class incompleto.")?;
    let out = &self.data[self.at..end];
    self.at = end;
    Ok(out)
  }
  fn u1(&mut self) -> Res<u8> {
    Ok(self.take(1)?[0])
  }
  fn u2(&mut self) -> Res<u16> {
    let b = self.take(2)?;
    Ok(u16::from_be_bytes([b[0], b[1]]))
  }
  fn u4(&mut self) -> Res<u32> {
    Ok(u32::from_be_bytes(self.take(4)?.try_into().unwrap()))
  }
  fn u8(&mut self) -> Res<u64> {
    Ok(u64::from_be_bytes(self.take(8)?.try_into().unwrap()))
  }
  fn attributes(&mut self) -> Res<Vec<Attribute>> {
    let n = self.u2()?;
    (0..n)
      .map(|_| {
        let name = self.u2()?;
        let len = self.u4()? as usize;
        Ok(Attribute { name, data: self.take(len)?.to_vec() })
      })
      .collect()
  }
  fn members(&mut self) -> Res<Vec<Member>> {
    let n = self.u2()?;
    (0..n)
      .map(|_| Ok(Member { access: self.u2()?, name: self.u2()?, desc: self.u2()?, attributes: self.attributes()? }))
      .collect()
  }
}

fn put_attributes(out: &mut Vec<u8>, list: &[Attribute]) {
  out.extend((list.len() as u16).to_be_bytes());
  for a in list {
    out.extend(a.name.to_be_bytes());
    out.extend((a.data.len() as u32).to_be_bytes());
    out.extend(&a.data);
  }
}

fn put_members(out: &mut Vec<u8>, list: &[Member]) {
  out.extend((list.len() as u16).to_be_bytes());
  for m in list {
    for v in [m.access, m.name, m.desc] {
      out.extend(v.to_be_bytes());
    }
    put_attributes(out, &m.attributes);
  }
}

/// Texto de Java («UTF-8 modificado») a texto normal.
pub fn decode_utf8(raw: &[u8]) -> String {
  let mut units: Vec<u16> = Vec::with_capacity(raw.len());
  let mut i = 0;
  let get = |i: usize| raw.get(i).copied().unwrap_or(0) as u16;
  while i < raw.len() {
    let b = raw[i] as u16;
    if b < 0x80 {
      units.push(b);
      i += 1;
    } else if b & 0xe0 == 0xc0 {
      units.push((b & 0x1f) << 6 | (get(i + 1) & 0x3f));
      i += 2;
    } else {
      units.push((b & 0x0f) << 12 | (get(i + 1) & 0x3f) << 6 | (get(i + 2) & 0x3f));
      i += 3;
    }
  }
  String::from_utf16_lossy(&units)
}

pub fn encode_utf8(text: &str) -> Vec<u8> {
  let mut out = Vec::with_capacity(text.len());
  for u in text.encode_utf16() {
    match u {
      1..=0x7f => out.push(u as u8),
      0 | 0x80..=0x7ff => out.extend([0xc0 | (u >> 6) as u8, 0x80 | (u & 0x3f) as u8]),
      _ => out.extend([0xe0 | (u >> 12) as u8, 0x80 | (u >> 6 & 0x3f) as u8, 0x80 | (u & 0x3f) as u8]),
    }
  }
  out
}

impl ClassFile {
  pub fn parse(data: &[u8]) -> Res<Self> {
    let mut r = Reader { data, at: 0 };
    if r.u4()? != 0xcafe_babe {
      return Err("No es un archivo .class.".into());
    }
    let version = r.take(4)?.try_into().unwrap();
    let count = r.u2()? as usize;
    let mut pool = vec![Const::Empty];
    while pool.len() < count {
      let tag = r.u1()?;
      pool.push(match tag {
        1 => {
          let n = r.u2()? as usize;
          Const::Utf8(r.take(n)?.to_vec())
        }
        3 => Const::Int(r.u4()? as i32),
        4 => Const::Float(r.u4()?),
        5 => Const::Long(r.u8()? as i64),
        6 => Const::Double(r.u8()?),
        7 => Const::Class(r.u2()?),
        8 => Const::Str(r.u2()?),
        9 => Const::Field(r.u2()?, r.u2()?),
        10 => Const::Method(r.u2()?, r.u2()?),
        11 => Const::InterfaceMethod(r.u2()?, r.u2()?),
        12 => Const::NameType(r.u2()?, r.u2()?),
        15 => Const::MethodHandle(r.u1()?, r.u2()?),
        16 => Const::MethodType(r.u2()?),
        17 => Const::Dynamic(r.u2()?, r.u2()?),
        18 => Const::InvokeDynamic(r.u2()?, r.u2()?),
        19 => Const::Module(r.u2()?),
        20 => Const::Package(r.u2()?),
        other => return Err(format!("Constante desconocida ({other}) en el archivo .class.")),
      });
      if tag == 5 || tag == 6 {
        pool.push(Const::Empty);
      }
    }
    let (access, this, super_class) = (r.u2()?, r.u2()?, r.u2()?);
    let n = r.u2()?;
    let interfaces = (0..n).map(|_| r.u2()).collect::<Res<_>>()?;
    let (fields, methods, attributes) = (r.members()?, r.members()?, r.attributes()?);
    Ok(Self { version, pool, access, this, super_class, interfaces, fields, methods, attributes })
  }

  pub fn write(&self) -> Vec<u8> {
    let mut out = Vec::new();
    out.extend(0xcafe_babe_u32.to_be_bytes());
    out.extend(self.version);
    out.extend((self.pool.len() as u16).to_be_bytes());
    let mut wide = false;
    for c in &self.pool[1..] {
      if std::mem::take(&mut wide) {
        continue;
      }
      let mut two = |tag: u8, a: u16, b: u16| {
        out.push(tag);
        out.extend(a.to_be_bytes());
        out.extend(b.to_be_bytes());
      };
      match c {
        Const::Field(a, b) => two(9, *a, *b),
        Const::Method(a, b) => two(10, *a, *b),
        Const::InterfaceMethod(a, b) => two(11, *a, *b),
        Const::NameType(a, b) => two(12, *a, *b),
        Const::Dynamic(a, b) => two(17, *a, *b),
        Const::InvokeDynamic(a, b) => two(18, *a, *b),
        Const::Empty => {}
        Const::Utf8(raw) => {
          out.push(1);
          out.extend((raw.len() as u16).to_be_bytes());
          out.extend(raw);
        }
        Const::Int(v) => {
          out.push(3);
          out.extend(v.to_be_bytes());
        }
        Const::Float(v) => {
          out.push(4);
          out.extend(v.to_be_bytes());
        }
        Const::Long(v) => {
          out.push(5);
          out.extend(v.to_be_bytes());
          wide = true;
        }
        Const::Double(v) => {
          out.push(6);
          out.extend(v.to_be_bytes());
          wide = true;
        }
        Const::MethodHandle(k, v) => {
          out.extend([15, *k]);
          out.extend(v.to_be_bytes());
        }
        Const::Class(v) | Const::Str(v) | Const::MethodType(v) | Const::Module(v) | Const::Package(v) => {
          out.push(match c {
            Const::Class(_) => 7,
            Const::Str(_) => 8,
            Const::MethodType(_) => 16,
            Const::Module(_) => 19,
            _ => 20,
          });
          out.extend(v.to_be_bytes());
        }
      }
    }
    for v in [self.access, self.this, self.super_class, self.interfaces.len() as u16] {
      out.extend(v.to_be_bytes());
    }
    for v in &self.interfaces {
      out.extend(v.to_be_bytes());
    }
    put_members(&mut out, &self.fields);
    put_members(&mut out, &self.methods);
    put_attributes(&mut out, &self.attributes);
    out
  }

  fn add(&mut self, c: Const) -> Res<u16> {
    if let Some(at) = self.pool.iter().position(|p| *p == c) {
      return Ok(at as u16);
    }
    let wide = matches!(c, Const::Long(_) | Const::Double(_));
    let at = self.pool.len();
    if at + 2 > u16::MAX as usize {
      return Err("La clase no admite más constantes.".into());
    }
    self.pool.push(c);
    if wide {
      self.pool.push(Const::Empty);
    }
    Ok(at as u16)
  }

  pub fn utf8(&self, at: u16) -> String {
    match self.pool.get(at as usize) {
      Some(Const::Utf8(raw)) => decode_utf8(raw),
      _ => String::new(),
    }
  }

  pub fn class_name(&self, at: u16) -> String {
    match self.pool.get(at as usize) {
      Some(Const::Class(n)) => self.utf8(*n),
      _ => String::new(),
    }
  }

  pub fn name(&self) -> String {
    self.class_name(self.this)
  }

  /// Clase padre e interfaces, en ese orden.
  pub fn parents(&self) -> Vec<String> {
    std::iter::once(self.super_class)
      .chain(self.interfaces.iter().copied())
      .map(|i| self.class_name(i))
      .filter(|n| !n.is_empty())
      .collect()
  }

  /// Clase, nombre y descriptor de un campo o método usado por el código.
  pub fn member_ref(&self, at: u16) -> Option<(String, String, String)> {
    let (class, nt) = match self.pool.get(at as usize)? {
      Const::Field(c, n) | Const::Method(c, n) | Const::InterfaceMethod(c, n) => (self.class_name(*c), *n),
      Const::InvokeDynamic(_, n) | Const::Dynamic(_, n) => (String::new(), *n),
      _ => return None,
    };
    match self.pool.get(nt as usize)? {
      Const::NameType(n, d) => Some((class, self.utf8(*n), self.utf8(*d))),
      _ => None,
    }
  }

  fn load(&self, at: u16) -> Option<Value> {
    Some(match self.pool.get(at as usize)? {
      Const::Int(v) => Value::Int(*v),
      Const::Float(v) => Value::Float(f32::from_bits(*v)),
      Const::Long(v) => Value::Long(v.to_string()),
      Const::Double(v) => Value::Double(f64::from_bits(*v)),
      Const::Str(v) => Value::String(self.utf8(*v)),
      _ => return None,
    })
  }

  pub fn code(&self, method: usize) -> Option<Code> {
    let attr = self.methods.get(method)?.attributes.iter().find(|a| self.utf8(a.name) == "Code")?;
    Code::parse(&attr.data).ok()
  }

  fn set_code(&mut self, method: usize, code: Code) {
    let at = self.methods[method].attributes.iter().position(|a| {
      matches!(self.pool.get(a.name as usize), Some(Const::Utf8(raw)) if raw == b"Code")
    });
    if let Some(at) = at {
      self.methods[method].attributes[at].data = code.write();
    }
  }

  /// Constantes del método, por orden de aparición.
  pub fn constants(&self, code: &Code) -> Vec<(usize, Value)> {
    code
      .instructions()
      .iter()
      .filter_map(|i| {
        let b = &code.bytes[i.pc..i.pc + i.len];
        let v = match b[0] {
          0x02..=0x08 => Value::Int(b[0] as i32 - 3),
          0x09 | 0x0a => Value::Long((b[0] - 9).to_string()),
          0x0b..=0x0d => Value::Float((b[0] - 0x0b) as f32),
          0x0e | 0x0f => Value::Double((b[0] - 0x0e) as f64),
          0x10 => Value::Int(b[1] as i8 as i32),
          0x11 => Value::Int(i16::from_be_bytes([b[1], b[2]]) as i32),
          0x12 => self.load(b[1] as u16)?,
          0x13 | 0x14 => self.load(u16::from_be_bytes([b[1], b[2]]))?,
          _ => return None,
        };
        Some((i.pc, v))
      })
      .collect()
  }

  /// Instrucción más corta que pone `value` en la pila.
  fn push(&mut self, value: &Value) -> Res<Vec<u8>> {
    let ldc = |op: u8, at: u16| {
      if op == 0x12 && at < 256 {
        vec![0x12, at as u8]
      } else {
        let b = at.to_be_bytes();
        vec![op.max(0x13), b[0], b[1]]
      }
    };
    Ok(match value {
      Value::Int(v @ -1..=5) => vec![(v + 3) as u8],
      Value::Int(v) if i8::try_from(*v).is_ok() => vec![0x10, *v as i8 as u8],
      Value::Int(v) if i16::try_from(*v).is_ok() => {
        let b = (*v as i16).to_be_bytes();
        vec![0x11, b[0], b[1]]
      }
      Value::Int(v) => ldc(0x12, self.add(Const::Int(*v))?),
      Value::Float(v) if [0f32, 1.0, 2.0].iter().any(|k| k.to_bits() == v.to_bits()) => vec![0x0b + *v as u8],
      Value::Float(v) => ldc(0x12, self.add(Const::Float(v.to_bits()))?),
      Value::Double(v) if [0f64, 1.0].iter().any(|k| k.to_bits() == v.to_bits()) => vec![0x0e + *v as u8],
      Value::Double(v) => ldc(0x14, self.add(Const::Double(v.to_bits()))?),
      Value::Long(v) => match v.trim().parse::<i64>().map_err(|_| format!("«{v}» no es un número entero."))? {
        n @ 0..=1 => vec![9 + n as u8],
        n => ldc(0x14, self.add(Const::Long(n))?),
      },
      Value::String(v) => {
        let raw = encode_utf8(v);
        if raw.len() > u16::MAX as usize {
          return Err("Ese texto es demasiado largo.".into());
        }
        let text = self.add(Const::Utf8(raw))?;
        ldc(0x12, self.add(Const::Str(text))?)
      }
    })
  }

  /// Cambia constantes de un método: número de orden → valor nuevo.
  pub fn set_constants(&mut self, method: usize, changes: &BTreeMap<usize, Value>) -> Res<()> {
    let code = self.code(method).ok_or("Ese método no tiene código.")?;
    let list = self.constants(&code);
    let mut edits = BTreeMap::new();
    for (index, value) in changes {
      let (pc, old) = list.get(*index).ok_or("Esa constante ya no existe.")?;
      if !old.same_kind(value) {
        return Err("El valor nuevo no es del mismo tipo que el original.".into());
      }
      edits.insert(*pc, self.push(value)?);
    }
    let names: BTreeMap<u16, String> = self
      .pool
      .iter()
      .enumerate()
      .filter_map(|(i, c)| matches!(c, Const::Utf8(_)).then(|| (i as u16, self.utf8(i as u16))))
      .collect();
    self.set_code(method, code.rewrite(&edits, &|n| names.get(&n).cloned().unwrap_or_default())?);
    Ok(())
  }

  /// Hace que el método devuelva siempre `value` sin ejecutar nada más.
  /// `None` sirve para los que no devuelven nada.
  pub fn set_return(&mut self, method: usize, value: Option<&Value>) -> Res<()> {
    let mut code = self.code(method).ok_or("Ese método no tiene código.")?;
    let m = &self.methods[method];
    let (name, desc) = (self.utf8(m.name), self.utf8(m.desc));
    if name.starts_with('<') {
      return Err("Un constructor no se puede anular.".into());
    }
    let kind = desc.rsplit(')').next().unwrap_or("");
    let mut bytes = Vec::new();
    match (kind, value) {
      ("V", None) => bytes.push(0xb1),
      ("Z" | "B" | "C" | "S" | "I", Some(v @ Value::Int(_))) => {
        bytes.extend(self.push(v)?);
        bytes.push(0xac);
      }
      ("J", Some(v @ Value::Long(_))) => {
        bytes.extend(self.push(v)?);
        bytes.push(0xad);
      }
      ("F", Some(v @ Value::Float(_))) => {
        bytes.extend(self.push(v)?);
        bytes.push(0xae);
      }
      ("D", Some(v @ Value::Double(_))) => {
        bytes.extend(self.push(v)?);
        bytes.push(0xaf);
      }
      _ => return Err("Ese método no devuelve un valor de ese tipo.".into()),
    }
    code.bytes = bytes;
    code.max_stack = code.max_stack.max(2);
    code.exceptions.clear();
    // Sin saltos no hacen falta marcos, y las tablas de líneas ya no corresponden.
    code.attributes.clear();
    self.set_code(method, code);
    Ok(())
  }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Instruction {
  pub pc: usize,
  pub len: usize,
}

#[derive(Debug, Clone)]
pub struct Code {
  max_stack: u16,
  max_locals: u16,
  pub bytes: Vec<u8>,
  /// Inicio, fin, manejador y tipo.
  pub exceptions: Vec<[u16; 4]>,
  attributes: Vec<Attribute>,
}

const fn operands(op: u8) -> usize {
  match op {
    0x10 | 0x12 | 0x15..=0x19 | 0x36..=0x3a | 0xa9 | 0xbc => 1,
    0x11 | 0x13 | 0x14 | 0x84 | 0x99..=0xa8 | 0xb2..=0xb8 | 0xbb | 0xbd | 0xc0 | 0xc1 | 0xc6 | 0xc7 => 2,
    0xc5 => 3,
    0xb9 | 0xba | 0xc8 | 0xc9 => 4,
    _ => 0,
  }
}

pub fn read_i32(b: &[u8], at: usize) -> i32 {
  b.get(at..at + 4).map_or(0, |s| i32::from_be_bytes(s.try_into().unwrap()))
}

fn read_i16(b: &[u8], at: usize) -> i32 {
  b.get(at..at + 2).map_or(0, |s| i16::from_be_bytes(s.try_into().unwrap()) as i32)
}

impl Code {
  fn parse(data: &[u8]) -> Res<Self> {
    let mut r = Reader { data, at: 0 };
    let (max_stack, max_locals) = (r.u2()?, r.u2()?);
    let len = r.u4()? as usize;
    let bytes = r.take(len)?.to_vec();
    let n = r.u2()?;
    let exceptions = (0..n).map(|_| Ok([r.u2()?, r.u2()?, r.u2()?, r.u2()?])).collect::<Res<_>>()?;
    Ok(Self { max_stack, max_locals, bytes, exceptions, attributes: r.attributes()? })
  }

  fn write(&self) -> Vec<u8> {
    let mut out = Vec::with_capacity(self.bytes.len() + 64);
    out.extend(self.max_stack.to_be_bytes());
    out.extend(self.max_locals.to_be_bytes());
    out.extend((self.bytes.len() as u32).to_be_bytes());
    out.extend(&self.bytes);
    out.extend((self.exceptions.len() as u16).to_be_bytes());
    for v in self.exceptions.iter().flatten() {
      out.extend(v.to_be_bytes());
    }
    put_attributes(&mut out, &self.attributes);
    out
  }

  pub fn instructions(&self) -> Vec<Instruction> {
    let b = &self.bytes;
    let mut out = Vec::new();
    let mut pc = 0;
    while pc < b.len() {
      let len = match b[pc] {
        0xaa | 0xab => {
          let base = (pc + 4) & !3;
          let words = if b[pc] == 0xaa {
            3 + (read_i32(b, base + 8) as i64 - read_i32(b, base + 4) as i64 + 1).max(0) as usize
          } else {
            2 + 2 * read_i32(b, base + 4).max(0) as usize
          };
          base - pc + words * 4
        }
        0xc4 => if b.get(pc + 1) == Some(&0x84) { 6 } else { 4 },
        op => 1 + operands(op),
      };
      // Una instrucción cortada solo aparece en un archivo dañado.
      if len > b.len() - pc {
        break;
      }
      out.push(Instruction { pc, len });
      pc += len;
    }
    out
  }

  /// Destinos de salto de una instrucción (en `switch`, el primero es el caso por defecto).
  pub fn targets(&self, i: Instruction) -> Vec<usize> {
    let b = &self.bytes;
    let to = |d: i32| (i.pc as i64 + d as i64).max(0) as usize;
    match b[i.pc] {
      0x99..=0xa8 | 0xc6 | 0xc7 => vec![to(read_i16(b, i.pc + 1))],
      0xc8 | 0xc9 => vec![to(read_i32(b, i.pc + 1))],
      op @ (0xaa | 0xab) => {
        let base = (i.pc + 4) & !3;
        let first = if op == 0xaa { base + 12 } else { base + 12 };
        let step = if op == 0xaa { 4 } else { 8 };
        std::iter::once(base).chain((first..i.pc + i.len).step_by(step)).map(|at| to(read_i32(b, at))).collect()
      }
      _ => Vec::new(),
    }
  }

  /// Casos de un `switch`, en el mismo orden que sus destinos sin el de por defecto.
  pub fn switch_keys(&self, i: Instruction) -> Vec<i32> {
    let b = &self.bytes;
    let base = (i.pc + 4) & !3;
    match b[i.pc] {
      0xaa => (read_i32(b, base + 4)..=read_i32(b, base + 8)).collect(),
      0xab => (base + 8..i.pc + i.len).step_by(8).map(|at| read_i32(b, at)).collect(),
      _ => Vec::new(),
    }
  }

  /// Sustituye instrucciones completas y recoloca todo lo que apunta al código.
  fn rewrite(&self, edits: &BTreeMap<usize, Vec<u8>>, name_of: &dyn Fn(u16) -> String) -> Res<Self> {
    let list = self.instructions();
    // Posición nueva de cada instrucción. El relleno de los `switch` depende de ella.
    let mut map = BTreeMap::new();
    let mut at = 0usize;
    for i in &list {
      map.insert(i.pc, at);
      at += match (edits.get(&i.pc), self.bytes[i.pc]) {
        (Some(new), _) => new.len(),
        (None, 0xaa | 0xab) => ((at + 4) & !3) - at + (i.len - (((i.pc + 4) & !3) - i.pc)),
        _ => i.len,
      };
    }
    map.insert(self.bytes.len(), at);
    if at > u16::MAX as usize {
      return Err("El método quedaría demasiado largo.".into());
    }
    let moved = |pc: usize| map.get(&pc).copied().ok_or("El código tiene un salto que no se entiende.");
    let mut out: Vec<u8> = Vec::with_capacity(at);
    for i in &list {
      let here = out.len();
      if let Some(new) = edits.get(&i.pc) {
        out.extend(new);
        continue;
      }
      let raw = &self.bytes[i.pc..i.pc + i.len];
      let delta = |target: usize| moved(target).map(|t| t as i64 - here as i64);
      let targets = self.targets(*i);
      match raw[0] {
        0x99..=0xa8 | 0xc6 | 0xc7 => {
          let d = i16::try_from(delta(targets[0])?).map_err(|_| "Un salto quedaría demasiado lejos.")?;
          out.push(raw[0]);
          out.extend(d.to_be_bytes());
        }
        0xc8 | 0xc9 => {
          out.push(raw[0]);
          out.extend((delta(targets[0])? as i32).to_be_bytes());
        }
        op @ (0xaa | 0xab) => {
          out.push(op);
          while out.len() % 4 != 0 {
            out.push(0);
          }
          let base = (i.pc + 4) & !3;
          out.extend((delta(targets[0])? as i32).to_be_bytes());
          if op == 0xaa {
            out.extend(&self.bytes[base + 4..base + 12]);
            for t in &targets[1..] {
              out.extend((delta(*t)? as i32).to_be_bytes());
            }
          } else {
            out.extend(&self.bytes[base + 4..base + 8]);
            for (t, key) in targets[1..].iter().zip(self.switch_keys(*i)) {
              out.extend(key.to_be_bytes());
              out.extend((delta(*t)? as i32).to_be_bytes());
            }
          }
        }
        _ => out.extend(raw),
      }
    }
    let mut attributes = Vec::new();
    for a in &self.attributes {
      let data = match name_of(a.name).as_str() {
        "StackMapTable" => move_frames(&a.data, &moved)?,
        "LineNumberTable" => {
          let mut r = Reader { data: &a.data, at: 0 };
          let n = r.u2()?;
          let mut data = n.to_be_bytes().to_vec();
          for _ in 0..n {
            data.extend((moved(r.u2()? as usize)? as u16).to_be_bytes());
            data.extend(r.u2()?.to_be_bytes());
          }
          data
        }
        "LocalVariableTable" | "LocalVariableTypeTable" => {
          let mut r = Reader { data: &a.data, at: 0 };
          let n = r.u2()?;
          let mut data = n.to_be_bytes().to_vec();
          for _ in 0..n {
            let (start, len) = (r.u2()? as usize, r.u2()? as usize);
            let new = moved(start)?;
            data.extend((new as u16).to_be_bytes());
            data.extend(((moved(start + len)? - new) as u16).to_be_bytes());
            data.extend(r.take(6)?);
          }
          data
        }
        // Lo demás (anotaciones) no afecta a la ejecución y apuntaría mal.
        _ => continue,
      };
      attributes.push(Attribute { name: a.name, data });
    }
    let exceptions = self
      .exceptions
      .iter()
      .map(|[a, b, c, kind]| {
        Ok([moved(*a as usize)? as u16, moved(*b as usize)? as u16, moved(*c as usize)? as u16, *kind])
      })
      .collect::<Res<_>>()?;
    Ok(Self { max_stack: self.max_stack, max_locals: self.max_locals, bytes: out, exceptions, attributes })
  }

  /// Inicio de cada bloque: destinos de salto y manejadores de excepciones.
  pub fn labels(&self) -> BTreeSet<usize> {
    let mut out: BTreeSet<usize> = self.instructions().iter().flat_map(|i| self.targets(*i)).collect();
    out.extend(self.exceptions.iter().map(|e| e[2] as usize));
    out
  }
}

/// Recoloca los marcos del verificador: cada uno guarda la distancia al anterior.
fn move_frames(data: &[u8], moved: &dyn Fn(usize) -> Result<usize, &'static str>) -> Res<Vec<u8>> {
  let mut r = Reader { data, at: 0 };
  let n = r.u2()?;
  let mut out = n.to_be_bytes().to_vec();
  let (mut old, mut new) = (-1i64, -1i64);
  let types = |r: &mut Reader, out: &mut Vec<u8>, n: usize| -> Res<()> {
    for _ in 0..n {
      let tag = r.u1()?;
      out.push(tag);
      match tag {
        7 => out.extend(r.u2()?.to_be_bytes()),
        // «Sin inicializar»: apunta a la instrucción `new`.
        8 => out.extend((moved(r.u2()? as usize)? as u16).to_be_bytes()),
        _ => {}
      }
    }
    Ok(())
  };
  for _ in 0..n {
    let kind = r.u1()?;
    let delta = match kind {
      0..=63 => kind as i64,
      64..=127 => kind as i64 - 64,
      247..=255 => r.u2()? as i64,
      _ => return Err("El código tiene un marco que no se entiende.".into()),
    };
    old += delta + 1;
    let target = moved(old as usize)? as i64;
    let step = target - new - 1;
    new = target;
    let wide = (step as u16).to_be_bytes();
    match kind {
      0..=63 | 251 if step < 64 => out.push(step as u8),
      0..=63 | 251 => out.extend([251, wide[0], wide[1]]),
      64..=127 | 247 => {
        if step < 64 {
          out.push(64 + step as u8);
        } else {
          out.extend([247, wide[0], wide[1]]);
        }
        types(&mut r, &mut out, 1)?;
      }
      248..=250 => out.extend([kind, wide[0], wide[1]]),
      252..=254 => {
        out.extend([kind, wide[0], wide[1]]);
        types(&mut r, &mut out, kind as usize - 251)?;
      }
      _ => {
        out.extend([255, wide[0], wide[1]]);
        for _ in 0..2 {
          let count = r.u2()?;
          out.extend(count.to_be_bytes());
          types(&mut r, &mut out, count as usize)?;
        }
      }
    }
  }
  Ok(out)
}

#[cfg(test)]
pub mod tests {
  use super::*;

  /// Clase mínima `T` con un método `m` y el código dado.
  pub fn sample(desc: &str, bytes: Vec<u8>, frames: Option<Vec<u8>>, extra: Vec<Const>) -> ClassFile {
    let mut pool = vec![Const::Empty];
    for t in ["T", "java/lang/Object", "m", desc, "Code", "StackMapTable"] {
      pool.push(Const::Utf8(t.as_bytes().to_vec()));
    }
    pool.extend([Const::Class(1), Const::Class(2)]);
    pool.extend(extra);
    let code = Code {
      max_stack: 4,
      max_locals: 4,
      bytes,
      exceptions: vec![],
      attributes: frames.into_iter().map(|data| Attribute { name: 6, data }).collect(),
    };
    ClassFile {
      version: [0, 0, 0, 65],
      pool,
      access: 0x21,
      this: 7,
      super_class: 8,
      interfaces: vec![],
      fields: vec![],
      methods: vec![Member { access: 9, name: 3, desc: 4, attributes: vec![Attribute { name: 5, data: code.write() }] }],
      attributes: vec![],
    }
  }

  fn change(c: &mut ClassFile, at: usize, v: Value) {
    c.set_constants(0, &BTreeMap::from([(at, v)])).unwrap();
  }

  #[test]
  fn survives_a_round_trip() {
    let c = sample("()I", vec![0x04, 0xac], None, vec![Const::Long(7), Const::Empty, Const::Float(1)]);
    let raw = c.write();
    let back = ClassFile::parse(&raw).unwrap();
    assert_eq!(back.write(), raw);
    assert_eq!((back.name(), back.parents()), ("T".into(), vec!["java/lang/Object".into()]));
    assert!(ClassFile::parse(&raw[..raw.len() - 3]).is_err());
    assert!(ClassFile::parse(b"hola").is_err());
  }

  #[test]
  fn java_text_with_accents_emoji_and_nul() {
    for t in ["hola", "ñandú €", "🐑 oveja", "a\0b"] {
      assert_eq!(decode_utf8(&encode_utf8(t)), t);
    }
    assert_eq!(encode_utf8("\0"), [0xc0, 0x80]);
  }

  #[test]
  fn growing_a_constant_moves_jumps_and_frames() {
    // if (arg == 0) return 1; return 2;
    let bytes = vec![0x1a, 0x9a, 0x00, 0x05, 0x04, 0xac, 0x05, 0xac];
    let mut c = sample("(I)I", bytes, Some(vec![0, 1, 6]), vec![]);
    let list = |c: &ClassFile| c.constants(&c.code(0).unwrap()).into_iter().map(|(_, v)| v).collect::<Vec<_>>();
    assert_eq!(list(&c), [Value::Int(1), Value::Int(2)]);
    change(&mut c, 0, Value::Int(1_000_000));
    let code = c.code(0).unwrap();
    assert_eq!(list(&c), [Value::Int(1_000_000), Value::Int(2)]);
    let jump = code.instructions()[1];
    let target = code.targets(jump)[0];
    assert_eq!(code.bytes[target], 0x05);
    assert_eq!(code.attributes[0].data, [0, 1, target as u8]);
    // Volver al original deja el mismo código.
    change(&mut c, 0, Value::Int(1));
    assert_eq!(c.code(0).unwrap().bytes, [0x1a, 0x9a, 0x00, 0x05, 0x04, 0xac, 0x05, 0xac]);
  }

  #[test]
  fn switch_padding_is_recomputed() {
    // iconst_1; pop; iload_0; tableswitch(0..1) → default 28, 24, 26
    let mut bytes = vec![0x04, 0x57, 0x1a, 0xaa];
    for v in [25i32, 0, 1, 21, 23] {
      bytes.extend(v.to_be_bytes());
    }
    bytes.extend([0x03, 0xac, 0x04, 0xac, 0x05, 0xac]);
    let mut c = sample("(I)I", bytes, None, vec![]);
    change(&mut c, 0, Value::Int(100));
    let code = c.code(0).unwrap();
    let sw = code.instructions()[3];
    assert_eq!(code.bytes[sw.pc], 0xaa);
    let ops: Vec<u8> = code.targets(sw).iter().map(|t| code.bytes[*t]).collect();
    assert_eq!(ops, [0x05, 0x03, 0x04]);
    assert_eq!(code.switch_keys(sw), [0, 1]);
  }

  #[test]
  fn long_distances_use_wide_frames() {
    let mut bytes = vec![0x1a, 0x9a, 0, 0, 0x04];
    bytes.extend(vec![0x00; 60]);
    bytes.extend([0xac, 0x05, 0xac]);
    let target = bytes.len() - 2;
    bytes[2..4].copy_from_slice(&((target - 1) as i16).to_be_bytes());
    let mut c = sample("(I)I", bytes, Some(vec![0, 1, 251, 0, target as u8]), vec![]);
    change(&mut c, 0, Value::Int(300));
    assert_eq!(c.code(0).unwrap().attributes[0].data, [0, 1, 251, 0, target as u8 + 2]);
  }

  #[test]
  fn fixed_results_respect_the_type() {
    let mut c = sample("()Z", vec![0x03, 0xac], None, vec![]);
    c.set_return(0, Some(&Value::Int(1))).unwrap();
    assert_eq!(c.code(0).unwrap().bytes, [0x04, 0xac]);
    assert!(c.set_return(0, None).is_err());
    assert!(c.set_return(0, Some(&Value::Float(1.0))).is_err());
    let mut v = sample("()V", vec![0x00, 0xb1], None, vec![]);
    v.set_return(0, None).unwrap();
    assert_eq!(v.code(0).unwrap().bytes, [0xb1]);
  }

  #[test]
  fn negative_zero_and_other_types() {
    let mut c = sample("()F", vec![0x0b, 0xae], None, vec![]);
    change(&mut c, 0, Value::Float(-0.0));
    assert!(matches!(c.constants(&c.code(0).unwrap())[0].1, Value::Float(v) if v.is_sign_negative()));
    assert!(c.set_constants(0, &BTreeMap::from([(0, Value::Int(1))])).is_err());
    assert!(c.set_constants(0, &BTreeMap::from([(5, Value::Float(1.0))])).is_err());
  }
}
