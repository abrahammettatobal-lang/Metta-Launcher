//! Recetas, encantamientos y minerales leídos del `.jar` del juego: siempre los
//! de la versión descargada, sin tablas escritas a mano que se queden viejas.

use crate::{launcher_root_path, AppState};
use serde::Serialize;
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::io::Read;
use std::path::{Path, PathBuf};
use tauri::State;

type Result<T> = std::result::Result<T, String>;

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Recipe {
  /// `shaped`, `shapeless`, `smelting`, `blasting`, `smoking`, `campfire`, `stonecutting`, `smithing` o `machine`.
  pub kind: &'static str,
  /// En las de una máquina de un mod, cuál: `create:mixing`.
  #[serde(skip_serializing_if = "Option::is_none")]
  pub station: Option<String>,
  pub result: String,
  pub count: i64,
  /// Columnas de la cuadrícula.
  pub width: usize,
  /// Cada casilla, con lo que admite: identificadores o `#etiquetas`. Vacía: hueco.
  pub cells: Vec<Vec<String>>,
  /// Ticks de horno.
  pub time: Option<i64>,
  /// Probabilidad de que salga, si no es segura.
  #[serde(skip_serializing_if = "Option::is_none")]
  pub chance: Option<f64>,
  /// Lo demás que da una máquina.
  #[serde(skip_serializing_if = "Vec::is_empty")]
  pub also: Vec<Made>,
  #[serde(skip_serializing_if = "Vec::is_empty")]
  pub fluids: Vec<Fluid>,
  /// Máquinas por las que pasa, en orden, si son varias.
  #[serde(skip_serializing_if = "Vec::is_empty")]
  pub steps: Vec<String>,
  /// Veces que se repiten los pasos.
  #[serde(skip_serializing_if = "Option::is_none")]
  pub loops: Option<i64>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Made {
  pub id: String,
  pub count: i64,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub chance: Option<f64>,
}

#[derive(Debug, Serialize, PartialEq)]
pub struct Fluid {
  /// Identificador o `#etiqueta`.
  pub id: String,
  pub amount: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Enchantment {
  pub id: String,
  pub max_level: i64,
  /// Coste por nivel en el yunque; con libros, la mitad.
  pub anvil_cost: i64,
  pub excludes: Vec<String>,
  pub items: Vec<String>,
  /// No sale en la mesa de encantamientos.
  pub treasure: bool,
  pub curse: bool,
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Ore {
  pub block: String,
  pub nether: bool,
  /// `None` en cualquier bioma; si no, el nombre interno de la veta especial.
  pub place: Option<&'static str>,
  pub from: i32,
  /// Bloques esperados por chunk en cada altura, desde `from`.
  pub amount: Vec<f32>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameData {
  pub version: String,
  pub versions: Vec<String>,
  /// Objetos que existen en esta versión.
  pub items: Vec<String>,
  pub recipes: Vec<Recipe>,
  pub tags: BTreeMap<String, Vec<String>>,
  pub enchantments: Vec<Enchantment>,
  pub ores: Vec<Ore>,
}

const FOLDER: &str = "data/minecraft/";
const MAX_FILE: u64 = 512 * 1024;

pub fn full(id: &str) -> String {
  match id.strip_prefix('#') {
    Some(tag) if !tag.contains(':') => format!("#minecraft:{tag}"),
    None if !id.contains(':') => format!("minecraft:{id}"),
    _ => id.to_string(),
  }
}

fn short(id: &str) -> &str {
  id.rsplit(':').next().unwrap_or(id)
}

/// Lo que cabe en una casilla, en cualquiera de las formas que ha tenido.
fn ingredient(v: &Value) -> Vec<String> {
  match v {
    Value::String(s) => vec![full(s)],
    Value::Array(a) => a.iter().flat_map(ingredient).collect(),
    Value::Object(o) => match (o.get("item").and_then(Value::as_str), o.get("tag").and_then(Value::as_str)) {
      (Some(item), _) => vec![full(item)],
      (_, Some(tag)) => vec![full(&format!("#{tag}"))],
      // Formas propias de Fabric y NeoForge que envuelven a las normales.
      _ => ["base", "children", "ingredients", "ingredient", "items"].iter().find_map(|k| o.get(*k)).map(ingredient).unwrap_or_default(),
    },
    _ => Vec::new(),
  }
}

fn recipe(d: &Value) -> Option<Recipe> {
  let kind = match short(d["type"].as_str()?) {
    "crafting_shaped" => "shaped",
    "crafting_shapeless" | "crafting_transmute" => "shapeless",
    "smelting" => "smelting",
    "blasting" => "blasting",
    "smoking" => "smoking",
    "campfire_cooking" => "campfire",
    "stonecutting" => "stonecutting",
    "smithing_transform" => "smithing",
    _ => return machine(d),
  };
  let r = &d["result"];
  let result = full(r.as_str().or_else(|| r["id"].as_str()).or_else(|| r["item"].as_str())?);
  let count = r["count"].as_i64().or_else(|| d["count"].as_i64()).unwrap_or(1);
  let (width, cells) = match kind {
    "shaped" => pattern(d)?,
    "shapeless" => {
      let list: Vec<_> = match d["ingredients"].as_array() {
        Some(a) => a.iter().map(ingredient).collect(),
        None => vec![ingredient(&d["input"]), ingredient(&d["material"])],
      };
      (if list.len() <= 4 { 2 } else { 3 }, list)
    }
    "smithing" => (3, ["template", "base", "addition"].map(|k| ingredient(&d[k])).to_vec()),
    _ => (1, vec![ingredient(&d["ingredient"])]),
  };
  (width > 0 && cells.iter().any(|c: &Vec<String>| !c.is_empty())).then(|| Recipe {
    kind,
    station: None,
    result,
    count,
    width,
    cells,
    time: d["cookingtime"].as_i64(),
    chance: None,
    also: Vec::new(),
    fluids: Vec::new(),
    steps: Vec::new(),
    loops: None,
  })
}

fn pattern(d: &Value) -> Option<(usize, Vec<Vec<String>>)> {
  let rows: Vec<Vec<char>> = d["pattern"].as_array()?.iter().filter_map(Value::as_str).map(|r| r.chars().collect()).collect();
  let width = rows.iter().map(Vec::len).max()?;
  let cell = |c: Option<&char>| c.map(|c| ingredient(&d["key"][c.to_string()])).unwrap_or_default();
  Some((width, rows.iter().flat_map(|r| (0..width).map(move |i| cell(r.get(i)))).collect()))
}

/// Los elementos de un campo que puede ser una lista o uno solo.
fn each<'a>(d: &'a Value, keys: &[&str]) -> Vec<&'a Value> {
  match keys.iter().find_map(|k| d.get(*k).filter(|v| !v.is_null())) {
    Some(Value::Array(a)) => a.iter().collect(),
    Some(v) => vec![v],
    None => Vec::new(),
  }
}

fn fluid(v: &Value) -> Option<Fluid> {
  let kind = v["type"].as_str().unwrap_or("");
  let id = match (v["fluid"].as_str(), v["fluidTag"].as_str().or(v["fluid_tag"].as_str())) {
    (Some(id), _) => full(id),
    (_, Some(tag)) => full(&format!("#{tag}")),
    // Sin `amount`, una etiqueta es de objetos.
    _ if v.get("amount").is_some() || kind.contains("fluid") => match (v["tag"].as_str(), v["id"].as_str()) {
      (Some(tag), _) => full(&format!("#{tag}")),
      (_, Some(id)) => full(id),
      _ => return None,
    },
    _ => return None,
  };
  Some(Fluid { id, amount: v["amount"].as_i64().unwrap_or(1000) })
}

fn made(v: &Value) -> Option<Made> {
  if fluid(v).is_some() {
    return None;
  }
  // Algunos mods envuelven el objeto: `{"item": {"id": …}, "chance": …}`.
  let inner = if v["item"].is_object() { &v["item"] } else { v };
  let id = inner.as_str().or_else(|| inner["id"].as_str()).or_else(|| inner["item"].as_str())?;
  Some(Made {
    id: full(id),
    count: inner["count"].as_i64().or_else(|| v["count"].as_i64()).unwrap_or(1),
    chance: v["chance"].as_f64().filter(|c| *c > 0.0),
  })
}

/// Recetas de máquinas de los mods. Cada mod inventa las suyas, pero casi todas
/// dicen lo que entra y lo que sale con los mismos nombres.
fn machine(d: &Value) -> Option<Recipe> {
  let station = d["type"].as_str().map(full).filter(|t| !t.starts_with("minecraft:"))?;
  let mut out: Vec<Made> = each(d, &["results", "result", "outputs", "output"]).into_iter().filter_map(made).collect();
  // Por encima de 1 son pesos: sale uno solo de todos, repartido entre ellos.
  if out.iter().any(|m| m.chance.is_some_and(|c| c > 1.0)) {
    let total: f64 = out.iter().map(|m| m.chance.unwrap_or(1.0)).sum();
    out.iter_mut().for_each(|m| m.chance = Some(m.chance.unwrap_or(1.0) / total));
  }
  out.iter_mut().for_each(|m| m.chance = m.chance.filter(|c| *c < 1.0));
  // Lo más probable delante: es lo que se busca al usar la máquina.
  out.sort_by(|a, b| b.chance.unwrap_or(1.0).total_cmp(&a.chance.unwrap_or(1.0)));
  let mut inputs = each(d, &["ingredients", "ingredient", "inputs", "input"]);
  let sequence = each(d, &["sequence"]);
  // En cada paso, lo primero es la propia pieza a medias.
  inputs.extend(sequence.iter().flat_map(|s| each(s, &["ingredients"]).into_iter().skip(1)));
  let steps = sequence.iter().filter_map(|s| s["type"].as_str().map(full)).collect();
  let fluids = inputs.iter().filter_map(|v| fluid(v)).collect();
  let (width, cells) = pattern(d).unwrap_or_else(|| {
    let list: Vec<_> = inputs.iter().filter(|v| fluid(v).is_none()).map(|v| ingredient(v)).filter(|c| !c.is_empty()).collect();
    (list.len().clamp(1, 3), list)
  });
  if out.is_empty() || cells.iter().all(Vec::is_empty) {
    return None;
  }
  let first = out.remove(0);
  Some(Recipe {
    kind: "machine",
    station: Some(station),
    result: first.id,
    count: first.count,
    width,
    cells,
    time: None,
    chance: first.chance,
    also: out,
    fluids,
    steps,
    loops: d["loops"].as_i64().filter(|n| *n > 1),
  })
}

/// Altura en bloques de un ancla de generación.
fn anchor(v: &Value, bottom: i32, height: i32) -> Option<i32> {
  let get = |k: &str| v[k].as_i64().map(|n| n as i32);
  get("absolute").or_else(|| get("above_bottom").map(|n| bottom + n)).or_else(|| get("below_top").map(|n| bottom + height - 1 - n))
}

/// Media de una cantidad, que puede ser fija o al azar.
fn average(v: &Value) -> f32 {
  let n = |v: &Value| v.as_f64().map(|n| n as f32);
  let v = if v["value"].is_object() { &v["value"] } else { v };
  n(v).or_else(|| Some((n(&v["min_inclusive"])? + n(&v["max_inclusive"])?) / 2.0)).unwrap_or(1.0)
}

/// Probabilidad de cada altura entre `min` y `max`, igual que las sortea el juego.
fn heights(kind: &str, min: i32, max: i32, plateau: i32) -> Vec<f32> {
  let range = max - min;
  if range < 0 {
    return Vec::new();
  }
  if kind != "trapezoid" || plateau >= range {
    return vec![1.0 / (range + 1) as f32; range as usize + 1];
  }
  // Suma de dos dados: uno de 0 a `b` y otro de 0 a `a`.
  let a = (range - plateau) / 2;
  let b = range - a;
  let total = ((a + 1) * (b + 1)) as f32;
  (0..=range).map(|n| (n.min(a) - (n - b).max(0) + 1) as f32 / total).collect()
}

/// Vetas que solo aparecen en ciertos biomas.
fn place(feature: &str) -> Option<&'static str> {
  Some(match feature {
    "ore_gold_extra" => "badlands",
    "ore_emerald" => "mountains",
    "ore_copper_large" => "dripstone_caves",
    "ore_gold_deltas" => "basalt_deltas",
    _ => return None,
  })
}

fn vein(name: &str, placed: &Value, configured: &Value) -> Option<Ore> {
  let config = &configured["config"];
  let targets = config["targets"].as_array()?;
  let block = full(targets.first()?["state"]["Name"].as_str()?);
  let ore = short(&block);
  if !ore.ends_with("_ore") && ore != "ancient_debris" {
    return None;
  }
  let target = &targets[0]["target"];
  let nether = [&target["tag"], &target["block"]].iter().any(|v| v.as_str().is_some_and(|s| s.contains("nether")));
  let (bottom, height) = if nether { (0, 128) } else { (-64, 384) };
  let mut tries = 1.0;
  let mut spread = None;
  for p in placed["placement"].as_array()? {
    match short(p["type"].as_str()?) {
      "count" => tries *= average(&p["count"]),
      "rarity_filter" => tries /= p["chance"].as_f64()? as f32,
      "height_range" => {
        let h = &p["height"];
        let (min, max) = (anchor(&h["min_inclusive"], bottom, height)?, anchor(&h["max_inclusive"], bottom, height)?);
        spread = Some((min, heights(short(h["type"].as_str()?), min, max, h["plateau"].as_i64().unwrap_or(0) as i32)));
      }
      _ => {}
    }
  }
  let (min, chances) = spread?;
  let size = config["size"].as_f64()? as f32;
  // Lo que cae por debajo del fondo o por encima del techo no llega a existir.
  let skip = (bottom - min).max(0) as usize;
  let from = min.max(bottom);
  let amount = chances.into_iter().skip(skip).take((bottom + height - from).max(0) as usize).map(|c| c * tries * size).collect();
  Some(Ore { block, nether, place: place(name), from, amount })
}

/// Junta las vetas del mismo mineral y sitio en una sola curva.
fn merge(veins: Vec<Ore>) -> Vec<Ore> {
  let mut out: Vec<Ore> = Vec::new();
  for v in veins {
    let Some(o) = out.iter_mut().find(|o| (&o.block, o.place) == (&v.block, v.place)) else {
      out.push(v);
      continue;
    };
    let from = o.from.min(v.from);
    let end = (o.from + o.amount.len() as i32).max(v.from + v.amount.len() as i32);
    let mut sum = vec![0.0; (end - from) as usize];
    for part in [&*o, &v] {
      for (i, n) in part.amount.iter().enumerate() {
        sum[(part.from - from) as usize + i] += n;
      }
    }
    (o.from, o.amount) = (from, sum);
  }
  out
}

/// Lo que hace falta para las ayudas.
pub const WANTED: [&str; 8] = [
  "recipe/", "recipes/", "tags/item/", "tags/items/", "tags/enchantment/", "enchantment/", "worldgen/placed_feature/ore_", "worldgen/configured_feature/ore_",
];

/// Archivos JSON del juego que interesan, por su ruta sin extensión. Los de los
/// mods llevan delante su espacio de nombres: `create:recipe/mixing/brass`.
#[derive(Default)]
pub struct Files(HashMap<String, Value>);

impl Files {
  pub fn load(jar: &Path, wanted: &[&str]) -> Result<Self> {
    let file = std::fs::File::open(jar).map_err(|e| e.to_string())?;
    let mut zip = zip::ZipArchive::new(std::io::BufReader::new(file)).map_err(|e| format!("El juego está dañado: {e}"))?;
    let mut out = HashMap::new();
    for i in 0..zip.len() {
      let Ok(entry) = zip.by_index(i) else { continue };
      let Some(name) = entry.name().strip_prefix(FOLDER).and_then(|n| n.strip_suffix(".json")).map(String::from) else {
        continue;
      };
      if !wanted.iter().any(|w| name.starts_with(w)) {
        continue;
      }
      let mut raw = Vec::new();
      if entry.take(MAX_FILE).read_to_end(&mut raw).is_ok() {
        if let Ok(v) = serde_json::from_slice(&raw) {
          out.insert(name, v);
        }
      }
    }
    Ok(Files(out))
  }

  #[cfg(test)]
  pub fn fake(list: Vec<(&str, Value)>) -> Self {
    Files(list.into_iter().map(|(k, v)| (k.to_string(), v)).collect())
  }

  fn get(&self, folders: &[&str], id: &str) -> Option<&Value> {
    let space = id.split_once(':').map(|(s, _)| s).filter(|s| *s != "minecraft");
    folders.iter().find_map(|f| match space {
      Some(s) => self.0.get(&format!("{s}:{f}/{}", short(id))),
      None => self.0.get(&format!("{f}/{}", short(id))),
    })
  }

  /// Añade un archivo de un mod: las etiquetas se suman y lo demás se sustituye.
  pub fn add(&mut self, space: &str, name: &str, value: Value) {
    let key = if space == "minecraft" { name.to_string() } else { format!("{space}:{name}") };
    if name.starts_with("tags/") && value["replace"] != true {
      if let (Some(old), Some(new)) = (self.0.get_mut(&key).and_then(|t| t["values"].as_array_mut()), value["values"].as_array()) {
        old.extend(new.iter().cloned());
        return;
      }
    }
    self.0.insert(key, value);
  }

  pub fn remove_where(&mut self, bad: impl Fn(&str, &mut Value) -> bool) {
    self.0.retain(|k, v| !bad(k, v));
  }

  pub fn has(&self, folder: &str) -> bool {
    self.0.keys().any(|k| k.starts_with(folder))
  }

  /// Como `within`, pero también los de los mods y con el identificador entero.
  pub fn all(&self, folders: &[&str]) -> Vec<(String, &Value)> {
    let mut list: Vec<_> = self
      .0
      .iter()
      .filter_map(|(k, v)| {
        let (space, path) = k.split_once(':').unwrap_or(("minecraft", k));
        let name = folders.iter().find_map(|f| path.strip_prefix(f)?.strip_prefix('/'))?;
        Some((format!("{space}:{name}"), v))
      })
      .collect();
    // Primero lo del juego y luego cada mod.
    list.sort_by(|(a, _), (b, _)| (!a.starts_with("minecraft:"), a).cmp(&(!b.starts_with("minecraft:"), b)));
    list
  }

  pub fn within<'a>(&'a self, folders: &'a [&'a str]) -> Vec<(&'a str, &'a Value)> {
    let mut list: Vec<_> = self
      .0
      .iter()
      .filter_map(|(k, v)| Some((folders.iter().find_map(|f| k.strip_prefix(f)?.strip_prefix('/'))?, v)))
      .collect();
    list.sort_by_key(|(k, _)| *k);
    list
  }

  /// Todo lo que incluye una `#etiqueta`, siguiendo las que lleve dentro.
  fn tag(&self, folders: &[&str], tag: &str) -> Vec<String> {
    let (mut out, mut seen) = (Vec::new(), BTreeSet::new());
    self.follow(folders, &full(tag), &mut out, &mut seen);
    out
  }

  fn follow(&self, folders: &[&str], id: &str, out: &mut Vec<String>, seen: &mut BTreeSet<String>) {
    if !seen.insert(id.to_string()) {
      return;
    }
    let Some(tag) = id.strip_prefix('#') else {
      out.push(id.to_string());
      return;
    };
    for v in self.get(folders, tag).and_then(|t| t["values"].as_array()).into_iter().flatten() {
      if let Some(next) = v.as_str().or_else(|| v["id"].as_str()) {
        self.follow(folders, &full(next), out, seen);
      }
    }
  }
}

