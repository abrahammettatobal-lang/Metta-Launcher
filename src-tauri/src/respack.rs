//! Paquetes de recursos que Metta escribe dentro de una instancia (texturas, sonidos y textos).

use crate::{gamefiles, launcher_root_path, packs, paths, resolve_under_launcher_root, AppState};
use serde_json::{json, Value};
use std::io::Read;
use std::path::{Path, PathBuf};

type Result<T> = std::result::Result<T, String>;

pub struct Pack {
  pub folder: &'static str,
  /// Lo que se lee en la lista de paquetes del juego.
  pub what: &'static str,
}

impl Pack {
  pub fn dir(&self, instance: &Path) -> PathBuf {
    instance.join("resourcepacks").join(self.folder)
  }

  /// El juego está usando el paquete.
  pub fn active(&self, instance: &Path) -> bool {
    packs::active_resource_packs(instance).iter().any(|p| p == self.folder)
  }

  /// Ficha del paquete, según la versión del juego.
  pub fn meta(&self, version: &Value) -> Option<Value> {
    let p = &version["pack_version"];
    let format = p.as_u64().or(p["resource"].as_u64()).or(p["resource_major"].as_u64())?;
    // Desde la 1.21.9 se indica un intervalo.
    Some(if format >= 65 {
      json!({"pack": {"description": self.what, "min_format": format, "max_format": format}})
    } else {
      json!({"pack": {"description": self.what, "pack_format": format}})
    })
  }

  /// La ficha para el juego de ese jar; falla si es demasiado antiguo.
  pub fn meta_for(&self, jar: &Path) -> Result<Value> {
    let version: Value = from_jar(jar, "version.json").and_then(|raw| serde_json::from_slice(&raw).ok()).unwrap_or_default();
    self.meta(&version).ok_or_else(|| "No se reconoce esta versión del juego.".into())
  }

  /// Escribe la ficha y deja el paquete puesto.
  pub fn activate(&self, instance: &Path, meta: &Value) -> Result<()> {
    paths::write_atomic(&self.dir(instance).join("pack.mcmeta"), &serde_json::to_vec_pretty(meta).unwrap_or_default())?;
    if !self.active(instance) {
      packs::set_resource_pack(instance, self.folder, true, packs::PackStyle::Prefixed)?;
    }
    Ok(())
  }

  /// Sin cambios propios no queda ni la carpeta ni la opción.
  pub fn clear(&self, instance: &Path) -> Result<()> {
    if self.active(instance) {
      packs::set_resource_pack(instance, self.folder, false, packs::PackStyle::Prefixed)?;
    }
    let dir = self.dir(instance);
    if dir.is_dir() {
      std::fs::remove_dir_all(dir).map_err(|e| format!("No se pudo quitar el paquete: {e}"))?;
    }
    Ok(())
  }

  pub fn export(&self, instance: &Path, dest: &Path) -> Result<()> {
    let dir = self.dir(instance);
    if !dir.is_dir() {
      return Err("Todavía no has cambiado nada.".into());
    }
    paths::zip_tree(&dir, dest, "", &[])
  }
}

const MAX_ENTRY: u64 = 8 * 1024 * 1024;

pub fn from_jar(jar: &Path, name: &str) -> Option<Vec<u8>> {
  let mut zip = gamefiles::open_jar(jar)?;
  let mut raw = Vec::new();
  zip.by_name(name).ok()?.take(MAX_ENTRY).read_to_end(&mut raw).ok()?;
  Some(raw)
}

/// Los archivos de una versión: su jar y los recursos que se descargan aparte.
pub struct Game {
  pub jar: PathBuf,
  objects: PathBuf,
  index: Value,
}

impl Game {
  pub fn open(root: &Path, version: &str) -> Result<Self> {
    let missing = || format!("Abre una vez Minecraft {version} para descargar sus archivos.");
    if version.is_empty() || version.contains(['/', '\\']) || version.starts_with('.') {
      return Err(missing());
    }
    let dir = root.join("shared/versions").join(version);
    let jar = dir.join(format!("{version}.jar"));
    let read = |p: &Path| -> Option<Value> { serde_json::from_slice(&std::fs::read(p).ok()?).ok() };
    let info = read(&dir.join(format!("{version}.json"))).filter(|_| jar.is_file()).ok_or_else(missing)?;
    let id = info["assetIndex"]["id"].as_str().filter(|i| !i.contains(['/', '\\'])).ok_or_else(missing)?;
    let index = read(&root.join("shared/assets/indexes").join(format!("{id}.json"))).ok_or_else(missing)?;
    Ok(Self { jar, objects: root.join("shared/assets/objects"), index })
  }

  /// `minecraft/sounds.json`
  pub fn asset(&self, name: &str) -> Option<Vec<u8>> {
    let hash = self.index["objects"][name]["hash"].as_str().filter(|h| h.len() == 40 && h.bytes().all(|b| b.is_ascii_hexdigit()))?;
    std::fs::read(self.objects.join(&hash[..2]).join(hash)).ok()
  }

  pub fn json(&self, name: &str) -> Option<Value> {
    serde_json::from_slice(&self.asset(name)?).ok()
  }

  /// Textos del juego en ese idioma; el inglés va dentro del jar.
  pub fn texts(&self, lang: &str) -> Option<serde_json::Map<String, Value>> {
    let name = format!("minecraft/lang/{lang}.json");
    let raw = if lang == "en_us" { from_jar(&self.jar, &format!("assets/{name}")) } else { self.asset(&name) }?;
    serde_json::from_slice(&raw).ok()
  }
}

/// Carpeta de la instancia y archivos de su versión.
pub fn place(state: &AppState, instance: &str, version: &str) -> Result<(PathBuf, Game)> {
  let dir = resolve_under_launcher_root(&state.db, instance)?;
  if !dir.is_dir() {
    return Err("Esa instancia ya no existe.".into());
  }
  Ok((dir, Game::open(&launcher_root_path(&state.db), version)?))
}

#[cfg(test)]
pub mod fixture {
  use super::*;
  use sha1::{Digest, Sha1};
  use std::io::Write;

  /// Un juego inventado: lo que va en el jar y lo que se descarga aparte.
  pub fn game(root: &Path, version: &str, jar: &[(&str, &[u8])], assets: &[(&str, &[u8])]) -> Game {
    let put = |path: PathBuf, body: &[u8]| {
      std::fs::create_dir_all(path.parent().unwrap()).unwrap();
      std::fs::write(path, body).unwrap();
    };
    let dir = root.join("shared/versions").join(version);
    put(dir.join(format!("{version}.json")), br#"{"assetIndex":{"id":"1"}}"#);
    let mut zip = zip::ZipWriter::new(std::fs::File::create(dir.join(format!("{version}.jar"))).unwrap());
    for (name, body) in jar {
      zip.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
      zip.write_all(body).unwrap();
    }
    zip.finish().unwrap();
    let mut objects = serde_json::Map::new();
    for (name, body) in assets {
      let hash = hex::encode(Sha1::digest(body));
      put(root.join("shared/assets/objects").join(&hash[..2]).join(&hash), body);
      objects.insert(name.to_string(), json!({"hash": hash, "size": body.len()}));
    }
    put(root.join("shared/assets/indexes/1.json"), json!({"objects": objects}).to_string().as_bytes());
    Game::open(root, version).unwrap()
  }

  pub fn temp(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("metta-{name}-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(dir.join("instancia")).unwrap();
    dir
  }
}
