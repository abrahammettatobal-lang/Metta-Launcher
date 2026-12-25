//! Lector y escritor de NBT, el formato binario de `level.dat` y `servers.dat`.

use flate2::read::{GzDecoder, ZlibDecoder};
use flate2::write::GzEncoder;
use flate2::Compression;
use std::io::{Read, Write};
use std::path::Path;

#[derive(Debug, Clone, PartialEq)]
pub enum Tag {
  Byte(i8),
  Short(i16),
  Int(i32),
  Long(i64),
  Float(f32),
  Double(f64),
  ByteArray(Vec<i8>),
  String(String),
  List(Vec<Tag>),
  Compound(Compound),
  IntArray(Vec<i32>),
  LongArray(Vec<i64>),
}

/// Compuesto NBT. Conserva el orden de las claves para no desordenar archivos ajenos.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct Compound(Vec<(String, Tag)>);

impl Compound {
  pub fn new() -> Self {
    Self::default()
  }

  pub fn get(&self, key: &str) -> Option<&Tag> {
    self.0.iter().find(|(k, _)| k == key).map(|(_, v)| v)
  }

  pub fn get_mut(&mut self, key: &str) -> Option<&mut Tag> {
    self.0.iter_mut().find(|(k, _)| k == key).map(|(_, v)| v)
  }

  pub fn set(&mut self, key: &str, value: Tag) {
    match self.get_mut(key) {
      Some(slot) => *slot = value,
      None => self.0.push((key.to_string(), value)),
    }
  }

  pub fn remove(&mut self, key: &str) -> Option<Tag> {
    let at = self.0.iter().position(|(k, _)| k == key)?;
    Some(self.0.remove(at).1)
  }

  /// Cambia el nombre sin moverlo de sitio.
  pub fn rename(&mut self, from: &str, to: &str) -> bool {
    let found = self.0.iter_mut().find(|(k, _)| k == from);
    found.map(|(k, _)| *k = to.to_string()).is_some()
  }

  pub fn entries(&self) -> impl Iterator<Item = (&str, &Tag)> {
    self.0.iter().map(|(k, v)| (k.as_str(), v))
  }

  pub fn len(&self) -> usize {
    self.0.len()
  }

  pub fn is_empty(&self) -> bool {
    self.0.is_empty()
  }

  /// Baja por compuestos anidados: `path(&["Data", "Version"])`.
  pub fn path(&self, keys: &[&str]) -> Option<&Tag> {
    let (last, parents) = keys.split_last()?;
    let mut cur = self;
    for key in parents {
      cur = cur.get(key)?.as_compound()?;
    }
    cur.get(last)
  }
}

impl Tag {
  pub fn as_compound(&self) -> Option<&Compound> {
    match self {
      Tag::Compound(c) => Some(c),
      _ => None,
    }
  }

  pub fn as_compound_mut(&mut self) -> Option<&mut Compound> {
    match self {
      Tag::Compound(c) => Some(c),
      _ => None,
    }
  }

  pub fn as_str(&self) -> Option<&str> {
    match self {
      Tag::String(s) => Some(s),
      _ => None,
    }
  }

  pub fn as_i64(&self) -> Option<i64> {
    match self {
      Tag::Byte(v) => Some(*v as i64),
      Tag::Short(v) => Some(*v as i64),
      Tag::Int(v) => Some(*v as i64),
      Tag::Long(v) => Some(*v),
      _ => None,
    }
  }

  pub fn as_bool(&self) -> Option<bool> {
    self.as_i64().map(|v| v != 0)
  }

  pub fn as_list(&self) -> Option<&[Tag]> {
    match self {
      Tag::List(v) => Some(v),
      _ => None,
    }
  }

  fn id(&self) -> u8 {
    match self {
      Tag::Byte(_) => 1,
      Tag::Short(_) => 2,
      Tag::Int(_) => 3,
      Tag::Long(_) => 4,
      Tag::Float(_) => 5,
      Tag::Double(_) => 6,
      Tag::ByteArray(_) => 7,
      Tag::String(_) => 8,
      Tag::List(_) => 9,
      Tag::Compound(_) => 10,
      Tag::IntArray(_) => 11,
      Tag::LongArray(_) => 12,
    }
  }
}

/// Documento completo: el nombre de la raíz casi siempre está vacío.
#[derive(Debug, Clone, PartialEq)]
pub struct Document {
  pub name: String,
  pub root: Compound,
}

const MAX_DEPTH: usize = 512;
/// Tope de memoria al descomprimir: un archivo dañado no debe agotar la RAM.
const MAX_BYTES: u64 = 256 * 1024 * 1024;

