//! Un chunk visto desde arriba, en todos los formatos que ha tenido Minecraft.

use super::colors::{self, Paint, Rgb, Tint};
use crate::nbt::{Compound, Tag};

pub const EMPTY: i16 = i16::MIN;

/// Lo que se ve en una columna de bloques.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Column {
  pub y: i16,
  pub color: Rgb,
  /// Bloques de agua encima del suelo.
  pub water: u8,
}

impl Default for Column {
  fn default() -> Self {
    Column { y: EMPTY, color: [0; 3], water: 0 }
  }
}

enum Blocks<'a> {
  /// Índices empaquetados en números de 64 bits. `spans`: un índice puede partirse entre dos.
  Packed { data: &'a [i64], bits: u32, spans: bool },
  /// Todo el bloque de 16³ es igual.
  Single,
  /// Números de bloque de antes de la 1.13; el índice ya es `id << 4 | variante`.
  Old { ids: &'a [i8], add: Option<&'a [i8]>, data: &'a [i8] },
  /// Beta: una sola tabla para la columna entera, ordenada por x, z, y.
  Ancient { ids: &'a [i8], data: &'a [i8], base: usize },
}

struct Section<'a> {
  y: i32,
  blocks: Blocks<'a>,
  names: Vec<&'a str>,
  /// La paleta tal cual, con las propiedades de cada bloque.
  states: &'a [Tag],
  paints: Vec<Paint>,
  biomes: Option<(Vec<&'a str>, Option<&'a [i64]>)>,
}

fn nibble(data: &[i8], at: usize) -> u8 {
  let b = data.get(at / 2).copied().unwrap_or(0) as u8;
  if at % 2 == 0 {
    b & 15
  } else {
    b >> 4
  }
}

fn unpack(data: &[i64], bits: u32, spans: bool, at: usize) -> usize {
  let mask = (1u64 << bits) - 1;
  if spans {
    let bit = at * bits as usize;
    let (word, shift) = (bit / 64, (bit % 64) as u32);
    let low = data.get(word).copied().unwrap_or(0) as u64 >> shift;
    let high = if shift + bits > 64 { (data.get(word + 1).copied().unwrap_or(0) as u64) << (64 - shift) } else { 0 };
    ((low | high) & mask) as usize
  } else {
    let per = 64 / bits as usize;
    let word = data.get(at / per).copied().unwrap_or(0) as u64;
    (word >> ((at % per) as u32 * bits) & mask) as usize
  }
}

fn bits_for(len: usize) -> u32 {
  usize::BITS - len.saturating_sub(1).leading_zeros()
}

impl Section<'_> {
  /// Índice en `paints` (formato nuevo) o número antiguo.
  fn raw(&self, x: usize, y: usize, z: usize) -> usize {
    match &self.blocks {
      Blocks::Single => 0,
      Blocks::Packed { data, bits, spans } => unpack(data, *bits, *spans, y << 8 | z << 4 | x),
      Blocks::Old { ids, add, data } => {
        let at = y << 8 | z << 4 | x;
        let id = ids.get(at).copied().unwrap_or(0) as u8 as usize | add.map_or(0, |a| (nibble(a, at) as usize) << 8);
        id << 4 | nibble(data, at) as usize
      }
      Blocks::Ancient { ids, data, base } => {
        let at = x << 11 | z << 7 | (base + y);
        (ids.get(at).copied().unwrap_or(0) as u8 as usize) << 4 | nibble(data, at) as usize
      }
    }
  }

  fn is_old(&self) -> bool {
    matches!(self.blocks, Blocks::Old { .. } | Blocks::Ancient { .. })
  }

  fn paint(&self, x: usize, y: usize, z: usize, old: &[Paint]) -> Paint {
    let raw = self.raw(x, y, z);
    if self.is_old() { old.get(raw) } else { self.paints.get(raw) }.copied().unwrap_or(Paint::Air)
  }

  fn name(&self, x: usize, y: usize, z: usize) -> String {
    let raw = self.raw(x, y, z);
    if self.is_old() {
      return format!("minecraft:{}", colors::legacy_name((raw >> 4) as u16, (raw & 15) as u8));
    }
    self.names.get(raw).map(|s| s.to_string()).unwrap_or_default()
  }

  fn biome(&self, x: usize, y: usize, z: usize) -> Option<&str> {
    let (names, data) = self.biomes.as_ref()?;
    let at = match data {
      Some(d) if names.len() > 1 => unpack(d, bits_for(names.len()), false, (y / 4) << 4 | (z / 4) << 2 | x / 4),
      _ => 0,
    };
    names.get(at).copied()
  }
}

