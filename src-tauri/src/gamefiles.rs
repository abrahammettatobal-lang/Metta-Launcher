//! Nombres e imágenes sacados de los archivos del propio juego ya descargado.

use crate::{launcher_root_path, AppState};
use serde_json::Value;
use std::collections::BTreeMap;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::RwLock;
use tauri::State;

const LANG: [&str; 7] = ["block.minecraft.", "biome.minecraft.", "item.minecraft.", "enchantment.minecraft.", "entity.minecraft.", "stat.minecraft.", "trim_pattern.minecraft."];

/// Idioma de la interfaz, con el código del juego.
static LANGUAGE: RwLock<String> = RwLock::new(String::new());

/// `es_es` mientras la interfaz no diga otro.
pub fn chosen_language() -> String {
  let lang = LANGUAGE.read().map(|l| l.clone()).unwrap_or_default();
  if lang.is_empty() { "es_es".into() } else { lang }
}

#[tauri::command]
pub fn set_language(lang: String) {
  let valid = lang.len() <= 8 && lang.chars().all(|c| c.is_ascii_lowercase() || c == '_');
  if let (true, Ok(mut now)) = (valid, LANGUAGE.write()) {
    *now = lang;
  }
}

/// Orden de las listas de recursos: `1.8` < `1.16` < `5` < `29`.
fn index_order(path: &Path) -> (bool, Vec<u32>) {
  let name = path.file_stem().unwrap_or_default().to_string_lossy();
  let numbers: Vec<u32> = name.split('.').filter_map(|n| n.parse().ok()).collect();
  (numbers.len() == 1, numbers)
}

/// Todos los textos del juego en el idioma de la interfaz; vacío si no hay ninguno descargado.
pub fn language(root: &Path) -> serde_json::Map<String, Value> {
  language_in(root, &chosen_language())
}

/// Manda la versión más nueva; las demás ponen lo que ya no existe en ella.
fn language_in(root: &Path, lang: &str) -> serde_json::Map<String, Value> {
  // El inglés no está con los recursos: va dentro del propio juego.
  if lang == "en_us" {
    let mut out = serde_json::Map::new();
    for (_, _, jar) in crate::gamedata::versions(root) {
      let mut raw = Vec::new();
      let read = open_jar(&jar).and_then(|mut zip| zip.by_name("assets/minecraft/lang/en_us.json").ok()?.take(8 << 20).read_to_end(&mut raw).ok());
      let Some(all) = read.and_then(|_| serde_json::from_slice::<serde_json::Map<String, Value>>(&raw).ok()) else { continue };
      for (key, text) in all {
        out.entry(key).or_insert(text);
      }
    }
    return out;
  }
  let file = format!("minecraft/lang/{lang}.json");
  let read = |path: &Path| -> Option<Value> { serde_json::from_slice(&std::fs::read(path).ok()?).ok() };
  let mut indexes: Vec<PathBuf> = std::fs::read_dir(root.join("shared/assets/indexes"))
    .into_iter()
    .flatten()
    .flatten()
    .map(|e| e.path())
    .filter(|p| p.extension().is_some_and(|e| e == "json"))
    .collect();
  indexes.sort_by_key(|p| std::cmp::Reverse(index_order(p)));
  let mut out = serde_json::Map::new();
  for index in indexes {
    let lang = read(&index).and_then(|v| {
      let hash = v["objects"][file.as_str()]["hash"].as_str()?.to_string();
      read(&root.join("shared/assets/objects").join(hash.get(..2)?).join(&hash))
    });
    for (key, text) in lang.iter().filter_map(Value::as_object).flatten() {
      if !out.contains_key(key) {
        out.insert(key.clone(), text.clone());
      }
    }
  }
  out
}

