//! Color de cada bloque visto desde arriba. Sin tabla para mods: se deduce del nombre.

pub type Rgb = [u8; 3];

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Tint {
  None,
  Grass,
  Leaves,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Paint {
  /// No se ve: aire, luz, barreras.
  Air,
  Water,
  Solid(Rgb, Tint),
}

const fn rgb(hex: u32) -> Rgb {
  [(hex >> 16) as u8, (hex >> 8) as u8, hex as u8]
}

const DYES: [(&str, u32); 16] = [
  ("light_blue_", 0x3aafd9),
  ("light_gray_", 0x8e8e86),
  ("white_", 0xe9ecec),
  ("orange_", 0xf07613),
  ("magenta_", 0xbd44b3),
  ("yellow_", 0xf8c527),
  ("lime_", 0x70b919),
  ("pink_", 0xed8dac),
  ("gray_", 0x3e4447),
  ("cyan_", 0x158991),
  ("purple_", 0x792aac),
  ("blue_", 0x35399d),
  ("brown_", 0x724728),
  ("green_", 0x546d1b),
  ("red_", 0xa12722),
  ("black_", 0x141519),
];
/// Color del ladrillo cocido teñido: más apagado que la lana.
const TERRACOTTA: [(&str, u32); 16] = [
  ("light_blue_", 0x716c89),
  ("light_gray_", 0x876a61),
  ("white_", 0xd1b2a1),
  ("orange_", 0xa15325),
  ("magenta_", 0x95586c),
  ("yellow_", 0xba8523),
  ("lime_", 0x677534),
  ("pink_", 0xa14e4e),
  ("gray_", 0x392a23),
  ("cyan_", 0x565b5b),
  ("purple_", 0x764656),
  ("blue_", 0x4a3b5b),
  ("brown_", 0x4d3323),
  ("green_", 0x4c532a),
  ("red_", 0x8f3d2e),
  ("black_", 0x251610),
];
const WOODS: [(&str, u32); 12] = [
  ("dark_oak", 0x432b14),
  ("pale_oak", 0xe3d9d8),
  ("spruce", 0x725430),
  ("birch", 0xc0af79),
  ("jungle", 0xa07351),
  ("acacia", 0xa85a32),
  ("mangrove", 0x753630),
  ("cherry", 0xe2b2ac),
  ("bamboo", 0xc1ad50),
  ("crimson", 0x653046),
  ("warped", 0x2b6863),
  ("oak", 0xa2834f),
];

/// Nombres exactos. El resto se decide por partes del nombre.
const EXACT: [(&str, u32); 74] = [
  ("stone", 0x7d7d7d),
  ("granite", 0x956755),
  ("diorite", 0xbcbcbc),
  ("andesite", 0x888889),
  ("deepslate", 0x505052),
  ("tuff", 0x6c6d66),
  ("calcite", 0xdfe0dc),
  ("dirt", 0x866043),
  ("coarse_dirt", 0x77553b),
  ("rooted_dirt", 0x906850),
  ("farmland", 0x6a4427),
  ("dirt_path", 0x947a41),
  ("podzol", 0x5b3f18),
  ("mycelium", 0x6f6265),
  ("mud", 0x3c393d),
  ("clay", 0xa0a6b3),
  ("gravel", 0x837f7e),
  ("sand", 0xdbcfa3),
  ("red_sand", 0xbe6621),
  ("sandstone", 0xd8cb9b),
  ("red_sandstone", 0xb5611f),
  ("snow", 0xf6fcfc),
  ("snow_block", 0xf6fcfc),
  ("powder_snow", 0xf8fdfd),
  ("ice", 0x91b7fd),
  ("packed_ice", 0x8db4fa),
  ("blue_ice", 0x74a7fd),
  ("lava", 0xd65a12),
  ("magma_block", 0x8e3f1f),
  ("obsidian", 0x0f0a18),
  ("crying_obsidian", 0x200a3c),
  ("bedrock", 0x555555),
  ("netherrack", 0x612626),
  ("nether_wart_block", 0x730202),
  ("warped_wart_block", 0x167779),
  ("crimson_nylium", 0x831f1f),
  ("warped_nylium", 0x2b7265),
  ("soul_sand", 0x513e32),
  ("soul_soil", 0x4b392e),
  ("basalt", 0x505156),
  ("blackstone", 0x2a2429),
  ("glowstone", 0xab8354),
  ("shroomlight", 0xf0924c),
  ("end_stone", 0xdbde9e),
  ("purpur_block", 0xa97da9),
  ("moss_block", 0x596d2d),
  ("pale_moss_block", 0x6a7069),
  ("sculk", 0x0c1d24),
  ("cactus", 0x55802a),
  ("sugar_cane", 0x94c065),
  ("pumpkin", 0xc67618),
  ("melon", 0x6f911e),
  ("hay_block", 0xa68b0c),
  ("wheat", 0xa7974a),
  ("lily_pad", 0x208030),
  ("vine", 0x4a7a2a),
  ("kelp", 0x3a6a2a),
  ("bricks", 0x966153),
  ("mud_bricks", 0x89674f),
  ("glass", 0xaed3d8),
  ("water_cauldron", 0x494849),
  ("torch", 0xffd166),
  ("lantern", 0x9a7a4a),
  ("sea_lantern", 0xacc7be),
  ("iron_block", 0xdcdcdc),
  ("gold_block", 0xf6d03d),
  ("diamond_block", 0x62ede4),
  ("emerald_block", 0x2acb57),
  ("lapis_block", 0x1e438c),
  ("redstone_block", 0xaf1805),
  ("copper_block", 0xc06b4f),
  ("netherite_block", 0x423d3f),
  ("coal_block", 0x101010),
  ("bookshelf", 0xa2834f),
];

/// Se prueban en orden: lo específico va antes que lo general.
const PARTS: [(&str, u32); 34] = [
  ("mushroom_block", 0xa2281f),
  ("mushroom", 0x9a7a5a),
  ("prismarine", 0x639c97),
  ("oxidized", 0x52a284),
  ("weathered", 0x6c996e),
  ("exposed", 0xa17d67),
  ("copper", 0xc06b4f),
  ("quartz", 0xebe5de),
  ("purpur", 0xa97da9),
  ("deepslate", 0x505052),
  ("blackstone", 0x2a2429),
  ("nether_brick", 0x2c151a),
  ("red_sandstone", 0xb5611f),
  ("sandstone", 0xd8cb9b),
  ("end_stone", 0xdbde9e),
  ("coral", 0xc05a8a),
  ("amethyst", 0x8561bf),
  ("mud", 0x3c393d),
  ("sculk", 0x0c1d24),
  ("terracotta", 0x985e43),
  ("snow", 0xf6fcfc),
  ("ice", 0x91b7fd),
  ("sand", 0xdbcfa3),
  ("gravel", 0x837f7e),
  ("dirt", 0x866043),
  ("soil", 0x6a4a30),
  ("glass", 0xaed3d8),
  ("brick", 0x7a7a7a),
  ("cobble", 0x7f7f7f),
  ("stone", 0x7d7d7d),
  ("rock", 0x7d7d7d),
  ("ore", 0x7a7a7a),
  ("lava", 0xd65a12),
  ("plank", 0xa2834f),
];

const GRASS: Rgb = rgb(0x7cb64f);
const LEAVES: Rgb = rgb(0x4f8a2c);

pub fn paint(id: &str) -> Paint {
  let name = id.rsplit(':').next().unwrap_or(id);
  let solid = |hex: u32| Paint::Solid(rgb(hex), Tint::None);
  match name {
    "air" | "cave_air" | "void_air" | "barrier" | "light" | "structure_void" | "moving_piston" | "" => return Paint::Air,
    "water" | "flowing_water" | "bubble_column" | "seagrass" | "tall_seagrass" | "kelp_plant" => return Paint::Water,
    "grass_block" => return Paint::Solid(GRASS, Tint::Grass),
    // La hierba y las flores no tapan el suelo: se pinta un poco más oscuro.
    "grass" | "short_grass" | "tall_grass" | "fern" | "large_fern" | "bush" => return Paint::Solid(rgb(0x6fa646), Tint::Grass),
    _ => {}
  }
  if let Some((_, hex)) = EXACT.iter().find(|(n, _)| *n == name) {
    return solid(*hex);
  }
  if name.ends_with("leaves") {
    return match name {
      "cherry_leaves" => solid(0xe5adc2),
      "pale_oak_leaves" => solid(0x757a74),
      "azalea_leaves" | "flowering_azalea_leaves" => solid(0x5a7a2e),
      "spruce_leaves" => solid(0x466b46),
      "birch_leaves" => solid(0x63813f),
      n if n.contains("autumn") || n.contains("maple") => solid(0xb8582a),
      _ => Paint::Solid(LEAVES, Tint::Leaves),
    };
  }
  for (prefix, hex) in if name.contains("terracotta") && !name.contains("glazed") { &TERRACOTTA } else { &DYES } {
    let rest = name.strip_prefix(prefix).unwrap_or("");
    if ["wool", "carpet", "concrete", "concrete_powder", "terracotta", "glazed_terracotta", "stained_glass", "bed", "shulker_box", "banner"]
      .iter()
      .any(|k| rest == *k || (*k == "stained_glass" && rest.starts_with(k)))
    {
      return solid(*hex);
    }
  }
  if name.contains("tulip") || name.contains("flower") || name.contains("orchid") || name.contains("daisy") || name.contains("rose") || name.contains("dandelion") || name.contains("poppy") {
    return Paint::Solid(rgb(0x8fae4f), Tint::Grass);
  }
  if let Some((_, hex)) = WOODS.iter().find(|(wood, _)| name.starts_with(wood)) {
    // De la corteza solo se ve el lado; desde arriba, el corte.
    return solid(*hex);
  }
  if name.contains("sapling") || name.contains("crop") || name.contains("moss") || name.contains("plant") || name.contains("grass") {
    return Paint::Solid(rgb(0x6fa646), Tint::Grass);
  }
  if let Some((_, hex)) = PARTS.iter().find(|(part, _)| name.contains(part)) {
    return solid(*hex);
  }
  if name.contains("log") || name.contains("wood") || name.contains("fence") || name.contains("chest") || name.contains("table") {
    return solid(0x8a6a3f);
  }
  solid(0x77736e)
}

/// Tono de la hierba, las hojas y el agua según el bioma.
pub fn biome_tint(biome: &str) -> (Rgb, Rgb, Rgb) {
  const WATER: u32 = 0x3f76e4;
  let name = biome.rsplit(':').next().unwrap_or(biome);
  let has = |part: &str| name.contains(part);
  let (grass, leaves, water) = if has("badlands") || has("wasteland") {
    (0x90814d, 0x9e814d, WATER)
  } else if has("desert") || has("savanna") {
    (0xbfb755, 0xaea42a, WATER)
  } else if has("mangrove") {
    (0x6a7039, 0x8db127, 0x3a7a6a)
  } else if has("swamp") {
    (0x6a7039, 0x6a7039, 0x617b64)
  } else if has("jungle") {
    (0x59c93c, 0x30bb0b, WATER)
  } else if has("dark_forest") {
    (0x507a32, 0x59ae30, WATER)
  } else if has("pale_garden") {
    (0x778272, 0x878d76, 0x76889d)
  } else if has("cherry") {
    (0xb6db61, 0xb6db61, 0x5db7ef)
  } else if has("meadow") {
    (0x83bb6d, 0x63a948, 0x0e4ecf)
  } else if has("birch") {
    (0x88bb67, 0x6ba941, WATER)
  } else if has("snowy") || has("frozen") || has("ice") {
    (0x80b497, 0x60a17b, 0x3938c9)
  } else if has("taiga") || has("grove") || has("windswept") || has("peak") || has("slope") {
    (0x86b783, 0x68a464, 0x3d57d6)
  } else if has("warm_ocean") {
    (0x8eb971, 0x71a74d, 0x43d5ee)
  } else if has("mushroom") {
    (0x55c93f, 0x2bbb0f, WATER)
  } else {
    (0x8ab85f, 0x6ea04a, WATER)
  };
  (rgb(grass), rgb(leaves), rgb(water))
}

/// Nombre moderno de los bloques anteriores a la 1.13, por número.
const LEGACY: [&str; 198] = [
  "air", "stone", "grass_block", "dirt", "cobblestone", "oak_planks", "oak_sapling", "bedrock", "water", "water", "lava", "lava",
  "sand", "gravel", "gold_ore", "iron_ore", "coal_ore", "oak_log", "oak_leaves", "sponge", "glass", "lapis_ore", "lapis_block",
  "dispenser_stone", "sandstone", "note_block_wood", "red_bed", "rail_iron", "rail_iron", "sticky_piston_wood", "cobweb_glass", "short_grass",
  "dead_bush_dirt", "piston_wood", "piston_wood", "white_wool", "air", "dandelion", "poppy", "brown_mushroom", "red_mushroom",
  "gold_block", "iron_block", "stone_slab", "stone_slab", "bricks", "red_wool", "bookshelf", "mossy_cobblestone", "obsidian", "torch",
  "lava", "spawner_stone", "oak_stairs", "chest", "redstone_wire_dirt", "diamond_ore", "diamond_block", "crafting_table", "wheat",
  "farmland", "furnace_stone", "furnace_stone", "oak_sign", "oak_door", "ladder_wood", "rail_iron", "cobblestone_stairs", "oak_sign",
  "lever_stone", "stone_pressure_plate", "iron_door_stone", "oak_pressure_plate", "redstone_ore", "redstone_ore", "torch", "torch",
  "stone_button", "snow", "ice", "snow_block", "cactus", "clay", "sugar_cane", "jukebox_wood", "oak_fence", "pumpkin", "netherrack",
  "soul_sand", "glowstone", "purple_concrete", "pumpkin", "white_carpet", "repeater_stone", "repeater_stone", "white_stained_glass",
  "oak_trapdoor", "stone", "stone_bricks", "brown_mushroom_block", "red_mushroom_block", "iron_bars_stone", "glass", "melon",
  "pumpkin_stem_plant", "melon_stem_plant", "vine", "oak_fence_gate", "brick_stairs", "stone_brick_stairs", "mycelium", "lily_pad",
  "nether_bricks", "nether_brick_fence", "nether_brick_stairs", "nether_wart_block", "enchanting_table", "brewing_stone", "water_cauldron",
  "black_concrete", "end_stone", "end_stone", "obsidian", "redstone_lamp_glass", "redstone_lamp_glass", "oak_slab", "oak_slab",
  "jungle_cocoa", "sandstone_stairs", "emerald_ore", "ender_chest_obsidian", "tripwire_stone", "air", "emerald_block", "spruce_stairs",
  "birch_stairs", "jungle_stairs", "brown_concrete", "sea_lantern", "cobblestone_wall", "flower_pot", "wheat", "wheat", "oak_button",
  "bone_stone", "anvil_stone", "chest", "gold_block", "iron_block", "repeater_stone", "repeater_stone", "hay_block", "redstone_block",
  "nether_quartz_ore", "hopper_stone", "quartz_block", "quartz_stairs", "rail_iron", "dropper_stone", "white_terracotta",
  "white_stained_glass_pane", "acacia_leaves", "acacia_log", "acacia_stairs", "dark_oak_stairs", "lime_concrete", "barrier",
  "iron_trapdoor_stone", "prismarine", "sea_lantern", "hay_block", "white_carpet", "terracotta", "coal_block", "packed_ice",
  "tall_grass", "white_banner", "white_banner", "repeater_stone", "red_sandstone", "red_sandstone_stairs", "red_sandstone", "red_sandstone",
  "spruce_fence_gate", "birch_fence_gate", "jungle_fence_gate", "dark_oak_fence_gate", "acacia_fence_gate", "spruce_fence", "birch_fence",
  "jungle_fence", "dark_oak_fence", "acacia_fence", "spruce_door", "birch_door", "jungle_door", "acacia_door", "dark_oak_door",
];
const LEGACY_DYES: [&str; 16] = [
  "white", "orange", "magenta", "light_blue", "yellow", "lime", "pink", "gray", "light_gray", "cyan", "purple", "blue", "brown", "green",
  "red", "black",
];
const LEGACY_WOODS: [&str; 4] = ["oak", "spruce", "birch", "jungle"];

/// Nombre de un bloque antiguo a partir de su número y su variante.
pub fn legacy_name(id: u16, data: u8) -> String {
  let dye = LEGACY_DYES[data as usize & 15];
  let wood = LEGACY_WOODS[data as usize & 3];
  match id {
    3 if data == 2 => "podzol".into(),
    1 => ["stone", "granite", "granite", "diorite", "diorite", "andesite", "andesite"][(data as usize).min(6)].into(),
    5 => ["oak", "spruce", "birch", "jungle", "acacia", "dark_oak"][(data as usize).min(5)].to_string() + "_planks",
    12 if data == 1 => "red_sand".into(),
    17 => format!("{wood}_log"),
    18 => format!("{wood}_leaves"),
    35 => format!("{dye}_wool"),
    95 => format!("{dye}_stained_glass"),
    159 => format!("{dye}_terracotta"),
    160 => format!("{dye}_stained_glass_pane"),
    161 => if data & 1 == 1 { "dark_oak_leaves" } else { "acacia_leaves" }.into(),
    171 => format!("{dye}_carpet"),
    198..=200 => "purpur_block".into(),
    201..=205 => "purpur_block".into(),
    206 => "end_stone".into(),
    208 => "dirt_path".into(),
    212 => "ice".into(),
    213 => "magma_block".into(),
    214 => "nether_wart_block".into(),
    215 => "nether_bricks".into(),
    216 => "calcite".into(),
    217 => "air".into(),
    235..=250 => format!("{}_glazed_terracotta", LEGACY_DYES[id as usize - 235]),
    251 => format!("{dye}_concrete"),
    252 => format!("{dye}_concrete_powder"),
    _ => LEGACY.get(id as usize).copied().unwrap_or("stone").into(),
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  fn color(id: &str) -> Rgb {
    match paint(id) {
      Paint::Solid(c, _) => c,
      other => panic!("{id}: {other:?}"),
    }
  }

  #[test]
  fn knows_what_is_invisible() {
    for id in ["minecraft:air", "cave_air", "minecraft:light", "minecraft:barrier"] {
      assert_eq!(paint(id), Paint::Air);
    }
    assert_eq!(paint("minecraft:water"), Paint::Water);
    assert_eq!(paint("minecraft:seagrass"), Paint::Water);
  }

  #[test]
  fn dyes_do_not_get_mixed_up() {
    assert_eq!(color("minecraft:light_blue_wool"), rgb(0x3aafd9));
    assert_eq!(color("minecraft:blue_wool"), rgb(0x35399d));
    assert_eq!(color("minecraft:blue_ice"), rgb(0x74a7fd));
    assert_eq!(color("minecraft:red_sandstone_stairs"), rgb(0xb5611f));
    assert_eq!(color("minecraft:white_terracotta"), rgb(0xd1b2a1));
    assert_eq!(color("minecraft:dark_oak_planks"), rgb(0x432b14));
    assert_eq!(color("minecraft:black_stained_glass_pane"), rgb(0x141519));
  }

  #[test]
  fn unknown_mod_blocks_use_their_name() {
    assert_eq!(paint("mimod:palm_leaves"), Paint::Solid(LEAVES, Tint::Leaves));
    assert_eq!(color("mimod:lunar_stone"), rgb(0x7d7d7d));
    assert_eq!(color("mimod:zxcv"), rgb(0x77736e));
  }

  #[test]
  fn old_numbers_have_names() {
    assert_eq!(legacy_name(2, 0), "grass_block");
    assert_eq!(legacy_name(35, 14), "red_wool");
    assert_eq!(legacy_name(110, 0), "mycelium");
    assert_eq!(legacy_name(121, 0), "end_stone");
    assert_eq!(legacy_name(155, 0), "quartz_block");
    assert_eq!(legacy_name(174, 0), "packed_ice");
    assert_eq!(legacy_name(197, 0), "dark_oak_door");
    assert_eq!(legacy_name(9999, 0), "stone");
    for id in 0..256u16 {
      let _ = paint(&legacy_name(id, 15));
    }
  }
}
