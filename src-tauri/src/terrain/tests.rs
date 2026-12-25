use super::biomes::{Change, Weather};
use super::builds::{Guard, Where};
use super::*;
use crate::blueprint::{Block, Blueprint};
use std::io::Write;

fn tmp() -> PathBuf {
  let dir = std::env::temp_dir().join(format!("metta-terreno-{}", uuid::Uuid::new_v4()));
  std::fs::create_dir_all(&dir).unwrap();
  dir
}

/// Un juego de mentira con lo justo. `modern`: como la 26.
fn game(root: &Path, modern: bool) -> PathBuf {
  let path = root.join(if modern { "26.jar" } else { "1.21.jar" });
  let mut zip = zip::ZipWriter::new(std::fs::File::create(&path).unwrap());
  let mut put = |name: &str, v: Value| {
    zip.start_file(format!("data/minecraft/{name}.json"), zip::write::SimpleFileOptions::default()).unwrap();
    zip.write_all(v.to_string().as_bytes()).unwrap();
  };
  let targets = |a: Value, b: Value| json!([{"state": b}, {"state": a}]);
  let count = |n: Value| json!([{"type": "minecraft:count", "count": n}, {"type": "minecraft:in_square"}]);
  put("worldgen/placed_feature/ore_diamond", json!({"feature": "minecraft:ore_diamond_small", "placement": count(json!(7))}));
  put("worldgen/placed_feature/ore_diamond_large", json!({"feature": "minecraft:ore_diamond_large", "placement": [{"type": "minecraft:rarity_filter", "chance": 9}]}));
  put("worldgen/placed_feature/trees_plains", json!({"feature": "minecraft:trees_plains", "placement": count(json!({"type": "minecraft:weighted_list", "distribution": [{"data": 0, "weight": 19}, {"data": 1, "weight": 1}]}))}));
  let grass = json!([{"type": "minecraft:sheep", "weight": 12, "minCount": 4, "maxCount": 4}]);
  let monsters = json!([{"type": "minecraft:zombie", "weight": 90, "minCount": 4, "maxCount": 4}]);
  let mut plains = json!({"temperature": 0.8, "has_precipitation": true, "features": [[]]});
  if modern {
    let states = targets(json!("minecraft:diamond_ore"), json!("minecraft:deepslate_diamond_ore"));
    put("worldgen/feature/ore_diamond_small", json!({"type": "minecraft:ore", "size": 4, "targets": states}));
    put("worldgen/feature/ore_diamond_large", json!({"type": "minecraft:ore", "size": 12, "targets": states}));
    plains["effects"] = json!({"water_color": "#3f76e4"});
    plains["attributes"] = json!({"minecraft:visual/sky_color": "#78a7ff", "minecraft:gameplay/natural_mob_spawns": {"argument": {"spawn_costs": {}, "spawns_by_category": {"creature": grass, "monster": monsters}}, "modifier": "overlay"}});
  } else {
    let states = targets(json!({"Name": "minecraft:diamond_ore"}), json!({"Name": "minecraft:deepslate_diamond_ore"}));
    put("worldgen/configured_feature/ore_diamond_small", json!({"type": "minecraft:ore", "config": {"size": 4, "targets": states}}));
    put("worldgen/configured_feature/ore_diamond_large", json!({"type": "minecraft:ore", "config": {"size": 12, "targets": states}}));
    plains["effects"] = json!({"water_color": 4159204, "sky_color": 7907327, "grass_color_modifier": "swamp"});
    plains["spawners"] = json!({"creature": grass, "monster": monsters});
  }
  put("worldgen/biome/plains", plains.clone());
  put("worldgen/biome/ocean", plains.clone());
  put("worldgen/biome/nether_wastes", plains.clone());
  put("worldgen/biome/the_void", plains);
  put("tags/worldgen/biome/is_ocean", json!({"values": ["#minecraft:is_deep_ocean", "minecraft:ocean"]}));
  put("tags/worldgen/biome/is_nether", json!({"values": ["minecraft:nether_wastes"]}));
  put("worldgen/structure_set/villages", json!({"placement": {"spacing": 34, "separation": 8}, "structures": []}));
  put("worldgen/structure_set/mineshafts", json!({"placement": {"spacing": 1, "separation": 0, "frequency": 0.004}, "structures": []}));
  put("worldgen/structure_set/strongholds", json!({"placement": {"count": 128, "distance": 32, "spread": 3}, "structures": []}));
  put("worldgen/structure/swamp_hut", json!({"spawn_overrides": {"monster": {"bounding_box": "piece", "spawns": [{"type": "minecraft:witch", "weight": 1}]}}}));
  put("loot_table/chests/simple_dungeon", json!({}));
  put("loot_table/entities/blaze", json!({}));
  zip.finish().unwrap();
  path
}

