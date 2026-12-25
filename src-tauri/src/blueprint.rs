//! Planos de construcciones: Litematica, WorldEdit y estructuras del juego.
//! Se leen, se convierten y se crean a partir de una zona de un mundo.

use crate::nbt::{Compound, Document, Tag};
use crate::worldmap::{self, chunk::Chunk, colors, region};
use crate::{launcher_root_path, resolve_under_launcher_root, trash, worlds, AppState};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::SystemTime;
use tauri::State;

type Result<T> = std::result::Result<T, String>;
type App<'a> = State<'a, AppState>;

/// Más casillas que esto no caben en memoria con holgura.
const MAX_CELLS: usize = 48_000_000;
const AIR: &str = "minecraft:air";
/// Dónde guarda los planos cada mod, dentro de la instancia.
const FOLDERS: [&str; 2] = ["schematics", "config/worldedit/schematics"];

#[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct Block {
  pub id: String,
  /// Propiedades en orden alfabético: `facing=east`.
  pub props: Vec<(String, String)>,
}

impl Block {
  fn plain(id: &str) -> Self {
    Block { id: if id.contains(':') { id.into() } else { format!("minecraft:{id}") }, props: Vec::new() }
  }

  /// `minecraft:oak_stairs[facing=east,half=top]`
  pub fn parse(text: &str) -> Self {
    let (id, rest) = text.split_once('[').unwrap_or((text, ""));
    let mut b = Block::plain(id);
    b.props = rest.trim_end_matches(']').split(',').filter_map(|p| p.split_once('=')).map(|(k, v)| (k.trim().into(), v.trim().into())).collect();
    b.props.sort();
    b
  }

  fn from_nbt(c: &Compound) -> Self {
    let mut b = Block::plain(c.get("Name").and_then(Tag::as_str).unwrap_or(AIR));
    if let Some(p) = c.get("Properties").and_then(Tag::as_compound) {
      b.props = p.entries().filter_map(|(k, v)| Some((k.to_string(), v.as_str()?.to_string()))).collect();
      b.props.sort();
    }
    b
  }

  pub fn to_nbt(&self) -> Tag {
    let mut c = Compound::new();
    c.set("Name", Tag::String(self.id.clone()));
    if !self.props.is_empty() {
      let mut p = Compound::new();
      for (k, v) in &self.props {
        p.set(k, Tag::String(v.clone()));
      }
      c.set("Properties", Tag::Compound(p));
    }
    Tag::Compound(c)
  }

  fn text(&self) -> String {
    let props: Vec<String> = self.props.iter().map(|(k, v)| format!("{k}={v}")).collect();
    if props.is_empty() { self.id.clone() } else { format!("{}[{}]", self.id, props.join(",")) }
  }

  pub fn prop(&self, key: &str) -> Option<&str> {
    self.props.iter().find(|(k, _)| k == key).map(|(_, v)| v.as_str())
  }

  pub fn is_air(&self) -> bool {
    matches!(self.id.as_str(), AIR | "minecraft:cave_air" | "minecraft:void_air" | "minecraft:structure_void")
  }
}

#[derive(Debug)]
pub struct Blueprint {
  pub name: String,
  pub author: String,
  /// Ancho (x), alto (y) y fondo (z).
  pub size: [usize; 3],
  pub palette: Vec<Block>,
  /// Índice en la paleta, ordenado por y, z, x.
  pub cells: Vec<u16>,
  pub data_version: i32,
}

/// Junta bloques iguales y evita que la paleta se salga de 16 bits.
#[derive(Default)]
struct Palette {
  list: Vec<Block>,
  known: HashMap<Block, u16>,
}

impl Palette {
  fn index(&mut self, b: Block) -> Result<u16> {
    if let Some(i) = self.known.get(&b) {
      return Ok(*i);
    }
    let i = u16::try_from(self.list.len()).map_err(|_| "El plano tiene demasiados bloques distintos.")?;
    self.list.push(b.clone());
    self.known.insert(b, i);
    Ok(i)
  }
}

fn volume(size: [usize; 3]) -> Result<usize> {
  let n = size.iter().try_fold(1usize, |n, s| n.checked_mul(*s)).unwrap_or(usize::MAX);
  if n == 0 {
    return Err("El plano está vacío.".into());
  }
  if n > MAX_CELLS {
    return Err("El plano es demasiado grande para abrirlo aquí.".into());
  }
  Ok(n)
}

// ─── Lectura ─────────────────────────────────────────────────────────────────

fn int(c: &Compound, key: &str) -> Option<i64> {
  c.get(key).and_then(Tag::as_i64)
}

fn text(c: &Compound, keys: &[&str]) -> String {
  c.path(keys).and_then(Tag::as_str).unwrap_or_default().trim().to_string()
}

fn xyz(c: Option<&Tag>) -> Option<[i64; 3]> {
  let c = c?.as_compound()?;
  Some([int(c, "x")?, int(c, "y")?, int(c, "z")?])
}

fn longs(tag: Option<&Tag>) -> Option<&[i64]> {
  match tag? {
    Tag::LongArray(v) => Some(v),
    _ => None,
  }
}

fn bytes(tag: Option<&Tag>) -> Option<&[i8]> {
  match tag? {
    Tag::ByteArray(v) => Some(v),
    _ => None,
  }
}

fn bits_for(len: usize) -> u32 {
  (usize::BITS - len.saturating_sub(1).leading_zeros()).max(2)
}

/// Índices seguidos, que pueden partirse entre dos números.
fn packed(data: &[i64], bits: u32, at: usize) -> usize {
  let bit = at * bits as usize;
  let (word, shift) = (bit / 64, (bit % 64) as u32);
  let get = |i: usize| data.get(i).copied().unwrap_or(0) as u64;
  let high = if shift + bits > 64 { get(word + 1) << (64 - shift) } else { 0 };
  (((get(word) >> shift) | high) & ((1u64 << bits) - 1)) as usize
}

