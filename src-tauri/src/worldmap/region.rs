//! Archivos de región (`r.X.Z.mca` y los antiguos `.mcr`): 32×32 chunks comprimidos.

use crate::nbt::Document;
use flate2::read::{GzDecoder, ZlibDecoder};
use std::io::Read;
use std::path::{Path, PathBuf};

const SECTOR: usize = 4096;
/// Un chunk descomprimido enorme solo puede ser un archivo dañado o malicioso.
const MAX_CHUNK: u64 = 64 * 1024 * 1024;

pub struct Region {
  raw: Vec<u8>,
  dir: PathBuf,
  pub x: i32,
  pub z: i32,
}

/// Coordenadas de `r.-1.2.mca`.
pub fn parse_name(name: &str) -> Option<(i32, i32)> {
  let mut parts = name.split('.');
  if parts.next()? != "r" {
    return None;
  }
  let (x, z) = (parts.next()?.parse().ok()?, parts.next()?.parse().ok()?);
  (matches!(parts.next(), Some("mca" | "mcr")) && parts.next().is_none()).then_some((x, z))
}

/// Regiones con contenido. Si hay `.mca`, los `.mcr` son restos de la conversión.
pub fn list(dir: &Path) -> Vec<(i32, i32, PathBuf)> {
  let mut out: Vec<(i32, i32, PathBuf)> = Vec::new();
  for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
    let path = entry.path();
    let Some((x, z)) = path.file_name().and_then(|n| parse_name(&n.to_string_lossy())) else {
      continue;
    };
    if entry.metadata().map(|m| m.len() > 2 * SECTOR as u64).unwrap_or(false) {
      out.push((x, z, path));
    }
  }
  if out.iter().any(|(_, _, p)| p.extension().is_some_and(|e| e == "mca")) {
    out.retain(|(_, _, p)| p.extension().is_some_and(|e| e == "mca"));
  }
  out.sort_by_key(|(x, z, _)| (*z, *x));
  out
}

impl Region {
  pub fn open(path: &Path) -> Result<Self, String> {
    let name = path.file_name().unwrap_or_default().to_string_lossy().to_string();
    let (x, z) = parse_name(&name).ok_or_else(|| format!("{name} no es un archivo de región."))?;
    let raw = std::fs::read(path).map_err(|e| format!("No se pudo leer {name}: {e}"))?;
    Ok(Region { raw, dir: path.parent().unwrap_or(Path::new("")).to_path_buf(), x, z })
  }

  /// Zona del archivo donde está el chunk, con su cabecera de cinco bytes.
  fn slot(&self, cx: usize, cz: usize) -> Option<&[u8]> {
    let at = 4 * (cx + cz * 32);
    let entry = self.raw.get(at..at + 4)?;
    let start = u32::from_be_bytes([0, entry[0], entry[1], entry[2]]) as usize * SECTOR;
    if start < 2 * SECTOR {
      return None;
    }
    let len = u32::from_be_bytes(self.raw.get(start..start + 4)?.try_into().ok()?) as usize;
    if len == 0 {
      return None;
    }
    self.raw.get(start + 4..start + 4 + len)
  }

  pub fn has(&self, cx: usize, cz: usize) -> bool {
    self.slot(cx, cz).is_some()
  }

  /// `None` si no existe; `Err` si está dañado.
  pub fn chunk(&self, cx: usize, cz: usize) -> Option<Result<Document, String>> {
    let slot = self.slot(cx, cz)?;
    let (kind, body) = (slot[0], &slot[1..]);
    // Los chunks de más de 1 MB van en su propio archivo.
    let external;
    let body = if kind & 0x80 != 0 {
      let name = format!("c.{}.{}.mcc", self.x * 32 + cx as i32, self.z * 32 + cz as i32);
      external = std::fs::read(self.dir.join(name)).ok()?;
      &external[..]
    } else {
      body
    };
    let mut out = Vec::with_capacity(body.len() * 6);
    let read = match kind & 0x7f {
      1 => GzDecoder::new(body).take(MAX_CHUNK).read_to_end(&mut out),
      2 => ZlibDecoder::new(body).take(MAX_CHUNK).read_to_end(&mut out),
      3 => {
        out.extend_from_slice(body);
        Ok(0)
      }
      other => return Some(Err(format!("Compresión desconocida ({other})."))),
    };
    Some(read.map_err(|e| e.to_string()).and_then(|_| Document::parse(&out)))
  }
}

