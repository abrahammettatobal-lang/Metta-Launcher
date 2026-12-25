//! Colores, tiempo y criaturas de cada bioma.

use super::{source::Source, Result};
use crate::worldpack::valid_id;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;

/// Vale para todos los del mundo normal; lo de un bioma concreto manda más.
pub const EVERYWHERE: &str = "*";
const CAVES: [&str; 4] = ["lush_caves", "dripstone_caves", "deep_dark", "sulfur_caves"];
/// Dónde guarda la 26 las criaturas.
const NATURAL: &str = "minecraft:gameplay/natural_mob_spawns";
const MOST_WEIGHT: u32 = 1000;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Weather {
  Rain,
  Snow,
  Dry,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Change {
  /// Color en `#rrggbb` de `grass`, `foliage`, `water`, `sky` y `fog`.
  pub colors: BTreeMap<String, String>,
  pub weather: Option<Weather>,
  /// Lo a menudo que sale cada criatura; 0 la quita.
  pub mobs: BTreeMap<String, u32>,
}

/// Nombre aquí, en `effects` y en los atributos nuevos.
const COLORS: [(&str, &str, Option<&str>); 5] = [
  ("grass", "grass_color", None),
  ("foliage", "foliage_color", None),
  ("water", "water_color", None),
  ("sky", "sky_color", Some("minecraft:visual/sky_color")),
  ("fog", "fog_color", Some("minecraft:visual/fog_color")),
];

fn rgb(hex: &str) -> Option<u32> {
  let digits = hex.strip_prefix('#')?;
  (digits.len() == 6).then(|| u32::from_str_radix(digits, 16).ok()).flatten()
}

impl Change {
  pub fn check(&self) -> Result<()> {
    if self.colors.iter().any(|(k, v)| !COLORS.iter().any(|c| c.0 == k) || rgb(v).is_none()) {
      return Err("Hay un color que no es válido.".into());
    }
    if self.mobs.iter().any(|(id, n)| !valid_id(id) || id.starts_with('#') || *n > MOST_WEIGHT) {
      return Err("Hay una criatura que no es válida.".into());
    }
    Ok(())
  }

  fn over(&self, base: &Change) -> Change {
    let mut out = base.clone();
    out.colors.extend(self.colors.clone());
    out.mobs.extend(self.mobs.clone());
    out.weather = self.weather.or(base.weather);
    out
  }
}

/// Las criaturas de un bioma: clase → lista. En la 26 viven dentro de los atributos.
fn spawns(biome: &Value) -> Option<&Value> {
  biome.get("spawners").or_else(|| biome["attributes"][NATURAL]["argument"].get("spawns_by_category"))
}

/// Los colores nuevos van como texto; los de antes, como número.
fn as_text(biome: &Value) -> bool {
  biome["effects"]["water_color"].is_string()
}

fn color(v: &Value) -> Option<String> {
  v.as_str().map(String::from).or_else(|| v.as_i64().map(|n| format!("#{:06x}", n & 0xff_ffff)))
}

pub fn apply(biome: &mut Value, change: &Change, classes: &BTreeMap<String, String>) {
  let text = as_text(biome);
  for (name, old, new) in COLORS {
    let Some(hex) = change.colors.get(name) else { continue };
    let value = if text { json!(hex) } else { json!(rgb(hex).unwrap_or(0)) };
    match new {
      Some(attribute) if text => {
        if !biome["attributes"].is_object() {
          biome["attributes"] = json!({});
        }
        biome["attributes"][attribute] = value;
      }
      _ => biome["effects"][old] = value,
    }
    if name == "grass" {
      // El pantano y el bosque oscuro tiñen el color por su cuenta.
      if let Some(effects) = biome["effects"].as_object_mut() {
        effects.remove("grass_color_modifier");
      }
    }
  }
  if let Some(weather) = change.weather {
    if biome.get("precipitation").is_some() {
      // Hasta la 1.19.3.
      biome["precipitation"] = json!(match weather { Weather::Rain => "rain", Weather::Snow => "snow", Weather::Dry => "none" });
    } else {
      biome["has_precipitation"] = json!(weather != Weather::Dry);
    }
    let warm = biome["temperature"].as_f64().unwrap_or(0.5);
    match weather {
      // Nieva por debajo de 0,15; en las cumbres refresca y con 0,3 nevaría.
      Weather::Rain if warm < 0.5 => biome["temperature"] = json!(0.7),
      Weather::Snow if warm >= 0.15 => biome["temperature"] = json!(0.0),
      _ => {}
    }
    if weather == Weather::Rain {
      if let Some(b) = biome.as_object_mut() {
        b.remove("temperature_modifier");
      }
    }
  }
  if change.mobs.is_empty() {
    return;
  }
  let modern = biome.get("spawners").is_none();
  if modern && spawns(biome).is_none() {
    if !biome["attributes"].is_object() {
      biome["attributes"] = json!({});
    }
    biome["attributes"][NATURAL] = json!({"argument": {"spawn_costs": {}, "spawns_by_category": {}}, "modifier": "overlay"});
  }
  let lists = if modern { &mut biome["attributes"][NATURAL]["argument"]["spawns_by_category"] } else { &mut biome["spawners"] };
  for (id, weight) in &change.mobs {
    let mut known = false;
    for list in lists.as_object_mut().into_iter().flat_map(|m| m.values_mut()).filter_map(Value::as_array_mut) {
      list.retain(|s| *weight > 0 || s["type"] != json!(id));
      for s in list.iter_mut().filter(|s| s["type"] == json!(id)) {
        s["weight"] = json!(weight);
        known = true;
      }
    }
    if known || *weight == 0 {
      continue;
    }
    let Some(class) = classes.get(id) else { continue };
    if !lists[class].is_array() {
      lists[class] = json!([]);
    }
    if let Some(list) = lists[class].as_array_mut() {
      list.push(spawn(id, *weight, 1, 3, modern));
    }
  }
}

pub fn spawn(id: &str, weight: u32, min: u32, max: u32, modern: bool) -> Value {
  if modern {
    let count = if min == max { json!(min) } else { json!({"type": "minecraft:uniform", "min_inclusive": min, "max_inclusive": max}) };
    json!({"type": id, "weight": weight, "count": count})
  } else {
    json!({"type": id, "weight": weight, "minCount": min, "maxCount": max})
  }
}

/// La 26 escribe de otra forma cuántas criaturas salen juntas.
pub fn modern_spawns(src: &mut Source) -> bool {
  src.json("biome", "plains").is_some_and(|b| b.get("spawners").is_none())
}

pub fn changed(src: &mut Source, changes: &BTreeMap<String, Change>) -> Vec<(String, Value)> {
  if changes.is_empty() {
    return Vec::new();
  }
  let classes = mobs(src);
  let base = changes.get(EVERYWHERE).cloned().unwrap_or_default();
  let mut out = Vec::new();
  for info in list(src) {
    let own = changes.get(&info.id);
    let common = !matches!(info.place, Place::Nether | Place::End);
    let change = match own {
      Some(own) if common => own.over(&base),
      Some(own) => own.clone(),
      None if common => base.clone(),
      None => continue,
    };
    if change == Change::default() {
      continue;
    }
    let id = info.id.trim_start_matches("minecraft:");
    if let Some(mut biome) = src.json("biome", id) {
      apply(&mut biome, &change, &classes);
      out.push((id.to_string(), biome));
    }
  }
  out
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Place {
  Land,
  Water,
  Cave,
  Nether,
  End,
}

#[derive(Serialize)]
pub struct Info {
  pub id: String,
  pub place: Place,
  colors: BTreeMap<String, String>,
  weather: Weather,
  mobs: BTreeMap<String, u64>,
}

pub fn list(src: &mut Source) -> Vec<Info> {
  let tags: Vec<_> = [("is_nether", Place::Nether), ("is_end", Place::End), ("is_ocean", Place::Water), ("is_river", Place::Water)].map(|(tag, place)| (src.tag(tag), place)).into();
  let mut out = Vec::new();
  for id in src.ids("biome") {
    let Some(b) = src.json("biome", &id) else { continue };
    // El vacío es solo para mundos planos.
    if id == "the_void" {
      continue;
    }
    let tagged = tags.iter().find(|(all, _)| all.contains(&id)).map(|(_, p)| *p);
    let place = tagged.unwrap_or(if CAVES.contains(&id.as_str()) { Place::Cave } else { Place::Land });
    let falls = b["precipitation"].as_str().map_or(b["has_precipitation"] == true, |p| p != "none");
    let weather = if !falls { Weather::Dry } else if b["temperature"].as_f64().unwrap_or(0.5) < 0.15 { Weather::Snow } else { Weather::Rain };
    let colors = COLORS.iter().filter_map(|(name, old, new)| {
      let v = new.map(|n| &b["attributes"][n]).filter(|v| !v.is_null()).unwrap_or(&b["effects"][*old]);
      Some((name.to_string(), color(v)?))
    });
    let mobs = spawns(&b).and_then(Value::as_object).into_iter().flat_map(|m| m.values()).filter_map(Value::as_array).flatten();
    let mobs = mobs.filter_map(|s| Some((s["type"].as_str()?.to_string(), s["weight"].as_u64()?))).collect();
    out.push(Info { colors: colors.collect(), weather, mobs, place, id: format!("minecraft:{id}") });
  }
  out
}

/// Clase de cada criatura, sacada de los biomas y las estructuras. El juego solo la hace
/// aparecer si está en la lista de la suya.
pub fn mobs(src: &mut Source) -> BTreeMap<String, String> {
  // Existen en el juego, pero no salen solas en ningún sitio de sus archivos.
  let extra = [("evoker", "monster"), ("vindicator", "monster"), ("ravager", "monster"), ("vex", "monster"), ("cave_spider", "monster"), ("breeze", "monster"), ("wither_skeleton", "monster"), ("blaze", "monster"), ("pillager", "monster"), ("witch", "monster"), ("mule", "creature"), ("cat", "creature"), ("bee", "creature"), ("sniffer", "creature")];
  let known = src.entities();
  let mut out: BTreeMap<String, String> = extra.into_iter().filter(|(id, _)| known.contains(*id)).map(|(id, c)| (format!("minecraft:{id}"), c.to_string())).collect();
  let mut add = |lists: Option<&Value>, inner: Option<&str>| {
    for (class, list) in lists.and_then(Value::as_object).into_iter().flatten() {
      let list = inner.map_or(list, |k| &list[k]);
      for id in list.as_array().into_iter().flatten().filter_map(|s| s["type"].as_str()) {
        out.insert(id.to_string(), class.clone());
      }
    }
  };
  for id in src.ids("structure") {
    if let Some(s) = src.json("structure", &id) {
      add(s.get("spawn_overrides"), Some("spawns"));
    }
  }
  for id in src.ids("biome") {
    if let Some(b) = src.json("biome", &id) {
      add(spawns(&b), None);
    }
  }
  out
}
