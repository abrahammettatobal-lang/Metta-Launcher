//! Dibujo de un plano en perspectiva, visto desde una esquina y desde arriba.

use crate::blueprint::{Block, Blueprint};
use crate::worldmap::colors::Rgb;

/// Un trozo de bloque: desde y hasta, en x, y, z de 0 a 1.
type Cuboid = [f32; 6];

const FULL: Cuboid = [0.0, 0.0, 0.0, 1.0, 1.0, 1.0];
const LIQUID: [u8; 6] = [0, 0, 0, 16, 14, 16];
/// Lo más ancho que sale la imagen, salvo que el plano no quepa ni así.
const WIDTH: usize = 1400;

pub struct Image {
  pub width: usize,
  pub height: usize,
  pub rgba: Vec<u8>,
}

/// Caja en dieciseisavos, como se miden los modelos del juego.
fn px(v: [u8; 6]) -> Cuboid {
  v.map(|n| n as f32 / 16.0)
}

/// Gira una caja en pasos de 90°: 1 pasa el norte al este.
fn turned(b: Cuboid, turns: usize) -> Cuboid {
  (0..turns % 4).fold(b, |[x0, y0, z0, x1, y1, z1], _| [1.0 - z1, y0, x0, 1.0 - z0, y1, x1])
}

/// Vueltas desde el norte.
fn facing(b: &Block) -> usize {
  match b.prop("facing") {
    Some("east") => 1,
    Some("south") => 2,
    Some("west") => 3,
    _ => 0,
  }
}

/// Un poste con brazos hacia los lados conectados.
fn joined(b: &Block, post: [u8; 6], arm: [u8; 6]) -> Vec<Cuboid> {
  let mut out = vec![px(post)];
  for (turn, side) in ["north", "east", "south", "west"].into_iter().enumerate() {
    if matches!(b.prop(side), Some("true" | "low" | "tall")) {
      out.push(turned(px(arm), turn));
    }
  }
  out
}