const ITEM_TAGS: [&str; 2] = ["tags/item", "tags/items"];
const RECIPES: [&str; 2] = ["recipe", "recipes"];

pub fn collect(files: &Files, version: String, versions: Vec<String>) -> GameData {
  let mut recipes: Vec<(bool, Recipe)> = files
    .all(&RECIPES)
    .into_iter()
    .filter_map(|(id, d)| recipe(d).map(|r| (id.rsplit([':', '/']).next() != Some(short(&r.result)), r)))
    .collect();
  // La receta que se llama como el objeto es la principal.
  recipes.sort_by(|a, b| a.0.cmp(&b.0));
  let recipes: Vec<Recipe> = recipes.into_iter().map(|(_, r)| r).collect();
  let used: BTreeSet<&String> = recipes.iter().flat_map(|r| r.cells.iter().flatten()).filter(|i| i.starts_with('#')).collect();
  let tags = used.into_iter().map(|t| (t.clone(), files.tag(&ITEM_TAGS, t))).collect();

  let marks = ["tags/enchantment"];
  let (treasure, curse) = (files.tag(&marks, "#treasure"), files.tag(&marks, "#curse"));
  let list = |v: &Value, folders: &[&str]| -> Vec<String> { ingredient(v).iter().flat_map(|i| files.tag(folders, i)).collect() };
  let enchantments = files
    .all(&["enchantment"])
    .into_iter()
    .map(|(id, d)| {
      Enchantment {
        max_level: d["max_level"].as_i64().unwrap_or(1),
        anvil_cost: d["anvil_cost"].as_i64().unwrap_or(1),
        excludes: list(&d["exclusive_set"], &marks).into_iter().filter(|e| *e != id).collect(),
        items: list(&d["supported_items"], &ITEM_TAGS),
        treasure: treasure.contains(&id),
        curse: curse.contains(&id),
        id,
      }
    })
    .collect();

  let veins = files
    .within(&["worldgen/placed_feature"])
    .into_iter()
    .filter_map(|(name, d)| vein(name, d, files.get(&["worldgen/configured_feature"], d["feature"].as_str()?)?))
    .collect();
  GameData { version, versions, items: Vec::new(), recipes, tags, enchantments, ores: merge(veins) }
}

