//! Mapa de un mundo dibujado a partir de sus archivos, sin abrir el juego.

pub mod chunk;
pub mod colors;
pub mod png;
mod prune;
pub mod region;

use crate::nbt::{Compound, Document, Tag};
use crate::{launcher_root_path, resolve_under_launcher_root, AppState};
use chunk::{mix, Chunk, Column, EMPTY};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use tauri::State;

type Result<T> = std::result::Result<T, String>;
type App<'a> = State<'a, AppState>;

const SIDE: usize = 512;
/// Cambiarlo invalida las imágenes guardadas.
const CACHE_VERSION: u32 = 1;

#[derive(Debug, Clone, Copy, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Mode {
  Terrain,
  Height,
  /// Tiempo que ha pasado alguien en cada zona.
  Visited,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Dimension {
  pub id: String,
  /// Con techo de roca, como el Nether.
  pub roof: bool,
  pub regions: Vec<(i32, i32)>,
  pub size_bytes: u64,
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Person {
  pub uuid: Option<String>,
  pub name: Option<String>,
  pub x: f64,
  pub y: f64,
  pub z: f64,
  pub dimension: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MapInfo {
  pub dimensions: Vec<Dimension>,
  pub spawn: Option<(i32, i32, i32)>,
  pub seed: Option<String>,
  pub people: Vec<Person>,
}

#[derive(Debug, Serialize, Deserialize, Default)]
pub struct Structure {
  pub id: String,
  pub x: i32,
  pub z: i32,
}

#[derive(Debug, Serialize)]
pub struct BlockInfo {
  pub name: String,
  pub y: i32,
  pub biome: Option<String>,
  pub water: u8,
}

// ─── Qué hay en el mundo ─────────────────────────────────────────────────────

/// Carpeta de cada dimensión: las antiguas tienen nombres raros y las nuevas van juntas.
pub fn dimension_dirs(world: &Path) -> Vec<(String, PathBuf)> {
  let mut out: Vec<(String, PathBuf)> = Vec::new();
  let name = world.file_name().unwrap_or_default().to_string_lossy().to_string();
  let beside = |suffix: &str| world.with_file_name(format!("{name}_{suffix}"));
  for (id, dirs) in [
    ("minecraft:overworld", vec![world.to_path_buf()]),
    ("minecraft:the_nether", vec![world.join("DIM-1"), beside("nether").join("DIM-1")]),
    ("minecraft:the_end", vec![world.join("DIM1"), beside("the_end").join("DIM1")]),
  ] {
    if let Some(dir) = dirs.into_iter().find(|d| d.join("region").is_dir()) {
      out.push((id.into(), dir));
    }
  }
  fn walk(dir: &Path, rel: String, space: &str, out: &mut Vec<(String, PathBuf)>) {
    if dir.join("region").is_dir() {
      let id = format!("{space}:{rel}");
      match out.iter_mut().find(|(known, _)| *known == id) {
        // Tras actualizar pueden quedar las dos carpetas: vale la nueva.
        Some(slot) => slot.1 = dir.to_path_buf(),
        None => out.push((id, dir.to_path_buf())),
      }
      return;
    }
    if rel.matches('/').count() > 4 {
      return;
    }
    for e in std::fs::read_dir(dir).into_iter().flatten().flatten().filter(|e| e.path().is_dir()) {
      let name = e.file_name().to_string_lossy().to_string();
      walk(&e.path(), if rel.is_empty() { name } else { format!("{rel}/{name}") }, space, out);
    }
  }
  for space in std::fs::read_dir(world.join("dimensions")).into_iter().flatten().flatten() {
    walk(&space.path(), String::new(), &space.file_name().to_string_lossy(), &mut out);
  }
  out.sort_by_key(|(id, _)| {
    let first = ["minecraft:overworld", "minecraft:the_nether", "minecraft:the_end"];
    (first.iter().position(|f| f == id).unwrap_or(9), id.clone())
  });
  out
}

fn dimension_id(tag: Option<&Tag>) -> String {
  match tag {
    Some(Tag::String(s)) => s.clone(),
    Some(t) => match t.as_i64() {
      Some(-1) => "minecraft:the_nether".into(),
      Some(1) => "minecraft:the_end".into(),
      _ => "minecraft:overworld".into(),
    },
    None => "minecraft:overworld".into(),
  }
}

fn person(root: &Compound, uuid: Option<String>) -> Option<Person> {
  let pos = root.get("Pos")?.as_list()?;
  let at = |i: usize| match pos.get(i) {
    Some(Tag::Double(v)) => Some(*v),
    Some(Tag::Float(v)) => Some(*v as f64),
    _ => None,
  };
  Some(Person { uuid, name: None, x: at(0)?, y: at(1)?, z: at(2)?, dimension: dimension_id(root.get("Dimension")) })
}

fn info(world: &Path) -> Result<MapInfo> {
  let dimensions = dimension_dirs(world)
    .into_iter()
    .map(|(id, dir)| {
      let files = region::list(&dir.join("region"));
      Dimension {
        roof: id == "minecraft:the_nether",
        id,
        size_bytes: files.iter().filter_map(|(_, _, p)| p.metadata().ok()).map(|m| m.len()).sum(),
        regions: files.into_iter().map(|(x, z, _)| (x, z)).collect(),
      }
    })
    .filter(|d| !d.regions.is_empty())
    .collect();
  let mut spawn = None;
  let mut seed = None;
  let mut people = Vec::new();
  if let Ok(doc) = Document::read_file(&world.join("level.dat")) {
    if let Some(data) = doc.root.get("Data").and_then(Tag::as_compound) {
      let at = |k: &str| data.get(k).and_then(Tag::as_i64).map(|v| v as i32);
      spawn = match data.get("spawn").and_then(Tag::as_compound).and_then(|s| s.get("pos")) {
        Some(Tag::IntArray(p)) if p.len() == 3 => Some((p[0], p[1], p[2])),
        _ => at("SpawnX").zip(at("SpawnY")).zip(at("SpawnZ")).map(|((x, y), z)| (x, y, z)),
      };
      seed = crate::worlds::seed(world, data).map(|v| v.to_string());
      people.extend(data.get("Player").and_then(Tag::as_compound).and_then(|p| person(p, None)));
    }
  }
  for dir in ["players/data", "playerdata"] {
    for e in std::fs::read_dir(world.join(dir)).into_iter().flatten().flatten().take(200) {
      let path = e.path();
      let uuid = path.file_stem().unwrap_or_default().to_string_lossy().to_string();
      if path.extension().is_none_or(|x| x != "dat") || uuid::Uuid::parse_str(&uuid).is_err() {
        continue;
      }
      let found = Document::read_file(&path).ok().and_then(|d| person(&d.root, Some(uuid)));
      // Quien juega a solas está dos veces: en level.dat y en su archivo.
      if let Some(p) = found.filter(|p| !people.iter().any(|q| (q.x, q.z) == (p.x, p.z))) {
        people.push(p);
      }
    }
  }
  let names = crate::players::known_names(world);
  for p in &mut people {
    p.name = p.uuid.as_ref().and_then(|u| names.get(&u.to_lowercase()).cloned());
  }
  Ok(MapInfo { dimensions, spawn, seed, people })
}

// ─── Dibujo ──────────────────────────────────────────────────────────────────

struct Strip {
  columns: Vec<Column>,
  visited: [i64; 32],
  structures: Vec<Structure>,
  damaged: u32,
}

/// Una fila de 32 chunks.
fn strip(r: &region::Region, cz: usize, top: Option<i32>, cave: bool) -> Strip {
  let mut out = Strip { columns: vec![Column::default(); SIDE * 16], visited: [-1; 32], structures: Vec::new(), damaged: 0 };
  for cx in 0..32 {
    let doc = match r.chunk(cx, cz) {
      None => continue,
      Some(Err(_)) => {
        out.damaged += 1;
        continue;
      }
      Some(Ok(doc)) => doc,
    };
    let c = Chunk::read(&doc.root);
    out.structures.extend(c.structures().into_iter().map(|(id, x, z)| Structure { id, x, z }));
    if !c.full {
      continue;
    }
    out.visited[cx] = c.inhabited;
    for z in 0..16 {
      for x in 0..16 {
        out.columns[z * SIDE + cx * 16 + x] = c.column(x, z, top, cave);
      }
    }
  }
  out
}

fn scale(c: [u8; 3], by: f32) -> [u8; 3] {
  c.map(|v| (v as f32 * by).clamp(0.0, 255.0) as u8)
}

/// Del azul (hondo) al blanco (cumbres), con el nivel del mar en verde.
fn height_color(y: i16) -> [u8; 3] {
  const STOPS: [(f32, [u8; 3]); 7] = [
    (-64.0, [24, 32, 74]),
    (20.0, [44, 84, 150]),
    (62.0, [70, 140, 120]),
    (80.0, [120, 170, 90]),
    (120.0, [205, 180, 100]),
    (180.0, [160, 105, 75]),
    (260.0, [245, 245, 245]),
  ];
  let y = y as f32;
  let i = STOPS.iter().position(|(h, _)| y < *h).unwrap_or(STOPS.len());
  match i {
    0 => STOPS[0].1,
    7 => STOPS[6].1,
    _ => mix(STOPS[i - 1].1, STOPS[i].1, (y - STOPS[i - 1].0) / (STOPS[i].0 - STOPS[i - 1].0)),
  }
}

/// Escala logarítmica: un minuto se distingue de cero y mil horas no lo tapan todo.
fn visited_color(ticks: i64) -> [u8; 3] {
  let minutes = ticks.max(0) as f32 / 1200.0;
  let t = ((1.0 + minutes).ln() / (601.0f32).ln()).min(1.0);
  if t < 0.5 { mix([38, 40, 46], [196, 88, 36], t * 2.0) } else { mix([196, 88, 36], [255, 236, 170], t * 2.0 - 1.0) }
}

fn pixels(columns: &[Column], visited: &[[i64; 32]], mode: Mode) -> Vec<u8> {
  let mut out = vec![0u8; SIDE * SIDE * 4];
  for z in 0..SIDE {
    for x in 0..SIDE {
      let c = columns[z * SIDE + x];
      if c.y == EMPTY {
        continue;
      }
      let base = match mode {
        Mode::Terrain => c.color,
        Mode::Height => height_color(c.y),
        Mode::Visited => mix(visited_color(visited[z / 16][x / 16]), c.color, 0.12),
      };
      // Luz desde el noroeste: el relieve se entiende de un vistazo.
      let near = |dx: usize, dz: usize| {
        let at = columns[(z - dz.min(z)) * SIDE + (x - dx.min(x))];
        if at.y == EMPTY { 0.0 } else { (c.y as f32 - at.y as f32).clamp(-6.0, 6.0) }
      };
      let light = if c.water > 0 { 1.0 } else { 1.0 + (near(0, 1) + near(1, 0) * 0.5) * 0.045 };
      let color = scale(base, light);
      let at = (z * SIDE + x) * 4;
      out[at..at + 3].copy_from_slice(&color);
      out[at + 3] = 255;
    }
  }
  out
}

/// Reparte `count` trabajos entre los núcleos y devuelve los resultados en orden.
pub fn parallel<T: Send>(count: usize, work: impl Fn(usize) -> T + Sync) -> Vec<T> {
  let workers = std::thread::available_parallelism().map_or(4, |n| n.get()).clamp(1, 8).min(count.max(1));
  let next = std::sync::atomic::AtomicUsize::new(0);
  let mut done: Vec<(usize, T)> = std::thread::scope(|scope| {
    let handles: Vec<_> = (0..workers)
      .map(|_| {
        scope.spawn(|| {
          let mut mine = Vec::new();
          loop {
            let i = next.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
            if i >= count {
              return mine;
            }
            mine.push((i, work(i)));
          }
        })
      })
      .collect();
    // Si un trabajo falla de forma inesperada, el fallo sube: nada de resultados a medias.
    handles.into_iter().flat_map(|h| h.join().unwrap_or_else(|e| std::panic::resume_unwind(e))).collect()
  });
  done.sort_by_key(|(i, _)| *i);
  done.into_iter().map(|(_, v)| v).collect()
}

/// `[tamaño del texto][estructuras en JSON][512×512 píxeles RGBA]`
fn render(path: &Path, mode: Mode, top: Option<i32>, cave: bool) -> Result<Vec<u8>> {
  let r = region::Region::open(path)?;
  let strips = parallel(32, |cz| strip(&r, cz, top, cave));
  let mut columns = Vec::with_capacity(SIDE * SIDE);
  let (mut visited, mut structures) = (Vec::with_capacity(32), Vec::new());
  for s in strips {
    columns.extend(s.columns);
    visited.push(s.visited);
    structures.extend(s.structures);
  }
  let json = serde_json::to_vec(&structures).map_err(|e| e.to_string())?;
  let mut out = Vec::with_capacity(4 + json.len() + SIDE * SIDE * 4);
  out.extend((json.len() as u32).to_le_bytes());
  out.extend(json);
  out.extend(pixels(&columns, &visited, mode));
  Ok(out)
}

fn cache_file(root: &Path, region: &Path, mode: Mode, top: Option<i32>) -> Option<PathBuf> {
  let meta = region.metadata().ok()?;
  let changed = meta.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_millis();
  let place = hex::encode(md5::compute(region.to_string_lossy().as_bytes()).0);
  let state = hex::encode(md5::compute(format!("{CACHE_VERSION}|{changed}|{}|{mode:?}|{top:?}", meta.len())).0);
  Some(root.join("cache/maps").join(&place[..16]).join(format!("{mode:?}-{}.bin", &state[..16]).to_lowercase()))
}

fn tile(root: &Path, path: &Path, mode: Mode, top: Option<i32>, cave: bool) -> Result<Vec<u8>> {
  use std::io::{Read, Write};
  let cached = cache_file(root, path, mode, top);
  if let Some(raw) = cached.as_ref().and_then(|f| std::fs::File::open(f).ok()) {
    let mut out = Vec::new();
    if flate2::read::ZlibDecoder::new(raw).read_to_end(&mut out).is_ok() && out.len() > SIDE * SIDE * 4 {
      return Ok(out);
    }
  }
  let out = render(path, mode, top, cave)?;
  if let Some(file) = cached {
    // De cada zona y modo solo se guarda la última imagen.
    if let Some(dir) = file.parent() {
      let kind = format!("{mode:?}-").to_lowercase();
      for old in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        if old.file_name().to_string_lossy().starts_with(&kind) {
          let _ = std::fs::remove_file(old.path());
        }
      }
    }
    let mut z = flate2::write::ZlibEncoder::new(Vec::new(), flate2::Compression::fast());
    if z.write_all(&out).is_ok() {
      if let Ok(packed) = z.finish() {
        let _ = crate::paths::write_atomic(&file, &packed);
      }
    }
  }
  Ok(out)
}

pub fn dimension_dir(world: &Path, id: &str) -> Result<PathBuf> {
  dimension_dirs(world).into_iter().find(|(d, _)| d == id).map(|(_, p)| p).ok_or_else(|| "Esa dimensión no existe.".into())
}

fn region_path(world: &Path, dimension: &str, x: i32, z: i32) -> Result<PathBuf> {
  let dir = dimension_dir(world, dimension)?.join("region");
  ["mca", "mcr"]
    .iter()
    .map(|e| dir.join(format!("r.{x}.{z}.{e}")))
    .find(|p| p.is_file())
    .ok_or_else(|| "Esa zona no está explorada.".into())
}

fn block(world: &Path, dimension: &str, x: i32, z: i32, top: Option<i32>, cave: bool) -> Result<Option<BlockInfo>> {
  let Ok(path) = region_path(world, dimension, x.div_euclid(512), z.div_euclid(512)) else {
    return Ok(None);
  };
  let r = region::Region::open(&path)?;
  let Some(doc) = r.chunk(x.div_euclid(16).rem_euclid(32) as usize, z.div_euclid(16).rem_euclid(32) as usize) else {
    return Ok(None);
  };
  let doc = doc?;
  let c = Chunk::read(&doc.root);
  let (ix, iz) = (x.rem_euclid(16) as usize, z.rem_euclid(16) as usize);
  let col = c.column(ix, iz, top, cave);
  if col.y == EMPTY {
    return Ok(None);
  }
  Ok(c.describe(ix, iz, col.y).map(|(name, biome)| BlockInfo { name, y: col.y as i32, biome, water: col.water }))
}

// ─── Comandos ────────────────────────────────────────────────────────────────

fn world_at(state: &AppState, path: &str) -> Result<PathBuf> {
  let world = resolve_under_launcher_root(&state.db, path)?;
  if !world.join("level.dat").is_file() && !world.join("region").is_dir() {
    return Err("Esa carpeta no es un mundo.".into());
  }
  Ok(world)
}

#[tauri::command(async)]
pub fn map_info(state: App<'_>, world: String) -> Result<MapInfo> {
  info(&world_at(&state, &world)?)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TileRequest {
  pub world: String,
  pub dimension: String,
  pub x: i32,
  pub z: i32,
  pub mode: Mode,
  #[serde(default)]
  pub top: Option<i32>,
  /// Buscar el suelo debajo del techo.
  #[serde(default)]
  pub cave: bool,
}

#[tauri::command(async)]
pub fn map_tile(state: App<'_>, request: TileRequest) -> Result<tauri::ipc::Response> {
  let r = request;
  let path = region_path(&world_at(&state, &r.world)?, &r.dimension, r.x, r.z)?;
  tile(&launcher_root_path(&state.db), &path, r.mode, r.top, r.cave).map(tauri::ipc::Response::new)
}

#[tauri::command(async)]
pub fn map_block(
  state: App<'_>,
  world: String,
  dimension: String,
  x: i32,
  z: i32,
  top: Option<i32>,
  cave: bool,
) -> Result<Option<BlockInfo>> {
  block(&world_at(&state, &world)?, &dimension, x, z, top, cave)
}

/// Guarda el mapa entero como imagen: un punto por bloque.
#[tauri::command(async)]
pub fn map_export(state: App<'_>, request: TileRequest, dest: String) -> Result<(u32, u32)> {
  let r = request;
  let world = world_at(&state, &r.world)?;
  let files = region::list(&dimension_dir(&world, &r.dimension)?.join("region"));
  export(&launcher_root_path(&state.db), &files, &r, Path::new(&dest))
}

fn export(root: &Path, files: &[(i32, i32, PathBuf)], r: &TileRequest, dest: &Path) -> Result<(u32, u32)> {
  // Muchas zonas guardadas están vacías: se recorta a lo que de verdad se ve.
  let drawn = parallel(files.len(), |i| {
    let raw = tile(root, &files[i].2, r.mode, r.top, r.cave).ok()?;
    picture(&raw).chunks_exact(4).any(|p| p[3] > 0).then_some(i)
  });
  let used: Vec<_> = drawn.into_iter().flatten().map(|i| &files[i]).collect();
  let range = |get: fn(&&(i32, i32, PathBuf)) -> i32| Some((used.iter().map(get).min()?, used.iter().map(get).max()?));
  let ((x0, x1), (z0, z1)) = range(|f| f.0).zip(range(|f| f.1)).ok_or("Aquí todavía no hay nada que dibujar.")?;
  let (w, h) = ((x1 - x0 + 1) as usize, (z1 - z0 + 1) as usize);
  if w > 64 || h > 64 {
    return Err("El mapa es demasiado grande para una sola imagen.".into());
  }
  let mut out = png::Writer::create(dest, (w * SIDE) as u32, (h * SIDE) as u32)?;
  let work = (|| {
    for z in z0..=z1 {
      let row: Vec<_> = used.iter().filter(|f| f.1 == z).collect();
      let tiles = parallel(row.len(), |i| tile(root, &row[i].2, r.mode, r.top, r.cave).map(|t| (row[i].0, t)));
      let tiles = tiles.into_iter().collect::<Result<Vec<_>>>()?;
      for line in 0..SIDE {
        let mut pixels = vec![0u8; w * SIDE * 4];
        for (x, raw) in &tiles {
          let at = (x - x0) as usize * SIDE * 4;
          pixels[at..at + SIDE * 4].copy_from_slice(&picture(raw)[line * SIDE * 4..][..SIDE * 4]);
        }
        out.row(&pixels)?;
      }
    }
    out.finish()
  })();
  if work.is_err() {
    let _ = std::fs::remove_file(dest);
  }
  work.map(|_| ((w * SIDE) as u32, (h * SIDE) as u32))
}

/// Parte de la imagen, sin la lista de estructuras.
fn picture(raw: &[u8]) -> &[u8] {
  &raw[raw.len() - SIDE * SIDE * 4..]
}

/// Cuánto ocupan las zonas por las que nadie ha pasado más de `minutes`.
#[tauri::command(async)]
pub fn map_prune_preview(state: App<'_>, world: String, dimension: String, minutes: u32) -> Result<prune::PruneReport> {
  let world = world_at(&state, &world)?;
  prune::run(&dimension_dir(&world, &dimension)?, &keep_area(&world, &dimension), minutes, false)
}

/// Solo en mundos de una instancia, con el juego cerrado y con copia previa.
#[tauri::command(async)]
pub fn map_prune(
  state: App<'_>,
  instance_path: String,
  folder: String,
  dimension: String,
  minutes: u32,
) -> Result<prune::PruneReport> {
  crate::commands::ensure_closed(&state, &instance_path)?;
  let instance = resolve_under_launcher_root(&state.db, &instance_path)?;
  let world = crate::worlds::world_dir(&instance, &folder)?;
  crate::worlds::backup(&launcher_root_path(&state.db), &instance, &folder)?;
  prune::run(&dimension_dir(&world, &dimension)?, &keep_area(&world, &dimension), minutes, true)
}

/// Alrededor del punto de inicio y de cada jugador no se borra nada.
fn keep_area(world: &Path, dimension: &str) -> Vec<(i32, i32)> {
  let Ok(info) = info(world) else {
    return Vec::new();
  };
  let mut out: Vec<(i32, i32)> =
    info.people.iter().filter(|p| p.dimension == dimension).map(|p| (p.x as i32, p.z as i32)).collect();
  if dimension == "minecraft:overworld" {
    out.extend(info.spawn.map(|(x, _, z)| (x, z)));
  }
  out
}

#[cfg(test)]
mod tests {
  use super::*;
  use chunk::tests::modern;
  use region::tests::write_region;

  fn world() -> PathBuf {
    let w = std::env::temp_dir().join(format!("metta-map-{}", uuid::Uuid::new_v4())).join("Mundo");
    let mut layers = [0; 16];
    (layers[0], layers[1]) = (1, 2);
    let c = modern(layers, &["minecraft:air", "minecraft:stone", "minecraft:sand"]);
    write_region(&w.join("region/r.-1.0.mca"), &[(31, 0, c)]);
    w
  }

  fn split(raw: &[u8]) -> (Vec<Structure>, &[u8]) {
    let n = u32::from_le_bytes(raw[..4].try_into().unwrap()) as usize;
    (serde_json::from_slice(&raw[4..4 + n]).unwrap(), &raw[4 + n..])
  }

  #[test]
  fn draws_only_what_exists_and_caches_it() {
    let w = world();
    let root = w.parent().unwrap().join("launcher");
    let path = region_path(&w, "minecraft:overworld", -1, 0).unwrap();
    let raw = tile(&root, &path, Mode::Terrain, None, false).unwrap();
    let (structures, px) = split(&raw);
    assert!(structures.is_empty() && px.len() == SIDE * SIDE * 4);
    let at = |x: usize, z: usize| &px[(z * SIDE + x) * 4..][..4];
    assert_eq!(at(0, 0), [0, 0, 0, 0]);
    assert_eq!(at(500, 5), [0xdb, 0xcf, 0xa3, 255]);
    assert_eq!(tile(&root, &path, Mode::Terrain, None, false).unwrap(), raw);
    tile(&root, &path, Mode::Terrain, Some(70), false).unwrap();
    let dir = cache_file(&root, &path, Mode::Terrain, None).unwrap();
    assert_eq!(std::fs::read_dir(dir.parent().unwrap()).unwrap().count(), 1, "no se acumulan");
    std::fs::remove_dir_all(w.parent().unwrap()).unwrap();
  }

  #[test]
  fn exports_only_the_area_with_something() {
    let w = world();
    // Zona lejana con un chunk a medio generar: no debe estirar la imagen.
    let mut half = modern([1; 16], &["minecraft:air", "minecraft:stone"]);
    half.set("Status", Tag::String("minecraft:biomes".into()));
    write_region(&w.join("region/r.40.0.mca"), &[(0, 0, half)]);
    let files = region::list(&w.join("region"));
    let request = TileRequest { world: String::new(), dimension: String::new(), x: 0, z: 0, mode: Mode::Terrain, top: None, cave: false };
    let base = w.parent().unwrap();
    let dest = base.join("mapa.png");
    assert_eq!(export(&base.join("launcher"), &files, &request, &dest).unwrap(), (512, 512));
    let raw = std::fs::read(&dest).unwrap();
    assert!(raw.starts_with(b"\x89PNG") && raw.ends_with(&[0xae, 0x42, 0x60, 0x82]));
    std::fs::remove_dir_all(base).unwrap();
  }

  #[test]
  fn blocks_are_found_with_negative_coordinates() {
    let w = world();
    let b = block(&w, "minecraft:overworld", -1, 3, None, false).unwrap().unwrap();
    assert_eq!((b.name.as_str(), b.y), ("minecraft:sand", 65));
    assert!(block(&w, "minecraft:overworld", 5, 3, None, false).unwrap().is_none());
    assert!(block(&w, "minecraft:the_end", 5, 3, None, false).unwrap().is_none());
    std::fs::remove_dir_all(w.parent().unwrap()).unwrap();
  }

  #[test]
  fn finds_dimensions_in_every_layout() {
    let w = world();
    for d in ["DIM-1", "dimensions/minecraft/the_nether", "dimensions/mimod/cueva/honda"] {
      write_region(&w.join(d).join("region/r.0.0.mca"), &[(0, 0, Compound::new())]);
    }
    write_region(&w.with_file_name("Mundo_the_end").join("DIM1/region/r.2.3.mca"), &[(0, 0, Compound::new())]);
    let dims = dimension_dirs(&w);
    let ids: Vec<&str> = dims.iter().map(|(id, _)| id.as_str()).collect();
    assert_eq!(ids, ["minecraft:overworld", "minecraft:the_nether", "minecraft:the_end", "mimod:cueva/honda"]);
    assert!(dims[1].1.ends_with("dimensions/minecraft/the_nether"));
    let i = info(&w).unwrap();
    assert!(i.dimensions[1].roof && i.dimensions[0].regions == [(-1, 0)]);
    std::fs::remove_dir_all(w.parent().unwrap()).unwrap();
  }

  #[test]
  fn scales_go_from_low_to_high() {
    let sum = |c: [u8; 3]| c.iter().map(|v| *v as u32).sum::<u32>();
    assert!(sum(height_color(-64)) < sum(height_color(70)) && sum(height_color(70)) < sum(height_color(319)));
    assert!(sum(visited_color(0)) < sum(visited_color(12_000)) && sum(visited_color(12_000)) < sum(visited_color(9_000_000)));
  }

  /// Dibuja mundos reales sin tocarlos: `METTA_WORLDS=carpeta METTA_OUT=carpeta`.
  #[test]
  #[ignore]
  fn live_map() {
    let root = PathBuf::from(std::env::var("METTA_WORLDS").unwrap());
    let out = PathBuf::from(std::env::var("METTA_OUT").unwrap());
    let mut n = 0;
    for instance in std::fs::read_dir(root).unwrap().flatten() {
      for w in std::fs::read_dir(instance.path().join("saves")).into_iter().flatten().flatten() {
        let Ok(i) = info(&w.path()) else { continue };
        n += 1;
        std::fs::write(out.join(format!("{n}.json")), serde_json::to_vec(&i).unwrap()).unwrap();
        for d in &i.dimensions {
          let start = std::time::Instant::now();
          let (mut solid, mut found, mut px_total) = (0usize, 0usize, 0usize);
          for (x, z) in d.regions.iter().take(20) {
            let path = region_path(&w.path(), &d.id, *x, *z).unwrap();
            let raw = render(&path, Mode::Terrain, None, d.roof).unwrap();
            let (s, px) = split(&raw);
            found += s.len();
            solid += px.chunks(4).filter(|p| p[3] > 0).count();
            px_total += SIDE * SIDE;
            std::fs::write(out.join(format!("{n}-{}-{x}.{z}.bin", d.id.replace([':', '/'], "_"))), &raw).unwrap();
            let mut ppm = format!("P6 {SIDE} {SIDE} 255\n").into_bytes();
            ppm.extend(px.chunks(4).flat_map(|p| [p[0], p[1], p[2]]));
            std::fs::write(out.join(format!("{n}-{}-{x}.{z}.ppm", d.id.replace([':', '/'], "_"))), ppm).unwrap();
          }
          let count = d.regions.len().min(20);
          println!("mundo {n} {}: {} zonas, {:?}/zona, {}% pintado, {found} estructuras, gente {}, inicio {}", d.id, d.regions.len(), start.elapsed() / count as u32, solid * 100 / px_total, i.people.len(), i.spawn.is_some());
        }
      }
    }
  }
}
