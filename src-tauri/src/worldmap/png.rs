//! Escritor de PNG fila a fila, para mapas que no caben cómodamente en memoria.

use flate2::{write::ZlibEncoder, Compression, Crc};
use std::fs::File;
use std::io::{BufWriter, Write};
use std::path::Path;

/// Reparte lo comprimido en bloques `IDAT`.
struct Chunks {
  out: BufWriter<File>,
  pending: Vec<u8>,
}

const BLOCK: usize = 64 * 1024;

impl Chunks {
  fn chunk(&mut self, kind: &[u8; 4], data: &[u8]) -> std::io::Result<()> {
    let mut crc = Crc::new();
    crc.update(kind);
    crc.update(data);
    self.out.write_all(&(data.len() as u32).to_be_bytes())?;
    self.out.write_all(kind)?;
    self.out.write_all(data)?;
    self.out.write_all(&crc.sum().to_be_bytes())
  }

  fn drain(&mut self) -> std::io::Result<()> {
    let data = std::mem::take(&mut self.pending);
    if data.is_empty() { Ok(()) } else { self.chunk(b"IDAT", &data) }
  }
}

impl Write for Chunks {
  fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
    self.pending.extend_from_slice(buf);
    if self.pending.len() >= BLOCK {
      self.drain()?;
    }
    Ok(buf.len())
  }

  fn flush(&mut self) -> std::io::Result<()> {
    Ok(())
  }
}

pub struct Writer {
  zip: Option<ZlibEncoder<Chunks>>,
  previous: Vec<u8>,
}

fn failed(e: std::io::Error) -> String {
  format!("No se pudo guardar la imagen: {e}")
}

impl Writer {
  pub fn create(path: &Path, width: u32, height: u32) -> Result<Self, String> {
    let mut out = Chunks { out: BufWriter::new(File::create(path).map_err(failed)?), pending: Vec::new() };
    let mut head = Vec::with_capacity(13);
    head.extend(width.to_be_bytes());
    head.extend(height.to_be_bytes());
    head.extend([8, 6, 0, 0, 0]);
    out.out.write_all(b"\x89PNG\r\n\x1a\n").and_then(|_| out.chunk(b"IHDR", &head)).map_err(failed)?;
    Ok(Writer { zip: Some(ZlibEncoder::new(out, Compression::fast())), previous: vec![0; width as usize * 4] })
  }

  /// Una fila de píxeles RGBA.
  pub fn row(&mut self, pixels: &[u8]) -> Result<(), String> {
    // Filtro «Up»: guarda solo la diferencia con la fila de arriba.
    let mut line = Vec::with_capacity(pixels.len() + 1);
    line.push(2);
    line.extend(pixels.iter().zip(&self.previous).map(|(a, b)| a.wrapping_sub(*b)));
    self.previous.copy_from_slice(pixels);
    self.zip.as_mut().ok_or("La imagen ya está cerrada.")?.write_all(&line).map_err(failed)
  }

  pub fn finish(&mut self) -> Result<(), String> {
    let mut out = self.zip.take().ok_or("La imagen ya está cerrada.")?.finish().map_err(failed)?;
    out.drain().and_then(|_| out.chunk(b"IEND", &[])).and_then(|_| out.out.flush()).map_err(failed)
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::io::Read;

  #[test]
  fn the_picture_can_be_read_back() {
    let path = std::env::temp_dir().join(format!("metta-png-{}.png", uuid::Uuid::new_v4()));
    let rows: Vec<Vec<u8>> = (0..200u32).map(|y| (0..300 * 4u32).map(|x| (x * 31 ^ y * 17) as u8).collect()).collect();
    let mut w = Writer::create(&path, 300, 200).unwrap();
    for r in &rows {
      w.row(r).unwrap();
    }
    w.finish().unwrap();
    let raw = std::fs::read(&path).unwrap();
    std::fs::remove_file(&path).unwrap();
    let (mut at, mut idat) = (8, Vec::new());
    while at < raw.len() {
      let len = u32::from_be_bytes(raw[at..at + 4].try_into().unwrap()) as usize;
      let body = &raw[at + 4..at + 8 + len];
      let mut crc = Crc::new();
      crc.update(body);
      assert_eq!(crc.sum().to_be_bytes(), raw[at + 8 + len..at + 12 + len]);
      if &body[..4] == b"IDAT" {
        idat.extend_from_slice(&body[4..]);
      }
      at += 12 + len;
    }
    let mut lines = Vec::new();
    flate2::read::ZlibDecoder::new(&idat[..]).read_to_end(&mut lines).unwrap();
    let mut previous = vec![0u8; 1200];
    for (line, want) in lines.chunks(1201).zip(&rows) {
      let got: Vec<u8> = line[1..].iter().zip(&previous).map(|(a, b)| a.wrapping_add(*b)).collect();
      assert_eq!(&got, want);
      previous = got;
    }
    assert_eq!(lines.len(), 200 * 1201);
  }
}