/// Versiones descargadas, de la más nueva a la más vieja.
pub fn versions(root: &Path) -> Vec<(i64, String, PathBuf)> {
  let mut out: Vec<_> = std::fs::read_dir(root.join("shared/versions"))
    .into_iter()
    .flatten()
    .flatten()
    .filter_map(|e| {
      let name = e.file_name().to_string_lossy().into_owned();
      let jar = e.path().join(format!("{name}.jar"));
      let mut zip = zip::ZipArchive::new(std::io::BufReader::new(std::fs::File::open(&jar).ok()?)).ok()?;
      let mut raw = String::new();
      zip.by_name("version.json").ok()?.take(MAX_FILE).read_to_string(&mut raw).ok()?;
      let age = serde_json::from_str::<Value>(&raw).ok()?["world_version"].as_i64()?;
      Some((age, name, jar))
    })
    .collect();
  out.sort_by(|a, b| b.cmp(a));
  out
}

/// Identificador de cada receta y el objeto que da.
pub fn recipe_names(files: &Files) -> Vec<(String, String)> {
  files.all(&RECIPES).into_iter().filter_map(|(id, v)| Some((id, recipe(v)?.result))).collect()
}

/// La versión pedida o, si no está descargada, la más nueva.
pub fn choose(root: &Path, version: Option<&str>) -> Option<((i64, String, PathBuf), Vec<String>)> {
  let all = versions(root);
  let found = all.iter().find(|v| version == Some(v.1.as_str())).or(all.first())?.clone();
  Some((found, all.into_iter().map(|v| v.1).collect()))
}

