//! Lo que añaden los mods de una instancia: recetas, objetos, encantamientos,
//! nombres y dibujos, leídos de sus `.jar` y sumados a los del juego.

use crate::gamedata::{self, Files, GameData};
use crate::gamefiles::{self, Assets, Zip};
use crate::modmeta;
use crate::{db, launcher_root_path, resolve_under_launcher_root, AppState};
use serde::Serialize;
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::io::{Cursor, Read, Seek};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use tauri::State;

type Result<T> = std::result::Result<T, String>;
type Inner = zip::ZipArchive<Cursor<Vec<u8>>>;

pub const LOOT: [&str; 2] = ["loot_table/", "loot_tables/"];
const MAX_FILE: u64 = 2 * 1024 * 1024;
const MAX_NESTED: u64 = 48 * 1024 * 1024;
/// Variantes de un mismo idioma, de menos a más importante.
const KIN: [&str; 9] = ["es_ec", "es_cl", "es_uy", "es_ar", "es_mx", "es_es", "pt_pt", "fr_ca", "zh_tw"];

/// Cuánto vale un idioma: manda el de la interfaz, luego sus variantes, y el inglés es el último recurso.
fn weight(lang: &str, chosen: &str) -> Option<usize> {
  match lang {
    l if l == chosen => Some(100),
    "en_us" => Some(0),
    l if l.get(..3) == chosen.get(..3) => KIN.iter().position(|k| *k == l).map(|i| i + 1),
    _ => None,
  }
}

/// Un `.jar`, o uno metido dentro de otro.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
struct Source {
  jar: PathBuf,
  inside: Vec<String>,
}

/// Lo que se saca de un mod.
#[derive(Default)]
struct Found {
  lang: String,
  data: Vec<(String, String, Value)>,
  /// Con el peso de su idioma.
  texts: Vec<(usize, serde_json::Map<String, Value>)>,
  items: Vec<String>,
  assets: Vec<(String, Source)>,
  ids: Vec<String>,
  /// Espacio de nombres → nombre del mod.
  title: Option<(String, String)>,
}