fn litematic(root: &Compound) -> Result<Blueprint> {
  let regions = root.get("Regions").and_then(Tag::as_compound).ok_or("El plano no tiene ninguna zona.")?;
  struct Part<'a> {
    at: [i64; 3],
    size: [usize; 3],
    c: &'a Compound,
  }
  let mut parts = Vec::new();
  for (_, r) in regions.entries() {
    let Some(c) = r.as_compound() else { continue };
    let (Some(pos), Some(size)) = (xyz(c.get("Position")), xyz(c.get("Size"))) else { continue };
    // Un tamaño negativo crece hacia el otro lado desde la posición.
    let at = std::array::from_fn(|i| if size[i] < 0 { pos[i] + size[i] + 1 } else { pos[i] });
    parts.push(Part { at, size: size.map(|s| s.unsigned_abs() as usize), c });
  }
  parts.retain(|p| p.size.iter().all(|s| *s > 0));
  let low: [i64; 3] = std::array::from_fn(|i| parts.iter().map(|p| p.at[i]).min().unwrap_or(0));
  let size: [usize; 3] = std::array::from_fn(|i| parts.iter().map(|p| (p.at[i] - low[i]) as usize + p.size[i]).max().unwrap_or(0));
  let mut palette = Palette::default();
  let air = palette.index(Block::plain(AIR))?;
  let mut cells = vec![air; volume(size)?];
  for p in &parts {
    let ids = p
      .c
      .get("BlockStatePalette")
      .and_then(Tag::as_list)
      .unwrap_or(&[])
      .iter()
      .map(|t| palette.index(t.as_compound().map(Block::from_nbt).unwrap_or_else(|| Block::plain(AIR))))
      .collect::<Result<Vec<u16>>>()?;
    let data = longs(p.c.get("BlockStates")).unwrap_or(&[]);
    let bits = bits_for(ids.len());
    let off: [usize; 3] = std::array::from_fn(|i| (p.at[i] - low[i]) as usize);
    let mut n = 0;
    for y in 0..p.size[1] {
      for z in 0..p.size[2] {
        let row = ((off[1] + y) * size[2] + off[2] + z) * size[0] + off[0];
        for cell in &mut cells[row..row + p.size[0]] {
          let id = ids.get(packed(data, bits, n)).copied().unwrap_or(air);
          n += 1;
          // Donde se solapan dos zonas, el aire no borra lo de la otra.
          if id != air {
            *cell = id;
          }
        }
      }
    }
  }
  Ok(Blueprint {
    name: text(root, &["Metadata", "Name"]),
    author: text(root, &["Metadata", "Author"]),
    size,
    palette: palette.list,
    cells,
    data_version: int(root, "MinecraftDataVersion").unwrap_or(0) as i32,
  })
}

fn sponge(root: &Compound) -> Result<Blueprint> {
  let root = root.get("Schematic").and_then(Tag::as_compound).unwrap_or(root);
  let side = |k: &str| int(root, k).map_or(0, |n| n as u16 as usize);
  let size = [side("Width"), side("Height"), side("Length")];
  let total = volume(size)?;
  // La versión 3 mete la paleta y los datos en «Blocks».
  let blocks = root.get("Blocks").and_then(Tag::as_compound);
  let names = blocks.unwrap_or(root).get("Palette").and_then(Tag::as_compound).ok_or("El plano no tiene paleta de bloques.")?;
  let data = bytes(blocks.and_then(|b| b.get("Data")).or_else(|| root.get("BlockData"))).ok_or("El plano no tiene bloques.")?;
  let mut palette = Palette::default();
  let air = palette.index(Block::plain(AIR))?;
  let mut ids: HashMap<usize, u16> = HashMap::new();
  for (name, n) in names.entries() {
    ids.insert(n.as_i64().unwrap_or(-1) as usize, palette.index(Block::parse(name))?);
  }
  let mut cells = Vec::with_capacity(total);
  let mut feed = data.iter().map(|b| *b as u8);
  while cells.len() < total {
    let (mut value, mut shift) = (0usize, 0);
    loop {
      let b = feed.next().ok_or("El plano está incompleto.")?;
      value |= ((b & 0x7f) as usize) << shift;
      shift += 7;
      if b & 0x80 == 0 || shift > 28 {
        break;
      }
    }
    cells.push(ids.get(&value).copied().unwrap_or(air));
  }
  Ok(Blueprint {
    name: text(root, &["Metadata", "Name"]),
    author: text(root, &["Metadata", "Author"]),
    size,
    palette: palette.list,
    cells,
    data_version: int(root, "DataVersion").unwrap_or(0) as i32,
  })
}

/// Formato de antes de la 1.13, con números en vez de nombres.
fn old_schematic(root: &Compound) -> Result<Blueprint> {
  let side = |k: &str| int(root, k).map_or(0, |n| n as u16 as usize);
  let size = [side("Width"), side("Height"), side("Length")];
  let total = volume(size)?;
  let ids = bytes(root.get("Blocks")).ok_or("El plano no tiene bloques.")?;
  let (data, add) = (bytes(root.get("Data")).unwrap_or(&[]), bytes(root.get("AddBlocks")).unwrap_or(&[]));
  if ids.len() < total {
    return Err("El plano está incompleto.".into());
  }
  let mut palette = Palette::default();
  palette.index(Block::plain(AIR))?;
  let mut known: HashMap<(u16, u8), u16> = HashMap::new();
  let mut cells = Vec::with_capacity(total);
  for (i, id) in ids.iter().take(total).enumerate() {
    let extra = add.get(i / 2).map_or(0, |b| if i % 2 == 0 { *b as u8 & 15 } else { *b as u8 >> 4 });
    let key = (*id as u8 as u16 | (extra as u16) << 8, data.get(i).map_or(0, |d| *d as u8 & 15));
    let cell = match known.get(&key) {
      Some(c) => *c,
      None => {
        let c = palette.index(Block::plain(&colors::legacy_name(key.0, key.1)))?;
        known.insert(key, c);
        c
      }
    };
    cells.push(cell);
  }
  Ok(Blueprint { name: String::new(), author: String::new(), size, palette: palette.list, cells, data_version: 0 })
}

/// Lo que guarda el bloque de estructura del juego.
fn structure(root: &Compound) -> Result<Blueprint> {
  let ints = |t: Option<&Tag>| -> Option<[usize; 3]> {
    let l = t?.as_list()?;
    Some([l.first()?.as_i64()? as usize, l.get(1)?.as_i64()? as usize, l.get(2)?.as_i64()? as usize])
  };
  let size = ints(root.get("size")).ok_or("El plano no dice su tamaño.")?;
  let mut palette = Palette::default();
  let air = palette.index(Block::plain(AIR))?;
  let mut cells = vec![air; volume(size)?];
  // Algunas estructuras tienen varias paletas al azar: vale la primera.
  let list = root
    .get("palette")
    .or_else(|| root.get("palettes").and_then(Tag::as_list).and_then(|l| l.first()))
    .and_then(Tag::as_list)
    .unwrap_or(&[]);
  let ids = list.iter().filter_map(Tag::as_compound).map(|c| palette.index(Block::from_nbt(c))).collect::<Result<Vec<u16>>>()?;
  for b in root.get("blocks").and_then(Tag::as_list).unwrap_or(&[]).iter().filter_map(Tag::as_compound) {
    let (Some([x, y, z]), Some(state)) = (ints(b.get("pos")), int(b, "state")) else { continue };
    if x < size[0] && y < size[1] && z < size[2] {
      cells[(y * size[2] + z) * size[0] + x] = ids.get(state as usize).copied().unwrap_or(air);
    }
  }
  Ok(Blueprint { name: String::new(), author: text(root, &["author"]), size, palette: palette.list, cells, data_version: int(root, "DataVersion").unwrap_or(0) as i32 })
}