/// `null` si aún no hay ninguna versión descargada con estos datos.
#[tauri::command(async)]
pub fn game_data(state: State<'_, AppState>, version: Option<String>) -> Result<Option<GameData>> {
  let Some(((_, name, jar), names)) = choose(&launcher_root_path(&state.db), version.as_deref()) else {
    return Ok(None);
  };
  let mut data = collect(&Files::load(&jar, &WANTED)?, name, names);
  data.items = crate::gamefiles::open_jar(&jar).map(|mut z| crate::gamefiles::items_of(&mut z)).unwrap_or_default();
  Ok(Some(data))
}

/// Solo la lista de objetos, con los de los mods de `at`; vacía si no hay ninguna versión descargada.
#[tauri::command(async)]
pub fn game_items(state: State<'_, AppState>, version: Option<String>, at: Option<String>) -> Vec<String> {
  let found = choose(&launcher_root_path(&state.db), version.as_deref());
  let mut items = found.and_then(|((_, _, jar), _)| crate::gamefiles::open_jar(&jar)).map(|mut z| crate::gamefiles::items_of(&mut z)).unwrap_or_default();
  if let Some(at) = at {
    items.extend(crate::modgame::items(&state, &at));
  }
  items
}

#[cfg(test)]
mod tests {
  use super::*;
  use serde_json::json;

