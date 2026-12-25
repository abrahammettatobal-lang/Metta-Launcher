//! Paquetes de datos que el launcher escribe dentro de un mundo.

use crate::{gamedata, launcher_root_path, resolve_under_launcher_root, AppState};
use serde_json::{json, Value};
use std::io::Read;
use std::path::{Path, PathBuf};

type Result<T> = std::result::Result<T, String>;

/// Cómo quiere los datos cada versión del juego.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Format {
  pub data: u32,
}

impl Format {
  /// Las carpetas perdieron la «s» en la 1.21.
  pub fn singular(self) -> bool {
    self.data >= 45
  }

  pub fn meta(self, what: &str) -> Value {
    // Desde la 1.21.9 se indica un intervalo.
    if self.data >= 82 {
      json!({"description": what, "min_format": self.data, "max_format": self.data})
    } else {
      json!({"description": what, "pack_format": self.data})
    }
  }
}

pub fn format_of(jar: &Path) -> Option<Format> {
  let mut zip = zip::ZipArchive::new(std::io::BufReader::new(std::fs::File::open(jar).ok()?)).ok()?;
  let mut raw = String::new();
  zip.by_name("version.json").ok()?.take(64 * 1024).read_to_string(&mut raw).ok()?;
  data_format(&serde_json::from_str(&raw).ok()?)
}

pub fn data_format(version: &Value) -> Option<Format> {
  let p = &version["pack_version"];
  let data = p.as_u64().or(p["data"].as_u64()).or(p["data_major"].as_u64())?;
  Some(Format { data: data as u32 })
}

pub fn valid_id(id: &str) -> bool {
  let plain = id.strip_prefix('#').unwrap_or(id);
  let ok = |s: &str, extra: &str| !s.is_empty() && s.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || extra.contains(c));
  plain.split_once(':').is_some_and(|(space, path)| ok(space, "_-.") && ok(path, "_-./") && !path.split('/').any(|p| p.is_empty() || p.starts_with('.')))
}

pub fn world_at(state: &AppState, world: &str) -> Result<PathBuf> {
  let world = resolve_under_launcher_root(&state.db, world)?;
  if !world.join("level.dat").is_file() {
    return Err("Ese mundo ya no existe.".into());
  }
  Ok(world)
}

/// El juego de esa versión justa: con otra, el formato podría no valer.
pub fn jar_of(state: &AppState, version: &str) -> Result<(PathBuf, Format)> {
  let jar = gamedata::versions(&launcher_root_path(&state.db)).into_iter().find(|v| v.1 == version).map(|v| v.2);
  let jar = jar.ok_or_else(|| format!("Abre una vez Minecraft {version} para que el launcher sepa cómo son sus datos."))?;
  let format = format_of(&jar).ok_or("No se reconoce esta versión del juego.")?;
  Ok((jar, format))
}

fn io(e: std::io::Error) -> String {
  format!("No se pudo guardar en el mundo: {e}")
}

pub fn put(path: &Path, value: &Value) -> Result<()> {
  if let Some(dir) = path.parent() {
    std::fs::create_dir_all(dir).map_err(io)?;
  }
  std::fs::write(path, serde_json::to_vec_pretty(value).unwrap_or_default()).map_err(io)
}

/// Escribe el paquete entero a un lado y lo cambia de golpe por el anterior.
/// Si algo falla, el de antes se queda como estaba. Con `empty` desaparece.
pub fn replace(world: &Path, pack: &str, empty: bool, fill: impl FnOnce(&Path) -> Result<()>) -> Result<()> {
  let dir = world.join("datapacks").join(pack);
  let part = dir.with_file_name(format!(".{pack}-{}", uuid::Uuid::new_v4().as_simple()));
  let result = std::fs::create_dir_all(&part).map_err(io).and_then(|_| fill(&part)).and_then(|_| {
    let old = dir.with_file_name(format!(".{pack}-antes"));
    let _ = std::fs::remove_dir_all(&old);
    let had = dir.is_dir();
    if had {
      std::fs::rename(&dir, &old).map_err(io)?;
    }
    let changed = if empty { std::fs::remove_dir_all(&part) } else { std::fs::rename(&part, &dir) };
    if let Err(e) = changed {
      if had {
        let _ = std::fs::rename(&old, &dir);
      }
      return Err(io(e));
    }
    let _ = std::fs::remove_dir_all(old);
    Ok(())
  });
  let _ = std::fs::remove_dir_all(&part);
  result
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn formats_and_ids() {
    for (v, want) in [(json!({"pack_version": 7}), 7), (json!({"pack_version": {"data": 48}}), 48), (json!({"pack_version": {"data_major": 94, "data_minor": 1}}), 94)] {
      assert_eq!(data_format(&v), Some(Format { data: want }));
    }
    assert_eq!(data_format(&json!({})), None);
    assert!(Format { data: 94 }.meta("x").get("pack_format").is_none() && Format { data: 15 }.meta("x")["pack_format"] == 15);
    assert!(valid_id("minecraft:stone") && valid_id("#c:ores/iron"));
    for bad in ["stone", "minecraft:Stone", "minecraft:", "a:../b", "a:b//c", "a:/b"] {
      assert!(!valid_id(bad), "{bad}");
    }
  }

  #[test]
  fn a_failure_keeps_the_previous_pack() {
    let world = std::env::temp_dir().join(format!("metta-paquete-{}", uuid::Uuid::new_v4()));
    let file = world.join("datapacks/p/a.json");
    replace(&world, "p", false, |d| put(&d.join("a.json"), &json!(1))).unwrap();
    assert!(replace(&world, "p", false, |_| Err("no".into())).is_err());
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "1");
    replace(&world, "p", true, |_| Ok(())).unwrap();
    assert_eq!(std::fs::read_dir(world.join("datapacks")).unwrap().count(), 0);
    std::fs::remove_dir_all(world).unwrap();
  }
}