impl Blueprint {
  /// El formato se reconoce por el contenido: hay archivos con la extensión cambiada.
  pub fn read(path: &Path) -> Result<Self> {
    let doc = Document::read_file(path).map_err(|e| format!("No es un plano válido. {e}"))?;
    let root = &doc.root;
    let mut b = if root.get("Regions").is_some() {
      litematic(root)
    } else if root.get("size").is_some() {
      structure(root)
    } else if root.get("Materials").is_some() || bytes(root.get("Blocks")).is_some() {
      old_schematic(root)
    } else if root.get("Schematic").is_some() || root.get("Palette").is_some() {
      sponge(root)
    } else {
      Err("Ese archivo no es un plano de construcción.".into())
    }?;
    if b.name.is_empty() {
      b.name = path.file_stem().unwrap_or_default().to_string_lossy().into();
    }
    Ok(b)
  }

  pub fn at(&self, x: usize, y: usize, z: usize) -> u16 {
    self.cells[(y * self.size[2] + z) * self.size[0] + x]
  }

  fn counts(&self) -> Vec<usize> {
    let mut n = vec![0; self.palette.len()];
    for c in &self.cells {
      n[*c as usize] += 1;
    }
    n
  }
}

// ─── Materiales ──────────────────────────────────────────────────────────────

/// Objetos que hacen falta para poner un bloque.
fn items_for(b: &Block) -> Vec<(String, usize)> {
  let Some(name) = b.id.strip_prefix("minecraft:") else {
    return vec![(b.id.clone(), 1)];
  };
  // De lo que ocupa dos bloques solo cuenta una mitad.
  if b.prop("half") == Some("upper") || b.prop("part") == Some("head") || (b.is_air()) {
    return Vec::new();
  }
  let one = |id: &str| vec![(format!("minecraft:{id}"), 1)];
  let number = |key: &str| b.prop(key).and_then(|n| n.parse().ok()).unwrap_or(1);
  if b.prop("type") == Some("double") && name.ends_with("_slab") {
    return vec![(b.id.clone(), 2)];
  }
  match name {
    "water" | "lava" => return if b.prop("level").unwrap_or("0") == "0" { one(&format!("{name}_bucket")) } else { Vec::new() },
    "redstone_wire" => return one("redstone"),
    "tripwire" => return one("string"),
    "farmland" | "dirt_path" => return one("dirt"),
    "carrots" => return one("carrot"),
    "potatoes" => return one("potato"),
    "wheat" => return one("wheat_seeds"),
    "beetroots" => return one("beetroot_seeds"),
    "cocoa" => return one("cocoa_beans"),
    "melon_stem" | "attached_melon_stem" => return one("melon_seeds"),
    "pumpkin_stem" | "attached_pumpkin_stem" => return one("pumpkin_seeds"),
    "sweet_berry_bush" => return one("sweet_berries"),
    "bamboo_sapling" => return one("bamboo"),
    "kelp_plant" => return one("kelp"),
    "tall_seagrass" => return vec![("minecraft:seagrass".into(), 2)],
    "powder_snow" => return one("powder_snow_bucket"),
    "fire" | "soul_fire" | "piston_head" | "moving_piston" | "bubble_column" | "nether_portal" | "end_portal" | "end_gateway" | "frosted_ice" => return Vec::new(),
    "candle_cake" => return [one("cake"), one("candle")].concat(),
    "cave_vines" | "cave_vines_plant" => return one("glow_berries"),
    "weeping_vines_plant" | "twisting_vines_plant" => return one(name.trim_end_matches("_plant")),
    "big_dripleaf_stem" => return one("big_dripleaf"),
    "snow" => return vec![(b.id.clone(), number("layers"))],
    "sea_pickle" => return vec![(b.id.clone(), number("pickles"))],
    "turtle_egg" => return vec![(b.id.clone(), number("eggs"))],
    "pink_petals" | "wildflowers" => return vec![(b.id.clone(), number("flower_amount"))],
    "leaf_litter" => return vec![(b.id.clone(), number("segment_amount"))],
    _ => {}
  }
  if name.ends_with("candle") {
    return vec![(b.id.clone(), number("candles"))];
  }
  if let Some(plant) = name.strip_prefix("potted_") {
    let plant = match plant {
      "azalea_bush" => "azalea",
      "flowering_azalea_bush" => "flowering_azalea",
      p => p,
    };
    return [one("flower_pot"), one(plant)].concat();
  }
  if let Some(kind) = name.strip_suffix("_candle_cake") {
    return [one("cake"), one(&format!("{kind}_candle"))].concat();
  }
  if let Some(what) = name.strip_suffix("_cauldron") {
    return [one("cauldron"), one(&format!("{what}_bucket"))].concat();
  }
  // Las versiones de pared son el mismo objeto.
  if name == "wall_torch" {
    return one("torch");
  }
  for part in ["_wall_torch", "_wall_sign", "_wall_hanging_sign", "_wall_banner", "_wall_head", "_wall_skull", "_wall_fan"] {
    if let Some(base) = name.strip_suffix(part) {
      return one(&format!("{base}{}", part.trim_start_matches("_wall")));
    }
  }
  vec![(b.id.clone(), 1)]
}

fn materials(b: &Blueprint) -> Vec<(String, usize)> {
  let mut out: BTreeMap<String, usize> = BTreeMap::new();
  for (block, n) in b.palette.iter().zip(b.counts()) {
    if n > 0 {
      for (id, each) in items_for(block) {
        *out.entry(id).or_default() += each * n;
      }
    }
  }
  // Con dos cubos se hace agua infinita.
  if let Some(n) = out.get_mut("minecraft:water_bucket") {
    *n = (*n).min(2);
  }
  let mut list: Vec<_> = out.into_iter().collect();
  list.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
  list
}

// ─── Escritura ───────────────────────────────────────────────────────────────

pub fn compound(pairs: Vec<(&str, Tag)>) -> Tag {
  let mut c = Compound::new();
  for (k, v) in pairs {
    c.set(k, v);
  }
  Tag::Compound(c)
}

fn point(v: [usize; 3]) -> Tag {
  compound(vec![("x", Tag::Int(v[0] as i32)), ("y", Tag::Int(v[1] as i32)), ("z", Tag::Int(v[2] as i32))])
}