#[cfg(test)]
pub mod tests {
  use super::*;
  use crate::nbt::{Compound, Tag};
  use std::io::Write;

  /// Crea un archivo de región con esos chunks.
  pub fn write_region(path: &Path, chunks: &[(usize, usize, Compound)]) {
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    let mut raw = vec![0u8; 2 * SECTOR];
    for (cx, cz, root) in chunks {
      let doc = Document { name: String::new(), root: root.clone() };
      let mut z = flate2::write::ZlibEncoder::new(Vec::new(), flate2::Compression::fast());
      z.write_all(&doc.to_bytes().unwrap()).unwrap();
      let body = z.finish().unwrap();
      let sector = raw.len() / SECTOR;
      raw.extend((body.len() as u32 + 1).to_be_bytes());
      raw.push(2);
      raw.extend(&body);
      raw.resize(raw.len().div_ceil(SECTOR) * SECTOR, 0);
      let count = raw.len() / SECTOR - sector;
      let at = 4 * (cx + cz * 32);
      raw[at..at + 4].copy_from_slice(&((sector as u32) << 8 | count as u32).to_be_bytes());
    }
    std::fs::write(path, raw).unwrap();
  }

  fn tmp() -> PathBuf {
    std::env::temp_dir().join(format!("metta-region-{}", uuid::Uuid::new_v4()))
  }

  #[test]
  fn names_are_strict() {
    assert_eq!(parse_name("r.-1.2.mca"), Some((-1, 2)));
    assert_eq!(parse_name("r.0.0.mcr"), Some((0, 0)));
    for bad in ["r.1.mca", "c.1.2.mca", "r.1.2.mca.bak", "r.a.2.mca", "level.dat"] {
      assert_eq!(parse_name(bad), None, "{bad}");
    }
  }

  #[test]
  fn reads_back_what_is_written() {
    let dir = tmp();
    let path = dir.join("r.-1.0.mca");
    let mut c = Compound::new();
    c.set("xPos", Tag::Int(-5));
    write_region(&path, &[(27, 3, c)]);
    let r = Region::open(&path).unwrap();
    assert!(r.has(27, 3) && !r.has(0, 0) && r.chunk(0, 0).is_none());
    assert_eq!(r.chunk(27, 3).unwrap().unwrap().root.get("xPos"), Some(&Tag::Int(-5)));
    assert_eq!(list(&dir).len(), 1);
    std::fs::remove_dir_all(dir).unwrap();
  }

  #[test]
  fn damaged_files_do_not_panic() {
    let dir = tmp();
    let path = dir.join("r.0.0.mca");
    write_region(&path, &[(0, 0, Compound::new())]);
    let mut raw = std::fs::read(&path).unwrap();
    for b in raw[2 * SECTOR + 5..].iter_mut() {
      *b ^= 0x5a;
    }
    raw[4..8].copy_from_slice(&[0xff, 0xff, 0xff, 1]);
    std::fs::write(&path, &raw).unwrap();
    let r = Region::open(&path).unwrap();
    assert!(r.chunk(0, 0).unwrap().is_err() && r.chunk(1, 0).is_none());
    std::fs::write(&path, &raw[..100]).unwrap();
    assert!(Region::open(&path).unwrap().chunk(3, 3).is_none());
    std::fs::remove_dir_all(dir).unwrap();
  }
}
