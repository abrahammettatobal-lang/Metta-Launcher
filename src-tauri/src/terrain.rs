//! «Terreno»: cómo se crea un mundo. Cantidad de minerales, plantas y estructuras, cambios
//! en los biomas y construcciones propias que aparecen solas.
//!
//! Todo parte de los archivos del propio juego, así que sirve para cualquier versión que los
//! traiga (desde la 1.19.3). Lo ya explorado no cambia, salvo los colores y las criaturas.

mod biomes;
mod builds;
mod source;

use crate::worldpack::{self, jar_of, valid_id, world_at, Format};
use crate::{paths, resolve_under_launcher_root, AppState};
use builds::OwnBuild;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use source::Source;
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use tauri::State;

type Result<T> = std::result::Result<T, String>;

const PACK: &str = "metta-mundo";
const SAVED: &str = "metta.json";
/// Más que esto, y crear cada zona tardaría una eternidad.
const MOST: f64 = 16.0;
const MAX_COUNT: f64 = 256.0;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Amount {
  /// Cuántas veces más: 1 lo deja igual y 0 lo quita.
  pub amount: f64,
  /// Tamaño de cada veta, igual.
  #[serde(default = "same")]
  pub size: f64,
}

fn same() -> f64 {
  1.0
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Plan {
  pub amounts: BTreeMap<String, Amount>,
  pub structures: BTreeMap<String, f64>,
  pub biomes: BTreeMap<String, biomes::Change>,
  pub builds: Vec<OwnBuild>,
}

impl Plan {
  fn check(&self) -> Result<()> {
    let sizes = self.amounts.values().flat_map(|a| [a.amount, a.size]).chain(self.structures.values().copied());
    if sizes.into_iter().any(|n| !(0.0..=MOST).contains(&n)) {
      return Err(format!("Cada cantidad va de 0 a {MOST}."));
    }
    if self.structures.keys().chain(self.biomes.keys().filter(|b| *b != biomes::EVERYWHERE)).any(|id| !valid_id(id)) {
      return Err("Hay un nombre que el juego no entiende.".into());
    }
    self.biomes.values().try_for_each(biomes::Change::check)?;
    builds::check(&self.builds)
  }

  fn is_empty(&self) -> bool {
    self.amounts.is_empty() && self.structures.is_empty() && self.biomes.is_empty() && self.builds.is_empty()
  }
}

// ─── Cantidades ──────────────────────────────────────────────────────────────

/// Lo que no son minerales, agrupado por cómo empieza su nombre en el juego.
const GROUPS: [(&str, &[&str]); 27] = [
  ("trees", &["trees_", "dark_forest_vegetation", "bamboo_vegetation"]),
  ("flowers", &["flower_", "forest_flowers", "wildflowers_", "pale_garden_flowers", "patch_sunflower"]),
  ("grass", &["patch_grass_", "patch_tall_grass", "patch_taiga_grass", "patch_large_fern", "patch_dry_grass_", "patch_bush"]),
  ("sugar_cane", &["patch_sugar_cane"]),
  ("pumpkins", &["patch_pumpkin"]),
  ("melons", &["patch_melon"]),
  ("berries", &["patch_berry_"]),
  ("mushrooms", &["brown_mushroom_", "red_mushroom_"]),
  ("cactus", &["patch_cactus"]),
  ("kelp", &["kelp_", "seagrass_", "sea_pickle"]),
  ("coral", &["warm_ocean_vegetation"]),
  ("ice", &["iceberg_", "ice_spike", "ice_patch", "blue_ice"]),
  ("rocks", &["forest_rock"]),
  ("lava_lakes", &["lake_lava_"]),
  ("water_springs", &["spring_water"]),
  ("lava_springs", &["spring_lava"]),
  ("dungeons", &["monster_room"]),
  ("geodes", &["amethyst_geode"]),
  ("wells", &["desert_well"]),
  ("fossils", &["fossil_"]),
  ("dripstone", &["pointed_dripstone", "dripstone_cluster", "large_dripstone"]),
  ("azalea", &["rooted_azalea_tree"]),
  ("glowstone", &["glowstone"]),
  ("nether_lava", &["spring_open", "spring_closed", "spring_delta"]),
  ("nether_fire", &["patch_fire", "patch_soul_fire"]),
  ("nether_forest", &["crimson_f", "warped_f", "weeping_vines", "twisting_vines", "nether_sprouts"]),
  ("chorus", &["chorus_plant"]),
];

/// Minerales y grupos de esta versión, con lo que coloca cada uno.
#[derive(Default)]
struct Kind {
  placed: BTreeSet<String>,
  /// Vetas, con su tamaño.
  veins: BTreeMap<String, u64>,
}

fn state_name(state: &Value) -> Option<&str> {
  state.as_str().or(state["Name"].as_str())
}

fn kinds(src: &mut Source) -> BTreeMap<String, Kind> {
  let mut out: BTreeMap<String, Kind> = BTreeMap::new();
  for id in src.ids("placed_feature") {
    if let Some((group, _)) = GROUPS.iter().find(|(_, starts)| starts.iter().any(|s| id.starts_with(s))) {
      out.entry(group.to_string()).or_default().placed.insert(id);
      continue;
    }
    let Some(feature) = src.json("placed_feature", &id).and_then(|p| p["feature"].as_str().map(|f| f.trim_start_matches("minecraft:").to_string())) else { continue };
    let Some(made) = src.feature(&feature) else { continue };
    if !matches!(made["type"].as_str(), Some("minecraft:ore" | "minecraft:scattered_ore")) {
      continue;
    }
    let config = source::config(&made);
    // La misma veta es de un bloque u otro según la profundidad: el nombre más corto es el normal.
    let block = config["targets"].as_array().into_iter().flatten().filter_map(|t| state_name(&t["state"])).min_by_key(|n| n.len());
    if let Some(block) = block {
      let kind = out.entry(block.to_string()).or_default();
      kind.placed.insert(id);
      kind.veins.insert(feature, config["size"].as_u64().unwrap_or(1));
    }
  }
  out
}

/// Multiplica los números de una cantidad, sea fija o al azar.
fn grow(v: &mut Value, by: f64) {
  match v {
    Value::Number(n) => *v = json!((n.as_f64().unwrap_or(0.0) * by).round().clamp(0.0, MAX_COUNT) as i64),
    Value::Array(list) => list.iter_mut().for_each(|x| grow(x, by)),
    Value::Object(map) => map.iter_mut().filter(|(k, _)| *k != "weight" && *k != "type").for_each(|(_, x)| grow(x, by)),
    _ => {}
  }
}

const fn is_int(v: &Value) -> bool {
  matches!(v, Value::Number(_))
}

/// Hace que algo se coloque `by` veces más (o menos) a menudo.
fn scale(steps: &mut Vec<Value>, by: f64) {
  let of = |kind: &str| json!({"type": "minecraft:count", "count": kind.parse::<i64>().unwrap_or(0)});
  if by <= 0.0 {
    steps.insert(0, of("0"));
    return;
  }
  // «Una de cada tantas zonas»: lo más preciso es cambiar ese número.
  if let Some(at) = steps.iter().position(|s| s["type"] == "minecraft:rarity_filter") {
    let each = by / steps[at]["chance"].as_f64().unwrap_or(1.0).max(1.0);
    steps[at]["chance"] = json!((1.0 / each).round().max(1.0) as i64);
    if each > 1.0 {
      steps.insert(at, of(&(each.round() as i64).to_string()));
    }
    return;
  }
  let counted = steps.iter().position(|s| ["minecraft:count", "minecraft:count_on_every_layer", "minecraft:noise_threshold_count", "minecraft:noise_based_count"].contains(&s["type"].as_str().unwrap_or("")));
  let whole = counted.is_some_and(|at| is_int(&steps[at]["count"]) && steps[at]["count"].as_f64().unwrap_or(0.0) * by >= 1.0);
  if by < 1.0 && !whole {
    // Redondear se comería la diferencia: mejor que falte en algunas zonas.
    steps.insert(0, json!({"type": "minecraft:rarity_filter", "chance": (1.0 / by).round().max(1.0) as i64}));
    return;
  }
  let Some(at) = counted else {
    steps.insert(0, of(&(by.round() as i64).to_string()));
    return;
  };
  for key in ["count", "below_noise", "above_noise", "noise_to_count_ratio"] {
    if let Some(n) = steps[at].get_mut(key) {
      grow(n, by);
    }
  }
}

// ─── Estructuras del juego ───────────────────────────────────────────────────

fn spread(placement: &mut Value, by: f64) {
  if by <= 0.0 {
    placement["frequency"] = json!(0.0);
    return;
  }
  if let Some(n) = placement["count"].as_f64() {
    // Las fortalezas van en anillos alrededor del centro.
    placement["count"] = json!((n * by).round().clamp(1.0, 4095.0) as i64);
    return;
  }
  let mut left = by;
  if let Some(often) = placement["frequency"].as_f64() {
    let next = (often * by).min(1.0);
    left = by * often / next;
    placement["frequency"] = json!((next * 1e6).round() / 1e6);
  }
  let (spacing, separation) = (placement["spacing"].as_f64().unwrap_or(32.0), placement["separation"].as_f64().unwrap_or(8.0));
  // La distancia va en dos direcciones: el doble de estructuras es 1,4 veces más juntas.
  let wide = (spacing / left.sqrt()).round().clamp(1.0, 4096.0);
  placement["spacing"] = json!(wide as i64);
  placement["separation"] = json!((separation * wide / spacing).round().clamp(0.0, wide - 1.0) as i64);
}

/// Distancia media entre dos, en zonas de 16 bloques; `None` si van en anillos.
fn distance(placement: &Value) -> Option<f64> {
  let often = placement["frequency"].as_f64().unwrap_or(1.0);
  (often > 0.0).then(|| placement["spacing"].as_f64().map(|s| s / often.sqrt())).flatten()
}

// ─── Lo que se puede cambiar ─────────────────────────────────────────────────

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Thing {
  id: String,
  /// Tamaño de su veta más grande; 0 si no va en vetas.
  vein: u64,
}

#[derive(Serialize)]
pub struct Set {
  id: String,
  distance: Option<f64>,
}

#[derive(Serialize)]
pub struct Land {
  things: Vec<Thing>,
  structures: Vec<Set>,
  biomes: Vec<biomes::Info>,
  /// Criaturas que el juego sabe hacer aparecer, con su clase.
  mobs: BTreeMap<String, String>,
  /// Contenidos para los cofres.
  loot: Vec<String>,
  plan: Plan,
}

fn pack_dir(world: &Path) -> PathBuf {
  world.join("datapacks").join(PACK)
}

fn saved(world: &Path) -> Plan {
  std::fs::read(pack_dir(world).join(SAVED)).ok().and_then(|raw| serde_json::from_slice(&raw).ok()).unwrap_or_default()
}

fn read(src: &mut Source, plan: Plan) -> Result<Land> {
  let things: Vec<Thing> = kinds(src).into_iter().map(|(id, k)| Thing { id, vein: k.veins.into_values().max().unwrap_or(0) }).collect();
  if things.is_empty() {
    return Err("Esta versión no deja cambiar el terreno: hace falta la 1.19.3 o una más nueva.".into());
  }
  let sets = src.ids("structure_set").into_iter().filter_map(|id| Some(Set { distance: distance(&src.json("structure_set", &id)?["placement"]), id })).collect();
  Ok(Land { things, structures: sets, biomes: biomes::list(src), mobs: biomes::mobs(src), loot: src.loot(), plan })
}

fn write(world: &Path, src: &mut Source, f: Format, plan: &Plan) -> Result<()> {
  plan.check()?;
  let before = pack_dir(world);
  worldpack::replace(world, PACK, plan.is_empty(), |part| {
    if plan.is_empty() {
      return Ok(());
    }
    worldpack::put(&part.join("pack.mcmeta"), &json!({"pack": f.meta("Terreno a medida, hecho con Metta Launcher")}))?;
    worldpack::put(&part.join(SAVED), &serde_json::to_value(plan).map_err(|e| e.to_string())?)?;
    let game = part.join("data/minecraft/worldgen");
    let out = |kind: &str, id: &str| game.join(kind).join(format!("{id}.json"));

    let known = kinds(src);
    for (id, change) in &plan.amounts {
      // Un mineral de otra versión se guarda, pero no hace nada.
      let Some(kind) = known.get(id) else { continue };
      for placed in kind.placed.iter().filter(|_| change.amount != 1.0) {
        let Some(mut made) = src.json("placed_feature", placed) else { continue };
        if let Some(steps) = made["placement"].as_array_mut() {
          scale(steps, change.amount);
          worldpack::put(&out("placed_feature", placed), &made)?;
        }
      }
      for vein in kind.veins.keys().filter(|_| change.size != 1.0) {
        let Some(mut made) = src.feature(vein) else { continue };
        let config = source::config_mut(&mut made);
        config["size"] = json!((config["size"].as_f64().unwrap_or(1.0) * change.size).round().clamp(1.0, 64.0) as i64);
        worldpack::put(&out(src.features(), vein), &made)?;
      }
    }
    for (id, by) in plan.structures.iter().filter(|(_, by)| **by != 1.0) {
      let id = id.trim_start_matches("minecraft:");
      if let Some(mut set) = src.json("structure_set", id) {
        spread(&mut set["placement"], *by);
        worldpack::put(&out("structure_set", id), &set)?;
      }
    }
    for (id, made) in biomes::changed(src, &plan.biomes) {
      worldpack::put(&out("biome", &id), &made)?;
    }
    builds::write(part, &before, src, f, &plan.builds)
  })
}

#[tauri::command(async)]
pub fn terrain_read(state: State<'_, AppState>, world: String, version: String) -> Result<Land> {
  let world = world_at(&state, &world)?;
  let (jar, _) = jar_of(&state, &version)?;
  read(&mut Source::open(&jar)?, saved(&world))
}

#[tauri::command(async)]
pub fn terrain_save(state: State<'_, AppState>, world: String, version: String, plan: Plan) -> Result<()> {
  let world = world_at(&state, &world)?;
  let (jar, f) = jar_of(&state, &version)?;
  write(&world, &mut Source::open(&jar)?, f, &plan)
}

/// Copia un plano de la instancia al mundo para que pueda aparecer en él.
#[tauri::command(async)]
pub fn terrain_add_build(state: State<'_, AppState>, world: String, version: String, instance_path: String, file: String) -> Result<OwnBuild> {
  let world = world_at(&state, &world)?;
  let (jar, _) = jar_of(&state, &version)?;
  let instance = resolve_under_launcher_root(&state.db, &instance_path)?;
  let taken = saved(&world).builds.into_iter().map(|b| b.id).collect();
  let plan = crate::blueprint::open_file(&instance, &file)?;
  builds::add(&pack_dir(&world), &plan, Source::open(&jar)?.data_version(), taken)
}

#[tauri::command(async)]
pub fn terrain_export(state: State<'_, AppState>, world: String, dest: String) -> Result<()> {
  let dir = pack_dir(&world_at(&state, &world)?);
  if !dir.join("pack.mcmeta").is_file() {
    return Err("Este mundo todavía no tiene cambios que exportar.".into());
  }
  paths::zip_tree(&dir, Path::new(&dest), "", &[])
}

/// Otros mundos con cambios, para copiarlos: ruta y nombre.
#[tauri::command(async)]
pub fn terrain_copy(state: State<'_, AppState>, from: String, world: String, version: String) -> Result<Plan> {
  let (from, world) = (world_at(&state, &from)?, world_at(&state, &world)?);
  let plan = saved(&from);
  if plan.is_empty() {
    return Err("Ese mundo no tiene cambios en el terreno.".into());
  }
  let (jar, f) = jar_of(&state, &version)?;
  builds::bring(&pack_dir(&from), &pack_dir(&world), &plan.builds)?;
  write(&world, &mut Source::open(&jar)?, f, &plan)?;
  Ok(plan)
}

/// Las carpetas de los mundos de la instancia que ya tienen el terreno cambiado.
#[tauri::command(async)]
pub fn terrain_worlds(state: State<'_, AppState>, instance_path: String) -> Result<Vec<String>> {
  let saves = resolve_under_launcher_root(&state.db, &instance_path)?.join("saves");
  let mut out: Vec<String> = std::fs::read_dir(saves)
    .into_iter()
    .flatten()
    .flatten()
    .map(|e| e.path())
    .filter(|p| pack_dir(p).join("pack.mcmeta").is_file())
    .filter_map(|p| Some(p.file_name()?.to_string_lossy().to_string()))
    .collect();
  out.sort();
  Ok(out)
}

#[cfg(test)]
mod tests;