struct Reader<'a> {
  buf: &'a [u8],
  at: usize,
}

impl<'a> Reader<'a> {
  fn take(&mut self, n: usize) -> Result<&'a [u8], String> {
    let end = self
      .at
      .checked_add(n)
      .filter(|e| *e <= self.buf.len())
      .ok_or("Archivo NBT incompleto.")?;
    let out = &self.buf[self.at..end];
    self.at = end;
    Ok(out)
  }

  fn array<const N: usize>(&mut self) -> Result<[u8; N], String> {
    Ok(self.take(N)?.try_into().expect("take devuelve N bytes"))
  }

  fn u8(&mut self) -> Result<u8, String> {
    Ok(self.take(1)?[0])
  }

  fn i32(&mut self) -> Result<i32, String> {
    Ok(i32::from_be_bytes(self.array()?))
  }

  fn len(&mut self) -> Result<usize, String> {
    let n = self.i32()?;
    usize::try_from(n).map_err(|_| "Longitud NBT negativa.".to_string())
  }

  fn string(&mut self) -> Result<String, String> {
    let n = u16::from_be_bytes(self.array()?) as usize;
    Ok(decode_mutf8(self.take(n)?))
  }

  fn tag(&mut self, id: u8, depth: usize) -> Result<Tag, String> {
    if depth > MAX_DEPTH {
      return Err("NBT con demasiados niveles.".into());
    }
    Ok(match id {
      1 => Tag::Byte(self.u8()? as i8),
      2 => Tag::Short(i16::from_be_bytes(self.array()?)),
      3 => Tag::Int(self.i32()?),
      4 => Tag::Long(i64::from_be_bytes(self.array()?)),
      5 => Tag::Float(f32::from_be_bytes(self.array()?)),
      6 => Tag::Double(f64::from_be_bytes(self.array()?)),
      7 => {
        let n = self.len()?;
        Tag::ByteArray(self.take(n)?.iter().map(|b| *b as i8).collect())
      }
      8 => Tag::String(self.string()?),
      9 => {
        let item = self.u8()?;
        let n = self.i32()?.max(0) as usize;
        if item == 0 && n > 0 {
          return Err("Lista NBT sin tipo.".into());
        }
        // La capacidad no sale de `n`: podría ser un número absurdo en un archivo dañado.
        let mut out = Vec::new();
        for _ in 0..n {
          out.push(self.tag(item, depth + 1)?);
        }
        Tag::List(out)
      }
      10 => Tag::Compound(self.compound(depth + 1)?),
      11 => {
        let n = self.len()?;
        let raw = self.take(n.checked_mul(4).ok_or("Longitud NBT no válida.")?)?;
        Tag::IntArray(
          raw
            .chunks_exact(4)
            .map(|c| i32::from_be_bytes(c.try_into().unwrap()))
            .collect(),
        )
      }
      12 => {
        let n = self.len()?;
        let raw = self.take(n.checked_mul(8).ok_or("Longitud NBT no válida.")?)?;
        Tag::LongArray(
          raw
            .chunks_exact(8)
            .map(|c| i64::from_be_bytes(c.try_into().unwrap()))
            .collect(),
        )
      }
      other => return Err(format!("Etiqueta NBT desconocida: {other}")),
    })
  }

  fn compound(&mut self, depth: usize) -> Result<Compound, String> {
    let mut out = Compound::new();
    loop {
      let id = self.u8()?;
      if id == 0 {
        return Ok(out);
      }
      let key = self.string()?;
      let value = self.tag(id, depth)?;
      out.0.push((key, value));
    }
  }
}

/// Java guarda las cadenas en «UTF-8 modificado»: los emojis van como pares sustitutos.
fn decode_mutf8(raw: &[u8]) -> String {
  if let Ok(s) = std::str::from_utf8(raw) {
    return s.to_string();
  }
  let mut units: Vec<u16> = Vec::with_capacity(raw.len());
  let mut i = 0;
  while i < raw.len() {
    let b = raw[i];
    let cont = |k: usize| raw.get(i + k).map(|c| (*c & 0x3f) as u16);
    if b & 0x80 == 0 {
      units.push(b as u16);
      i += 1;
    } else if b & 0xe0 == 0xc0 {
      units.push(((b as u16 & 0x1f) << 6) | cont(1).unwrap_or(0));
      i += 2;
    } else if b & 0xf0 == 0xe0 {
      units.push(((b as u16 & 0x0f) << 12) | (cont(1).unwrap_or(0) << 6) | cont(2).unwrap_or(0));
      i += 3;
    } else {
      units.push(0xfffd);
      i += 1;
    }
  }
  String::from_utf16_lossy(&units)
}