/// Todo lo de una instancia, ya junto.
#[derive(Default)]
struct Library {
  data: Vec<(String, String, Value)>,
  texts: HashMap<String, String>,
  items: BTreeSet<String>,
  assets: HashMap<String, Vec<Source>>,
  ids: BTreeSet<String>,
  titles: BTreeMap<String, String>,
  mods: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModGame {
  pub data: GameData,
  /// Mismas claves que usa el juego: `item.create.wrench`.
  pub names: BTreeMap<String, String>,
  /// Nombre de cada máquina: `create:mixing` → «Mezclado».
  pub stations: BTreeMap<String, String>,
  /// Mod al que pertenece cada espacio de nombres.
  pub origins: BTreeMap<String, String>,
  pub mods: usize,
}

fn scan<R: Read + Seek>(zip: &mut modmeta::Zip<R>, source: &Source, top: bool, out: &mut Found) {
  let mut spaces = BTreeSet::new();
  let mut nested = Vec::new();
  for i in 0..zip.len() {
    let Ok(entry) = zip.by_index(i) else { continue };
    let name = entry.name().to_string();
    let mut parts = name.splitn(3, '/');
    let (Some(kind), Some(space), Some(rest)) = (parts.next(), parts.next(), parts.next()) else { continue };
    let read = || -> Option<Value> {
      let mut raw = Vec::new();
      entry.take(MAX_FILE).read_to_end(&mut raw).ok()?;
      modmeta::lenient_json(String::from_utf8_lossy(&raw).trim_start_matches('\u{feff}'))
    };
    match kind {
      "data" => {
        let Some(path) = rest.strip_suffix(".json").filter(|p| gamedata::WANTED.iter().chain(&LOOT).any(|w| p.starts_with(w))) else { continue };
        if let Some(v) = read() {
          out.data.push((space.to_string(), path.to_string(), v));
        }
      }
      "assets" => {
        spaces.insert(space.to_string());
        let lang = rest.strip_prefix("lang/").and_then(|l| l.strip_suffix(".json"));
        if let Some(at) = lang.and_then(|l| weight(l, &out.lang)) {
          if let Some(Value::Object(all)) = read() {
            out.texts.push((at, all));
          }
        } else if let Some(item) = ["items/", "models/item/"].iter().find_map(|f| rest.strip_prefix(f)?.strip_suffix(".json")) {
          if space != "minecraft" {
            out.items.push(format!("{space}:{item}"));
          }
        }
      }
      "META-INF" if name.ends_with(".jar") && matches!(space, "jars" | "jarjar") => nested.push(name),
      _ => {}
    }
  }
  out.assets.extend(spaces.into_iter().map(|s| (s, source.clone())));
  let meta = modmeta::parse_zip(zip, false, 0);
  if let (true, Some(id)) = (top, &meta.mod_id) {
    out.title = Some((id.clone(), meta.name.clone().unwrap_or_else(|| id.clone())));
  }
  out.ids.extend(meta.mod_id);
  out.ids.extend(meta.provides);
  if source.inside.len() >= 3 {
    return;
  }
  for path in nested {
    let Some(mut inner) = open_inside(zip, &path) else { continue };
    let mut inside = source.inside.clone();
    inside.push(path);
    scan(&mut inner, &Source { jar: source.jar.clone(), inside }, false, out);
  }
}

fn open_inside<R: Read + Seek>(zip: &mut modmeta::Zip<R>, path: &str) -> Option<Inner> {
  let mut raw = Vec::new();
  zip.by_name(path).ok()?.take(MAX_NESTED).read_to_end(&mut raw).ok()?;
  zip::ZipArchive::new(Cursor::new(raw)).ok()
}

fn read_jars(jars: &[PathBuf], lang: &str) -> Library {
  // Un modpack puede llevar cientos de mods: se leen varios a la vez.
  let threads = std::thread::available_parallelism().map_or(2, |n| n.get()).clamp(1, 8);
  let next = std::sync::atomic::AtomicUsize::new(0);
  let found = Mutex::new(Vec::new());
  std::thread::scope(|s| {
    for _ in 0..threads {
      s.spawn(|| loop {
        let at = next.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let Some(jar) = jars.get(at) else { break };
        let Some(mut zip) = gamefiles::open_jar(jar) else { continue };
        let mut one = Found { lang: lang.to_string(), ..Default::default() };
        scan(&mut zip, &Source { jar: jar.clone(), inside: Vec::new() }, true, &mut one);
        if let Ok(mut all) = found.lock() {
          all.push((at, one));
        }
      });
    }
  });
  let mut found = found.into_inner().unwrap_or_default();
  found.sort_by_key(|(at, _)| *at);
  let mut lib = Library { mods: found.iter().filter(|(_, f)| f.title.is_some()).count(), ..Default::default() };
  let mut texts = Vec::new();
  for (_, f) in found {
    lib.data.extend(f.data);
    lib.items.extend(f.items);
    lib.ids.extend(f.ids);
    lib.titles.extend(f.title);
    texts.extend(f.texts);
    for (space, source) in f.assets {
      lib.assets.entry(space).or_default().push(source);
    }
  }
  texts.sort_by_key(|(at, _)| *at);
  for (key, value) in texts.into_iter().flat_map(|(_, t)| t) {
    if let (Value::String(v), false) = (value, key.contains(".minecraft.")) {
      lib.texts.insert(key, v);
    }
  }
  lib
}

/// ¿Se cumple la condición que pone un mod para que exista su receta? Lo que no
/// se entiende (opciones propias de cada mod) se da por cumplido.
fn met(c: &Value, mods: &BTreeSet<String>) -> bool {
  let kind = c["type"].as_str().or_else(|| c["condition"].as_str()).unwrap_or("");
  let kind = kind.rsplit(':').next().unwrap_or("");
  let list = |key: &str| c[key].as_array().into_iter().flatten();
  let here = |v: &Value| v.as_str().is_some_and(|id| mods.contains(id));
  let known = |id: &Value| id.as_str().and_then(|i| i.split_once(':')).is_none_or(|(s, _)| s == "minecraft" || mods.contains(s));
  match kind {
    "false" => false,
    "mod_loaded" => here(&c["modid"]),
    "all_mods_loaded" => list("values").all(here),
    "any_mods_loaded" | "any_mod_loaded" => list("values").any(here),
    "item_exists" => known(&c["item"]),
    "not" => {
      let inner = &c["value"];
      // Al revés de algo que no se entiende, tampoco se sabe: se deja pasar.
      !understood(inner) || !met(inner, mods)
    }
    "and" => list("values").all(|v| met(v, mods)),
    "or" => list("values").any(|v| met(v, mods)),
    _ => true,
  }
}

fn understood(c: &Value) -> bool {
  let kind = c["type"].as_str().or_else(|| c["condition"].as_str()).unwrap_or("");
  matches!(kind.rsplit(':').next().unwrap_or(""), "true" | "false" | "mod_loaded" | "all_mods_loaded" | "any_mods_loaded" | "any_mod_loaded" | "item_exists" | "not" | "and" | "or")
}

fn allowed(d: &Value, mods: &BTreeSet<String>) -> bool {
  ["neoforge:conditions", "fabric:load_conditions", "conditions", "forge:condition"].iter().all(|k| match &d[*k] {
    Value::Array(a) => a.iter().all(|c| met(c, mods)),
    v @ Value::Object(_) => met(v, mods),
    _ => true,
  })
}

/// Las recetas con varias versiones según los mods que haya se quedan en la que toca.
fn unwrap(d: Value, mods: &BTreeSet<String>) -> Option<Value> {
  if !allowed(&d, mods) {
    return None;
  }
  if d["type"] != "forge:conditional" {
    return Some(d);
  }
  let options = d["recipes"].as_array()?;
  options.iter().find(|o| allowed(o, mods)).and_then(|o| unwrap(o["recipe"].clone(), mods))
}

/// Solo cuentan las cosas de mods que están puestos.
fn present(id: &str, spaces: &BTreeSet<&str>) -> bool {
  id.trim_start_matches('#').split_once(':').is_none_or(|(s, _)| spaces.contains(s))
}

/// Carpetas que esta versión del juego no lee. Un mod para varias versiones trae
/// las de todas y saldría todo repetido.
fn other_era(files: &Files) -> [&'static str; 3] {
  if files.has("recipe/") || files.has("loot_table/") { ["recipes/", "tags/items/", "loot_tables/"] } else { ["recipe/", "tags/item/", "loot_table/"] }
}

fn merge(mut files: Files, lib: &Library, wanted: &[&str]) -> Files {
  let skip = other_era(&files);
  for (space, name, value) in lib.data.iter().filter(|(_, name, _)| wanted.iter().any(|f| name.starts_with(f)) && !skip.iter().any(|f| name.starts_with(f))) {
    match unwrap(value.clone(), &lib.ids) {
      Some(v) => files.add(space, name, v),
      None => continue,
    }
  }
  files
}

fn station_name(id: &str, texts: &HashMap<String, String>) -> String {
  let (space, path) = id.split_once(':').unwrap_or(("minecraft", id));
  let path = path.replace('/', ".");
  let keys = [
    format!("{space}.recipe.{path}"),
    format!("recipe.{space}.{path}"),
    format!("emi.category.{space}.{path}"),
    format!("{space}.jei.{path}"),
    format!("{space}.jei.category.{path}"),
    format!("jei.{space}.{path}"),
    format!("gui.jei.category.{space}.{path}"),
    format!("{space}.rei.{path}"),
    format!("{space}.container.{path}"),
    format!("container.{space}.{path}"),
    format!("block.{space}.{path}"),
  ];
  let found = keys.iter().find_map(|k| texts.get(k)).filter(|t| !t.contains('%'));
  found.cloned().unwrap_or_else(|| {
    let words = path.replace(['_', '.'], " ");
    let mut letters = words.chars();
    letters.next().map(|f| f.to_uppercase().chain(letters).collect()).unwrap_or(words)
  })
}

fn names(lib: &Library) -> BTreeMap<String, String> {
  let kinds = ["item.", "block.", "enchantment.", "fluid.", "biome.", "entity."];
  let useful = |k: &str| kinds.iter().any(|p| k.strip_prefix(p).is_some_and(|r| r.contains('.')));
  lib.texts.iter().filter(|(k, _)| useful(k)).map(|(k, v)| (k.clone(), v.clone())).collect()
}

fn assemble(files: Files, lib: &Library, version: String) -> ModGame {
  let files = merge(files, lib, &gamedata::WANTED);
  let mut data = gamedata::collect(&files, version, Vec::new());
  let spaces: BTreeSet<&str> = ["minecraft"].into_iter().chain(lib.assets.keys().map(String::as_str)).chain(lib.ids.iter().map(String::as_str)).collect();
  data.recipes.retain(|r| present(&r.result, &spaces));
  for r in &mut data.recipes {
    r.also.retain(|m| present(&m.id, &spaces));
  }
  for list in data.tags.values_mut() {
    list.retain(|id| present(id, &spaces));
  }
  data.enchantments.retain(|e| present(&e.id, &spaces));
  data.items = lib.items.iter().cloned().collect();
  let stations = data.recipes.iter().flat_map(|r| r.station.iter().chain(&r.steps)).collect::<BTreeSet<_>>();
  let stations = stations.into_iter().map(|s| (s.clone(), station_name(s, &lib.texts))).collect();
  ModGame { data, names: names(lib), stations, origins: lib.titles.clone(), mods: lib.mods }
}

/// El propio Forge o NeoForge, que también trae etiquetas de las que dependen los mods.
fn loader_jar(root: &Path, row: &db::InstanceRow) -> Option<PathBuf> {
  let v = &row.loader_version;
  let path = match row.loader_type.as_str() {
    "neoforge" => format!("libraries/net/neoforged/neoforge/{v}/neoforge-{v}-universal.jar"),
    "forge" => {
      let v = if v.contains('-') { v.clone() } else { format!("{}-{v}", row.minecraft_version) };
      format!("libraries/net/minecraftforge/forge/{v}/forge-{v}-universal.jar")
    }
    _ => return None,
  };
  Some(root.join(path)).filter(|p| p.is_file())
}

fn jars_in(dir: &Path) -> Vec<PathBuf> {
  let list = std::fs::read_dir(dir.join("mods")).into_iter().flatten().flatten().map(|e| e.path());
  let mut mods: Vec<PathBuf> = list.filter(|p| p.extension().is_some_and(|e| e.eq_ignore_ascii_case("jar"))).collect();
  mods.sort();
  mods
}

/// Los mods que valen en un sitio: una instancia, o un mundo suyo o de un servidor.
struct Place {
  root: PathBuf,
  jars: Vec<PathBuf>,
  version: Option<String>,
}

fn place(state: &AppState, at: &str) -> Result<Place> {
  let root = launcher_root_path(&state.db);
  let own = |row: db::InstanceRow, dir: &Path| Place {
    jars: loader_jar(&root, &row).into_iter().chain(jars_in(dir)).collect(),
    root: root.clone(),
    version: Some(row.minecraft_version),
  };
  if let Some(row) = db::instance_get(&state.db, at)? {
    let dir = resolve_under_launcher_root(&state.db, &row.instance_path)?;
    return Ok(own(row, &dir));
  }
  let path = resolve_under_launcher_root(&state.db, at)?;
  for row in db::instances_list(&state.db)? {
    let dir = resolve_under_launcher_root(&state.db, &row.instance_path)?;
    if path.starts_with(&dir) {
      return Ok(own(row, &dir));
    }
  }
  let dir = path.ancestors().take_while(|p| p.starts_with(&root) && *p != root).find(|p| p.join("mods").is_dir());
  Ok(Place { jars: dir.map(jars_in).unwrap_or_default(), root, version: None })
}

/// Los datos del juego y, encima, los de los mods que haya en ese mundo.
pub fn files_at(state: &AppState, world: &str, jar: &Path, wanted: &[&str]) -> Result<Files> {
  let files = Files::load(jar, wanted)?;
  let jars = place(state, world)?.jars;
  if jars.is_empty() {
    return Ok(files);
  }
  Ok(merge(files, &library(&jars), wanted))
}

type Stamp = Vec<(PathBuf, u64, Option<std::time::SystemTime>)>;
static LAST: Mutex<Option<(String, Stamp, Arc<Library>)>> = Mutex::new(None);

/// La última instancia consultada se recuerda mientras no cambien sus mods.
fn library(jars: &[PathBuf]) -> Arc<Library> {
  let stamp: Stamp = jars.iter().map(|p| (p.clone(), p.metadata().map_or(0, |m| m.len()), p.metadata().and_then(|m| m.modified()).ok())).collect();
  let lang = gamefiles::chosen_language();
  let mut last = LAST.lock().unwrap_or_else(|e| e.into_inner());
  if let Some((spoken, known, lib)) = &*last {
    if *spoken == lang && *known == stamp {
      return lib.clone();
    }
  }
  let lib = Arc::new(read_jars(jars, &lang));
  *last = Some((lang, stamp, lib.clone()));
  lib
}

/// `null` si falta descargar esa versión del juego.
#[tauri::command(async)]
pub fn mod_game_data(state: State<'_, AppState>, at: String, version: Option<String>) -> Result<Option<ModGame>> {
  let here = place(&state, &at)?;
  let version = version.or(here.version).unwrap_or_default();
  let Some((_, _, jar)) = gamedata::versions(&here.root).into_iter().find(|v| v.1 == version) else {
    return Ok(None);
  };
  let files = Files::load(&jar, &gamedata::WANTED)?;
  let mut game = assemble(files, &library(&here.jars), version);
  let own = gamefiles::open_jar(&jar).map(|mut z| gamefiles::items_of(&mut z)).unwrap_or_default();
  game.data.items.splice(0..0, own);
  Ok(Some(game))
}

/// Nombres de lo que añaden los mods de una instancia.
#[tauri::command(async)]
pub fn mod_names(state: State<'_, AppState>, at: String) -> Result<BTreeMap<String, String>> {
  let here = place(&state, &at)?;
  Ok(if here.jars.is_empty() { BTreeMap::new() } else { names(&library(&here.jars)) })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyNames {
  /// `key.jei.showRecipe` → «Ver receta».
  pub names: BTreeMap<String, String>,
  /// Nombre de cada mod por su identificador.
  pub mods: BTreeMap<String, String>,
}

/// Cómo se llama cada tecla según el juego y los mods de esa instancia.
#[tauri::command(async)]
pub fn key_names(state: State<'_, AppState>, at: String, ids: Vec<String>) -> Result<KeyNames> {
  let here = place(&state, &at)?;
  let game = gamefiles::language(&here.root);
  let lib = (!here.jars.is_empty()).then(|| library(&here.jars));
  let names = ids
    .into_iter()
    .filter_map(|id| {
      let own = lib.as_ref().and_then(|l| l.texts.get(&id).cloned());
      let name = own.or_else(|| Some(game.get(&id)?.as_str()?.to_string()))?;
      Some((id, name))
    })
    .collect();
  Ok(KeyNames { names, mods: lib.map(|l| l.titles.clone()).unwrap_or_default() })
}

/// Dibujos del juego y de los mods, abriendo solo los `.jar` que hagan falta.
struct Shelf<'a> {
  game: Option<Zip>,
  mods: &'a HashMap<String, Vec<Source>>,
  open: HashMap<&'a Source, Option<Box<dyn Assets>>>,
}

impl Assets for Inner {
  fn read(&mut self, space: &str, path: &str) -> Option<Vec<u8>> {
    let mut raw = Vec::new();
    self.by_name(&format!("assets/{space}/{path}")).ok()?.take(400_000).read_to_end(&mut raw).ok()?;
    Some(raw)
  }
}

fn open(source: &Source) -> Option<Box<dyn Assets>> {
  let mut outer = gamefiles::open_jar(&source.jar)?;
  let mut inside = source.inside.iter();
  let Some(first) = inside.next() else { return Some(Box::new(outer)) };
  let mut zip = open_inside(&mut outer, first)?;
  for path in inside {
    zip = open_inside(&mut zip, path)?;
  }
  Some(Box::new(zip))
}

impl Assets for Shelf<'_> {
  fn read(&mut self, space: &str, path: &str) -> Option<Vec<u8>> {
    let mods = self.mods;
    if space == "minecraft" {
      return self.game.as_mut()?.read(space, path);
    }
    mods.get(space)?.iter().find_map(|s| self.open.entry(s).or_insert_with(|| open(s)).as_mut()?.read(space, path))
  }
}