  #[test]
  fn recipes_from_every_era() {
    let now = json!({"type":"minecraft:crafting_shaped","key":{"#":"#minecraft:planks","|":"stick"},"pattern":["##","# "," |"],"result":{"id":"minecraft:x","count":3}});
    let r = recipe(&now).unwrap();
    assert_eq!((r.kind, r.width, r.count, r.cells.len()), ("shaped", 2, 3, 6));
    assert_eq!(r.cells[0], ["#minecraft:planks"]);
    assert!(r.cells[3].is_empty());
    assert_eq!(r.cells[5], ["minecraft:stick"]);
    let old = json!({"type":"crafting_shapeless","ingredients":[[{"item":"a"},{"tag":"b"}]],"result":{"item":"minecraft:y"}});
    assert_eq!(recipe(&old).unwrap().cells, [["minecraft:a", "#minecraft:b"]]);
    let cut = json!({"type":"minecraft:stonecutting","ingredient":{"item":"minecraft:stone"},"result":"minecraft:slab","count":2});
    assert_eq!(recipe(&cut).unwrap().count, 2);
    assert!(recipe(&json!({"type":"minecraft:crafting_special_mapcloning"})).is_none());
    assert!(recipe(&json!({"type":"minecraft:smelting"})).is_none());
  }