fn to_litematic(b: &Blueprint) -> Document {
  let bits = bits_for(b.palette.len());
  let mut data = vec![0u64; (b.cells.len() * bits as usize).div_ceil(64)];
  for (i, c) in b.cells.iter().enumerate() {
    let bit = i * bits as usize;
    let (word, shift) = (bit / 64, (bit % 64) as u32);
    data[word] |= (*c as u64) << shift;
    if shift + bits > 64 {
      data[word + 1] |= (*c as u64) >> (64 - shift);
    }
  }
  let now = Tag::Long(chrono::Utc::now().timestamp_millis());
  let solid = b.palette.iter().zip(b.counts()).filter(|(p, _)| !p.is_air()).map(|(_, n)| n).sum::<usize>();
  let empty = || Tag::List(Vec::new());
  let region = compound(vec![
    ("Position", point([0; 3])),
    ("Size", point(b.size)),
    ("BlockStatePalette", Tag::List(b.palette.iter().map(Block::to_nbt).collect())),
    ("BlockStates", Tag::LongArray(data.into_iter().map(|v| v as i64).collect())),
    ("TileEntities", empty()),
    ("Entities", empty()),
    ("PendingBlockTicks", empty()),
    ("PendingFluidTicks", empty()),
  ]);
  let mut regions = Compound::new();
  regions.set(&b.name, region);
  let metadata = compound(vec![
    ("Name", Tag::String(b.name.clone())),
    ("Author", Tag::String(b.author.clone())),
    ("Description", Tag::String(String::new())),
    ("RegionCount", Tag::Int(1)),
    ("TotalBlocks", Tag::Int(solid as i32)),
    ("TotalVolume", Tag::Int(b.cells.len() as i32)),
    ("TimeCreated", now.clone()),
    ("TimeModified", now),
    ("EnclosingSize", point(b.size)),
  ]);
  let mut root = Compound::new();
  root.set("MinecraftDataVersion", Tag::Int(b.data_version));
  root.set("Version", Tag::Int(6));
  root.set("SubVersion", Tag::Int(1));
  root.set("Metadata", metadata);
  root.set("Regions", Tag::Compound(regions));
  Document { name: String::new(), root }
}

fn to_sponge(b: &Blueprint) -> Result<Document> {
  let mut data = Vec::with_capacity(b.cells.len());
  for c in &b.cells {
    let mut v = *c;
    while v > 0x7f {
      data.push((v as u8 | 0x80) as i8);
      v >>= 7;
    }
    data.push(v as i8);
  }
  let mut palette = Compound::new();
  for (i, p) in b.palette.iter().enumerate() {
    palette.set(&p.text(), Tag::Int(i as i32));
  }
  let side = |n: usize| u16::try_from(n).map(|n| Tag::Short(n as i16)).map_err(|_| "El plano es demasiado grande para este formato.".to_string());
  let mut root = Compound::new();
  root.set("Version", Tag::Int(2));
  root.set("DataVersion", Tag::Int(b.data_version));
  root.set("Width", side(b.size[0])?);
  root.set("Height", side(b.size[1])?);
  root.set("Length", side(b.size[2])?);
  root.set("PaletteMax", Tag::Int(b.palette.len() as i32));
  root.set("Palette", Tag::Compound(palette));
  root.set("BlockData", Tag::ByteArray(data));
  root.set("BlockEntities", Tag::List(Vec::new()));
  root.set("Metadata", compound(vec![("Name", Tag::String(b.name.clone())), ("Author", Tag::String(b.author.clone()))]));
  Ok(Document { name: "Schematic".into(), root })
}

#[derive(Debug, Clone, Copy, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Format {
  Litematic,
  Schem,
}

impl Format {
  fn extension(self) -> &'static str {
    if self == Format::Litematic { "litematic" } else { "schem" }
  }
}

/// Guarda sin pisar otro plano con el mismo nombre. Devuelve la ruta relativa.
fn save(instance: &Path, b: &Blueprint, format: Format) -> Result<String> {
  if b.data_version < 1451 {
    return Err("Es de antes de la 1.13: los mods de ahora no pueden leer esos bloques. Ábrelo antes con una versión más nueva.".into());
  }
  let doc = if format == Format::Litematic { to_litematic(b) } else { to_sponge(b)? };
  let dir = instance.join(FOLDERS[0]);
  std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
  let stem = worlds::folder_from_name(&b.name);
  let name = (1..)
    .map(|n| if n == 1 { format!("{stem}.{}", format.extension()) } else { format!("{stem} ({n}).{}", format.extension()) })
    .find(|n| !dir.join(n).exists())
    .expect("siempre hay un nombre libre");
  doc.write_file(&dir.join(&name), true)?;
  Ok(format!("{}/{name}", FOLDERS[0]))
}

// ─── Desde un mundo ──────────────────────────────────────────────────────────

/// Copia una zona del mundo, con las dos esquinas incluidas.
fn capture(world: &Path, dimension: &str, a: [i32; 3], b: [i32; 3], name: &str) -> Result<Blueprint> {
  let low: [i32; 3] = std::array::from_fn(|i| a[i].min(b[i]));
  let high: [i32; 3] = std::array::from_fn(|i| a[i].max(b[i]));
  let size: [usize; 3] = std::array::from_fn(|i| (high[i] as i64 - low[i] as i64 + 1) as usize);
  let mut palette = Palette::default();
  let air = palette.index(Block::plain(AIR))?;
  let mut cells = vec![air; volume(size)?];
  let dir = worldmap::dimension_dir(world, dimension)?;
  let mut version = 0;
  for rz in low[2] >> 9..=high[2] >> 9 {
    for rx in low[0] >> 9..=high[0] >> 9 {
      let path = dir.join(format!("region/r.{rx}.{rz}.mca"));
      if !path.is_file() {
        continue;
      }
      let region = region::Region::open(&path)?;
      let range = |r: i32, axis: usize| ((low[axis] >> 4).max(r * 32))..=((high[axis] >> 4).min(r * 32 + 31));
      for cz in range(rz, 2) {
        for cx in range(rx, 0) {
          let Some(doc) = region.chunk(cx.rem_euclid(32) as usize, cz.rem_euclid(32) as usize) else { continue };
          let doc = doc?;
          let found = int(&doc.root, "DataVersion").unwrap_or(0) as i32;
          if found < 1451 {
            return Err("Esa zona es de antes de la 1.13. Entra en ella con una versión más nueva y vuelve a intentarlo.".into());
          }
          version = version.max(found);
          Chunk::read(&doc.root).each_state(low[1], high[1], |x, y, z, state| {
            let (wx, wz) = (cx * 16 + x as i32, cz * 16 + z as i32);
            if wx < low[0] || wx > high[0] || wz < low[2] || wz > high[2] {
              return Ok(());
            }
            let block = Block::from_nbt(state);
            let id = if block.is_air() { air } else { palette.index(block)? };
            let at = [wx - low[0], y - low[1], wz - low[2]].map(|v| v as usize);
            cells[(at[1] * size[2] + at[2]) * size[0] + at[0]] = id;
            Ok(())
          })?;
        }
      }
    }
  }
  if version == 0 {
    return Err("Esa zona todavía no se ha explorado.".into());
  }
  // La altura se elige a ojo: el aire que sobre por encima no forma parte del plano.
  let floor = size[0] * size[2];
  while cells.len() >= floor && cells[cells.len() - floor..].iter().all(|c| *c == air) {
    cells.truncate(cells.len() - floor);
  }
  let size = [size[0], cells.len() / floor, size[2]];
  if cells.is_empty() {
    return Err("En esa zona solo hay aire. Revisa las alturas.".into());
  }
  Ok(Blueprint { name: name.trim().into(), author: String::new(), size, palette: palette.list, cells, data_version: version })
}