fn draw(root: &Path, lib: &Library, version: Option<&str>, ids: &[String]) -> BTreeMap<String, String> {
  let game = gamedata::choose(root, version).and_then(|((_, _, jar), _)| gamefiles::open_jar(&jar));
  let mut shelf = Shelf { game, mods: &lib.assets, open: HashMap::new() };
  ids.iter().filter_map(|id| Some((id.clone(), gamefiles::icon(&mut shelf, id)?))).collect()
}

pub fn items(state: &AppState, at: &str) -> Vec<String> {
  match place(state, at) {
    Ok(here) if !here.jars.is_empty() => library(&here.jars).items.iter().cloned().collect(),
    _ => Vec::new(),
  }
}

pub fn icons(state: &AppState, at: &str, ids: &[String]) -> BTreeMap<String, String> {
  match place(state, at) {
    Ok(here) if !here.jars.is_empty() => draw(&here.root, &library(&here.jars), here.version.as_deref(), ids),
    _ => BTreeMap::new(),
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use serde_json::json;
  use std::io::Write;

  fn jar(files: &[(&str, &[u8])]) -> Vec<u8> {
    let mut z = zip::ZipWriter::new(Cursor::new(Vec::new()));
    for (name, body) in files {
      z.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
      z.write_all(body).unwrap();
    }
    z.finish().unwrap().into_inner()
  }

  fn ids(list: &[&str]) -> BTreeSet<String> {
    list.iter().map(|s| s.to_string()).collect()
  }

  #[test]
  fn conditions_follow_the_installed_mods() {
    let mods = ids(&["create"]);
    let loaded = |id: &str| json!({"type":"neoforge:mod_loaded","modid":id});
    assert!(met(&loaded("create"), &mods) && !met(&loaded("ae2"), &mods));
    assert!(!met(&json!({"type":"neoforge:not","value":loaded("create")}), &mods));
    assert!(met(&json!({"type":"forge:not","value":{"type":"quark:flag","flag":"x"}}), &mods));
    assert!(!met(&json!({"type":"forge:and","values":[loaded("create"), loaded("ae2")]}), &mods));
    assert!(met(&json!({"condition":"fabric:any_mods_loaded","values":["ae2","create"]}), &mods));
    assert!(!met(&json!({"type":"forge:item_exists","item":"ae2:quartz"}), &mods));
    let two = json!({"type":"forge:conditional","recipes":[
      {"conditions":[loaded("ae2")],"recipe":{"type":"a"}},
      {"conditions":[loaded("create")],"recipe":{"type":"b"}}]});
    assert_eq!(unwrap(two, &mods).unwrap()["type"], "b");
  }

  #[test]
  fn a_mod_and_the_ones_inside_it_are_read() {
    let dir = std::env::temp_dir().join(format!("metta-modgame-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    let inner = jar(&[
      ("fabric.mod.json", br#"{"id":"lib","version":"1"}"#),
      ("data/c/tags/item/gears.json", br#"{"values":["gears:gear",{"id":"ae2:gear","required":false}]}"#),
      ("assets/lib/textures/item/cog.png", b"rueda"),
    ]);
    let path = dir.join("gears.jar");
    let body = jar(&[
      ("fabric.mod.json", br#"{"id":"gears","name":"Engranajes","version":"1"}"#),
      ("data/gears/recipe/machine.json", br##"{"type":"gears:grinding","ingredients":["#c:gears"],"result":{"id":"gears:dust"}}"##),
      ("data/gears/recipe/other.json", br##"{"type":"crafting_shapeless","ingredients":["#c:gears"],"result":{"id":"ae2:dust"}}"##),
      ("data/gears/recipes/old.json", br##"{"type":"crafting_shapeless","ingredients":["stick"],"result":{"item":"gears:old"}}"##),
      ("assets/gears/lang/en_us.json", br#"{"item.gears.gear":"Gear","item.gears.dust":"Dust","gears.recipe.grinding":"Grinding"}"#),
      ("assets/gears/lang/es_es.json", br#"{"item.gears.gear":"Engranaje"}"#),
      ("assets/gears/items/gear.json", br#"{"model":{"type":"minecraft:model","model":"gears:item/gear"}}"#),
      ("assets/gears/models/item/gear.json", br#"{"textures":{"layer0":"lib:item/cog"}}"#),
      ("assets/gears/textures/item/dust.png", b"polvo"),
      ("META-INF/jars/lib.jar", &inner),
    ]);
    std::fs::write(&path, body).unwrap();
    let vanilla = Files::fake(vec![("recipe/stick", json!({"type":"crafting_shapeless","ingredients":["planks"],"result":"stick"}))]);
    let lib = read_jars(&[path], "es_es");
    assert_eq!((lib.mods, &lib.ids), (1, &ids(&["gears", "lib"])));
    let g = assemble(vanilla, &lib, "1".into());
    assert_eq!(g.data.recipes.iter().map(|r| r.result.as_str()).collect::<Vec<_>>(), ["minecraft:stick", "gears:dust"], "sin lo de mods que no están ni lo de otras versiones");
    assert_eq!(g.data.tags["#c:gears"], ["gears:gear"]);
    assert_eq!((g.names["item.gears.gear"].as_str(), g.names["item.gears.dust"].as_str()), ("Engranaje", "Dust"));
    assert_eq!(g.stations["gears:grinding"], "Grinding");
    assert_eq!(g.origins["gears"], "Engranajes");
    let drawn = draw(&dir, &lib, None, &["gears:gear", "gears:dust", "gears:nada"].map(String::from));
    assert_eq!(drawn.keys().collect::<Vec<_>>(), ["gears:dust", "gears:gear"], "el dibujo puede estar en otro mod");
    std::fs::remove_dir_all(dir).unwrap();
  }

  /// Mods de verdad: `METTA_ROOT=carpeta` y, si hace falta, `METTA_JAR=juego.jar`.
  #[test]
  #[ignore]
  fn live_mods() {
    let root = PathBuf::from(std::env::var("METTA_ROOT").unwrap());
    let game = std::env::var("METTA_JAR").map(PathBuf::from).unwrap_or_else(|_| gamedata::versions(&root)[0].2.clone());
    for e in std::fs::read_dir(root.join("instances")).unwrap().flatten() {
      let mut jars: Vec<PathBuf> = std::fs::read_dir(e.path().join("mods")).into_iter().flatten().flatten().map(|m| m.path()).filter(|p| p.extension().is_some_and(|x| x == "jar")).collect();
      jars.sort();
      if jars.is_empty() {
        continue;
      }
      let started = std::time::Instant::now();
      let old = jars.iter().any(|j| j.to_string_lossy().contains("1.20.1"));
      let vanilla = if old { Files::default() } else { Files::load(&game, &gamedata::WANTED).unwrap() };
      let lib = read_jars(&jars, "es_es");
      let read = started.elapsed();
      let g = assemble(vanilla, &lib, "x".into());
      let machines = g.data.recipes.iter().filter(|r| r.kind == "machine").count();
      let holes = g.data.recipes.iter().filter(|r| r.cells.iter().flatten().any(|c| g.data.tags.get(c).is_some_and(Vec::is_empty))).count();
      let named: Vec<String> = g.data.items.iter().filter(|i| ["item", "block"].iter().any(|k| g.names.contains_key(&format!("{k}.{}", i.replace(':', "."))))).cloned().collect();
      println!("{}: {} mods, {} recetas ({machines} de máquinas, {holes} con huecos), {} objetos con nombre, {} máquinas, {} KB, leer {read:?}, total {:?}", e.file_name().to_string_lossy(), g.mods, g.data.recipes.len(), named.len(), g.stations.len(), serde_json::to_vec(&g).unwrap().len() / 1024, started.elapsed());
      let t = std::time::Instant::now();
      let some: Vec<String> = named.iter().step_by((named.len() / 300).max(1)).cloned().collect();
      let drawn = draw(&root, &lib, None, &some);
      println!("   dibujos {} de {} en {:?}; faltan {:?}", drawn.len(), some.len(), t.elapsed(), some.iter().filter(|i| !drawn.contains_key(*i)).take(12).collect::<Vec<_>>());
      println!("   {:?}", g.stations.iter().take(14).collect::<Vec<_>>());
    }
  }
}
