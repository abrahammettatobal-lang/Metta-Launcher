//! Datos de cada jugador en un mundo: inventario, vida, experiencia y posición.

use crate::nbt::{Compound, Document, Tag};
use crate::{launcher_root_path, resolve_under_launcher_root, worlds, AppState};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::io::Read;
use std::path::{Path, PathBuf};
use tauri::State;

type Result<T> = std::result::Result<T, String>;
type App<'a> = State<'a, AppState>;

/// Desde la 1.20.5 los objetos llevan componentes en vez de «tag».
const COMPONENTS: i64 = 3837;
/// Desde la 1.21.5 la armadura va aparte del inventario.
const EQUIPMENT: i64 = 4325;
const WORN: [(&str, i64); 5] = [("feet", 100), ("legs", 101), ("chest", 102), ("head", 103), ("offhand", -106)];

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Item {
  /// 0–8 barra rápida, 9–35 mochila, 100–103 armadura, -106 mano izquierda.
  pub slot: i64,
  pub id: String,
  pub count: i64,
  pub damage: i64,
  pub name: Option<String>,
  pub enchantments: Vec<(String, i64)>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Player {
  /// `null`: quien juega a solas en un mundo antiguo, guardado en level.dat.
  pub uuid: Option<String>,
  pub name: Option<String>,
  pub owner: bool,
  pub health: f32,
  pub food: i64,
  pub level: i64,
  pub game_mode: i64,
  pub position: [f64; 3],
  pub dimension: String,
  /// Donde murió por última vez.
  pub death: Option<([i64; 3], String)>,
  pub inventory: Vec<Item>,
  pub ender: Vec<Item>,
  /// Se pueden añadir objetos: los mundos muy antiguos usan números.
  pub editable: bool,
}

#[derive(Debug, Default, Clone, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Changes {
  pub health: Option<f32>,
  pub food: Option<i32>,
  pub level: Option<i32>,
  pub game_mode: Option<i32>,
  pub place: Option<Place>,
  pub clear_effects: bool,
  /// Casillas que se vacían; las del cofre de Ender van aparte.
  pub remove: Vec<i64>,
  pub remove_ender: Vec<i64>,
  pub repair: Vec<i64>,
  pub give: Vec<Gift>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Place {
  pub x: f64,
  pub y: f64,
  pub z: f64,
  pub dimension: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Gift {
  pub id: String,
  pub count: i32,
}

// ─── Lectura ─────────────────────────────────────────────────────────────────

fn int(c: &Compound, key: &str) -> Option<i64> {
  c.get(key).and_then(Tag::as_i64)
}

fn float(tag: Option<&Tag>) -> Option<f64> {
  match tag? {
    Tag::Float(v) => Some(*v as f64),
    Tag::Double(v) => Some(*v),
    other => other.as_i64().map(|v| v as f64),
  }
}

fn dimension(tag: Option<&Tag>) -> String {
  match tag.and_then(Tag::as_i64) {
    Some(-1) => "minecraft:the_nether".into(),
    Some(1) => "minecraft:the_end".into(),
    _ => tag.and_then(Tag::as_str).unwrap_or("minecraft:overworld").into(),
  }
}

/// Texto con formato, en JSON o ya como NBT, reducido a letras.
pub fn plain(tag: &Tag) -> Option<String> {
  fn json(v: &serde_json::Value) -> String {
    match v {
      serde_json::Value::String(s) => s.clone(),
      serde_json::Value::Array(a) => a.iter().map(json).collect(),
      serde_json::Value::Object(o) => o.get("text").map(json).unwrap_or_default() + &o.get("extra").map(json).unwrap_or_default(),
      _ => String::new(),
    }
  }
  fn nbt(t: &Tag) -> String {
    match t {
      Tag::String(s) => s.clone(),
      Tag::List(l) => l.iter().map(nbt).collect(),
      Tag::Compound(c) => c.get("text").map(nbt).unwrap_or_default() + &c.get("extra").map(nbt).unwrap_or_default(),
      _ => String::new(),
    }
  }
  let text = match tag {
    Tag::String(s) => serde_json::from_str(s).map(|v| json(&v)).unwrap_or_else(|_| s.clone()),
    other => nbt(other),
  };
  Some(crate::packs::strip_formatting(&text).trim().to_string()).filter(|s| !s.is_empty())
}

fn enchantments(tag: Option<&Tag>) -> Vec<(String, i64)> {
  match tag {
    Some(Tag::List(l)) => l
      .iter()
      .filter_map(Tag::as_compound)
      .filter_map(|e| Some((e.get("id")?.as_str().map(String::from).or_else(|| Some(int(e, "id")?.to_string()))?, int(e, "lvl")?)))
      .collect(),
    Some(Tag::Compound(c)) => {
      let levels = c.get("levels").and_then(Tag::as_compound).unwrap_or(c);
      levels.entries().filter_map(|(k, v)| Some((k.to_string(), v.as_i64()?))).collect()
    }
    _ => Vec::new(),
  }
}

pub fn item(c: &Compound, slot: i64) -> Option<Item> {
  let id = match c.get("id")? {
    Tag::String(s) if s.contains(':') => s.clone(),
    Tag::String(s) => format!("minecraft:{s}"),
    other => format!("#{}", other.as_i64()?),
  };
  let count = int(c, "count").or_else(|| int(c, "Count")).unwrap_or(1);
  let (damage, name, mut magic) = if let Some(k) = c.get("components").and_then(Tag::as_compound) {
    let magic = [enchantments(k.get("minecraft:enchantments")), enchantments(k.get("minecraft:stored_enchantments"))].concat();
    (int(k, "minecraft:damage").unwrap_or(0), k.get("minecraft:custom_name").and_then(plain), magic)
  } else {
    let tag = c.get("tag").and_then(Tag::as_compound);
    let get = |key: &str| tag.and_then(|t| t.get(key));
    let magic = [enchantments(get("Enchantments")), enchantments(get("ench")), enchantments(get("StoredEnchantments"))].concat();
    let name = get("display").and_then(Tag::as_compound).and_then(|d| d.get("Name")).and_then(plain);
    (get("Damage").and_then(Tag::as_i64).unwrap_or(0), name, magic)
  };
  magic.sort();
  (id != "minecraft:air" && count > 0).then_some(Item { slot, id, count, damage, name, enchantments: magic })
}

fn items(tag: Option<&Tag>) -> Vec<Item> {
  let list = tag.and_then(Tag::as_list).unwrap_or(&[]);
  let mut out: Vec<Item> = list
    .iter()
    .filter_map(Tag::as_compound)
    .filter_map(|c| {
      let slot = int(c, "Slot")?;
      // La mano izquierda es la casilla -106, que en un byte sin signo se lee 150.
      item(c, if slot == 150 { -106 } else { slot })
    })
    .collect();
  out.sort_by_key(|i| i.slot);
  out
}

fn read(p: &Compound, uuid: Option<String>, name: Option<String>, owner: bool) -> Player {
  let mut inventory = items(p.get("Inventory"));
  let worn = p.get("equipment").and_then(Tag::as_compound);
  inventory.extend(WORN.iter().filter_map(|(key, slot)| item(worn?.get(key)?.as_compound()?, *slot)));
  let pos = p.get("Pos").and_then(Tag::as_list).unwrap_or(&[]);
  let death = p.get("LastDeathLocation").and_then(Tag::as_compound).and_then(|d| match d.get("pos") {
    Some(Tag::IntArray(v)) if v.len() == 3 => Some(([v[0] as i64, v[1] as i64, v[2] as i64], dimension(d.get("dimension")))),
    _ => None,
  });
  Player {
    uuid,
    name,
    owner,
    health: float(p.get("Health").or_else(|| p.get("HealF"))).unwrap_or(20.0) as f32,
    food: int(p, "foodLevel").unwrap_or(20),
    level: int(p, "XpLevel").unwrap_or(0),
    game_mode: int(p, "playerGameType").unwrap_or(0),
    position: std::array::from_fn(|i| float(pos.get(i)).unwrap_or(0.0)),
    dimension: dimension(p.get("Dimension")),
    death,
    ender: items(p.get("EnderItems")),
    editable: int(p, "DataVersion").is_some_and(|v| v >= 1451),
    inventory,
  }
}

/// UUID guardado como cuatro enteros.
pub fn uuid_of(tag: Option<&Tag>) -> Option<String> {
  let Some(Tag::IntArray(v)) = tag else { return None };
  let raw = v.iter().fold(0u128, |n, part| n << 32 | *part as u32 as u128);
  (v.len() == 4).then(|| uuid::Uuid::from_u128(raw).to_string())
}

/// Nombres que el juego recuerda, en la carpeta de la instancia o del servidor.
pub fn known_names(world: &Path) -> BTreeMap<String, String> {
  let mut out = BTreeMap::new();
  for dir in world.ancestors().skip(1).take(2) {
    let list: Vec<serde_json::Value> =
      std::fs::read(dir.join("usercache.json")).ok().and_then(|raw| serde_json::from_slice(&raw).ok()).unwrap_or_default();
    for e in list {
      if let (Some(id), Some(name)) = (e["uuid"].as_str(), e["name"].as_str()) {
        out.entry(id.to_lowercase()).or_insert_with(|| name.to_string());
      }
    }
  }
  out
}

fn player_dir(world: &Path) -> PathBuf {
  // Desde la 26.x van en otra carpeta.
  let new = world.join("players/data");
  if new.is_dir() { new } else { world.join("playerdata") }
}

struct Owner {
  uuid: Option<String>,
  /// Su ficha está dentro de level.dat.
  inside: bool,
}

fn owner_of(data: &Compound) -> Owner {
  let player = data.get("Player").and_then(Tag::as_compound);
  Owner {
    uuid: uuid_of(data.get("singleplayer_uuid")).or_else(|| uuid_of(player.and_then(|p| p.get("UUID")))),
    inside: player.is_some(),
  }
}

fn list(world: &Path) -> Result<Vec<Player>> {
  let level = Document::read_file(&world.join("level.dat"))?;
  let data = level.root.get("Data").and_then(Tag::as_compound).ok_or("level.dat no tiene el formato esperado.")?;
  let owner = owner_of(data);
  let names = known_names(world);
  let mut out = Vec::new();
  if let Some(p) = data.get("Player").and_then(Tag::as_compound) {
    out.push(read(p, owner.uuid.clone(), owner.uuid.as_ref().and_then(|u| names.get(u).cloned()), true));
  }
  for e in std::fs::read_dir(player_dir(world)).into_iter().flatten().flatten().take(500) {
    let path = e.path();
    let id = path.file_stem().unwrap_or_default().to_string_lossy().to_lowercase();
    if path.extension().is_none_or(|x| x != "dat") || uuid::Uuid::parse_str(&id).is_err() {
      continue;
    }
    let mine = owner.uuid.as_deref() == Some(id.as_str());
    // En los mundos de una persona manda level.dat.
    if mine && owner.inside {
      continue;
    }
    if let Ok(doc) = Document::read_file(&path) {
      out.push(read(&doc.root, Some(id.clone()), names.get(&id).cloned(), mine));
    }
  }
  out.sort_by_key(|p| (!p.owner, p.name.clone().map(|n| n.to_lowercase())));
  Ok(out)
}

// ─── Cambios ─────────────────────────────────────────────────────────────────

/// Experiencia acumulada al llegar justo a un nivel.
fn experience(level: i32) -> i32 {
  let n = level as f64;
  let total = match level {
    ..=16 => n * n + 6.0 * n,
    17..=31 => 2.5 * n * n - 40.5 * n + 360.0,
    _ => 4.5 * n * n - 162.5 * n + 2220.0,
  };
  total.min(i32::MAX as f64) as i32
}

fn list_mut<'a>(p: &'a mut Compound, key: &str) -> &'a mut Vec<Tag> {
  if !matches!(p.get(key), Some(Tag::List(_))) {
    p.set(key, Tag::List(Vec::new()));
  }
  match p.get_mut(key) {
    Some(Tag::List(l)) => l,
    _ => unreachable!("se acaba de crear"),
  }
}