  #[test]
  fn machines_say_what_goes_in_and_out() {
    let crush = json!({"type":"create:crushing","ingredients":[{"item":"create:ochrum"}],"results":[{"item":"x:rare","chance":0.2},{"item":"x:sure","count":2}]});
    let r = recipe(&crush).unwrap();
    assert_eq!((r.kind, r.station.as_deref(), r.result.as_str(), r.count, r.chance), ("machine", Some("create:crushing"), "x:sure", 2, None));
    assert_eq!(r.also, [Made { id: "x:rare".into(), count: 1, chance: Some(0.2) }]);
    let fill = json!({"type":"create:filling","ingredients":[{"item":"x:cake"},{"fluidTag":"forge:milk","amount":250}],"results":[{"item":"minecraft:cake"}]});
    let r = recipe(&fill).unwrap();
    assert_eq!((r.cells.len(), &r.fluids), (1, &vec![Fluid { id: "#forge:milk".into(), amount: 250 }]));
    let long = json!({"type":"create:sequenced_assembly","ingredient":{"item":"x:sheet"},"loops":5,"results":[{"id":"x:scrap","chance":30.0},{"id":"x:clock","chance":120.0}],
      "sequence":[{"type":"create:deploying","ingredients":[{"item":"x:half"},{"item":"x:cog"}]},{"type":"create:pressing","ingredients":[{"item":"x:half"}]}]});
    let r = recipe(&long).unwrap();
    assert_eq!((r.result.as_str(), r.chance, r.also[0].chance, r.loops), ("x:clock", Some(0.8), Some(0.2), Some(5)));
    assert_eq!((r.cells.concat(), r.steps), (vec!["x:sheet".to_string(), "x:cog".into()], vec!["create:deploying".to_string(), "create:pressing".into()]));
    let big = json!({"type":"create:mechanical_crafting","pattern":["AAAA"],"key":{"A":{"tag":"c:x"}},"result":{"id":"x:y"}});
    assert_eq!((recipe(&big).unwrap().width, recipe(&big).unwrap().kind), (4, "machine"));
    assert!(recipe(&json!({"type":"jeed:effect_provider","providers":[]})).is_none());
    let wrapped = json!({"type":"crafting_shapeless","ingredients":[{"fabric:type":"fabric:components","base":"minecraft:potion"}],"result":{"id":"x:y"}});
    assert_eq!(recipe(&wrapped).unwrap().cells, [["minecraft:potion"]]);
  }