/// De qué piezas se compone, aproximadamente.
fn shape(b: &Block) -> Vec<Cuboid> {
  let name = b.id.split(':').next_back().unwrap_or_default();
  let ends = |list: &[&str]| list.iter().any(|e| name.ends_with(e));
  let top = b.prop("half") == Some("top") || b.prop("type") == Some("top");
  let one = |v| vec![px(v)];
  if name.ends_with("_slab") && b.prop("type") != Some("double") {
    return one(if top { [0, 8, 0, 16, 16, 16] } else { [0, 0, 0, 16, 8, 16] });
  }
  if name.ends_with("_stairs") {
    let (base, step) = if top { ([0, 8, 0, 16, 16, 16], [0, 0, 0, 16, 8, 8]) } else { ([0, 0, 0, 16, 8, 16], [0, 8, 0, 16, 16, 8]) };
    let turn = facing(b);
    let mut out = vec![px(base)];
    // En las esquinas falta medio escalón o sobra otro medio.
    let quarter = |left: bool| {
      let [_, y0, _, _, y1, _] = step;
      if left { [0, y0, 0, 8, y1, 16] } else { [8, y0, 0, 16, y1, 16] }
    };
    match b.prop("shape") {
      Some("outer_left") => out.push(turned(px([0, step[1], 0, 8, step[4], 8]), turn)),
      Some("outer_right") => out.push(turned(px([8, step[1], 0, 16, step[4], 8]), turn)),
      Some("inner_left") => out.extend([turned(px(step), turn), turned(px(quarter(true)), turn)]),
      Some("inner_right") => out.extend([turned(px(step), turn), turned(px(quarter(false)), turn)]),
      _ => out.push(turned(px(step), turn)),
    }
    // La pieza de arriba se dibuja la última.
    out.sort_by(|a, b| a[1].total_cmp(&b[1]));
    return out;
  }
  if name.ends_with("_fence_gate") {
    return vec![turned(px([0, 5, 7, 16, 16, 9]), facing(b))];
  }
  if name.ends_with("_fence") {
    return joined(b, [6, 0, 6, 10, 16, 10], [7, 6, 0, 9, 15, 6]);
  }
  if name.ends_with("_wall") {
    let post = if b.prop("up") == Some("false") { [5, 0, 5, 11, 14, 11] } else { [4, 0, 4, 12, 16, 12] };
    return joined(b, post, [5, 0, 0, 11, 14, 5]);
  }
  if name.ends_with("_pane") || name == "iron_bars" || name.ends_with("copper_bars") {
    return joined(b, [7, 0, 7, 9, 16, 9], [7, 0, 0, 9, 16, 7]);
  }
  if name.ends_with("_door") {
    // Cerrada queda en el lado contrario al que mira; abierta, a un costado.
    let open = if b.prop("open") != Some("true") { 0 } else if b.prop("hinge") == Some("right") { 3 } else { 1 };
    return vec![turned(px([0, 0, 13, 16, 16, 16]), facing(b) + open)];
  }
  if name.ends_with("_trapdoor") {
    return if b.prop("open") == Some("true") {
      vec![turned(px([0, 0, 13, 16, 16, 16]), facing(b))]
    } else {
      one(if top { [0, 13, 0, 16, 16, 16] } else { [0, 0, 0, 16, 3, 16] })
    };
  }
  if name == "snow" {
    let layers = b.prop("layers").and_then(|n| n.parse::<u8>().ok()).unwrap_or(1).clamp(1, 8);
    return one([0, 0, 0, 16, layers * 2, 16]);
  }
  if ends(&["_carpet", "_pressure_plate", "rail"]) || ["redstone_wire", "lily_pad", "repeater", "comparator", "leaf_litter", "pink_petals", "wildflowers"].contains(&name) {
    return one([0, 0, 0, 16, 1, 16]);
  }
  if name.ends_with("_bed") {
    return one([0, 0, 0, 16, 9, 16]);
  }
  if name == "ladder" || name.ends_with("_wall_sign") || name.ends_with("_wall_banner") {
    return vec![turned(px([1, 1, 14, 15, 15, 16]), facing(b))];
  }
  if name == "vine" || name == "glow_lichen" {
    let sides: Vec<Cuboid> = ["north", "east", "south", "west"].into_iter().enumerate().filter(|(_, s)| b.prop(s) == Some("true")).map(|(i, _)| turned(px([0, 0, 0, 16, 16, 1]), i)).collect();
    return if sides.is_empty() { one([0, 15, 0, 16, 16, 16]) } else { sides };
  }
  if name.ends_with("chest") {
    return one([1, 0, 1, 15, 14, 15]);
  }
  if name.ends_with("lantern") && !name.starts_with("sea") && !name.starts_with("jack") {
    return one([5, 0, 5, 11, 9, 11]);
  }
  if name.ends_with("chain") || name.ends_with("lightning_rod") || name == "end_rod" {
    return match b.prop("axis").or(b.prop("facing")) {
      Some("x" | "east" | "west") => one([0, 7, 7, 16, 9, 9]),
      Some("z" | "north" | "south") => one([7, 7, 0, 9, 9, 16]),
      _ => one([7, 0, 7, 9, 16, 9]),
    };
  }
  if ends(&["_wall_torch"]) || name == "wall_torch" {
    return vec![turned(px([7, 3, 11, 9, 13, 15]), facing(b))];
  }
  if ends(&["torch", "candle", "_sign", "_banner"]) {
    return one([7, 0, 7, 9, 11, 9]);
  }
  if ends(&["_button", "lever"]) {
    return match b.prop("face") {
      Some("wall") => vec![turned(px([5, 6, 14, 11, 10, 16]), facing(b))],
      Some("ceiling") => one([5, 14, 6, 11, 16, 10]),
      _ => one([5, 0, 6, 11, 2, 10]),
    };
  }
  if ends(&["_head", "_skull"]) {
    return one([4, 0, 4, 12, 8, 12]);
  }
  if name == "flower_pot" || name.starts_with("potted_") {
    return one([5, 0, 5, 11, 8, 11]);
  }
  if name == "farmland" || name == "dirt_path" {
    return one([0, 0, 0, 16, 15, 16]);
  }
  if name == "water" || name == "lava" {
    return one(LIQUID);
  }
  if name == "campfire" || name == "soul_campfire" {
    return one([0, 0, 0, 16, 7, 16]);
  }
  if name == "enchanting_table" || name == "stonecutter" {
    return one([0, 0, 0, 16, 12, 16]);
  }
  if name.ends_with("cactus") && !name.contains("flower") {
    return one([1, 0, 1, 15, 16, 15]);
  }
  let plant = ends(&["_sapling", "_tulip", "_orchid", "_grass", "fern", "_bush", "_roots", "_fungus", "_mushroom", "_seagrass", "_eyeblossom", "_bluet", "_daisy", "_valley", "_rose", "_coral", "_fan", "_stem_plant", "_vines", "_vines_plant", "_sprouts", "_crop"])
    || ["wheat", "carrots", "potatoes", "beetroots", "dandelion", "poppy", "allium", "cornflower", "lilac", "peony", "sunflower", "sugar_cane", "seagrass", "kelp", "kelp_plant", "nether_wart", "cobweb", "torchflower", "bamboo", "melon_stem", "pumpkin_stem", "sea_pickle", "firefly_bush", "tripwire", "pointed_dripstone"].contains(&name);
  if plant {
    let height = if name.starts_with("tall") || b.prop("half") == Some("lower") || ["sugar_cane", "bamboo", "kelp_plant"].contains(&name) { 16 } else { 10 };
    return one([5, 0, 5, 11, height, 11]);
  }
  vec![FULL]
}