fn slot_of(tag: &Tag) -> Option<i64> {
  tag.as_compound().and_then(|c| int(c, "Slot")).map(|s| if s == 150 { -106 } else { s })
}

fn valid_id(id: &str) -> bool {
  let ok = |s: &str| !s.is_empty() && s.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || "_-./".contains(c));
  id.split_once(':').is_some_and(|(a, b)| ok(a) && ok(b))
}

fn repair(item: &mut Compound) {
  if let Some(Tag::Compound(k)) = item.get_mut("components") {
    k.remove("minecraft:damage");
  }
  if let Some(Tag::Compound(t)) = item.get_mut("tag") {
    if t.get("Damage").is_some() {
      t.set("Damage", Tag::Int(0));
    }
  }
}

fn apply(p: &mut Compound, c: &Changes) -> Result<()> {
  if let Some(v) = c.health {
    // Con más vida que el máximo, el juego la recorta al entrar.
    p.set("Health", Tag::Float(v.clamp(1.0, 1024.0)));
    if v >= 20.0 {
      p.set("Fire", Tag::Short(-20));
      p.set("Air", Tag::Short(300));
    }
  }
  if let Some(v) = c.food {
    p.set("foodLevel", Tag::Int(v.clamp(0, 20)));
    p.set("foodSaturationLevel", Tag::Float(if v >= 20 { 5.0 } else { 0.0 }));
  }
  if let Some(v) = c.level {
    let v = v.clamp(0, 20_000);
    p.set("XpLevel", Tag::Int(v));
    p.set("XpP", Tag::Float(0.0));
    p.set("XpTotal", Tag::Int(experience(v)));
  }
  if let Some(v) = c.game_mode.filter(|v| (0..=3).contains(v)) {
    p.set("playerGameType", Tag::Int(v));
    if let Some(Tag::Compound(a)) = p.get_mut("abilities") {
      for (key, on) in [("mayfly", v == 1 || v == 3), ("invulnerable", v == 1 || v == 3), ("instabuild", v == 1), ("flying", v == 3), ("mayBuild", v < 2)] {
        a.set(key, Tag::Byte(on as i8));
      }
    }
  }
  if let Some(to) = &c.place {
    if ![to.x, to.y, to.z].iter().all(|v| v.is_finite() && v.abs() < 30_000_000.0) || !valid_id(&to.dimension) {
      return Err("Ese sitio no es válido.".into());
    }
    let old = p.get("Dimension").is_some_and(|d| d.as_i64().is_some());
    let place = match to.dimension.as_str() {
      _ if !old => Tag::String(to.dimension.clone()),
      "minecraft:overworld" => Tag::Int(0),
      "minecraft:the_nether" => Tag::Int(-1),
      "minecraft:the_end" => Tag::Int(1),
      _ => return Err("Este mundo es demasiado antiguo para esa dimensión.".into()),
    };
    p.set("Dimension", place);
    p.set("Pos", Tag::List(vec![Tag::Double(to.x), Tag::Double(to.y), Tag::Double(to.z)]));
    p.set("Motion", Tag::List(vec![Tag::Double(0.0); 3]));
    // Si iba cayendo o montado, llegaría muerto o en otro sitio.
    if p.get("fall_distance").is_some() {
      p.set("fall_distance", Tag::Double(0.0));
    }
    if p.get("FallDistance").is_some() {
      p.set("FallDistance", Tag::Float(0.0));
    }
    p.remove("RootVehicle");
    p.set("FallFlying", Tag::Byte(0));
  }
  if c.clear_effects {
    p.remove("active_effects");
    p.remove("ActiveEffects");
  }
  let version = int(p, "DataVersion").unwrap_or(0);
  let worn = |slot: &i64| WORN.iter().find(|(_, s)| s == slot).map(|(k, _)| *k);
  for (key, slots) in [("Inventory", &c.remove), ("EnderItems", &c.remove_ender)] {
    if !slots.is_empty() {
      list_mut(p, key).retain(|t| slot_of(t).is_none_or(|s| !slots.contains(&s)));
    }
  }
  if let Some(Tag::Compound(e)) = p.get_mut("equipment") {
    for key in c.remove.iter().filter_map(worn) {
      e.remove(key);
    }
    for key in c.repair.iter().filter_map(worn) {
      if let Some(Tag::Compound(i)) = e.get_mut(key) {
        repair(i);
      }
    }
  }
  if !c.repair.is_empty() {
    for t in list_mut(p, "Inventory") {
      let hit = slot_of(t).is_some_and(|s| c.repair.contains(&s));
      if let (true, Tag::Compound(i)) = (hit, t) {
        repair(i);
      }
    }
  }
  for gift in &c.give {
    if version < 1451 {
      return Err("Este mundo es demasiado antiguo para añadirle objetos.".into());
    }
    if !valid_id(&gift.id) || !(1..=99).contains(&gift.count) {
      return Err(format!("«{}» no es un objeto válido.", gift.id));
    }
    let inventory = list_mut(p, "Inventory");
    let free = (0..36).find(|s| !inventory.iter().any(|t| slot_of(t) == Some(*s))).ok_or("El inventario está lleno.")?;
    let mut i = Compound::new();
    i.set("Slot", Tag::Byte(free as i8));
    i.set("id", Tag::String(gift.id.clone()));
    if version >= COMPONENTS {
      i.set("count", Tag::Int(gift.count));
    } else {
      i.set("Count", Tag::Byte(gift.count as i8));
    }
    inventory.push(Tag::Compound(i));
  }
  Ok(())
}