/// Nombres de bloques, biomas, objetos, encantamientos, criaturas y estadísticas.
pub fn names(root: &Path) -> BTreeMap<String, String> {
  let all = language(root);
  let mut out = BTreeMap::new();
  for (key, value) in &all {
    let (Some(id), Some(name)) = (LANG.iter().find_map(|p| key.strip_prefix(p)), value.as_str()) else { continue };
    if !id.contains('.') {
      // El juego llama igual a todos los discos y a todos los moldes.
      let title = all.get(&format!("{key}.new")).and_then(|v| v.as_str());
      let song = id.strip_prefix("music_disc_").and_then(|s| all.get(&format!("{key}.desc")).or(all.get(&format!("jukebox_song.minecraft.{s}")))?.as_str());
      let name = match (title, song.and_then(|s| s.split_once(" - "))) {
        (Some(t), _) => t.to_string(),
        (_, Some((_, song))) => format!("{name} ({song})"),
        _ => name.to_string(),
      };
      out.insert(key.clone(), name);
    }
  }
  // En la 1.20 y la 1.20.1 los moldes no tienen nombre propio: se sacan de lo que hacen.
  let mold = all.get("item.minecraft.smithing_template").and_then(|v| v.as_str()).unwrap_or("Molde de herrería");
  for (key, value) in &all {
    let id = key.strip_prefix("trim_pattern.minecraft.").map(|t| format!("{t}_armor_trim")).or_else(|| key.strip_prefix("upgrade.minecraft.").map(String::from));
    let (Some(id), Some(does)) = (id, value.as_str()) else { continue };
    out.entry(format!("item.minecraft.{id}_smithing_template")).or_insert_with(|| format!("{mold} ({does})"));
  }
  out
}

pub type Zip = zip::ZipArchive<std::io::BufReader<std::fs::File>>;

pub fn open_jar(path: &Path) -> Option<Zip> {
  zip::ZipArchive::new(std::io::BufReader::new(std::fs::File::open(path).ok()?)).ok()
}

/// De dónde salen los dibujos: el juego y, si hay, los mods de una instancia.
pub trait Assets {
  /// Contenido de `assets/<espacio>/<ruta>`.
  fn read(&mut self, space: &str, path: &str) -> Option<Vec<u8>>;
}

impl Assets for Zip {
  fn read(&mut self, space: &str, path: &str) -> Option<Vec<u8>> {
    let mut raw = Vec::new();
    self.by_name(&format!("assets/{space}/{path}")).ok()?.take(400_000).read_to_end(&mut raw).ok()?;
    Some(raw)
  }
}

fn split(id: &str) -> (&str, &str) {
  id.split_once(':').unwrap_or(("minecraft", id))
}

fn json(from: &mut dyn Assets, space: &str, path: &str) -> Option<Value> {
  serde_json::from_slice(&from.read(space, path)?).ok()
}

/// Primer modelo que nombra la definición de un objeto, prefiriendo el de reposo.
fn model_in(v: &Value) -> Option<String> {
  match v {
    Value::Object(o) => {
      if let Some(Value::String(m)) = o.get("model") {
        return Some(m.clone());
      }
      let first = ["fallback", "on_false", "model"].iter().filter_map(|k| o.get(*k));
      let base = o.get("base").and_then(Value::as_str).map(String::from);
      first.filter_map(model_in).next().or(base).or_else(|| o.values().find_map(model_in))
    }
    Value::Array(a) => a.iter().find_map(model_in),
    _ => None,
  }
}

/// Imagen que mejor representa a un objeto, siguiendo sus modelos como el juego.
fn texture(from: &mut dyn Assets, id: &str) -> Option<String> {
  let (space, name) = split(id);
  let mut model = json(from, space, &format!("items/{name}.json")).as_ref().and_then(model_in).unwrap_or_else(|| format!("{space}:item/{name}"));
  let mut found: BTreeMap<String, String> = BTreeMap::new();
  for _ in 0..12 {
    let (space, path) = split(&model);
    let Some(d) = json(from, space, &format!("models/{path}.json")) else { break };
    for (key, value) in d["textures"].as_object().into_iter().flatten() {
      // Lo que dice un modelo manda sobre lo que dice su padre.
      if let Some(t) = value.as_str().or_else(|| value["sprite"].as_str()) {
        found.entry(key.clone()).or_insert_with(|| t.to_string());
      }
    }
    match d["parent"].as_str() {
      Some(parent) => model = parent.to_string(),
      None => break,
    }
  }
  const BEST: [&str; 9] = ["layer0", "front", "north", "all", "texture", "side", "cross", "wall", "particle"];
  let mut pick = BEST.iter().find_map(|k| found.get(*k)).or_else(|| found.values().next())?.clone();
  for _ in 0..8 {
    let Some(key) = pick.strip_prefix('#') else { break };
    pick = found.get(key)?.clone();
  }
  Some(pick)
}

/// Dibujo de un objeto como `data:`.
pub fn icon(from: &mut dyn Assets, id: &str) -> Option<String> {
  use base64::{engine::general_purpose::STANDARD, Engine as _};
  let (space, name) = split(id);
  let raw = texture(from, id).and_then(|t| {
    let (space, path) = split(&t);
    from.read(space, &format!("textures/{path}.png"))
  });
  // Los que dibuja el propio mod suelen tener la imagen con el nombre del objeto.
  let raw = raw.or_else(|| ["item", "block"].iter().find_map(|f| from.read(space, &format!("textures/{f}/{name}.png"))))?;
  Some(format!("data:image/png;base64,{}", STANDARD.encode(raw)))
}

