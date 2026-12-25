//! Construcciones propias que el mundo coloca solo, como si fueran aldeas o templos.

use super::biomes::{self, Place};
use super::{source::Source, Result};
use crate::blueprint::{compound, Block, Blueprint};
use crate::nbt::{Compound, Document, Tag};
use crate::worldpack::{self, valid_id, Format};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

const SPACE: &str = "metta";
/// Los planos tal como se eligieron: de ellos sale cada vez la versión para el juego.
const PLANS: &str = "planos";
const MOST_BUILDS: usize = 64;
/// El juego solo mira 8 zonas alrededor: lo que pase de ahí saldría cortado.
const WIDEST: usize = 112;
const TALLEST: usize = 256;
const MOST_BLOCKS: usize = 600_000;
/// Bloques que guardan cosas y se llenan solos al abrirlos.
const HOLDERS: [(&str, &str); 6] = [("chest", "chest"), ("trapped_chest", "trapped_chest"), ("barrel", "barrel"), ("dispenser", "dispenser"), ("dropper", "dropper"), ("hopper", "hopper")];

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Where {
  Land,
  SeaFloor,
  Underground,
  Sky,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Guard {
  pub id: String,
  pub weight: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OwnBuild {
  pub id: String,
  pub name: String,
  /// Ancho, alto y fondo.
  pub size: [usize; 3],
  /// Cofres y demás que se pueden llenar.
  pub chests: usize,
  pub place: Where,
  /// Vacío: todos los que encajen con el sitio.
  pub biomes: Vec<String>,
  /// Zonas de 16 bloques entre una y otra, de media.
  pub every: u32,
  /// Bloques que se hunde en el suelo; negativo la levanta.
  pub sink: i32,
  /// El terreno se amolda a ella.
  pub fit: bool,
  /// Vacía de tierra lo que tenga techo encima.
  pub clear: bool,
  pub loot: Option<String>,
  /// Quién sale dentro: `None`, los de siempre; vacío, nadie.
  pub guards: Option<Vec<Guard>>,
}

fn safe_id(id: &str) -> bool {
  !id.is_empty() && id.len() <= 40 && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_')
}

pub fn check(builds: &[OwnBuild]) -> Result<()> {
  if builds.len() > MOST_BUILDS {
    return Err(format!("Caben hasta {MOST_BUILDS} construcciones."));
  }
  let ids: BTreeSet<&str> = builds.iter().map(|b| b.id.as_str()).collect();
  for b in builds {
    let named = b.biomes.iter().chain(&b.loot).chain(b.guards.iter().flatten().map(|g| &g.id));
    let fine = safe_id(&b.id) && ids.len() == builds.len() && named.into_iter().all(|n| valid_id(n)) && (2..=4096).contains(&b.every) && (-64..=64).contains(&b.sink);
    if !fine {
      return Err(format!("«{}» lleva algo que el juego no entiende.", b.name));
    }
  }
  Ok(())
}

fn plan_file(pack: &Path, id: &str) -> PathBuf {
  pack.join(PLANS).join(format!("{id}.nbt"))
}

fn holder(b: &Block) -> Option<&'static str> {
  let name = b.id.strip_prefix("minecraft:")?;
  // Los cofres de cobre y las cajas de colores también son cofres.
  let base = if name.ends_with("copper_chest") { "chest" } else if name.ends_with("shulker_box") { return Some("shulker_box") } else { name };
  HOLDERS.iter().find(|h| h.0 == base).map(|h| h.1)
}

/// La estructura en el formato del juego. `clear` también guarda el aire con techo encima.
fn template(b: &Blueprint, clear: bool, everything: bool, loot: Option<&str>) -> Document {
  let [w, h, d] = b.size;
  let void: Vec<bool> = b.palette.iter().map(|p| p.id == "minecraft:structure_void").collect();
  let air: Vec<bool> = b.palette.iter().map(Block::is_air).collect();
  let mut blocks = Vec::new();
  for z in 0..d {
    for x in 0..w {
      let mut roof = false;
      for y in (0..h).rev() {
        let state = b.at(x, y, z) as usize;
        roof |= !air[state];
        if void[state] || (air[state] && !(clear && (roof || everything))) {
          continue;
        }
        let mut cell = Compound::new();
        cell.set("pos", Tag::List([x, y, z].map(|n| Tag::Int(n as i32)).into()));
        cell.set("state", Tag::Int(state as i32));
        if let (Some(loot), Some(kind)) = (loot, holder(&b.palette[state])) {
          cell.set("nbt", compound(vec![("id", Tag::String(format!("minecraft:{kind}"))), ("LootTable", Tag::String(loot.into()))]));
        }
        blocks.push((y, Tag::Compound(cell)));
      }
    }
  }
  // De abajo arriba, como los guarda el juego: las puertas y plantas se apoyan en algo.
  blocks.sort_by_key(|(y, _)| *y);
  let mut root = Compound::new();
  root.set("DataVersion", Tag::Int(b.data_version));
  root.set("size", Tag::List(b.size.map(|n| Tag::Int(n as i32)).into()));
  root.set("palette", Tag::List(b.palette.iter().map(Block::to_nbt).collect()));
  root.set("blocks", Tag::List(blocks.into_iter().map(|(_, t)| t).collect()));
  root.set("entities", Tag::List(Vec::new()));
  Document { name: String::new(), root }
}

pub fn add(pack: &Path, plan: &Blueprint, game: Option<i64>, taken: BTreeSet<String>) -> Result<OwnBuild> {
  let [w, h, d] = plan.size;
  if w > WIDEST || d > WIDEST || h > TALLEST {
    return Err(format!("Es demasiado grande: el juego solo coloca bien hasta {WIDEST} × {TALLEST} × {WIDEST} bloques, y mide {w} × {h} × {d}."));
  }
  let solid = plan.cells.iter().filter(|c| !plan.palette[**c as usize].is_air()).count();
  if solid == 0 {
    return Err("Ese plano está vacío.".into());
  }
  if solid > MOST_BLOCKS {
    return Err("Tiene demasiados bloques para que el juego lo coloque sin pararse.".into());
  }
  if plan.data_version < 1451 {
    return Err("Es de antes de la 1.13: ábrelo y guárdalo antes con una versión más nueva.".into());
  }
  if game.is_some_and(|g| i64::from(plan.data_version) > g) {
    return Err("Es de una versión más nueva que la de este mundo.".into());
  }
  let base: String = plan.name.to_lowercase().chars().map(|c| match c {
    'á' => 'a', 'é' => 'e', 'í' => 'i', 'ó' => 'o', 'ú' | 'ü' => 'u', 'ñ' => 'n',
    c if c.is_ascii_alphanumeric() => c,
    _ => '_',
  }).take(30).collect();
  let base = base.split('_').filter(|p| !p.is_empty()).collect::<Vec<_>>().join("_");
  let base = if base.is_empty() { "construccion".to_string() } else { base };
  let id = (1..).map(|n| if n == 1 { base.clone() } else { format!("{base}_{n}") }).find(|id| !taken.contains(id) && !plan_file(pack, id).exists()).expect("siempre hay un nombre libre");
  let path = plan_file(pack, &id);
  std::fs::create_dir_all(pack.join(PLANS)).map_err(|e| format!("No se pudo guardar en el mundo: {e}"))?;
  template(plan, false, false, None).write_file(&path, true)?;
  let chests = plan.cells.iter().filter(|c| holder(&plan.palette[**c as usize]).is_some()).count();
  Ok(OwnBuild { id, name: plan.name.clone(), size: plan.size, chests, place: Where::Land, biomes: Vec::new(), every: 28, sink: 0, fit: true, clear: true, loot: None, guards: None })
}

/// Trae los planos de otro mundo.
pub fn bring(from: &Path, to: &Path, builds: &[OwnBuild]) -> Result<()> {
  check(builds)?;
  for b in builds {
    std::fs::create_dir_all(to.join(PLANS)).map_err(|e| e.to_string())?;
    std::fs::copy(plan_file(from, &b.id), plan_file(to, &b.id)).map_err(|e| format!("No se pudo copiar «{}»: {e}", b.name))?;
  }
  Ok(())
}

/// Un número fijo por nombre: dos construcciones no caen siempre en el mismo sitio.
fn salt(id: &str) -> u32 {
  id.bytes().fold(0x811c_9dc5_u32, |h, b| (h ^ u32::from(b)).wrapping_mul(0x0100_0193)) & 0x7fff_ffff
}

fn fits(place: Where, biome: Place) -> bool {
  match place {
    Where::Land => biome == Place::Land,
    Where::SeaFloor => biome == Place::Water,
    Where::Underground | Where::Sky => matches!(biome, Place::Land | Place::Water | Place::Cave),
  }
}

fn structure(b: &OwnBuild, biomes: Vec<String>, classes: &std::collections::BTreeMap<String, String>, modern: bool) -> Value {
  let mut spawn = serde_json::Map::new();
  if let Some(guards) = &b.guards {
    // Se vacía primero: así dentro no sale nadie más.
    spawn.insert("monster".into(), json!({"bounding_box": "full", "spawns": []}));
    for g in guards {
      let class = classes.get(&g.id).map_or("monster", String::as_str);
      let list = spawn.entry(class.to_string()).or_insert_with(|| json!({"bounding_box": "full", "spawns": []}));
      if let Some(spawns) = list["spawns"].as_array_mut() {
        spawns.push(biomes::spawn(&g.id, g.weight.max(1), 1, 3, modern));
      }
    }
  }
  let between = |from: Value, to: Value| json!({"type": "minecraft:uniform", "min_inclusive": from, "max_inclusive": to});
  let (height, map, step) = match b.place {
    Where::Land => (json!({"absolute": -b.sink}), Some("WORLD_SURFACE_WG"), "surface_structures"),
    Where::SeaFloor => (json!({"absolute": -b.sink}), Some("OCEAN_FLOOR_WG"), "surface_structures"),
    Where::Underground => (between(json!({"above_bottom": 10}), json!({"absolute": (30 - b.size[1] as i32).max(-40)})), None, "underground_structures"),
    Where::Sky => (between(json!({"absolute": 45}), json!({"absolute": 90})), Some("WORLD_SURFACE_WG"), "surface_structures"),
  };
  let fit = match b.place {
    _ if !b.fit => "none",
    Where::Land | Where::SeaFloor => "beard_thin",
    Where::Underground => "bury",
    Where::Sky => "none",
  };
  let mut out = json!({
    "type": "minecraft:jigsaw", "biomes": biomes, "step": step, "spawn_overrides": spawn, "terrain_adaptation": fit,
    "start_pool": format!("{SPACE}:{}", b.id), "size": 1, "start_height": height, "max_distance_from_center": 80, "use_expansion_hack": false,
  });
  if let Some(map) = map {
    out["project_start_to_heightmap"] = json!(map);
  }
  out
}

pub fn write(part: &Path, before: &Path, src: &mut Source, f: Format, builds: &[OwnBuild]) -> Result<()> {
  if builds.is_empty() {
    return Ok(());
  }
  let (all, classes, modern) = (biomes::list(src), biomes::mobs(src), biomes::modern_spawns(src));
  let data = part.join("data").join(SPACE);
  let templates = data.join(if f.singular() { "structure" } else { "structures" });
  for dir in [&templates, &part.join(PLANS)] {
    std::fs::create_dir_all(dir).map_err(|e| format!("No se pudo guardar en el mundo: {e}"))?;
  }
  for b in builds {
    let raw = plan_file(before, &b.id);
    if !raw.is_file() {
      return Err(format!("Falta el plano de «{}». Quítala y vuelve a añadirla.", b.name));
    }
    std::fs::copy(&raw, plan_file(part, &b.id)).map_err(|e| format!("No se pudo guardar en el mundo: {e}"))?;
    let plan = Blueprint::read(&raw)?;
    template(&plan, b.clear, b.place == Where::Underground, b.loot.as_deref()).write_file(&templates.join(format!("{}.nbt", b.id)), true)?;

    let chosen: Vec<String> = all.iter().filter(|i| if b.biomes.is_empty() { fits(b.place, i.place) } else { b.biomes.contains(&i.id) }).map(|i| i.id.clone()).collect();
    let name = format!("{SPACE}:{}", b.id);
    let gen = data.join("worldgen");
    let file = |kind: &str| gen.join(kind).join(format!("{}.json", b.id));
    // La variante «legacy» no coloca el aire del plano.
    let kind = if b.clear { "minecraft:single_pool_element" } else { "minecraft:legacy_single_pool_element" };
    worldpack::put(&file("template_pool"), &json!({"fallback": "minecraft:empty", "elements": [{"weight": 1, "element": {"element_type": kind, "location": name, "processors": {"processors": []}, "projection": "rigid"}}]}))?;
    worldpack::put(&file("structure"), &structure(b, chosen, &classes, modern))?;
    worldpack::put(&file("structure_set"), &json!({"structures": [{"structure": name, "weight": 1}], "placement": {"type": "minecraft:random_spread", "salt": salt(&b.id), "spacing": b.every, "separation": (b.every / 2).min(b.every - 1)}}))?;
  }
  Ok(())
}