/// Aplica `work` a la ficha del jugador esté donde esté, y a sus dos copias si las hay.
fn change(world: &Path, uuid: Option<&str>, work: impl Fn(&mut Compound) -> Result<()>) -> Result<()> {
  let path = world.join("level.dat");
  let mut level = Document::read_file(&path)?;
  let mut done = false;
  let data = level.root.get_mut("Data").and_then(Tag::as_compound_mut).ok_or("level.dat no tiene el formato esperado.")?;
  let owner = owner_of(data);
  let file = match uuid {
    Some(u) => Some(player_dir(world).join(format!("{}.dat", uuid::Uuid::parse_str(u).map_err(|_| "Jugador no válido.")?))),
    None => None,
  };
  // Primero se prepara todo y luego se escribe: un fallo no deja una mitad cambiada.
  let mut writes: Vec<(PathBuf, Document)> = Vec::new();
  if let Some(file) = file.filter(|f| f.is_file()) {
    let mut doc = Document::read_file(&file)?;
    work(&mut doc.root)?;
    writes.push((file, doc));
    done = true;
  }
  if owner.inside && (uuid.is_none() || owner.uuid.as_deref() == uuid) {
    if let Some(Tag::Compound(p)) = data.get_mut("Player") {
      work(p)?;
      writes.push((path, level));
      done = true;
    }
  }
  if !done {
    return Err("Ese jugador ya no está en el mundo.".into());
  }
  for (path, doc) in writes {
    // Igual que hace el juego: la versión anterior queda al lado.
    let mut old = path.clone().into_os_string();
    old.push("_old");
    std::fs::copy(&path, &old).map_err(|e| e.to_string())?;
    doc.write_file(&path, true)?;
  }
  Ok(())
}