fn plan() -> Plan {
  let colors = |list: &[(&str, &str)]| list.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect();
  Plan {
    amounts: BTreeMap::from([("minecraft:diamond_ore".into(), Amount { amount: 3.0, size: 2.0 }), ("trees".into(), Amount { amount: 0.0, size: 1.0 }), ("futuro_ore".into(), Amount { amount: 2.0, size: 1.0 })]),
    structures: BTreeMap::from([("villages".to_string(), 4.0), ("mineshafts".into(), 0.0)].map(|(k, v)| (format!("minecraft:{k}"), v))),
    biomes: BTreeMap::from([
      ("*".into(), Change { colors: colors(&[("sky", "#ff88aa"), ("water", "#00ff00")]), weather: Some(Weather::Snow), mobs: BTreeMap::from([("minecraft:zombie".into(), 0)]) }),
      ("minecraft:plains".into(), Change { colors: colors(&[("water", "#0000ff"), ("grass", "#123456")]), weather: None, mobs: BTreeMap::from([("minecraft:blaze".into(), 50), ("minecraft:sheep".into(), 99)]) }),
    ]),
    builds: Vec::new(),
  }
}

fn at(world: &Path, file: &str) -> Value {
  serde_json::from_slice(&std::fs::read(pack_dir(world).join("data").join(format!("{file}.json"))).unwrap_or_else(|_| panic!("falta {file}"))).unwrap()
}

#[test]
fn amounts_grow_and_shrink() {
  let scaled = |steps: Value, by: f64| {
    let mut list = steps.as_array().unwrap().clone();
    scale(&mut list, by);
    Value::Array(list)
  };
  let count = |n: i64| json!([{"type": "minecraft:count", "count": n}]);
  let rare = |n: i64| json!([{"type": "minecraft:rarity_filter", "chance": n}]);
  assert_eq!((scaled(count(7), 3.0), scaled(count(8), 0.5), scaled(count(200), 4.0)), (count(21), count(4), count(256)));
  // Una por zona, a la mitad: una de cada dos zonas.
  assert_eq!(scaled(count(1), 0.5), json!([{"type": "minecraft:rarity_filter", "chance": 2}, {"type": "minecraft:count", "count": 1}]));
  assert_eq!((scaled(rare(8), 2.0), scaled(rare(8), 0.5)), (rare(4), rare(16)));
  assert_eq!(scaled(rare(2), 8.0), json!([{"type": "minecraft:count", "count": 4}, {"type": "minecraft:rarity_filter", "chance": 1}]));
  assert_eq!(scaled(json!([]), 3.0), count(3));
  assert_eq!(scaled(count(7), 0.0)[0]["count"], 0);
  let list = json!([{"type": "minecraft:count", "count": {"type": "minecraft:weighted_list", "distribution": [{"data": 10, "weight": 9}, {"data": {"type": "minecraft:uniform", "value": {"min_inclusive": 1, "max_inclusive": 2}}, "weight": 1}]}}]);
  let big = scaled(list, 2.0);
  assert_eq!((&big[0]["count"]["distribution"][0], &big[0]["count"]["distribution"][1]["data"]["value"]), (&json!({"data": 20, "weight": 9}), &json!({"min_inclusive": 2, "max_inclusive": 4})));
}