/// Dibujo de cada objeto como `data:`; los que no tienen se omiten.
fn icons(root: &Path, ids: &[String]) -> BTreeMap<String, String> {
  let mut out = BTreeMap::new();
  for (_, _, jar) in crate::gamedata::versions(root).into_iter().take(3) {
    let Some(mut zip) = open_jar(&jar) else { continue };
    for id in ids.iter().filter(|id| id.starts_with("minecraft:")) {
      if !out.contains_key(id) {
        out.extend(icon(&mut zip, id).map(|i| (id.clone(), i)));
      }
    }
    if out.len() == ids.len() {
      break;
    }
  }
  out
}

/// Todos los objetos que existen en esa versión.
pub fn items_of(zip: &mut Zip) -> Vec<String> {
  let within = |folder: &str| -> Vec<String> {
    let mut list: Vec<String> = zip
      .file_names()
      .filter_map(|n| n.strip_prefix("assets/minecraft/")?.strip_prefix(folder)?.strip_suffix(".json"))
      .filter(|n| !n.contains('/') && *n != "air")
      .map(|n| format!("minecraft:{n}"))
      .collect();
    list.sort();
    list
  };
  let now = within("items/");
  if !now.is_empty() {
    return now;
  }
  // Antes de la 1.21.4 solo están los modelos, que incluyen piezas sueltas («clock_12»,
  // «diamond_boots_quartz_trim»…): los objetos de verdad son los que tienen nombre.
  let all = within("models/item/");
  let mut raw = Vec::new();
  let read = zip.by_name("assets/minecraft/lang/en_us.json").ok().and_then(|f| f.take(8 << 20).read_to_end(&mut raw).ok());
  let Some(names) = read.and_then(|_| serde_json::from_slice::<serde_json::Map<String, Value>>(&raw).ok()) else { return all };
  let named = |id: &String| {
    let id = id.replace(':', ".");
    names.contains_key(&format!("item.{id}")) || names.contains_key(&format!("block.{id}")) || (id.ends_with("_smithing_template") && names.contains_key("item.minecraft.smithing_template"))
  };
  all.into_iter().filter(named).collect()
}

#[tauri::command(async)]
pub fn game_names(state: State<'_, AppState>) -> BTreeMap<String, String> {
  names(&launcher_root_path(&state.db))
}