  #[test]
  fn mods_add_to_the_game() {
    let mut f = Files::fake(vec![("tags/item/planks", json!({"values":["oak"]})), ("recipe/stick", json!({"type":"crafting_shapeless","ingredients":["#planks"],"result":"stick"}))]);
    f.add("minecraft", "tags/item/planks", json!({"values":["mod:palm"]}));
    f.add("mod", "tags/item/planks", json!({"values":["mod:other"]}));
    f.add("mod", "recipe/a/stick", json!({"type":"crafting_shapeless","ingredients":["mod:palm"],"result":"stick"}));
    assert_eq!(f.tag(&ITEM_TAGS, "#planks"), ["minecraft:oak", "mod:palm"]);
    assert_eq!(f.tag(&ITEM_TAGS, "#mod:planks"), ["mod:other"]);
    let d = collect(&f, "x".into(), vec![]);
    assert_eq!(d.recipes.iter().map(|r| r.cells[0][0].as_str()).collect::<Vec<_>>(), ["#minecraft:planks", "mod:palm"]);
    assert_eq!(f.within(&RECIPES).len(), 1, "quien pide solo lo del juego no ve los mods");
    f.add("minecraft", "tags/item/planks", json!({"replace":true,"values":["mod:only"]}));
    assert_eq!(f.tag(&ITEM_TAGS, "#planks"), ["mod:only"]);
  }