// ─── Copias de seguridad ─────────────────────────────────────────────────────

const RESTORED: [&str; 6] = ["Inventory", "EnderItems", "equipment", "XpLevel", "XpP", "XpTotal"];

/// Ficha del jugador tal como estaba en una copia `.zip` del mundo.
fn from_backup(zip_path: &Path, uuid: Option<&str>) -> Result<Compound> {
  let file = std::fs::File::open(zip_path).map_err(|_| "Esa copia ya no existe.".to_string())?;
  let mut zip = zip::ZipArchive::new(std::io::BufReader::new(file)).map_err(|e| e.to_string())?;
  let level = zip
    .file_names()
    .filter(|n| n.rsplit('/').next() == Some("level.dat"))
    .min_by_key(|n| n.matches('/').count())
    .map(String::from)
    .ok_or("Esa copia no contiene ningún mundo.")?;
  let prefix = level.trim_end_matches("level.dat").to_string();
  let mut open = |name: &str| -> Option<Document> {
    let mut raw = Vec::new();
    zip.by_name(name).ok()?.take(64 * 1024 * 1024).read_to_end(&mut raw).ok()?;
    Document::parse_any(&raw).ok()
  };
  let doc = open(&level).ok_or("El mundo de esa copia está dañado.")?;
  if let Some(data) = doc.root.get("Data").and_then(Tag::as_compound) {
    let owner = owner_of(data);
    if uuid.is_none() || owner.uuid.as_deref() == uuid {
      if let Some(p) = data.get("Player").and_then(Tag::as_compound) {
        return Ok(p.clone());
      }
    }
  }
  let id = uuid.ok_or("Ese jugador no está en la copia.")?;
  ["players/data", "playerdata"]
    .iter()
    .find_map(|d| open(&format!("{prefix}{d}/{id}.dat")))
    .map(|d| d.root)
    .ok_or_else(|| "Ese jugador no está en la copia.".into())
}