fn encode_mutf8(s: &str) -> Vec<u8> {
  let mut out = Vec::with_capacity(s.len());
  for u in s.encode_utf16() {
    match u {
      0x0001..=0x007f => out.push(u as u8),
      0x0000 | 0x0080..=0x07ff => {
        out.push(0xc0 | (u >> 6) as u8);
        out.push(0x80 | (u & 0x3f) as u8);
      }
      _ => {
        out.push(0xe0 | (u >> 12) as u8);
        out.push(0x80 | ((u >> 6) & 0x3f) as u8);
        out.push(0x80 | (u & 0x3f) as u8);
      }
    }
  }
  out
}

fn write_string(out: &mut Vec<u8>, s: &str) -> Result<(), String> {
  let raw = encode_mutf8(s);
  let n = u16::try_from(raw.len()).map_err(|_| "Texto demasiado largo para NBT.".to_string())?;
  out.extend_from_slice(&n.to_be_bytes());
  out.extend_from_slice(&raw);
  Ok(())
}

fn write_len(out: &mut Vec<u8>, n: usize) -> Result<(), String> {
  let n = i32::try_from(n).map_err(|_| "Lista NBT demasiado larga.".to_string())?;
  out.extend_from_slice(&n.to_be_bytes());
  Ok(())
}

fn write_tag(out: &mut Vec<u8>, tag: &Tag) -> Result<(), String> {
  match tag {
    Tag::Byte(v) => out.push(*v as u8),
    Tag::Short(v) => out.extend_from_slice(&v.to_be_bytes()),
    Tag::Int(v) => out.extend_from_slice(&v.to_be_bytes()),
    Tag::Long(v) => out.extend_from_slice(&v.to_be_bytes()),
    Tag::Float(v) => out.extend_from_slice(&v.to_be_bytes()),
    Tag::Double(v) => out.extend_from_slice(&v.to_be_bytes()),
    Tag::ByteArray(v) => {
      write_len(out, v.len())?;
      out.extend(v.iter().map(|b| *b as u8));
    }
    Tag::String(s) => write_string(out, s)?,
    Tag::List(items) => {
      let id = items.first().map(Tag::id).unwrap_or(0);
      if items.iter().any(|t| t.id() != id) {
        return Err("Una lista NBT no puede mezclar tipos.".into());
      }
      out.push(id);
      write_len(out, items.len())?;
      for item in items {
        write_tag(out, item)?;
      }
    }
    Tag::Compound(c) => write_compound(out, c)?,
    Tag::IntArray(v) => {
      write_len(out, v.len())?;
      for n in v {
        out.extend_from_slice(&n.to_be_bytes());
      }
    }
    Tag::LongArray(v) => {
      write_len(out, v.len())?;
      for n in v {
        out.extend_from_slice(&n.to_be_bytes());
      }
    }
  }
  Ok(())
}

fn write_compound(out: &mut Vec<u8>, c: &Compound) -> Result<(), String> {
  for (key, value) in &c.0 {
    out.push(value.id());
    write_string(out, key)?;
    write_tag(out, value)?;
  }
  out.push(0);
  Ok(())
}

impl Document {
  pub fn parse(raw: &[u8]) -> Result<Self, String> {
    let mut r = Reader { buf: raw, at: 0 };
    if r.u8()? != 10 {
      return Err("El archivo no es NBT.".into());
    }
    let name = r.string()?;
    let root = r.compound(0)?;
    Ok(Document { name, root })
  }

  /// Acepta NBT sin comprimir, gzip o zlib.
  pub fn parse_any(raw: &[u8]) -> Result<Self, String> {
    let inflated = match raw {
      [0x1f, 0x8b, ..] => read_limited(GzDecoder::new(raw))?,
      [0x78, ..] => read_limited(ZlibDecoder::new(raw))?,
      _ => return Self::parse(raw),
    };
    Self::parse(&inflated)
  }

  pub fn read_file(path: &Path) -> Result<Self, String> {
    let raw = std::fs::read(path).map_err(|e| format!("No se pudo leer {}: {e}", path.display()))?;
    Self::parse_any(&raw)
  }

  pub fn to_bytes(&self) -> Result<Vec<u8>, String> {
    let mut out = vec![10];
    write_string(&mut out, &self.name)?;
    write_compound(&mut out, &self.root)?;
    Ok(out)
  }

