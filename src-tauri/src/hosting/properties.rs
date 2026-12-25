//! `server.properties`: formato de Java, conservando comentarios y orden.

use crate::paths;
use std::collections::BTreeMap;
use std::path::Path;

/// Deshace los escapes de los `.properties` de Java (`\u00A7`, `\:`, `\n`…).
fn unescape(raw: &str) -> String {
  let mut units: Vec<u16> = Vec::with_capacity(raw.len());
  let mut buf = [0u16; 2];
  let mut chars = raw.chars();
  while let Some(c) = chars.next() {
    if c != '\\' {
      units.extend_from_slice(c.encode_utf16(&mut buf));
      continue;
    }
    match chars.next() {
      Some('n') => units.push(b'\n' as u16),
      Some('t') => units.push(b'\t' as u16),
      Some('r') => units.push(b'\r' as u16),
      Some('f') => units.push(0x0c),
      Some('u') => {
        let hex: String = chars.by_ref().take(4).collect();
        units.push(u16::from_str_radix(&hex, 16).unwrap_or(0xfffd));
      }
      Some(other) => units.extend_from_slice(other.encode_utf16(&mut buf)),
      None => {}
    }
  }
  String::from_utf16_lossy(&units)
}

/// Todo lo que no es ASCII va escapado: así lo leen igual todas las versiones,
/// también las que abren el archivo como Latin-1.
fn escape(value: &str, key: bool) -> String {
  let mut out = String::with_capacity(value.len());
  let mut buf = [0u16; 2];
  for (i, c) in value.chars().enumerate() {
    match c {
      '\\' => out.push_str("\\\\"),
      '\n' => out.push_str("\\n"),
      '\r' => {}
      '\t' => out.push_str("\\t"),
      ' ' if key || i == 0 => out.push_str("\\ "),
      ':' | '=' | '#' | '!' if key => {
        out.push('\\');
        out.push(c);
      }
      ' '..='~' => out.push(c),
      _ => {
        for unit in c.encode_utf16(&mut buf) {
          out.push_str(&format!("\\u{unit:04X}"));
        }
      }
    }
  }
  out
}

/// Separa clave y valor de una línea; `None` si es un comentario o está vacía.
fn split(line: &str) -> Option<(String, String)> {
  let line = line.trim_start();
  if line.is_empty() || line.starts_with(['#', '!']) {
    return None;
  }
  let mut escaped = false;
  let at = line.char_indices().find(|(_, c)| {
    if escaped {
      escaped = false;
      return false;
    }
    escaped = *c == '\\';
    matches!(c, '=' | ':')
  });
  let (key, value) = match at {
    Some((i, _)) => (&line[..i], line[i + 1..].trim_start()),
    None => (line, ""),
  };
  Some((unescape(key.trim_end()), unescape(value)))
}

fn text(dir: &Path) -> String {
  let raw = std::fs::read(dir.join("server.properties")).unwrap_or_default();
  // Las versiones antiguas escriben Latin-1.
  String::from_utf8(raw).unwrap_or_else(|e| e.into_bytes().iter().map(|b| *b as char).collect())
}

pub fn read(dir: &Path) -> BTreeMap<String, String> {
  text(dir).lines().filter_map(split).collect()
}

/// Cambia solo las claves indicadas; las nuevas van al final.
pub fn write(dir: &Path, changes: &BTreeMap<String, String>) -> Result<(), String> {
  for key in changes.keys() {
    if key.is_empty() || !key.bytes().all(|b| b.is_ascii_alphanumeric() || b"-._".contains(&b)) {
      return Err(format!("Ajuste no válido: «{key}»"));
    }
  }
  let mut pending = changes.clone();
  let mut out = String::new();
  for line in text(dir).lines() {
    match split(line) {
      Some((key, _)) if changes.contains_key(&key) => {
        // Una clave repetida se queda solo una vez.
        if let Some(value) = pending.remove(&key) {
          out.push_str(&format!("{}={}\n", escape(&key, true), escape(&value, false)));
        }
      }
      _ => {
        out.push_str(line);
        out.push('\n');
      }
    }
  }
  for (key, value) in pending {
    out.push_str(&format!("{}={}\n", escape(&key, true), escape(&value, false)));
  }
  paths::write_atomic(&dir.join("server.properties"), out.as_bytes())
}

#[cfg(test)]
mod tests {
  use super::*;

  fn dir() -> std::path::PathBuf {
    let p = std::env::temp_dir().join(format!("metta-props-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&p).unwrap();
    p
  }

  #[test]
  fn keeps_comments_and_order_and_changes_one_key() {
    let d = dir();
    std::fs::write(d.join("server.properties"), "#Minecraft\n#hoy\nmotd=A Minecraft Server\npvp=true\nlevel-seed=\n").unwrap();
    write(&d, &BTreeMap::from([("pvp".into(), "false".into()), ("max-players".into(), "5".into())])).unwrap();
    let after = std::fs::read_to_string(d.join("server.properties")).unwrap();
    assert_eq!(after, "#Minecraft\n#hoy\nmotd=A Minecraft Server\npvp=false\nlevel-seed=\nmax-players=5\n");
    std::fs::remove_dir_all(d).unwrap();
  }

  #[test]
  fn colours_accents_and_emoji_survive() {
    let d = dir();
    let motd = " §aEl reino de Íñigo 🎮\nC:\\ruta = 1";
    write(&d, &BTreeMap::from([("motd".into(), motd.into())])).unwrap();
    assert!(std::fs::read(d.join("server.properties")).unwrap().is_ascii());
    assert_eq!(read(&d)["motd"], motd);
    std::fs::remove_dir_all(d).unwrap();
  }

  #[test]
  fn reads_what_java_writes() {
    let d = dir();
    std::fs::write(d.join("server.properties"), b"motd=\\u00A7bHola\nresource-pack=https\\://x.y/a\\=b\nraro=a\xf1o\n").unwrap();
    let p = read(&d);
    assert_eq!(p["motd"], "§bHola");
    assert_eq!(p["resource-pack"], "https://x.y/a=b");
    assert_eq!(p["raro"], "año");
    std::fs::remove_dir_all(d).unwrap();
  }

  #[test]
  fn keys_cannot_inject_lines() {
    let d = dir();
    assert!(write(&d, &BTreeMap::from([("a\nb".into(), "1".into())])).is_err());
    write(&d, &BTreeMap::from([("motd".into(), "x\nop-permission-level=4".into())])).unwrap();
    assert_eq!(read(&d).len(), 1);
    std::fs::remove_dir_all(d).unwrap();
  }
}