fn restore(world: &Path, uuid: Option<&str>, saved: &Compound) -> Result<()> {
  change(world, uuid, |p| {
    let (now, then) = (int(p, "DataVersion").unwrap_or(0), int(saved, "DataVersion").unwrap_or(0));
    // Entre versiones cambia cómo se escriben los objetos, y el juego los borraría.
    if now != then {
      return Err("La copia es de otra versión de Minecraft. Restaura el mundo entero desde Copias.".into());
    }
    for key in RESTORED {
      match saved.get(key) {
        Some(v) => p.set(key, v.clone()),
        None => drop(p.remove(key)),
      }
    }
    Ok(())
  })
}

// ─── Comandos ────────────────────────────────────────────────────────────────

fn world_at(state: &AppState, path: &str) -> Result<PathBuf> {
  let world = resolve_under_launcher_root(&state.db, path)?;
  if world.join("level.dat").is_file() { Ok(world) } else { Err("Esa carpeta no es un mundo.".into()) }
}

/// Ni el juego ni un servidor propio pueden tener el mundo abierto: escribirían encima.
pub fn ensure_unused(state: &AppState, world: &Path) -> Result<()> {
  let root = launcher_root_path(&state.db);
  if crate::hosting::uses(&root, world) {
    return Err("Apaga el servidor antes de hacer este cambio.".into());
  }
  let open = crate::game::running_games();
  for i in crate::db::instances_list(&state.db)? {
    if open.iter().any(|g| g.instance_id == i.id) && resolve_under_launcher_root(&state.db, &i.instance_path).is_ok_and(|p| world.starts_with(p)) {
      return Err("Cierra el juego antes de hacer este cambio.".into());
    }
  }
  Ok(())
}