/// Colores de los 4096×16 números antiguos, calculados una sola vez.
fn old_paints() -> &'static [Paint] {
  static CELL: std::sync::OnceLock<Vec<Paint>> = std::sync::OnceLock::new();
  CELL.get_or_init(|| (0..4096 * 16).map(|v| colors::paint(&colors::legacy_name((v >> 4) as u16, (v & 15) as u8))).collect())
}

pub struct Chunk<'a> {
  /// De arriba abajo, sin las que son todo aire.
  sections: Vec<Section<'a>>,
  pub inhabited: i64,
  /// Aún sin terminar de generar: el juego la completará al acercarse.
  pub full: bool,
  root: &'a Compound,
}

fn longs(tag: Option<&Tag>) -> Option<&[i64]> {
  match tag {
    Some(Tag::LongArray(v)) => Some(v),
    _ => None,
  }
}

fn bytes(tag: Option<&Tag>) -> Option<&[i8]> {
  match tag {
    Some(Tag::ByteArray(v)) => Some(v),
    _ => None,
  }
}

fn section<'a>(s: &'a Compound, spans: bool) -> Option<Section<'a>> {
  let y = s.get("Y").and_then(Tag::as_i64)? as i8 as i32;
  if let Some(ids) = bytes(s.get("Blocks")) {
    let blocks = Blocks::Old { ids, add: bytes(s.get("Add")), data: bytes(s.get("Data")).unwrap_or(&[]) };
    return Some(Section { y, blocks, names: vec![], states: &[], paints: vec![], biomes: None });
  }
  let (palette, data) = match s.get("block_states").and_then(Tag::as_compound) {
    Some(b) => (b.get("palette"), longs(b.get("data"))),
    None => (s.get("Palette"), longs(s.get("BlockStates"))),
  };
  let states = palette.and_then(Tag::as_list)?;
  let names: Vec<&str> = states
    .iter()
    .map(|p| p.as_compound().and_then(|c| c.get("Name")).and_then(Tag::as_str).unwrap_or("minecraft:air"))
    .collect();
  let paints: Vec<Paint> = names.iter().map(|n| colors::paint(n)).collect();
  let blocks = match data {
    Some(data) if names.len() > 1 => Blocks::Packed { data, bits: bits_for(names.len()).max(4), spans },
    _ => Blocks::Single,
  };
  let biomes = s.get("biomes").and_then(Tag::as_compound).and_then(|b| {
    let names: Vec<&str> = b.get("palette")?.as_list()?.iter().filter_map(Tag::as_str).collect();
    Some((names, longs(b.get("data"))))
  });
  Some(Section { y, blocks, names, states, paints, biomes })
}

impl<'a> Chunk<'a> {
  pub fn read(root: &'a Compound) -> Self {
    let inner = root.get("Level").and_then(Tag::as_compound).unwrap_or(root);
    let version = root.get("DataVersion").and_then(Tag::as_i64).unwrap_or(0);
    // Desde la 20w17a un índice ya no se reparte entre dos números.
    let spans = version < 2529;
    let mut sections: Vec<Section> = if let Some(ids) = bytes(inner.get("Blocks")) {
      let data = bytes(inner.get("Data")).unwrap_or(&[]);
      (0..8)
        .map(|i| Section { y: i, blocks: Blocks::Ancient { ids, data, base: i as usize * 16 }, names: vec![], states: &[], paints: vec![], biomes: None })
        .collect()
    } else {
      inner
        .get("sections")
        .or_else(|| inner.get("Sections"))
        .and_then(Tag::as_list)
        .unwrap_or(&[])
        .iter()
        .filter_map(|s| section(s.as_compound()?, spans))
        .collect()
    };
    sections.retain(|s| s.is_old() || s.paints.iter().any(|p| *p != Paint::Air));
    sections.sort_by_key(|s| -s.y);
    let status = inner.get("Status").and_then(Tag::as_str);
    Chunk {
      sections,
      inhabited: inner.get("InhabitedTime").and_then(Tag::as_i64).unwrap_or(0),
      // Antes de la 1.18 los nombres intermedios eran otros, pero el final siempre es «full».
      full: status.map_or(true, |s| s.ends_with("full") || s == "postprocessed" || s == "fullchunk"),
      root: inner,
    }
  }