#[test]
fn structures_get_closer_or_disappear() {
  let spread_by = |mut p: Value, by: f64| {
    spread(&mut p, by);
    p
  };
  let normal = json!({"spacing": 32, "separation": 8});
  assert_eq!(spread_by(normal.clone(), 4.0), json!({"spacing": 16, "separation": 4}));
  assert_eq!(spread_by(normal.clone(), 0.25), json!({"spacing": 64, "separation": 16}));
  assert_eq!(spread_by(normal, 0.0)["frequency"], 0.0);
  // Las minas son una zona de cada muchas: se cambia eso y no la distancia.
  assert_eq!(spread_by(json!({"spacing": 1, "separation": 0, "frequency": 0.004}), 8.0), json!({"spacing": 1, "separation": 0, "frequency": 0.032}));
  let both = spread_by(json!({"spacing": 32, "separation": 8, "frequency": 0.5}), 8.0);
  assert_eq!(both, json!({"spacing": 16, "separation": 4, "frequency": 1.0}));
  assert_eq!(spread_by(json!({"count": 128, "distance": 32}), 2.0)["count"], 256);
  for by in [16.0, 0.01] {
    let p = spread_by(json!({"spacing": 2, "separation": 1}), by);
    assert!(p["separation"].as_i64() < p["spacing"].as_i64(), "{p}");
  }
}

#[test]
fn the_whole_plan_becomes_a_pack() {
  for modern in [false, true] {
    let world = tmp();
    let mut src = Source::open(&game(&world, modern)).unwrap();
    let land = read(&mut src, Plan::default()).unwrap();
    assert_eq!(land.things.iter().map(|t| (t.id.as_str(), t.vein)).collect::<Vec<_>>(), [("minecraft:diamond_ore", 12), ("trees", 0)]);
    let places: Vec<_> = land.biomes.iter().map(|b| (b.id.as_str(), b.place)).collect();
    use biomes::Place::*;
    assert_eq!(places, [("minecraft:nether_wastes", Nether), ("minecraft:ocean", Water), ("minecraft:plains", Land)]);
    assert_eq!((land.mobs["minecraft:witch"].as_str(), land.mobs["minecraft:sheep"].as_str()), ("monster", "creature"));
    assert_eq!(land.loot, ["minecraft:chests/simple_dungeon"]);

    write(&world, &mut src, Format { data: 94 }, &plan()).unwrap();
    assert_eq!(at(&world, "minecraft/worldgen/placed_feature/ore_diamond")["placement"][0]["count"], 21);
    let veins = at(&world, &format!("minecraft/worldgen/{}/ore_diamond_large", if modern { "feature" } else { "configured_feature" }));
    assert_eq!(source::config(&veins)["size"], 24);
    assert_eq!(at(&world, "minecraft/worldgen/structure_set/villages")["placement"]["spacing"], 17);
    let plains = at(&world, "minecraft/worldgen/biome/plains");
    let ocean = at(&world, "minecraft/worldgen/biome/ocean");
    assert_eq!((&plains["temperature"], plains["effects"].get("grass_color_modifier")), (&json!(0.0), None));
    if modern {
      assert_eq!((&plains["attributes"]["minecraft:visual/sky_color"], &plains["effects"]["water_color"], &ocean["effects"]["water_color"]), (&json!("#ff88aa"), &json!("#0000ff"), &json!("#00ff00")));
      let lists = &plains["attributes"]["minecraft:gameplay/natural_mob_spawns"]["argument"]["spawns_by_category"];
      assert_eq!(lists["monster"], json!([{"type": "minecraft:blaze", "weight": 50, "count": {"type": "minecraft:uniform", "min_inclusive": 1, "max_inclusive": 3}}]));
    } else {
      assert_eq!((&plains["effects"]["sky_color"], &plains["effects"]["water_color"], &ocean["effects"]["water_color"]), (&json!(0xff88aa), &json!(0x0000ff), &json!(0x00ff00)));
      assert_eq!(plains["spawners"]["monster"], json!([{"type": "minecraft:blaze", "weight": 50, "minCount": 1, "maxCount": 3}]));
      assert_eq!(plains["spawners"]["creature"][0]["weight"], 99);
    }
    // «En todos» es el mundo normal: el Nether no se toca.
    assert!(!pack_dir(&world).join("data/minecraft/worldgen/biome/nether_wastes.json").exists());
    assert_eq!(saved(&world).amounts["minecraft:diamond_ore"], Amount { amount: 3.0, size: 2.0 });
    write(&world, &mut src, Format { data: 94 }, &Plan::default()).unwrap();
    assert!(!pack_dir(&world).exists());
    std::fs::remove_dir_all(world).unwrap();
  }
}