#[tauri::command(async)]
pub fn players_list(state: App<'_>, world: String) -> Result<Vec<Player>> {
  list(&world_at(&state, &world)?)
}

#[tauri::command(async)]
pub fn player_edit(state: App<'_>, world: String, uuid: Option<String>, changes: Changes) -> Result<()> {
  let world = world_at(&state, &world)?;
  ensure_unused(&state, &world)?;
  change(&world, uuid.as_deref(), |p| apply(p, &changes))
}

fn backup_path(state: &AppState, instance_path: &str, file_name: &str) -> Result<PathBuf> {
  let instance = resolve_under_launcher_root(&state.db, instance_path)?;
  worlds::list_backups(&launcher_root_path(&state.db), &instance)
    .into_iter()
    .find(|b| b.file_name == file_name)
    .map(|b| PathBuf::from(b.path))
    .ok_or_else(|| "Esa copia ya no existe.".into())
}

/// Lo que llevaba encima en esa copia, sin cambiar nada.
#[tauri::command(async)]
pub fn player_in_backup(state: App<'_>, instance_path: String, file_name: String, uuid: Option<String>) -> Result<Player> {
  let saved = from_backup(&backup_path(&state, &instance_path, &file_name)?, uuid.as_deref())?;
  Ok(read(&saved, uuid, None, false))
}

#[tauri::command(async)]
pub fn player_restore(state: App<'_>, world: String, instance_path: String, file_name: String, uuid: Option<String>) -> Result<()> {
  let world = world_at(&state, &world)?;
  ensure_unused(&state, &world)?;
  let saved = from_backup(&backup_path(&state, &instance_path, &file_name)?, uuid.as_deref())?;
  restore(&world, uuid.as_deref(), &saved)
}

#[cfg(test)]
mod tests {
  use super::*;

  const ME: &str = "3ec786d0-0a59-390b-a3bb-e038a7f06600";

  fn compound(pairs: Vec<(&str, Tag)>) -> Compound {
    let mut c = Compound::new();
    for (k, v) in pairs {
      c.set(k, v);
    }
    c
  }

  fn thing(slot: i8, id: &str, count: i32, components: Vec<(&str, Tag)>) -> Tag {
    let mut c = compound(vec![("Slot", Tag::Byte(slot)), ("id", Tag::String(id.into())), ("count", Tag::Int(count))]);
    if !components.is_empty() {
      c.set("components", Tag::Compound(compound(components)));
    }
    Tag::Compound(c)
  }

  fn hero(version: i32) -> Compound {
    let id = uuid::Uuid::parse_str(ME).unwrap().as_u128();
    let levels = compound(vec![("minecraft:efficiency", Tag::Int(4))]);
    let axe = thing(0, "minecraft:iron_axe", 1, vec![("minecraft:damage", Tag::Int(14)), ("minecraft:enchantments", Tag::Compound(levels)), ("minecraft:custom_name", Tag::String("{\"text\":\"§aHacha\"}".into()))]);
    compound(vec![
      ("UUID", Tag::IntArray((0..4).rev().map(|i| (id >> (i * 32)) as u32 as i32).collect())),
      ("DataVersion", Tag::Int(version)),
      ("Health", Tag::Float(3.0)),
      ("foodLevel", Tag::Int(2)),
      ("XpLevel", Tag::Int(5)),
      ("Pos", Tag::List(vec![Tag::Double(1.5), Tag::Double(64.0), Tag::Double(-2.5)])),
      ("Dimension", Tag::String("minecraft:the_nether".into())),
      ("Inventory", Tag::List(vec![axe, thing(9, "minecraft:dirt", 64, vec![])])),
      ("equipment", Tag::Compound(compound(vec![("head", thing(0, "minecraft:iron_helmet", 1, vec![("minecraft:damage", Tag::Int(9))]))]))),
      ("abilities", Tag::Compound(compound(vec![("mayfly", Tag::Byte(0))]))),
    ])
  }