  #[test]
  fn tags_are_followed_without_loops() {
    let f = Files::fake(vec![
      ("tags/item/a", json!({"values":["#minecraft:b","minecraft:one",{"id":"two","required":false}]})),
      ("tags/item/b", json!({"values":["#minecraft:a","minecraft:three"]})),
    ]);
    assert_eq!(f.tag(&ITEM_TAGS, "#a"), ["minecraft:three", "minecraft:one", "minecraft:two"]);
  }

  #[test]
  fn heights_add_up_to_one() {
    for (kind, plateau) in [("uniform", 0), ("trapezoid", 0), ("trapezoid", 7), ("trapezoid", 90)] {
      for max in [0, 1, 10, 33] {
        let h = heights(kind, 0, max, plateau);
        assert_eq!(h.len(), max as usize + 1);
        assert!((h.iter().sum::<f32>() - 1.0).abs() < 1e-4, "{kind} {plateau} {max}: {h:?}");
      }
    }
    let h = heights("trapezoid", 0, 10, 0);
    assert!(h[5] > h[4] && h[4] > h[0] && (h[0] - h[10]).abs() < 1e-6);
    assert!(heights("uniform", 5, 1, 0).is_empty());
  }

  #[test]
  fn ore_veins_are_cut_at_the_bottom_and_merged() {
    let config = |ore: &str| json!({"config":{"size":4,"targets":[{"state":{"Name":ore},"target":{"tag":"minecraft:stone_ore_replaceables"}}]}});
    let placed = json!({"placement":[{"type":"minecraft:count","count":7},{"type":"minecraft:height_range","height":{"type":"minecraft:trapezoid","min_inclusive":{"above_bottom":-80},"max_inclusive":{"above_bottom":80}}}]});
    let v = vein("ore_diamond", &placed, &config("minecraft:diamond_ore")).unwrap();
    assert_eq!((v.from, v.amount.len(), v.nether), (-64, 81, false));
    assert!(v.amount[0] > v.amount[1], "lo mejor está en el fondo");
    let half: f32 = v.amount.iter().sum();
    let twice = merge(vec![vein("ore_diamond", &placed, &config("minecraft:diamond_ore")).unwrap(), v]);
    assert_eq!(twice.len(), 1);
    assert!((twice[0].amount.iter().sum::<f32>() - half * 2.0).abs() < 1e-3);
    assert!(vein("ore_dirt", &placed, &config("minecraft:dirt")).is_none());
  }

  /// Datos de los juegos descargados de verdad: `METTA_ROOT=carpeta`.
  #[test]
  #[ignore]
  fn live_game_data() {
    let root = PathBuf::from(std::env::var("METTA_ROOT").unwrap());
    for (_, name, jar) in versions(&root) {
      let started = std::time::Instant::now();
      let mut d = collect(&Files::load(&jar, &WANTED).unwrap(), name.clone(), vec![]);
      d.items = crate::gamefiles::items_of(&mut crate::gamefiles::open_jar(&jar).unwrap());
      let size = serde_json::to_vec(&d).unwrap().len();
      println!("datos {name}: {} recetas, {} etiquetas, {} encantamientos, {} minerales, {} KB, {:?}", d.recipes.len(), d.tags.len(), d.enchantments.len(), d.ores.len(), size / 1024, started.elapsed());
      assert!(d.recipes.len() > 500 && d.tags.values().all(|t| !t.is_empty()));
      for o in &d.ores {
        let best = o.amount.iter().enumerate().max_by(|a, b| a.1.total_cmp(b.1)).unwrap().0 as i32 + o.from;
        println!("datos   {} {:?} de {} a {}, mejor {best}, {:.1} por chunk", o.block, o.place, o.from, o.from + o.amount.len() as i32 - 1, o.amount.iter().sum::<f32>());
      }
      if let Ok(out) = std::env::var("METTA_OUT") {
        std::fs::write(out, serde_json::to_vec(&d).unwrap()).unwrap();
      }
    }
  }
}