  /// Estructuras que empiezan en este chunk: `(tipo, x, z)` del centro.
  pub fn structures(&self) -> Vec<(String, i32, i32)> {
    let starts = self
      .root
      .get("structures")
      .or_else(|| self.root.get("Structures"))
      .and_then(Tag::as_compound)
      .and_then(|s| s.get("starts").or_else(|| s.get("Starts")))
      .and_then(Tag::as_compound);
    let mut out = Vec::new();
    for (_, start) in starts.into_iter().flat_map(|s| s.entries()) {
      let Some(start) = start.as_compound() else { continue };
      let Some(id) = start.get("id").and_then(Tag::as_str).filter(|id| *id != "INVALID") else {
        continue;
      };
      // El tamaño total es la unión de sus piezas.
      let mut area: Option<[i32; 4]> = None;
      for piece in start.get("Children").and_then(Tag::as_list).unwrap_or(&[]) {
        if let Some(Tag::IntArray(b)) = piece.as_compound().and_then(|p| p.get("BB")) {
          if let [x0, _, z0, x1, _, z1] = b[..] {
            let a = area.get_or_insert([x0, z0, x1, z1]);
            *a = [a[0].min(x0), a[1].min(z0), a[2].max(x1), a[3].max(z1)];
          }
        }
      }
      let at = |key: &str| start.get(key).and_then(Tag::as_i64).unwrap_or(0) as i32 * 16 + 8;
      let (x, z) = area.map_or((at("ChunkX"), at("ChunkZ")), |[x0, z0, x1, z1]| ((x0 + x1) / 2, (z0 + z1) / 2));
      out.push((id.to_string(), x, z));
    }
    out
  }

  /// Recorre la columna de arriba abajo. `cave`: hay techo, se busca el primer hueco.
  pub fn column(&self, x: usize, z: usize, top: Option<i32>, cave: bool) -> Column {
    // Encima de la piedra base del Nether (123…127) crecen setas: se empieza debajo.
    let top = top.or(cave.then_some(122));
    let old = old_paints();
    let mut out = Column::default();
    let mut under_roof = cave;
    let mut previous: Option<i32> = None;
    let mut roof: Option<(i16, Rgb)> = None;
    for s in &self.sections {
      let base = s.y * 16;
      if top.is_some_and(|t| base > t) {
        continue;
      }
      // Entre dos secciones guardadas hay una entera de aire.
      if under_roof && roof.is_some() && previous.is_some_and(|p| p - s.y > 1) {
        under_roof = false;
      }
      previous = Some(s.y);
      for y in (0..16).rev() {
        let height = base + y as i32;
        if top.is_some_and(|t| height > t) {
          continue;
        }
        let paint = s.paint(x, y, z, old);
        if under_roof {
          match paint {
            Paint::Solid(c, _) => {
              roof.get_or_insert((height as i16, c));
              continue;
            }
            _ => under_roof = false,
          }
        }
        match paint {
          Paint::Air => {}
          Paint::Water => {
            if out.water == 0 {
              out.y = height as i16;
              let (_, _, water) = colors::biome_tint(s.biome(x, y, z).unwrap_or(""));
              out.color = water;
            }
            out.water = out.water.saturating_add(1);
          }
          Paint::Solid(color, tint) => {
            let color = match tint {
              Tint::None => color,
              _ => {
                let (grass, leaves, _) = colors::biome_tint(s.biome(x, y, z).unwrap_or(""));
                if tint == Tint::Grass { grass } else { leaves }
              }
            };
            if out.water > 0 {
              // El fondo se adivina cada vez menos cuanto más hondo.
              let see = 0.55 * 0.8f32.powi(out.water as i32);
              out.color = mix(out.color, color, see);
              return out;
            }
            return Column { y: height as i16, color, water: 0 };
          }
        }
      }
    }
    // Roca maciza: se pinta muy oscura para que se distinga de lo que no existe.
    match roof {
      Some((y, c)) if out.y == EMPTY => Column { y, color: c.map(|v| (v as f32 * 0.22) as u8), water: 0 },
      _ => out,
    }
  }

  /// Recorre los bloques entre dos alturas con su estado completo. Solo desde la 1.13.
  pub fn each_state(&self, low: i32, high: i32, mut see: impl FnMut(usize, i32, usize, &Compound) -> Result<(), String>) -> Result<(), String> {
    for s in &self.sections {
      let base = s.y * 16;
      for y in (0..16).filter(|y| (low..=high).contains(&(base + *y as i32))) {
        for (z, x) in (0..16).flat_map(|z| (0..16).map(move |x| (z, x))) {
          if let Some(state) = s.states.get(s.raw(x, y, z)).and_then(Tag::as_compound) {
            see(x, base + y as i32, z, state)?;
          }
        }
      }
    }
    Ok(())
  }