  fn world(inside: bool) -> PathBuf {
    let w = std::env::temp_dir().join(format!("metta-players-{}", uuid::Uuid::new_v4())).join("saves/Mundo");
    std::fs::create_dir_all(w.join("playerdata")).unwrap();
    let mut data = Compound::new();
    if inside {
      data.set("Player", Tag::Compound(hero(4671)));
    } else {
      data.set("singleplayer_uuid", hero(4671).get("UUID").unwrap().clone());
    }
    let doc = Document { name: String::new(), root: compound(vec![("Data", Tag::Compound(data))]) };
    doc.write_file(&w.join("level.dat"), true).unwrap();
    Document { name: String::new(), root: hero(4671) }.write_file(&w.join(format!("playerdata/{ME}.dat")), true).unwrap();
    std::fs::write(w.ancestors().nth(2).unwrap().join("usercache.json"), format!(r#"[{{"uuid":"{ME}","name":"A480"}}]"#)).unwrap();
    w
  }

  fn done(w: PathBuf) {
    std::fs::remove_dir_all(w.ancestors().nth(2).unwrap()).unwrap();
  }

  #[test]
  fn reads_the_player_once_with_name_and_gear() {
    for inside in [true, false] {
      let w = world(inside);
      let all = list(&w).unwrap();
      assert_eq!(all.len(), 1);
      let p = &all[0];
      assert_eq!((p.uuid.as_deref(), p.name.as_deref(), p.owner), (Some(ME), Some("A480"), true));
      let slots: Vec<i64> = p.inventory.iter().map(|i| i.slot).collect();
      assert_eq!(slots, [0, 9, 103]);
      let axe = &p.inventory[0];
      assert_eq!((axe.name.as_deref(), axe.damage, axe.enchantments[0].1), (Some("Hacha"), 14, 4));
      assert_eq!((p.position, p.dimension.as_str()), ([1.5, 64.0, -2.5], "minecraft:the_nether"));
      done(w);
    }
  }

  #[test]
  fn edits_both_copies_and_keeps_the_previous_file() {
    let w = world(true);
    let c: Changes = serde_json::from_str(
      r#"{"health":20,"food":20,"level":30,"gameMode":1,"place":{"x":10.5,"y":70,"z":3.5,"dimension":"minecraft:overworld"},
          "remove":[9],"repair":[0,103],"give":[{"id":"minecraft:torch","count":32}]}"#,
    )
    .unwrap();
    change(&w, Some(ME), |p| apply(p, &c)).unwrap();
    let p = &list(&w).unwrap()[0];
    assert_eq!((p.health, p.food, p.level, p.game_mode), (20.0, 20, 30, 1));
    assert_eq!((p.position[0], p.dimension.as_str()), (10.5, "minecraft:overworld"));
    assert_eq!(p.inventory.iter().map(|i| (i.slot, i.id.as_str(), i.damage)).collect::<Vec<_>>(), [(0, "minecraft:iron_axe", 0), (1, "minecraft:torch", 0), (103, "minecraft:iron_helmet", 0)]);
    assert_eq!(p.inventory[0].enchantments.len(), 1, "reparar no quita encantamientos");
    let file = Document::read_file(&w.join(format!("playerdata/{ME}.dat"))).unwrap();
    assert_eq!(int(&file.root, "XpTotal"), Some(1395));
    assert_eq!(file.root.path(&["abilities", "mayfly"]).unwrap().as_i64(), Some(1));
    assert!(w.join("level.dat_old").is_file() && w.join(format!("playerdata/{ME}.dat_old")).is_file());
    done(w);
  }

  #[test]
  fn bad_changes_leave_everything_as_it_was() {
    let w = world(true);
    let before = std::fs::read(w.join("level.dat")).unwrap();
    let try_it = |json: &str| change(&w, Some(ME), |p| apply(p, &serde_json::from_str(json).unwrap()));
    assert!(try_it(r#"{"health":20,"give":[{"id":"Mala ID","count":1}]}"#).is_err());
    assert!(try_it(r#"{"give":[{"id":"minecraft:dirt","count":500}]}"#).is_err());
    assert!(try_it(r#"{"place":{"x":1e12,"y":0,"z":0,"dimension":"minecraft:overworld"}}"#).is_err());
    assert!(change(&w, Some("00000000-0000-0000-0000-000000000000"), |_| Ok(())).is_err());
    assert!(change(&w, Some("../level"), |_| Ok(())).is_err());
    assert_eq!(std::fs::read(w.join("level.dat")).unwrap(), before);
    done(w);
  }

  #[test]
  fn a_full_inventory_is_reported() {
    let mut p = hero(4671);
    let gifts = |n: usize| Changes { give: vec![Gift { id: "minecraft:dirt".into(), count: 1 }; n], ..Default::default() };
    apply(&mut p, &gifts(34)).unwrap();
    assert_eq!(items(p.get("Inventory")).len(), 36);
    assert!(apply(&mut p, &gifts(1)).is_err());
  }

  #[test]
  fn older_formats_are_understood() {
    let ench = Tag::List(vec![Tag::Compound(compound(vec![("id", Tag::String("minecraft:sharpness".into())), ("lvl", Tag::Short(5))]))]);
    let tag = compound(vec![("Damage", Tag::Int(3)), ("Enchantments", ench), ("display", Tag::Compound(compound(vec![("Name", Tag::String("{\"text\":\"Filo\"}".into()))])))]);
    let sword = compound(vec![("Slot", Tag::Byte(-106)), ("id", Tag::String("minecraft:diamond_sword".into())), ("Count", Tag::Byte(1)), ("tag", Tag::Compound(tag))]);
    let old = compound(vec![("Slot", Tag::Byte(0)), ("id", Tag::Short(3)), ("Count", Tag::Byte(1)), ("Damage", Tag::Short(0))]);
    let mut p = compound(vec![("DataVersion", Tag::Int(3465)), ("Dimension", Tag::Int(-1)), ("Inventory", Tag::List(vec![Tag::Compound(old), Tag::Compound(sword)]))]);
    let got = items(p.get("Inventory"));
    assert_eq!((got[0].slot, got[0].damage, got[0].name.as_deref()), (-106, 3, Some("Filo")));
    assert_eq!(got[0].enchantments, [("minecraft:sharpness".to_string(), 5)]);
    assert_eq!(got[1].id, "#3");
    apply(&mut p, &serde_json::from_str(r#"{"repair":[-106],"give":[{"id":"minecraft:dirt","count":2}],"place":{"x":0,"y":1,"z":0,"dimension":"minecraft:the_end"}}"#).unwrap()).unwrap();
    assert_eq!(p.get("Dimension"), Some(&Tag::Int(1)));
    let got = items(p.get("Inventory"));
    assert_eq!((got[0].damage, got[2].slot, got[2].count), (0, 1, 2));
    let Some(Tag::List(raw)) = p.get("Inventory") else { panic!() };
    assert!(raw[2].as_compound().unwrap().get("Count").is_some(), "formato de su época");
  }

  #[test]
  fn items_come_back_from_a_backup() {
    let w = world(true);
    let zip = w.with_file_name("copia.zip");
    crate::paths::zip_tree(&w, &zip, "Mundo", &[]).unwrap();
    let empty = Changes { remove: vec![0, 9, 103], level: Some(0), health: Some(7.0), ..Default::default() };
    change(&w, Some(ME), |p| apply(p, &empty)).unwrap();
    assert!(list(&w).unwrap()[0].inventory.is_empty());
    let saved = from_backup(&zip, Some(ME)).unwrap();
    restore(&w, Some(ME), &saved).unwrap();
    let p = &list(&w).unwrap()[0];
    assert_eq!((p.inventory.len(), p.level, p.health), (3, 5, 7.0));
    let mut other = saved.clone();
    other.set("DataVersion", Tag::Int(3465));
    assert!(restore(&w, Some(ME), &other).unwrap_err().contains("otra versión"));
    assert!(from_backup(&zip, Some("00000000-0000-0000-0000-000000000001")).is_err());
    done(w);
  }

  #[test]
  fn experience_matches_the_game() {
    assert_eq!([0, 1, 16, 17, 30, 31, 32, 50].map(experience), [0, 7, 352, 394, 1395, 1507, 1628, 5345]);
  }

  /// Lee mundos reales sin tocarlos y edita solo copias: `METTA_WORLDS=carpeta`.
  #[test]
  #[ignore]
  fn live_players() {
    let base = std::env::temp_dir().join(format!("metta-live-players-{}", uuid::Uuid::new_v4()));
    for instance in std::fs::read_dir(std::env::var("METTA_WORLDS").unwrap()).unwrap().flatten() {
      for w in std::fs::read_dir(instance.path().join("saves")).into_iter().flatten().flatten() {
        let Ok(all) = list(&w.path()) else { continue };
        for p in &all {
          println!("nombre {} dueño {} vida {} nivel {} objetos {} ender {} editable {}", p.name.is_some(), p.owner, p.health, p.level, p.inventory.len(), p.ender.len(), p.editable);
        }
        let copy = base.join(uuid::Uuid::new_v4().to_string());
        for part in ["level.dat", "playerdata", "players"] {
          let from = w.path().join(part);
          if from.is_dir() {
            crate::paths::copy_tree(&from, &copy.join(part)).unwrap();
          } else if from.is_file() {
            std::fs::create_dir_all(&copy).unwrap();
            std::fs::copy(&from, copy.join(part)).unwrap();
          }
        }
        for p in &all {
          let c = Changes { health: Some(20.0), level: Some(12), ..Default::default() };
          change(&copy, p.uuid.as_deref(), |p| apply(p, &c)).unwrap();
        }
        let after = list(&copy).unwrap();
        assert_eq!(after.len(), all.len());
        for (a, b) in after.iter().zip(&all) {
          assert_eq!((a.level, &a.inventory, &a.ender), (12, &b.inventory, &b.ender));
        }
      }
    }
    let _ = std::fs::remove_dir_all(base);
  }
}