// ─── Comandos ────────────────────────────────────────────────────────────────

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BlueprintFile {
  /// Ruta dentro de la instancia.
  pub file: String,
  pub name: String,
  pub size_bytes: u64,
  pub modified: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PaletteEntry {
  pub id: String,
  pub props: String,
  /// `null` si no se ve.
  pub color: Option<colors::Rgb>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BlueprintInfo {
  pub name: String,
  pub author: String,
  pub size: [usize; 3],
  pub blocks: usize,
  pub palette: Vec<PaletteEntry>,
  pub materials: Vec<(String, usize)>,
  /// Se puede guardar en los formatos de ahora.
  pub convertible: bool,
}

fn is_blueprint(path: &Path) -> bool {
  let ext = path.extension().unwrap_or_default().to_string_lossy().to_lowercase();
  ["litematic", "schem", "schematic", "nbt"].contains(&ext.as_str())
}

fn list(instance: &Path) -> Vec<BlueprintFile> {
  fn walk(dir: &Path, rel: &str, depth: u8, out: &mut Vec<BlueprintFile>) {
    for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
      let (path, name) = (e.path(), e.file_name().to_string_lossy().to_string());
      let file = format!("{rel}/{name}");
      if path.is_dir() && depth < 5 {
        walk(&path, &file, depth + 1, out);
      } else if is_blueprint(&path) && out.len() < 2000 {
        let meta = e.metadata().ok();
        out.push(BlueprintFile {
          name: path.file_stem().unwrap_or_default().to_string_lossy().into(),
          size_bytes: meta.as_ref().map_or(0, |m| m.len()),
          modified: meta.and_then(|m| m.modified().ok()).map(|t| chrono::DateTime::<chrono::Utc>::from(t).to_rfc3339()),
          file,
        });
      }
    }
  }
  let mut out = Vec::new();
  for folder in FOLDERS {
    walk(&instance.join(folder), folder, 0, &mut out);
  }
  // Lo que guarda el bloque de estructura va dentro de cada mundo.
  for w in std::fs::read_dir(instance.join("saves")).into_iter().flatten().flatten() {
    let world = w.file_name().to_string_lossy().to_string();
    walk(&w.path().join("generated"), &format!("saves/{world}/generated"), 0, &mut out);
  }
  out.sort_by(|a, b| b.modified.cmp(&a.modified));
  out
}

fn find(instance: &Path, file: &str) -> Result<PathBuf> {
  let path = crate::paths::safe_relative(instance, file)?;
  let allowed = FOLDERS.iter().any(|f| file.starts_with(&format!("{f}/"))) || (file.starts_with("saves/") && file.contains("/generated/"));
  if allowed && is_blueprint(&path) && path.is_file() { Ok(path) } else { Err("Ese plano ya no existe.".into()) }
}

/// Abre un plano de la instancia.
pub fn open_file(instance: &Path, file: &str) -> Result<Arc<Blueprint>> {
  load(&find(instance, file)?)
}

/// El último abierto se queda en memoria: cambiar de capa tiene que ser inmediato.
fn load(path: &Path) -> Result<Arc<Blueprint>> {
  type Slot = Option<(PathBuf, Option<SystemTime>, Arc<Blueprint>)>;
  static LAST: Mutex<Slot> = Mutex::new(None);
  let stamp = path.metadata().and_then(|m| m.modified()).ok();
  let mut last = LAST.lock().unwrap_or_else(|e| e.into_inner());
  if let Some((p, t, b)) = last.as_ref() {
    if p == path && *t == stamp {
      return Ok(b.clone());
    }
  }
  *last = None;
  let b = Arc::new(Blueprint::read(path)?);
  *last = Some((path.into(), stamp, b.clone()));
  Ok(b)
}

fn color(b: &Block) -> Option<colors::Rgb> {
  // Lo pequeño no se distingue en un mapa, pero aquí sí.
  let small = match b.id.strip_prefix("minecraft:").unwrap_or_default() {
    "torch" | "wall_torch" | "lantern" | "campfire" | "end_rod" => 0xffd66b,
    "soul_torch" | "soul_wall_torch" | "soul_lantern" | "soul_campfire" => 0x5fd3d8,
    "redstone_torch" | "redstone_wall_torch" | "redstone_wire" => 0xc4241c,
    "carrots" | "potatoes" | "beetroots" | "sugar_cane" | "bamboo" | "melon_stem" | "pumpkin_stem" => 0x5e9a34,
    "wheat" => 0xb8a34a,
    "dandelion" | "sunflower" => 0xf5d63d,
    "poppy" | "rose_bush" | "red_tulip" => 0xc8322b,
    "cornflower" => 0x466aeb,
    "allium" | "lilac" => 0xb878dd,
    "azure_bluet" | "oxeye_daisy" | "lily_of_the_valley" | "white_tulip" => 0xe4e7e4,
    "orange_tulip" | "torchflower" => 0xe08a2e,
    "pink_tulip" | "peony" | "pink_petals" => 0xe3a5d4,
    "blue_orchid" => 0x2aa7dc,
    "ladder" => 0x8a6a3c,
    "rail" | "powered_rail" | "detector_rail" | "activator_rail" => 0x8b7a5e,
    "cobweb" => 0xdfe3e4,
    _ => 0,
  };
  if small != 0 {
    return Some([(small >> 16) as u8, (small >> 8) as u8, small as u8]);
  }
  let (grass, leaves, water) = colors::biome_tint("minecraft:plains");
  match colors::paint(&b.id) {
    colors::Paint::Air => None,
    colors::Paint::Water => Some(water),
    colors::Paint::Solid(_, colors::Tint::Grass) => Some(grass),
    colors::Paint::Solid(_, colors::Tint::Leaves) => Some(leaves),
    colors::Paint::Solid(c, _) => Some(c),
  }
}

fn info(b: &Blueprint) -> BlueprintInfo {
  let counts = b.counts();
  BlueprintInfo {
    name: b.name.clone(),
    author: b.author.clone(),
    size: b.size,
    blocks: b.palette.iter().zip(&counts).filter(|(p, _)| !p.is_air()).map(|(_, n)| n).sum(),
    palette: b
      .palette
      .iter()
      .map(|p| PaletteEntry { id: p.id.clone(), props: p.props.iter().map(|(k, v)| format!("{k}={v}")).collect::<Vec<_>>().join(", "), color: color(p) })
      .collect(),
    materials: materials(b),
    convertible: b.data_version >= 1451,
  }
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum View {
  /// Una capa horizontal.
  Layer,
  /// Lo primero que se ve desde arriba.
  Top,
  /// Lo primero que se ve desde el sur.
  Front,
  /// Lo primero que se ve desde el este.
  Side,
}

/// Casillas de una vista, fila a fila. Se ve aire donde no hay nada en toda la línea.
fn look(b: &Blueprint, view: View, at: usize) -> Vec<u16> {
  let [w, h, d] = b.size;
  let seen: Vec<bool> = b.palette.iter().map(|p| !p.is_air()).collect();
  fn first(seen: &[bool], mut line: impl Iterator<Item = u16>) -> u16 {
    line.find(|c| seen[*c as usize]).unwrap_or(0)
  }
  match view {
    View::Layer => {
      let y = at.min(h - 1) * w * d;
      b.cells[y..y + w * d].to_vec()
    }
    View::Top => (0..d).flat_map(|z| (0..w).map(move |x| (x, z))).map(|(x, z)| first(&seen, (0..h).rev().map(|y| b.at(x, y, z)))).collect(),
    View::Front => (0..h).rev().flat_map(|y| (0..w).map(move |x| (x, y))).map(|(x, y)| first(&seen, (0..d).rev().map(|z| b.at(x, y, z)))).collect(),
    View::Side => {
      (0..h).rev().flat_map(|y| (0..d).rev().map(move |z| (z, y))).map(|(z, y)| first(&seen, (0..w).rev().map(|x| b.at(x, y, z)))).collect()
    }
  }
}

fn instance_at(state: &AppState, path: &str) -> Result<PathBuf> {
  resolve_under_launcher_root(&state.db, path)
}

#[tauri::command(async)]
pub fn blueprint_list(state: App<'_>, instance_path: String) -> Result<Vec<BlueprintFile>> {
  Ok(list(&instance_at(&state, &instance_path)?))
}

#[tauri::command(async)]
pub fn blueprint_open(state: App<'_>, instance_path: String, file: String) -> Result<BlueprintInfo> {
  Ok(info(&*load(&find(&instance_at(&state, &instance_path)?, &file)?)?))
}

/// Dos bytes por casilla: el índice en la paleta.
#[tauri::command(async)]
pub fn blueprint_view(state: App<'_>, instance_path: String, file: String, view: View, at: usize) -> Result<tauri::ipc::Response> {
  let b = load(&find(&instance_at(&state, &instance_path)?, &file)?)?;
  Ok(tauri::ipc::Response::new(look(&b, view, at).into_iter().flat_map(u16::to_le_bytes).collect::<Vec<u8>>()))
}

/// Ancho y alto en cuatro bytes cada uno, y después la imagen RGBA.
#[tauri::command(async)]
pub fn blueprint_render(state: App<'_>, instance_path: String, file: String, turn: usize, until: usize, focus: bool) -> Result<tauri::ipc::Response> {
  let b = load(&find(&instance_at(&state, &instance_path)?, &file)?)?;
  let image = crate::blueprint3d::render(&b, color, turn, until, focus)?;
  let mut out = Vec::with_capacity(8 + image.rgba.len());
  out.extend((image.width as u32).to_le_bytes());
  out.extend((image.height as u32).to_le_bytes());
  out.extend(image.rgba);
  Ok(tauri::ipc::Response::new(out))
}

#[tauri::command(async)]
pub fn blueprint_import(state: App<'_>, instance_path: String, source: String) -> Result<String> {
  let instance = instance_at(&state, &instance_path)?;
  let source = Path::new(&source);
  if !is_blueprint(source) {
    return Err("Elige un archivo .litematic, .schem, .schematic o .nbt.".into());
  }
  // Se abre antes de copiarlo: uno dañado no llega a la carpeta.
  Blueprint::read(source)?;
  let dir = instance.join(FOLDERS[0]);
  std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
  let name = source.file_name().unwrap_or_default().to_string_lossy().to_string();
  let dest = dir.join(&name);
  if dest.exists() {
    return Err(format!("Ya tienes un plano llamado «{name}»."));
  }
  std::fs::copy(source, dest).map_err(|e| e.to_string())?;
  Ok(format!("{}/{name}", FOLDERS[0]))
}

#[tauri::command(async)]
pub fn blueprint_convert(state: App<'_>, instance_path: String, file: String, format: Format) -> Result<String> {
  let instance = instance_at(&state, &instance_path)?;
  save(&instance, &*load(&find(&instance, &file)?)?, format)
}

#[tauri::command(async)]
pub fn blueprint_delete(state: App<'_>, instance_path: String, file: String) -> Result<()> {
  let path = find(&instance_at(&state, &instance_path)?, &file)?;
  trash::move_to_trash(&launcher_root_path(&state.db), &path, "blueprint")
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureRequest {
  pub world: String,
  pub dimension: String,
  pub from: [i32; 3],
  pub to: [i32; 3],
  pub name: String,
  pub instance_path: String,
  pub format: Format,
}

#[tauri::command(async)]
pub fn blueprint_capture(state: App<'_>, request: CaptureRequest) -> Result<String> {
  let world = resolve_under_launcher_root(&state.db, &request.world)?;
  if request.name.trim().is_empty() {
    return Err("Ponle un nombre al plano.".into());
  }
  let b = capture(&world, &request.dimension, request.from, request.to, &request.name)?;
  save(&instance_at(&state, &request.instance_path)?, &b, request.format)
}

#[cfg(test)]
mod tests {
  use super::*;

  fn tmp() -> PathBuf {
    std::env::temp_dir().join(format!("metta-plano-{}", uuid::Uuid::new_v4()))
  }

  /// Una caseta con 70 bloques distintos: obliga a usar 7 bits y números partidos.
  fn sample() -> Blueprint {
    let mut palette = vec![Block::plain(AIR), Block::parse("minecraft:oak_stairs[half=top,facing=east]")];
    palette.extend((0..68).map(|i| Block::plain(&format!("mod:bloque_{i}"))));
    let size = [5, 7, 11];
    let cells = (0..5 * 7 * 11).map(|i| (i * 13 % 70) as u16).collect();
    Blueprint { name: "Mi caseta".into(), author: "Eva".into(), size, palette, cells, data_version: 4671 }
  }

  fn same(a: &Blueprint, b: &Blueprint) {
    assert_eq!((a.size, &a.name, &a.author, a.data_version), (b.size, &b.name, &b.author, b.data_version));
    let text = |b: &Blueprint| b.cells.iter().map(|c| b.palette[*c as usize].text()).collect::<Vec<_>>();
    assert_eq!(text(a), text(b));
  }

  #[test]
  fn both_formats_come_back_equal() {
    let dir = tmp();
    let b = sample();
    for format in [Format::Litematic, Format::Schem] {
      let file = save(&dir, &b, format).unwrap();
      same(&Blueprint::read(&dir.join(file)).unwrap(), &b);
    }
    assert_eq!(save(&dir, &b, Format::Schem).unwrap(), "schematics/Mi caseta (2).schem");
    assert_eq!(list(&dir).len(), 3);
    assert!(find(&dir, "schematics/Mi caseta.schem").is_ok());
    assert!(find(&dir, "schematics/../../x.schem").is_err());
    std::fs::write(dir.join("otro.schem"), "x").unwrap();
    assert!(find(&dir, "otro.schem").is_err());
    assert!(Blueprint::read(&dir.join("otro.schem")).is_err());
    std::fs::remove_dir_all(dir).unwrap();
  }

  #[test]
  fn block_text_is_understood() {
    let b = Block::parse("oak_stairs[half=top, facing=east]");
    assert_eq!(b.text(), "minecraft:oak_stairs[facing=east,half=top]");
    assert_eq!(Block::parse("mod:cosa").text(), "mod:cosa");
    let Tag::Compound(c) = b.to_nbt() else { panic!() };
    assert_eq!(Block::from_nbt(&c), b);
  }

  #[test]
  fn negative_sizes_and_overlaps_in_litematics() {
    let region = |at: [i32; 3], size: [i32; 3], block: &str| {
      let p = |v: [i32; 3]| compound(vec![("x", Tag::Int(v[0])), ("y", Tag::Int(v[1])), ("z", Tag::Int(v[2]))]);
      // Dos bits por casilla; todas usan el índice 1.
      compound(vec![
        ("Position", p(at)),
        ("Size", p(size)),
        ("BlockStatePalette", Tag::List(vec![Block::plain(AIR).to_nbt(), Block::plain(block).to_nbt()])),
        ("BlockStates", Tag::LongArray(vec![0x5555_5555_5555_5555])),
      ])
    };
    let regions = compound(vec![("a", region([0, 0, 0], [2, 1, 1], "stone")), ("b", region([-1, 0, 0], [-2, 1, 1], "dirt"))]);
    let mut root = Compound::new();
    root.set("Regions", regions);
    let b = litematic(&root).unwrap();
    assert_eq!(b.size, [4, 1, 1]);
    let row: Vec<&str> = (0..4).map(|x| b.palette[b.at(x, 0, 0) as usize].id.as_str()).collect();
    assert_eq!(row, ["minecraft:dirt", "minecraft:dirt", "minecraft:stone", "minecraft:stone"]);
  }

  #[test]
  fn structures_and_old_schematics() {
    let ints = |v: [i32; 3]| Tag::List(v.map(Tag::Int).to_vec());
    let mut s = Compound::new();
    s.set("size", ints([2, 1, 2]));
    s.set("palette", Tag::List(vec![Block::plain("glass").to_nbt()]));
    s.set("blocks", Tag::List(vec![compound(vec![("pos", ints([1, 0, 1])), ("state", Tag::Int(0))])]));
    let b = structure(&s).unwrap();
    assert_eq!(b.cells.iter().filter(|c| **c != 0).count(), 1);
    assert_eq!(b.palette[b.at(1, 0, 1) as usize].id, "minecraft:glass");

    let mut o = Compound::new();
    for (k, n) in [("Width", 2), ("Height", 1), ("Length", 1)] {
      o.set(k, Tag::Short(n));
    }
    o.set("Blocks", Tag::ByteArray(vec![1, 5]));
    o.set("Data", Tag::ByteArray(vec![0, 1]));
    let b = old_schematic(&o).unwrap();
    assert_eq!(b.palette[b.at(0, 0, 0) as usize].id, "minecraft:stone");
    assert_eq!(b.palette[b.at(1, 0, 0) as usize].id, "minecraft:spruce_planks");
    assert!(save(&tmp(), &b, Format::Schem).is_err());
    o.set("Width", Tag::Short(3));
    assert!(old_schematic(&o).is_err());
  }

  #[test]
  fn huge_or_empty_plans_are_refused() {
    let mut r = Compound::new();
    for k in ["Width", "Height", "Length"] {
      r.set(k, Tag::Short(-1));
    }
    r.set("Palette", Tag::Compound(Compound::new()));
    r.set("BlockData", Tag::ByteArray(vec![]));
    assert!(sponge(&r).unwrap_err().contains("grande"));
    r.set("Width", Tag::Short(0));
    assert!(sponge(&r).unwrap_err().contains("vacío"));
    for k in ["Width", "Height", "Length"] {
      r.set(k, Tag::Short(2));
    }
    assert!(sponge(&r).unwrap_err().contains("incompleto"));
  }

  #[test]
  fn materials_are_what_you_carry() {
    let items = |t: &str| items_for(&Block::parse(t)).into_iter().map(|(i, n)| format!("{n}{}", &i[10..])).collect::<Vec<_>>().join("+");
    for (block, want) in [
      ("stone", "1stone"),
      ("oak_slab[type=double]", "2oak_slab"),
      ("oak_door[half=upper]", ""),
      ("oak_door[half=lower]", "1oak_door"),
      ("oak_stairs[half=top]", "1oak_stairs"),
      ("red_bed[part=head]", ""),
      ("wall_torch", "1torch"),
      ("soul_wall_torch", "1soul_torch"),
      ("oak_wall_hanging_sign", "1oak_hanging_sign"),
      ("oak_wall_sign", "1oak_sign"),
      ("skeleton_wall_skull", "1skeleton_skull"),
      ("brain_coral_wall_fan", "1brain_coral_fan"),
      ("redstone_wire", "1redstone"),
      ("potted_cactus", "1flower_pot+1cactus"),
      ("water[level=0]", "1water_bucket"),
      ("water[level=5]", ""),
      ("snow[layers=3]", "3snow"),
      ("white_candle[candles=4]", "4white_candle"),
      ("lime_candle_cake", "1cake+1lime_candle"),
      ("cobblestone_wall", "1cobblestone_wall"),
      ("lava_cauldron", "1cauldron+1lava_bucket"),
      ("cave_air", ""),
    ] {
      assert_eq!(items(block), want, "{block}");
    }
    assert_eq!(items_for(&Block::plain("mod:x")), [("mod:x".to_string(), 1)]);
  }

  #[test]
  fn views_show_the_first_block() {
    // Un suelo de 3×2 con una columna de 2 de alto en la esquina x=0, z=1.
    let mut cells = vec![1u16; 6];
    cells.extend([0, 0, 0, 2, 0, 0]);
    let b = Blueprint { name: "x".into(), author: "".into(), size: [3, 2, 2], palette: vec![Block::plain(AIR), Block::plain("stone"), Block::plain("dirt")], cells, data_version: 1 };
    assert_eq!(look(&b, View::Layer, 1), [0, 0, 0, 2, 0, 0]);
    assert_eq!(look(&b, View::Layer, 99).len(), 6);
    assert_eq!(look(&b, View::Top, 0), [1, 1, 1, 2, 1, 1]);
    assert_eq!(look(&b, View::Front, 0), [2, 0, 0, 1, 1, 1]);
    assert_eq!(look(&b, View::Side, 0), [2, 0, 1, 1]);
    assert_eq!(materials(&b), [("minecraft:stone".to_string(), 6), ("minecraft:dirt".to_string(), 1)]);
  }

  #[test]
  fn a_zone_of_a_world_becomes_a_plan() {
    let world = tmp();
    let mut layers = [0usize; 16];
    layers[0] = 1;
    layers[1] = 2;
    let chunk = || crate::worldmap::chunk::tests::modern(layers, &["minecraft:air", "minecraft:stone", "minecraft:grass_block"]);
    region::tests::write_region(&world.join("region/r.0.0.mca"), &[(0, 0, chunk()), (1, 0, chunk())]);
    region::tests::write_region(&world.join("region/r.-1.0.mca"), &[(31, 0, chunk())]);
    let doc = region::Region::open(&world.join("region/r.0.0.mca")).unwrap().chunk(0, 0).unwrap().unwrap();
    let base = Chunk::read(&doc.root).column(0, 0, None, false).y as i32 - 1;
    // Cruza de la región -1 a la 0 y de un chunk a otro.
    let b = capture(&world, "minecraft:overworld", [17, base + 3, 4], [-3, base, 2], " Zona ").unwrap();
    assert_eq!((b.size, b.name.as_str()), ([21, 2, 3], "Zona"), "sin el aire de arriba");
    let name = |x, y, z| b.palette[b.at(x, y, z) as usize].id.clone();
    for x in [0, 2, 3, 18, 20] {
      assert_eq!((name(x, 0, 0), name(x, 1, 2)), ("minecraft:stone".into(), "minecraft:grass_block".into()));
    }
    assert!(capture(&world, "minecraft:overworld", [5000, 0, 0], [5001, 1, 1], "x").unwrap_err().contains("explorado"));
    assert!(capture(&world, "minecraft:overworld", [0, 300, 0], [1, 301, 1], "x").unwrap_err().contains("aire"));
    std::fs::remove_dir_all(world).unwrap();
  }

  /// Lee planos de verdad, sin tocarlos: `METTA_PLANS=ruta;ruta`.
  #[test]
  #[ignore]
  fn live_plans() {
    for file in std::env::var("METTA_PLANS").unwrap().split(';') {
      let started = std::time::Instant::now();
      let b = Blueprint::read(Path::new(file)).unwrap();
      let i = info(&b);
      if let Ok(dir) = std::env::var("METTA_OUT") {
        for turn in 0..4 {
          let drawn = std::time::Instant::now();
          let img = crate::blueprint3d::render(&b, color, turn, b.size[1], false).unwrap();
          let mut png = crate::worldmap::png::Writer::create(&Path::new(&dir).join(format!("{}-{turn}.png", b.name)), img.width as u32, img.height as u32).unwrap();
          img.rgba.chunks(img.width * 4).for_each(|r| png.row(r).unwrap());
          png.finish().unwrap();
          println!("plano   imagen {}×{} en {:?}", img.width, img.height, drawn.elapsed());
        }
      }
      println!("plano «{}» de «{}» {:?}, {} bloques, versión {}, en {:?}", b.name, b.author, b.size, i.blocks, b.data_version, started.elapsed());
      println!("plano   {:?}", &i.materials[..8.min(i.materials.len())]);
      if let Tag::Compound(meta) = Document::read_file(Path::new(file)).unwrap().root.get("Metadata").cloned().unwrap_or(Tag::Compound(Compound::new())) {
        println!("plano   el archivo dice {:?} bloques", int(&meta, "TotalBlocks"));
      }
    }
  }

  /// Copia una zona de un mundo real y la relee: `METTA_WORLD=mundo METTA_ZONE=x1,y1,z1,x2,y2,z2`.
  #[test]
  #[ignore]
  fn live_capture() {
    let v: Vec<i32> = std::env::var("METTA_ZONE").unwrap().split(',').map(|n| n.parse().unwrap()).collect();
    let started = std::time::Instant::now();
    let b = capture(Path::new(&std::env::var("METTA_WORLD").unwrap()), "minecraft:overworld", [v[0], v[1], v[2]], [v[3], v[4], v[5]], "Zona real").unwrap();
    println!("plano {:?} en {:?}: {} bloques distintos", b.size, started.elapsed(), b.palette.len());
    let dir = PathBuf::from(std::env::var("METTA_OUT").unwrap());
    for format in [Format::Litematic, Format::Schem] {
      let file = save(&dir, &b, format).unwrap();
      same(&Blueprint::read(&dir.join(&file)).unwrap(), &b);
      println!("plano {file} {} KB", dir.join(&file).metadata().unwrap().len() / 1024);
    }
    println!("plano {:?}", &materials(&b)[..12.min(materials(&b).len())]);
    std::fs::write(dir.join("info.json"), serde_json::to_vec(&info(&b)).unwrap()).unwrap();
    for (name, view) in [("top", View::Top), ("front", View::Front), ("side", View::Side)] {
      std::fs::write(dir.join(format!("{name}.bin")), look(&b, view, 0).into_iter().flat_map(u16::to_le_bytes).collect::<Vec<_>>()).unwrap();
    }
    std::fs::write(dir.join("layers.bin"), b.cells.iter().flat_map(|c| c.to_le_bytes()).collect::<Vec<_>>()).unwrap();
  }
}