  /// Bloque visible en la columna, con su bioma.
  pub fn describe(&self, x: usize, z: usize, y: i16) -> Option<(String, Option<String>)> {
    let y = y as i32;
    let s = self.sections.iter().find(|s| s.y == y.div_euclid(16))?;
    let inner = y.rem_euclid(16) as usize;
    Some((s.name(x, inner, z), s.biome(x, inner, z).map(str::to_string)))
  }
}

pub fn mix(a: Rgb, b: Rgb, t: f32) -> Rgb {
  std::array::from_fn(|i| (a[i] as f32 + (b[i] as f32 - a[i] as f32) * t).round() as u8)
}

#[cfg(test)]
pub mod tests {
  use super::*;

  fn pack(values: &[usize], bits: u32, spans: bool) -> Vec<i64> {
    let per = 64 / bits as usize;
    let words = if spans { (values.len() * bits as usize).div_ceil(64) } else { values.len().div_ceil(per) };
    let mut out = vec![0u64; words];
    for (i, v) in values.iter().enumerate() {
      if spans {
        let bit = i * bits as usize;
        out[bit / 64] |= (*v as u64) << (bit % 64);
        if bit % 64 + bits as usize > 64 {
          out[bit / 64 + 1] |= (*v as u64) >> (64 - bit % 64);
        }
      } else {
        out[i / per] |= (*v as u64) << ((i % per) * bits as usize);
      }
    }
    out.into_iter().map(|v| v as i64).collect()
  }

  fn named(name: &str) -> Tag {
    let mut c = Compound::new();
    c.set("Name", Tag::String(name.into()));
    Tag::Compound(c)
  }

  /// Chunk moderno: `layers[y]` dice el bloque de cada altura de la sección 4 (y = 64…79).
  pub fn modern(layers: [usize; 16], palette: &[&str]) -> Compound {
    let values: Vec<usize> = (0..4096).map(|i| layers[i >> 8]).collect();
    let mut states = Compound::new();
    states.set("palette", Tag::List(palette.iter().map(|n| named(n)).collect()));
    states.set("data", Tag::LongArray(pack(&values, bits_for(palette.len()).max(4), false)));
    let mut biomes = Compound::new();
    biomes.set("palette", Tag::List(vec![Tag::String("minecraft:desert".into())]));
    let mut s = Compound::new();
    s.set("Y", Tag::Byte(4));
    s.set("block_states", Tag::Compound(states));
    s.set("biomes", Tag::Compound(biomes));
    let mut root = Compound::new();
    root.set("DataVersion", Tag::Int(4671));
    root.set("Status", Tag::String("minecraft:full".into()));
    root.set("InhabitedTime", Tag::Long(1200));
    root.set("sections", Tag::List(vec![Tag::Compound(s)]));
    root
  }

  #[test]
  fn packing_works_in_both_formats() {
    let values: Vec<usize> = (0..4096).map(|i| i * 7 % 29).collect();
    for spans in [true, false] {
      let data = pack(&values, 5, spans);
      assert_eq!(data.len(), if spans { 320 } else { 342 });
      assert!((0..4096).all(|i| unpack(&data, 5, spans, i) == values[i]));
    }
    assert_eq!([1, 2, 16, 17, 33].map(bits_for), [0, 1, 4, 5, 6]);
  }

  #[test]
  fn finds_the_ground_and_uses_the_biome() {
    let mut layers = [0; 16];
    (layers[0], layers[1]) = (1, 2);
    let root = modern(layers, &["minecraft:air", "minecraft:stone", "minecraft:grass_block"]);
    let c = Chunk::read(&root);
    let col = c.column(3, 5, None, false);
    assert_eq!((col.y, col.color, col.water), (65, colors::biome_tint("desert").0, 0));
    assert_eq!(c.describe(3, 5, 65).unwrap(), ("minecraft:grass_block".into(), Some("minecraft:desert".into())));
    assert_eq!(c.column(3, 5, Some(64), false).y, 64);
    assert_eq!(c.column(3, 5, Some(10), false).y, EMPTY);
    assert!(c.full && c.inhabited == 1200);
  }

