//! Los archivos con los que el juego crea sus mundos.

use super::Result;
use serde_json::Value;
use std::collections::BTreeSet;
use std::io::Read;
use std::path::Path;

pub struct Source {
  zip: zip::ZipArchive<std::io::BufReader<std::fs::File>>,
  names: Vec<String>,
}

const BASE: &str = "data/minecraft/worldgen/";

/// Desde la 26 los ajustes de cada cosa van sueltos, sin la caja `config`.
pub fn config(feature: &Value) -> &Value {
  if feature["config"].is_object() { &feature["config"] } else { feature }
}

pub fn config_mut(feature: &mut Value) -> &mut Value {
  if feature["config"].is_object() { &mut feature["config"] } else { feature }
}

impl Source {
  pub fn open(jar: &Path) -> Result<Self> {
    let file = std::fs::File::open(jar).map_err(|e| e.to_string())?;
    let zip = zip::ZipArchive::new(std::io::BufReader::new(file)).map_err(|e| format!("El juego descargado está dañado: {e}"))?;
    let names = zip.file_names().filter(|n| n.starts_with("data/minecraft/")).map(String::from).collect();
    Ok(Source { zip, names })
  }

  fn at(&mut self, name: &str) -> Option<Value> {
    let mut raw = Vec::new();
    self.zip.by_name(name).ok()?.take(8 * 1024 * 1024).read_to_end(&mut raw).ok()?;
    serde_json::from_slice(&raw).ok()
  }

  /// Los nombres de una carpeta, sin `minecraft:` ni `.json`.
  fn within(&self, base: &str) -> Vec<String> {
    let mut out: Vec<String> = self.names.iter().filter_map(|n| n.strip_prefix(base)?.strip_suffix(".json").map(String::from)).collect();
    out.sort();
    out
  }

  pub fn ids(&self, kind: &str) -> Vec<String> {
    self.within(&format!("{BASE}{kind}/"))
  }

  pub fn json(&mut self, kind: &str, id: &str) -> Option<Value> {
    self.at(&format!("{BASE}{kind}/{id}.json"))
  }

  /// La carpeta con lo que se coloca cambió de nombre en la 26.
  pub fn features(&self) -> &'static str {
    let old = format!("{BASE}configured_feature/");
    if self.names.iter().any(|n| n.starts_with(&old)) { "configured_feature" } else { "feature" }
  }

  pub fn feature(&mut self, id: &str) -> Option<Value> {
    self.json(self.features(), id)
  }

  pub fn loot(&self) -> Vec<String> {
    ["data/minecraft/loot_table/", "data/minecraft/loot_tables/"]
      .iter()
      .flat_map(|base| self.within(&format!("{base}chests/")))
      .map(|n| format!("minecraft:chests/{n}"))
      .collect()
  }

  /// Criaturas que existen en esta versión: todas tienen su botín, aunque sea vacío.
  pub fn entities(&self) -> BTreeSet<String> {
    ["data/minecraft/loot_table/", "data/minecraft/loot_tables/"].iter().flat_map(|base| self.within(&format!("{base}entities/"))).collect()
  }

  /// Los biomas de una etiqueta, siguiendo las que lleve dentro.
  pub fn tag(&mut self, tag: &str) -> BTreeSet<String> {
    let (mut out, mut left, mut seen) = (BTreeSet::new(), vec![tag.to_string()], BTreeSet::new());
    while let Some(tag) = left.pop() {
      if !seen.insert(tag.clone()) {
        continue;
      }
      let values = self.at(&format!("data/minecraft/tags/worldgen/biome/{tag}.json")).map(|v| v["values"].clone());
      for v in values.iter().filter_map(Value::as_array).flatten() {
        let Some(id) = v.as_str().or(v["id"].as_str()) else { continue };
        match id.strip_prefix('#') {
          Some(more) => left.push(more.trim_start_matches("minecraft:").into()),
          None => drop(out.insert(id.trim_start_matches("minecraft:").to_string())),
        }
      }
    }
    out
  }

  /// Número interno de esta versión: dice si un plano es más nuevo.
  pub fn data_version(&mut self) -> Option<i64> {
    self.at("version.json")?["world_version"].as_i64()
  }
}