/// Una casita: suelo, paredes, un cofre dentro y techo. Con un patio sin techo al lado.
fn house() -> Blueprint {
  let palette: Vec<Block> = ["air", "stone", "chest[facing=north]", "structure_void"].map(|b| Block::parse(&format!("minecraft:{b}"))).into();
  let mut cells = vec![0u16; 4 * 3 * 3];
  let mut set = |x: usize, y: usize, z: usize, v: u16| cells[(y * 3 + z) * 4 + x] = v;
  for z in 0..3 {
    for x in 0..4 {
      set(x, 0, z, 1);
      if x < 3 {
        set(x, 2, z, 1);
      }
    }
  }
  set(1, 1, 1, 2);
  set(3, 2, 0, 3);
  Blueprint { name: "Mi Casita Ñoña".into(), author: String::new(), size: [4, 3, 3], palette, cells, data_version: 3000 }
}

#[test]
fn own_builds_appear_in_the_world() {
  let world = tmp();
  let mut src = Source::open(&game(&world, false)).unwrap();
  let pack = pack_dir(&world);
  let mut one = builds::add(&pack, &house(), Some(3000), BTreeSet::new()).unwrap();
  assert_eq!((one.id.as_str(), one.chests, one.size), ("mi_casita_nona", 1, [4, 3, 3]));
  assert_eq!(builds::add(&pack, &house(), None, BTreeSet::new()).unwrap().id, "mi_casita_nona_2");
  assert!(builds::add(&pack, &house(), Some(2999), BTreeSet::new()).unwrap_err().contains("más nueva"));
  one.loot = Some("minecraft:chests/simple_dungeon".into());
  one.guards = Some(vec![Guard { id: "minecraft:sheep".into(), weight: 5 }]);
  let save = |b: &OwnBuild, src: &mut Source| write(&world, src, Format { data: 94 }, &Plan { builds: vec![b.clone()], ..Plan::default() });
  save(&one, &mut src).unwrap();
  let made = Blueprint::read(&pack.join("data/metta/structure/mi_casita_nona.nbt")).unwrap();
  assert_eq!((made.size, made.at(1, 1, 1) > 0), ([4, 3, 3], true));
  let raw = crate::nbt::Document::read_file(&pack.join("data/metta/structure/mi_casita_nona.nbt")).unwrap();
  let cells: Vec<&crate::nbt::Compound> = raw.root.get("blocks").unwrap().as_list().unwrap().iter().filter_map(|t| t.as_compound()).collect();
  // 12 de suelo, 9 de techo, el cofre y el aire de la casa; ni el patio ni los huecos.
  assert_eq!(cells.len(), 12 + 9 + 9);
  assert_eq!(cells.iter().filter_map(|c| c.get("nbt")?.as_compound()?.get("LootTable")?.as_str()).collect::<Vec<_>>(), ["minecraft:chests/simple_dungeon"]);
  let s = at(&world, "metta/worldgen/structure/mi_casita_nona");
  assert_eq!((&s["biomes"], &s["terrain_adaptation"], &s["project_start_to_heightmap"]), (&json!(["minecraft:plains"]), &json!("beard_thin"), &json!("WORLD_SURFACE_WG")));
  assert_eq!((&s["spawn_overrides"]["monster"]["spawns"], &s["spawn_overrides"]["creature"]["spawns"][0]["type"]), (&json!([]), &json!("minecraft:sheep")));
  let set = at(&world, "metta/worldgen/structure_set/mi_casita_nona");
  assert_eq!((&set["placement"]["spacing"], &set["placement"]["separation"]), (&json!(28), &json!(14)));

  // El plano original sobrevive a cada guardado, y sin él se avisa.
  one.place = Where::Underground;
  one.clear = false;
  save(&one, &mut src).unwrap();
  assert!(at(&world, "metta/worldgen/structure/mi_casita_nona").get("project_start_to_heightmap").is_none());
  let other = tmp();
  builds::bring(&pack, &pack_dir(&other), &[one.clone()]).unwrap();
  assert!(pack_dir(&other).join("planos/mi_casita_nona.nbt").is_file());
  std::fs::remove_dir_all(pack.join("planos")).unwrap();
  assert!(save(&one, &mut src).unwrap_err().contains("Falta el plano"));
  assert!(pack.join("pack.mcmeta").is_file());
  for dir in [world, other] {
    std::fs::remove_dir_all(dir).unwrap();
  }
}