  #[test]
  fn water_shows_its_depth() {
    let mut layers = [0; 16];
    layers[0] = 1;
    layers[1..5].fill(2);
    let root = modern(layers, &["minecraft:air", "minecraft:sand", "minecraft:water"]);
    let col = Chunk::read(&root).column(0, 0, None, false);
    assert_eq!((col.y, col.water), (68, 4));
  }

  #[test]
  fn mushrooms_on_the_roof_do_not_hide_the_nether() {
    let section = |y: i8, layers: [usize; 16], palette: &[&str]| {
      let mut root = modern(layers, palette);
      let Some(Tag::List(mut list)) = root.remove("sections") else { panic!() };
      let Tag::Compound(mut s) = list.remove(0) else { panic!() };
      s.set("Y", Tag::Byte(y));
      Tag::Compound(s)
    };
    let mut grass = [0; 16];
    grass[0] = 1;
    let mut roof = [1; 16];
    roof[..6].fill(0);
    let mut root = Compound::new();
    root.set("DataVersion", Tag::Int(4671));
    root.set(
      "sections",
      Tag::List(vec![
        section(8, grass, &["minecraft:air", "minecraft:red_mushroom"]),
        section(7, roof, &["minecraft:air", "minecraft:bedrock"]),
        section(4, grass, &["minecraft:air", "minecraft:netherrack"]),
      ]),
    );
    let c = Chunk::read(&root);
    assert_eq!((c.column(0, 0, None, false).y, c.column(0, 0, None, true).y), (128, 64));
  }

  #[test]
  fn looks_under_the_nether_roof() {
    let mut layers = [0; 16];
    layers[0] = 1;
    layers[12..].fill(1);
    let root = modern(layers, &["minecraft:air", "minecraft:netherrack"]);
    let c = Chunk::read(&root);
    assert_eq!((c.column(0, 0, None, false).y, c.column(0, 0, None, true).y), (79, 64));
    let solid = modern([1; 16], &["minecraft:air", "minecraft:netherrack"]);
    let col = Chunk::read(&solid).column(0, 0, None, true);
    assert!(col.y == 79 && col.color[0] < 40, "la roca maciza sale oscura");
  }

  #[test]
  fn reads_numeric_and_beta_chunks() {
    let mut blocks = vec![0i8; 4096];
    blocks[2 << 8 | 5 << 4 | 3] = 35;
    let mut data = vec![0i8; 2048];
    let at = 2 << 8 | 5 << 4 | 3;
    data[at / 2] = (14u8 << 4) as i8;
    let mut s = Compound::new();
    s.set("Y", Tag::Byte(1));
    s.set("Blocks", Tag::ByteArray(blocks));
    s.set("Data", Tag::ByteArray(data));
    let mut level = Compound::new();
    level.set("Sections", Tag::List(vec![Tag::Compound(s)]));
    let mut root = Compound::new();
    root.set("Level", Tag::Compound(level));
    let c = Chunk::read(&root);
    assert_eq!(c.column(3, 5, None, false).y, 18);
    assert_eq!(c.describe(3, 5, 18).unwrap().0, "minecraft:red_wool");
    assert_eq!(c.column(0, 0, None, false).y, EMPTY);

    let mut blocks = vec![0i8; 32768];
    blocks[3 << 11 | 5 << 7 | 70] = 2;
    let mut level = Compound::new();
    level.set("Blocks", Tag::ByteArray(blocks));
    level.set("Data", Tag::ByteArray(vec![0; 16384]));
    let mut root = Compound::new();
    root.set("Level", Tag::Compound(level));
    assert_eq!(Chunk::read(&root).column(3, 5, None, false).y, 70);
  }

  #[test]
  fn structures_use_the_centre_of_their_pieces() {
    let mut piece = Compound::new();
    piece.set("BB", Tag::IntArray(vec![0, 60, 0, 20, 70, 40]));
    let mut village = Compound::new();
    village.set("id", Tag::String("minecraft:village_plains".into()));
    village.set("Children", Tag::List(vec![Tag::Compound(piece)]));
    let mut none = Compound::new();
    none.set("id", Tag::String("INVALID".into()));
    let mut starts = Compound::new();
    starts.set("a", Tag::Compound(village));
    starts.set("b", Tag::Compound(none));
    let mut st = Compound::new();
    st.set("starts", Tag::Compound(starts));
    let mut root = Compound::new();
    root.set("structures", Tag::Compound(st));
    assert_eq!(Chunk::read(&root).structures(), vec![("minecraft:village_plains".to_string(), 10, 20)]);
  }
}