/// Cuánto tapa lo de detrás.
fn opacity(b: &Block) -> f32 {
  let name = b.id.split(':').next_back().unwrap_or_default();
  match name {
    "water" => 0.6,
    "ice" | "slime_block" | "honey_block" => 0.75,
    "barrier" | "light" => 0.12,
    _ if name.ends_with("glass") || name.ends_with("glass_pane") => 0.45,
    _ => 1.0,
  }
}

struct Look<'a> {
  color: Rgb,
  parts: Vec<Cuboid>,
  opacity: f32,
  /// Cubo entero y opaco: lo de detrás no se ve.
  solid: bool,
  /// Los bloques transparentes iguales se funden: entre ellos no hay cara.
  joins: Option<&'a str>,
}

struct Canvas {
  image: Image,
  /// Medio ancho de un bloque, y su altura, en píxeles.
  half: f32,
  tall: f32,
}

impl Canvas {
  fn blend(&mut self, x: usize, from: f32, to: f32, c: [f32; 3], alpha: f32) {
    let (from, to) = (from.round().max(0.0) as usize, (to.round().max(0.0) as usize).min(self.image.height));
    for y in from..to {
      let p = &mut self.image.rgba[(y * self.image.width + x) * 4..][..4];
      let under = p[3] as f32 / 255.0 * (1.0 - alpha);
      let total = alpha + under;
      for i in 0..3 {
        p[i] = ((c[i] * alpha + p[i] as f32 * under) / total) as u8;
      }
      p[3] = (total * 255.0) as u8;
    }
  }

  /// Dibuja las tres caras visibles, columna a columna de píxeles.
  fn cuboid(&mut self, at: (f32, f32), b: Cuboid, color: Rgb, alpha: f32, [up, front_face, right_face]: [bool; 3]) {
    let [x0, y0, z0, x1, y1, z1] = b;
    let shade = |k: f32| color.map(|c| (c as f32 * k).min(255.0));
    let (top, south, east) = (shade(1.06), shade(0.82), shade(0.64));
    let (from, to) = (at.0 + (x0 - z1) * self.half, at.0 + (x1 - z0) * self.half);
    // Lo muy fino se dibuja con un píxel, para que no desaparezca.
    let (from, to) = (from.round().max(0.0) as usize, (to.round().max(from.round() + 1.0) as usize).min(self.image.width));
    for x in from..to {
      let u = (((x as f32 + 0.5) - at.0) / self.half).clamp(x0 - z1, x1 - z0);
      let (a, b) = (x0.max(u + z0), x1.min(u + z1));
      let edge = |x: f32| at.1 + (2.0 * x - u) * self.half / 2.0 - y1 * self.tall;
      let (back, front) = (edge(a), edge(b));
      if up {
        self.blend(x, back, front, top, alpha);
      }
      let right = u + z1 > x1;
      if if right { right_face } else { front_face } {
        self.blend(x, front, front + (y1 - y0) * self.tall, if right { east } else { south }, alpha);
      }
    }
  }
}