#[tauri::command(async)]
pub fn game_icons(state: State<'_, AppState>, ids: Vec<String>, at: Option<String>) -> BTreeMap<String, String> {
  let ids = &ids[..ids.len().min(400)];
  let (mods, game): (Vec<String>, Vec<String>) = ids.iter().cloned().partition(|i| !i.starts_with("minecraft:"));
  let mut out = icons(&launcher_root_path(&state.db), &game);
  if let (Some(id), false) = (at, mods.is_empty()) {
    out.extend(crate::modgame::icons(&state, &id, &mods));
  }
  out
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::io::Write;

  fn tmp() -> PathBuf {
    std::env::temp_dir().join(format!("metta-game-{}", uuid::Uuid::new_v4()))
  }

  #[test]
  fn names_come_from_the_game() {
    let root = tmp();
    assert!(names(&root).is_empty());
    let put = |rel: &str, body: &str| {
      let path = root.join(rel);
      std::fs::create_dir_all(path.parent().unwrap()).unwrap();
      std::fs::write(path, body).unwrap();
    };
    put("shared/assets/indexes/1.json", r#"{"objects":{"minecraft/lang/es_es.json":{"hash":"abcd","size":1}}}"#);
    put(
      "shared/assets/objects/ab/abcd",
      r#"{"block.minecraft.stone":"Piedra","block.minecraft.bed.no_sleep":"x","biome.minecraft.plains":"Llanura","item.minecraft.stick":"Palo","menu.quit":"Salir"}"#,
    );
    let n = names(&root);
    assert_eq!(n.len(), 3);
    assert_eq!(n["block.minecraft.stone"], "Piedra");
    // Descargar después una versión antigua no cambia los nombres, solo añade los suyos.
    put("shared/assets/indexes/1.16.json", r#"{"objects":{"minecraft/lang/es_es.json":{"hash":"bbcd","size":1}}}"#);
    put("shared/assets/objects/bb/bbcd", r#"{"block.minecraft.stone":"Roca","block.minecraft.grass":"Hierba"}"#);
    let n = names(&root);
    assert_eq!((n["block.minecraft.stone"].as_str(), n["block.minecraft.grass"].as_str()), ("Piedra", "Hierba"));
    let mut order = ["29", "1.16", "legacy", "1.8", "5", "1.7.10"].map(|n| PathBuf::from(format!("{n}.json")));
    order.sort_by_key(|p| index_order(p));
    assert_eq!(order, ["legacy", "1.7.10", "1.8", "1.16", "5", "29"].map(|n| PathBuf::from(format!("{n}.json"))));
    std::fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn each_language_has_its_own_names() {
    let root = tmp();
    let put = |rel: &str, body: &str| {
      let path = root.join(rel);
      std::fs::create_dir_all(path.parent().unwrap()).unwrap();
      std::fs::write(path, body).unwrap();
    };
    put("shared/assets/indexes/1.json", r#"{"objects":{"minecraft/lang/es_es.json":{"hash":"abcd"},"minecraft/lang/fr_fr.json":{"hash":"accd"}}}"#);
    put("shared/assets/objects/ab/abcd", r#"{"block.minecraft.stone":"Piedra"}"#);
    put("shared/assets/objects/ac/accd", r#"{"block.minecraft.stone":"Roche"}"#);
    // El inglés va dentro del propio juego.
    let jar = root.join("shared/versions/1/1.jar");
    std::fs::create_dir_all(jar.parent().unwrap()).unwrap();
    let mut z = zip::ZipWriter::new(std::fs::File::create(&jar).unwrap());
    for (name, body) in [("version.json", r#"{"world_version":1}"#), ("assets/minecraft/lang/en_us.json", r#"{"block.minecraft.stone":"Stone"}"#)] {
      z.start_file::<_, ()>(name, zip::write::FileOptions::default()).unwrap();
      z.write_all(body.as_bytes()).unwrap();
    }
    z.finish().unwrap();
    let stone = |lang: &str| language_in(&root, lang).get("block.minecraft.stone").and_then(|v| v.as_str().map(String::from));
    assert_eq!(["es_es", "fr_fr", "en_us", "ja_jp"].map(stone), [Some("Piedra".into()), Some("Roche".into()), Some("Stone".into()), None]);
    std::fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn icons_follow_the_models() {
    let root = tmp();
    let jar = root.join("shared/versions/1/1.jar");
    std::fs::create_dir_all(jar.parent().unwrap()).unwrap();
    let mut z = zip::ZipWriter::new(std::fs::File::create(&jar).unwrap());
    let mut put = |name: &str, body: &str| {
      z.start_file(name, zip::write::SimpleFileOptions::default()).unwrap();
      z.write_all(body.as_bytes()).unwrap();
    };
    put("version.json", r#"{"world_version":4671}"#);
    let mut asset = |name: &str, body: &str| put(&format!("assets/minecraft/{name}"), body);
    asset("items/stick.json", r#"{"model":{"type":"minecraft:model","model":"minecraft:item/stick"}}"#);
    asset("models/item/stick.json", r#"{"parent":"minecraft:item/generated","textures":{"layer0":"minecraft:item/stick"}}"#);
    asset("textures/item/stick.png", "palo");
    // Encerado: el modelo es el del bloque normal, con la textura por referencia.
    asset("items/waxed_copper.json", r#"{"model":{"type":"minecraft:model","model":"minecraft:block/copper"}}"#);
    asset("models/block/copper.json", r##"{"parent":"block/cube_all","textures":{"all":"block/copper"}}"##);
    asset("models/block/cube_all.json", r##"{"textures":{"particle":"#all","side":"#all"}}"##);
    asset("textures/block/copper.png", "cobre");
    asset("items/bow.json", r#"{"model":{"type":"condition","on_false":{"model":"minecraft:item/bow"},"on_true":{"model":"minecraft:item/bow_pulling"}}}"#);
    asset("models/item/bow.json", r#"{"textures":{"layer0":"item/bow"}}"#);
    asset("textures/item/bow.png", "arco");
    asset("models/item/viejo.json", r#"{"textures":{"layer0":"item/bow"}}"#);
    asset("items/loop.json", r##"{"model":{"model":"block/loop"}}"##);
    asset("models/block/loop.json", r##"{"parent":"block/loop","textures":{"all":"#side","side":"#all"}}"##);
    z.finish().unwrap();
    let ids = ["minecraft:stick", "minecraft:waxed_copper", "minecraft:bow", "minecraft:viejo", "minecraft:loop", "minecraft:nada", "mod:stick"].map(String::from);
    let found = icons(&root, &ids);
    assert_eq!(found.keys().collect::<Vec<_>>(), ["minecraft:bow", "minecraft:stick", "minecraft:viejo", "minecraft:waxed_copper"]);
    assert_eq!(found["minecraft:bow"], found["minecraft:viejo"]);
    assert_eq!(items_of(&mut open_jar(&jar).unwrap()), ["minecraft:bow", "minecraft:loop", "minecraft:stick", "minecraft:waxed_copper"]);
    std::fs::remove_dir_all(root).unwrap();
  }

  /// Antes de la 1.21.4 los modelos traen piezas sueltas que no son objetos.
  #[test]
  fn old_versions_list_only_real_items() {
    let root = tmp();
    std::fs::create_dir_all(&root).unwrap();
    let jar = root.join("1.20.1.jar");
    let write = |lang: Option<&str>| {
      let mut z = zip::ZipWriter::new(std::fs::File::create(&jar).unwrap());
      let mut put = |name: &str, body: &str| {
        z.start_file(format!("assets/minecraft/{name}"), zip::write::SimpleFileOptions::default()).unwrap();
        z.write_all(body.as_bytes()).unwrap();
      };
      for id in ["air", "clock", "clock_12", "stone", "diamond_boots_quartz_trim", "coast_armor_trim_smithing_template"] {
        put(&format!("models/item/{id}.json"), "{}");
      }
      if let Some(lang) = lang {
        put("lang/en_us.json", lang);
      }
      z.finish().unwrap();
    };
    write(Some(r#"{"item.minecraft.clock":"Clock","block.minecraft.stone":"Stone","block.minecraft.air":"Air","item.minecraft.smithing_template":"Smithing Template"}"#));
    assert_eq!(items_of(&mut open_jar(&jar).unwrap()), ["minecraft:clock", "minecraft:coast_armor_trim_smithing_template", "minecraft:stone"]);
    // Sin los nombres no se puede saber: mejor de más que de menos.
    write(None);
    assert_eq!(items_of(&mut open_jar(&jar).unwrap()).len(), 5);
    std::fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn old_smithing_templates_get_a_name() {
    let root = tmp();
    let put = |rel: &str, body: &str| {
      let path = root.join(rel);
      std::fs::create_dir_all(path.parent().unwrap()).unwrap();
      std::fs::write(path, body).unwrap();
    };
    put("shared/assets/indexes/5.json", r#"{"objects":{"minecraft/lang/es_es.json":{"hash":"abcd","size":1}}}"#);
    put(
      "shared/assets/objects/ab/abcd",
      r#"{"item.minecraft.smithing_template":"Molde","trim_pattern.minecraft.coast":"Adorno costero","upgrade.minecraft.netherite_upgrade":"Mejora","trim_pattern.minecraft.eye":"Adorno de ojo","item.minecraft.eye_armor_trim_smithing_template":"Ojo"}"#,
    );
    let n = names(&root);
    assert_eq!(n["item.minecraft.coast_armor_trim_smithing_template"], "Molde (Adorno costero)");
    assert_eq!(n["item.minecraft.netherite_upgrade_smithing_template"], "Molde (Mejora)");
    assert_eq!(n["item.minecraft.eye_armor_trim_smithing_template"], "Ojo");
    std::fs::remove_dir_all(root).unwrap();
  }

  /// Objetos reales que se quedan sin dibujo: `METTA_ROOT=carpeta`.
  #[test]
  #[ignore]
  fn live_icons() {
    let root = PathBuf::from(std::env::var("METTA_ROOT").unwrap());
    let ids = items_of(&mut open_jar(&crate::gamedata::versions(&root)[0].2).unwrap());
    let started = std::time::Instant::now();
    let found = icons(&root, &ids);
    println!("dibujos {} de {} en {:?}", found.len(), ids.len(), started.elapsed());
    let missing: Vec<&str> = ids.iter().filter(|i| !found.contains_key(*i)).map(|i| &i[10..]).collect();
    if let Ok(out) = std::env::var("METTA_ICONS") {
      std::fs::write(out, serde_json::json!({ "names": names(&root), "icons": found }).to_string()).unwrap();
    }
    println!("faltan {}", missing.join(" "));
  }
}