  /// Escribe en un temporal y renombra: un corte de luz no deja el mundo a medias.
  pub fn write_file(&self, path: &Path, gzip: bool) -> Result<(), String> {
    let mut data = self.to_bytes()?;
    if gzip {
      let mut enc = GzEncoder::new(Vec::new(), Compression::default());
      enc.write_all(&data).map_err(|e| e.to_string())?;
      data = enc.finish().map_err(|e| e.to_string())?;
    }
    crate::paths::write_atomic(path, &data)
  }
}

fn read_limited(reader: impl Read) -> Result<Vec<u8>, String> {
  let mut out = Vec::new();
  reader
    .take(MAX_BYTES + 1)
    .read_to_end(&mut out)
    .map_err(|e| format!("NBT comprimido dañado: {e}"))?;
  if out.len() as u64 > MAX_BYTES {
    return Err("El archivo NBT es demasiado grande.".into());
  }
  Ok(out)
}

#[cfg(test)]
mod tests {
  use super::*;

  fn sample() -> Document {
    let mut inner = Compound::new();
    inner.set("LevelName", Tag::String("Mundo ñ 🎮".into()));
    inner.set("hardcore", Tag::Byte(1));
    inner.set("short", Tag::Short(-300));
    inner.set("GameType", Tag::Int(2));
    inner.set("LastPlayed", Tag::Long(1_766_600_000_000));
    inner.set("float", Tag::Float(1.5));
    inner.set("BorderSize", Tag::Double(59_999_968.0));
    inner.set("bytes", Tag::ByteArray(vec![-1, 0, 1]));
    inner.set("ints", Tag::IntArray(vec![i32::MIN, 7]));
    inner.set("longs", Tag::LongArray(vec![i64::MAX]));
    inner.set("list", Tag::List(vec![Tag::Int(1), Tag::Int(2)]));
    inner.set("empty", Tag::List(vec![]));
    let mut root = Compound::new();
    root.set("Data", Tag::Compound(inner));
    Document { name: String::new(), root }
  }

  #[test]
  fn round_trips_every_tag() {
    let doc = sample();
    assert_eq!(Document::parse(&doc.to_bytes().unwrap()).unwrap(), doc);
  }

  #[test]
  fn reads_gzip_zlib_and_plain() {
    let doc = sample();
    let raw = doc.to_bytes().unwrap();
    let mut gz = GzEncoder::new(Vec::new(), Compression::fast());
    gz.write_all(&raw).unwrap();
    let mut zl = flate2::write::ZlibEncoder::new(Vec::new(), Compression::fast());
    zl.write_all(&raw).unwrap();
    assert_eq!(Document::parse_any(&raw).unwrap(), doc);
    assert_eq!(Document::parse_any(&gz.finish().unwrap()).unwrap(), doc);
    assert_eq!(Document::parse_any(&zl.finish().unwrap()).unwrap(), doc);
  }

  #[test]
  fn emoji_uses_java_surrogates() {
    let raw = encode_mutf8("🎮");
    assert_eq!(raw.len(), 6);
    assert_eq!(decode_mutf8(&raw), "🎮");
    assert_eq!(encode_mutf8("\0"), vec![0xc0, 0x80]);
  }

  #[test]
  fn damaged_files_fail_without_panicking() {
    let raw = sample().to_bytes().unwrap();
    for cut in 0..raw.len() {
      assert!(Document::parse(&raw[..cut]).is_err(), "corte en {cut}");
    }
    // Lista de enteros que dice tener 2 000 millones de elementos.
    let huge = [10, 0, 0, 11, 0, 1, b'a', 0x7f, 0xff, 0xff, 0xff];
    assert!(Document::parse(&huge).is_err());
  }

  #[test]
  fn mixed_lists_are_rejected() {
    let mut root = Compound::new();
    root.set("x", Tag::List(vec![Tag::Int(1), Tag::Byte(1)]));
    assert!(Document { name: String::new(), root }.to_bytes().is_err());
  }

  #[test]
  fn compound_paths_and_edits() {
    let mut doc = sample();
    assert_eq!(doc.root.path(&["Data", "GameType"]).and_then(Tag::as_i64), Some(2));
    assert!(doc.root.path(&["Data", "nada", "x"]).is_none());
    let data = doc.root.get_mut("Data").unwrap().as_compound_mut().unwrap();
    let before = data.len();
    data.set("GameType", Tag::Int(0));
    assert_eq!(data.len(), before);
    assert_eq!(data.remove("hardcore"), Some(Tag::Byte(1)));
    assert_eq!(data.len(), before - 1);
  }
}