/// Dibuja las capas de `0` a `until`. `turn` gira la cámara en pasos de 90°.
/// `focus` apaga las de debajo para destacar la última.
pub fn render(b: &Blueprint, color: impl Fn(&Block) -> Option<Rgb>, turn: usize, until: usize, focus: bool) -> Result<Image, String> {
  let [sx, sy, sz] = b.size;
  let (w, d) = if turn % 2 == 0 { (sx, sz) } else { (sz, sx) };
  let layers = (until + 1).min(sy);
  // Píxeles pares: así las caras de bloques vecinos encajan sin huecos.
  let half = ((WIDTH / (w + d)).min(1100 / ((w + d) / 2 + sy)) / 2 * 2).clamp(2, 28);
  let tall = (half as f32 * 1.15).round();
  let (width, height) = ((w + d) * half + 2, (w + d) * half / 2 + sy * tall as usize + 2);
  if width.max(height) > 6000 {
    return Err("Es demasiado grande para verlo en 3D. Míralo por capas.".into());
  }
  let looks: Vec<Option<Look>> = b
    .palette
    .iter()
    .map(|p| {
      let color = color(p)?;
      // La cámara gira al revés que el plano.
      let parts: Vec<Cuboid> = shape(p).into_iter().map(|c| turned(c, turn)).collect();
      let opacity = opacity(p);
      Some(Look { color, solid: opacity == 1.0 && parts == [FULL], parts, opacity, joins: (opacity < 1.0).then_some(p.id.as_str()) })
    })
    .collect();
  let cell = |x: usize, y: usize, z: usize| {
    let (ox, oz) = match turn % 4 {
      0 => (x, z),
      1 => (z, sz - 1 - x),
      2 => (sx - 1 - x, sz - 1 - z),
      _ => (sx - 1 - z, x),
    };
    looks[b.at(ox, y, oz) as usize].as_ref()
  };
  let solid = |x: usize, y: usize, z: usize| x < w && y < layers && z < d && cell(x, y, z).is_some_and(|l| l.solid);
  let same = |a: &Look, x: usize, y: usize, z: usize| a.joins.is_some() && x < w && y < layers && z < d && cell(x, y, z).is_some_and(|l| l.joins == a.joins);
  let mut canvas = Canvas { image: Image { width, height, rgba: vec![0; width * height * 4] }, half: half as f32, tall };
  for y in 0..layers {
    let dim = if focus && y + 1 < layers { 0.45 } else { 1.0 };
    for z in 0..d {
      for x in 0..w {
        let Some(look) = cell(x, y, z) else { continue };
        if solid(x + 1, y, z) && solid(x, y + 1, z) && solid(x, y, z + 1) {
          continue;
        }
        let at = ((x + d - z) as f32 * canvas.half + 1.0, (x + z) as f32 * canvas.half / 2.0 + (sy - y) as f32 * tall + 1.0);
        let color = look.color.map(|c| (c as f32 * dim) as u8);
        let faces = [!same(look, x, y + 1, z), !same(look, x, y, z + 1), !same(look, x + 1, y, z)];
        for part in &look.parts {
          // El agua con más agua encima llega hasta arriba.
          let part = if faces[0] || look.parts != [px(LIQUID)] { *part } else { FULL };
          canvas.cuboid(at, part, color, look.opacity, faces);
        }
      }
    }
  }
  Ok(canvas.image)
}

#[cfg(test)]
mod tests {
  use super::*;

  fn plan(size: [usize; 3], blocks: &[&str], cells: Vec<u16>) -> Blueprint {
    Blueprint { name: "x".into(), author: String::new(), size, palette: blocks.iter().map(|b| Block::parse(b)).collect(), cells, data_version: 1 }
  }
  fn paint(b: &Block) -> Option<Rgb> {
    match b.id.as_str() {
      "minecraft:air" => None,
      "minecraft:dirt" => Some([200, 0, 0]),
      _ => Some([0, 200, 0]),
    }
  }
  /// Color y opacidad en el centro de una zona de la imagen, de 0 a 1.
  fn dot(i: &Image, x: f32, y: f32) -> [u8; 4] {
    let at = ((i.height as f32 * y) as usize * i.width + (i.width as f32 * x) as usize) * 4;
    i.rgba[at..at + 4].try_into().unwrap()
  }

  #[test]
  fn a_cube_has_three_faces() {
    let i = render(&plan([1, 1, 1], &["stone"], vec![0]), paint, 0, 0, false).unwrap();
    let (top, left, right) = (dot(&i, 0.5, 0.2), dot(&i, 0.25, 0.65), dot(&i, 0.75, 0.65));
    assert!(top[1] > left[1] && left[1] > right[1] && right[1] > 0, "{top:?} {left:?} {right:?}");
    assert_eq!((top[3], left[3], right[3]), (255, 255, 255));
    for (x, y) in [(0.02, 0.02), (0.98, 0.02), (0.02, 0.98), (0.98, 0.98)] {
      assert_eq!(dot(&i, x, y)[3], 0);
    }
  }