#[test]
fn bad_plans_are_refused() {
  let amounts = |amount: f64| Plan { amounts: BTreeMap::from([("x".into(), Amount { amount, size: 1.0 })]), ..Plan::default() };
  assert!(amounts(16.0).check().is_ok());
  for bad in [amounts(17.0), amounts(-1.0), amounts(f64::NAN)] {
    assert!(bad.check().is_err());
  }
  let one = |c: Change, id: &str| Plan { biomes: BTreeMap::from([(id.to_string(), c)]), ..Plan::default() };
  let color = |k: &str, v: &str| Change { colors: BTreeMap::from([(k.to_string(), v.to_string())]), ..Change::default() };
  assert!(one(color("sky", "#00ff00"), "*").check().is_ok());
  for bad in [one(color("sky", "rojo"), "*"), one(color("otro", "#00ff00"), "*"), one(color("sky", "#0f0"), "*"), one(Change::default(), "../x")] {
    assert!(bad.check().is_err());
  }
}

/// Mundos para que los abra el juego de verdad: METTA_JAR, METTA_WORLDS (carpetas con
/// level.dat) y METTA_DATA (formato de los datos).
#[test]
#[ignore]
fn worlds_for_the_real_game() {
  let env = |k: &str| std::env::var(k).unwrap();
  let mut src = Source::open(Path::new(&env("METTA_JAR"))).unwrap();
  let f = Format { data: env("METTA_DATA").parse().unwrap() };
  let land = read(&mut src, Plan::default()).unwrap();
  println!("{} cosas, {} estructuras, {} biomas, {} criaturas, {} cofres", land.things.len(), land.structures.len(), land.biomes.len(), land.mobs.len(), land.loot.len());
  println!("{:?}", land.things.iter().map(|t| &t.id).collect::<Vec<_>>());
  let mut worlds: Vec<PathBuf> = std::fs::read_dir(env("METTA_WORLDS")).unwrap().flatten().map(|e| e.path()).filter(|p| p.join("level.dat").is_file()).collect();
  worlds.sort();
  for (world, by) in worlds.iter().zip([0.0, 0.25, 0.5, 2.0, 5.0, 16.0]) {
    let mut p = plan();
    p.amounts = land.things.iter().map(|t| (t.id.clone(), Amount { amount: by, size: if t.vein > 0 { by } else { 1.0 } })).collect();
    p.structures = land.structures.iter().map(|s| (format!("minecraft:{}", s.id), by)).collect();
    for b in &land.biomes {
      p.biomes.insert(b.id.clone(), Change { weather: Some(if by > 1.0 { Weather::Snow } else { Weather::Dry }), mobs: land.mobs.keys().map(|m| (m.clone(), 7)).collect(), ..Change::default() });
    }
    for place in [Where::Land, Where::SeaFloor, Where::Underground, Where::Sky] {
      let taken = p.builds.iter().map(|b| b.id.clone()).collect();
      let mut b = builds::add(&pack_dir(world), &house(), None, taken).unwrap();
      b.place = place;
      b.loot = land.loot.first().cloned();
      b.guards = Some(land.mobs.keys().map(|m| Guard { id: m.clone(), weight: 3 }).collect());
      p.builds.push(b);
    }
    write(world, &mut src, f, &p).unwrap();
    println!("{} x{by}", world.display());
  }
}