  #[test]
  fn a_solid_wall_has_no_holes() {
    let i = render(&plan([6, 6, 6], &["stone"], vec![0; 216]), paint, 0, 5, false).unwrap();
    // Entre el primer y el último píxel pintado de cada columna no falta ninguno.
    for x in 0..i.width {
      let ys: Vec<usize> = (0..i.height).filter(|y| i.rgba[(y * i.width + x) * 4 + 3] > 0).collect();
      if let (Some(a), Some(b)) = (ys.first(), ys.last()) {
        assert_eq!(ys.len(), b - a + 1, "columna {x}");
      }
    }
  }

  #[test]
  fn turning_shows_every_side() {
    // Fila de este a oeste: piedra y, al este, tierra.
    let b = plan([2, 1, 1], &["stone", "dirt"], vec![0, 1]);
    let red = |turn, x| dot(&render(&b, paint, turn, 0, false).unwrap(), x, 0.6)[0] > 0;
    // Desde el sureste, el este queda a la derecha; media vuelta después, a la izquierda.
    assert!(red(0, 0.8) && !red(0, 0.2));
    assert!(!red(2, 0.8) && red(2, 0.2));
    assert_eq!(render(&b, paint, 4, 0, false).unwrap().rgba, render(&b, paint, 0, 0, false).unwrap().rgba);
  }

  /// La caja y la casilla tienen que girar hacia el mismo lado.
  #[test]
  fn shapes_turn_with_the_plan() {
    // Un tabique pegado al lado este, con un bloque entero al este de él.
    let b = plan([2, 1, 1], &["ladder[facing=west]", "dirt"], vec![0, 1]);
    let part = shape(&b.palette[0])[0];
    assert!(part[0] > 0.8, "la escalera de mano se apoya en el este: {part:?}");
    for turn in 0..4 {
      let r = turned(part, turn);
      // Con una vuelta, el este pasa al sur.
      let near = [r[3] == 1.0, r[5] == 1.0, r[0] == 0.0, r[2] == 0.0][turn];
      assert!(near, "vuelta {turn}: {r:?}");
    }
    // Y la casilla del este, también.
    let row = plan([2, 1, 1], &["stone", "dirt"], vec![0, 1]);
    let i = render(&row, paint, 1, 0, false).unwrap();
    assert!(dot(&i, 0.3, 0.75)[0] > 0, "la tierra queda delante, al sur");
  }

  #[test]
  fn layers_glass_and_shapes() {
    let b = plan([1, 2, 1], &["dirt", "stone"], vec![0, 1]);
    let green = |i: &Image| i.rgba.chunks(4).filter(|p| p[1] > 0).count();
    assert_eq!(green(&render(&b, paint, 0, 0, false).unwrap()), 0);
    assert!(green(&render(&b, paint, 0, 9, false).unwrap()) > 0);
    let glass = render(&plan([1, 1, 1], &["glass"], vec![0]), paint, 0, 0, false).unwrap();
    assert!((100..130).contains(&dot(&glass, 0.5, 0.2)[3]));
    for (block, parts) in [
      ("oak_slab[type=bottom]", 1),
      ("oak_slab[type=double]", 1),
      ("oak_stairs[facing=east,half=bottom,shape=straight]", 2),
      ("oak_stairs[facing=east,half=top,shape=inner_left]", 3),
      ("oak_fence[east=true,north=false,south=true,west=false]", 3),
      ("cobblestone_wall[east=low,north=none,south=tall,west=none,up=true]", 3),
      ("glass_pane", 1),
      ("vine[east=true,north=true]", 2),
    ] {
      let s = shape(&Block::parse(block));
      assert_eq!(s.len(), parts, "{block}");
      assert!(s.iter().all(|c| (0..3).all(|i| c[i] >= 0.0 && c[i] < c[i + 3] && c[i + 3] <= 1.0)), "{block}");
    }
    assert_eq!(shape(&Block::parse("grass_block")), [FULL]);
    // Escalón al fondo según hacia dónde mira.
    assert_eq!(shape(&Block::parse("oak_stairs[facing=east]"))[1][0], 0.5);
    assert_eq!(shape(&Block::parse("oak_stairs[facing=south]"))[1][2], 0.5);
  }

  #[test]
  fn water_is_one_body() {
    let i = render(&plan([4, 4, 4], &["water[level=0]"], vec![0; 64]), paint, 0, 3, false).unwrap();
    // Una sola capa de color: si se vieran las caras de dentro, sería más opaca.
    let most = i.rgba.chunks(4).map(|p| p[3]).max().unwrap();
    assert!(most <= 153, "{most}");
  }

  #[test]
  fn enormous_plans_say_so() {
    assert!(render(&plan([4000, 1, 1], &["stone"], vec![0; 4000]), paint, 0, 0, false).is_err());
  }
}
