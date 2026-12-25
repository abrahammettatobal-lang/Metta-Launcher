//! Crea mundos a medida desde fuera del juego: planos por capas, de un solo bioma,
//! inundados, con un mar de lava…
//!
//! Se escribe el `level.dat` que dejaría Minecraft al crearlo, sin terreno todavía:
//! lo genera él al entrar. Si el terreno cambia, va en un paquete de datos del mundo
//! hecho a partir del que trae esa versión.

use crate::nbt::{Compound, Document, Tag};
use crate::respack::from_jar;
use crate::worldpack::{self, jar_of, valid_id, Format};
use crate::{gamefiles, resolve_under_launcher_root, worlds, AppState};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::Path;
use tauri::State;

type Result<T> = std::result::Result<T, String>;

const PACK: &str = "metta-terreno";
/// Con esta versión (1.21.11) cambiaron las reglas. Las siguientes ya reparten el mundo
/// en varios archivos: se les da así y ellas lo pasan a su manera.
const NEW_RULES: i64 = 4671;

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
pub struct Layer {
  pub block: String,
  pub height: u32,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Sea {
  pub level: i32,
  /// `water`, `lava` o `air`.
  pub fluid: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartRule {
  pub legacy: String,
  pub modern: String,
  pub value: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewWorld {
  pub name: String,
  /// Un número o un texto cualquiera, como en el juego; vacío, al azar.
  pub seed: String,
  pub mode: i32,
  pub difficulty: i8,
  pub hardcore: bool,
  pub cheats: bool,
  pub structures: bool,
  pub bonus_chest: bool,
  /// `normal`, `large`, `amplified`, `islands` o `flat`.
  pub land: String,
  /// Todo el mundo del mismo bioma.
  #[serde(default)]
  pub biome: Option<String>,
  /// De abajo arriba, para `flat`.
  #[serde(default)]
  pub layers: Vec<Layer>,
  /// Árboles, flores y minerales en un mundo plano.
  #[serde(default)]
  pub decorated: bool,
  #[serde(default)]
  pub sea: Option<Sea>,
  /// De qué está hecha la tierra en vez de piedra.
  #[serde(default)]
  pub stone: Option<String>,
  #[serde(default)]
  pub rules: Vec<StartRule>,
}

/// La semilla de un texto, igual que la calcula el juego.
fn seed(text: &str) -> i64 {
  let text = text.trim();
  if text.is_empty() {
    // Las dos mitades juntas: cada una lleva algunos bits que son siempre iguales.
    let (a, b) = uuid::Uuid::new_v4().as_u64_pair();
    return (a.rotate_left(32) ^ b) as i64;
  }
  text.parse().unwrap_or_else(|_| text.encode_utf16().fold(0i32, |h, c| h.wrapping_mul(31).wrapping_add(i32::from(c))).into())
}

fn nbt(v: &Value) -> Tag {
  match v {
    Value::Bool(b) => Tag::Byte(*b as i8),
    Value::Number(n) => n.as_i64().and_then(|n| i32::try_from(n).ok()).map_or_else(|| Tag::Double(n.as_f64().unwrap_or(0.0)), Tag::Int),
    Value::String(s) => Tag::String(s.clone()),
    Value::Array(a) => Tag::List(a.iter().map(nbt).collect()),
    Value::Object(o) => Tag::Compound(compound(o.iter().map(|(k, v)| (k.as_str(), nbt(v))))),
    Value::Null => Tag::Byte(0),
  }
}

fn compound<'a>(entries: impl IntoIterator<Item = (&'a str, Tag)>) -> Compound {
  let mut out = Compound::new();
  for (k, v) in entries {
    out.set(k, v);
  }
  out
}

fn check(w: &NewWorld) -> Result<()> {
  if w.name.trim().is_empty() {
    return Err("Ponle un nombre al mundo.".into());
  }
  if !(0..=3).contains(&w.mode) || !(0..=3).contains(&w.difficulty) {
    return Err("Ese modo de juego no existe.".into());
  }
  let block = |id: &str| valid_id(id) && !id.starts_with('#');
  if w.biome.as_deref().is_some_and(|b| !block(b)) || w.stone.as_deref().is_some_and(|b| !block(b)) || !w.layers.iter().all(|l| block(&l.block)) {
    return Err("Hay un bloque o un bioma que no existe.".into());
  }
  if w.land == "flat" && w.layers.iter().any(|l| l.height == 0) || w.layers.iter().map(|l| u64::from(l.height)).sum::<u64>() > 384 {
    return Err("Las capas tienen que sumar 384 bloques o menos.".into());
  }
  if w.sea.as_ref().is_some_and(|s| !(-64..=300).contains(&s.level) || !matches!(s.fluid.as_str(), "water" | "lava" | "air")) {
    return Err("El mar no puede llegar tan alto.".into());
  }
  Ok(())
}

/// El terreno que trae el juego con lo que se ha cambiado; `None` si no cambia nada.
fn terrain(w: &NewWorld, jar: &Path) -> Result<Option<Value>> {
  if w.land == "flat" || (w.sea.is_none() && w.stone.is_none()) {
    return Ok(None);
  }
  let raw = from_jar(jar, &format!("data/minecraft/worldgen/noise_settings/{}.json", settings(&w.land)?)).ok_or("Esta versión del juego no permite cambiar el terreno.")?;
  let mut out: Value = serde_json::from_slice(&raw).map_err(|e| e.to_string())?;
  if let Some(sea) = &w.sea {
    out["sea_level"] = json!(sea.level);
    out["default_fluid"] = if sea.fluid == "air" { json!({"Name": "minecraft:air"}) } else { json!({"Name": format!("minecraft:{}", sea.fluid), "Properties": {"level": "0"}}) };
  }
  if let Some(stone) = &w.stone {
    out["default_block"] = json!({"Name": stone});
  }
  Ok(Some(out))
}

fn settings(land: &str) -> Result<&'static str> {
  Ok(match land {
    "normal" => "overworld",
    "large" => "large_biomes",
    "amplified" => "amplified",
    "islands" => "floating_islands",
    _ => return Err("Ese tipo de mundo no existe.".into()),
  })
}

fn overworld(w: &NewWorld, own_terrain: bool) -> Result<Value> {
  if w.land == "flat" {
    return Ok(json!({"type": "minecraft:overworld", "generator": {"type": "minecraft:flat", "settings": {
      "biome": w.biome.as_deref().unwrap_or("minecraft:plains"), "features": w.decorated, "lakes": false,
      "layers": w.layers.iter().map(|l| json!({"block": l.block, "height": l.height})).collect::<Vec<_>>(),
      "structure_overrides": if w.structures { json!(["minecraft:strongholds", "minecraft:villages"]) } else { json!([]) },
    }}}));
  }
  let source = match &w.biome {
    Some(b) => json!({"type": "minecraft:fixed", "biome": b}),
    None => json!({"type": "minecraft:multi_noise", "preset": "minecraft:overworld"}),
  };
  let settings = if own_terrain { "metta:terreno".to_string() } else { format!("minecraft:{}", settings(&w.land)?) };
  Ok(json!({"type": "minecraft:overworld", "generator": {"type": "minecraft:noise", "settings": settings, "biome_source": source}}))
}

fn level(w: &NewWorld, own_terrain: bool, version: (i64, &str), now: i64) -> Result<Document> {
  let dimensions = json!({
    "minecraft:overworld": overworld(w, own_terrain)?,
    "minecraft:the_nether": {"type": "minecraft:the_nether", "generator": {"type": "minecraft:noise", "settings": "minecraft:nether", "biome_source": {"type": "minecraft:multi_noise", "preset": "minecraft:nether"}}},
    "minecraft:the_end": {"type": "minecraft:the_end", "generator": {"type": "minecraft:noise", "settings": "minecraft:end", "biome_source": {"type": "minecraft:the_end"}}},
  });
  let (age, name) = if version.0 > NEW_RULES { (NEW_RULES, "1.21.11") } else { version };
  let flag = |b: bool| Tag::Byte(b as i8);
  let mut packs = vec![Tag::String("vanilla".into())];
  if own_terrain {
    packs.push(Tag::String(format!("file/{PACK}")));
  }
  let mut data = compound([
    ("LevelName", Tag::String(w.name.trim().into())),
    ("DataVersion", Tag::Int(age as i32)),
    ("Version", Tag::Compound(compound([("Id", Tag::Int(age as i32)), ("Name", Tag::String(name.into())), ("Series", Tag::String("main".into())), ("Snapshot", Tag::Byte(0))]))),
    ("version", Tag::Int(19133)),
    ("GameType", Tag::Int(w.mode)),
    // En extremo siempre es difícil.
    ("Difficulty", Tag::Byte(if w.hardcore { 3 } else { w.difficulty })),
    ("DifficultyLocked", flag(false)),
    ("hardcore", flag(w.hardcore)),
    ("allowCommands", flag(w.cheats)),
    // Así, al entrar, el juego busca dónde aparecer y pone el cofre.
    ("initialized", flag(false)),
    ("LastPlayed", Tag::Long(now)),
    ("Time", Tag::Long(0)),
    ("DayTime", Tag::Long(0)),
    ("DragonFight", Tag::Compound(compound([("NeedsStateScanning", flag(true)), ("DragonKilled", flag(false)), ("PreviouslyKilled", flag(false))]))),
    ("DataPacks", Tag::Compound(compound([("Enabled", Tag::List(packs)), ("Disabled", Tag::List(Vec::new()))]))),
    (
      "WorldGenSettings",
      Tag::Compound(compound([("seed", Tag::Long(seed(&w.seed))), ("generate_features", flag(w.structures)), ("bonus_chest", flag(w.bonus_chest)), ("dimensions", nbt(&dimensions))])),
    ),
  ]);
  if !w.rules.is_empty() {
    if age >= NEW_RULES {
      data.set("game_rules", Tag::Compound(compound(w.rules.iter().map(|r| (r.modern.as_str(), flag(r.value))))));
    } else {
      data.set("GameRules", Tag::Compound(compound(w.rules.iter().map(|r| (r.legacy.as_str(), Tag::String(r.value.to_string()))))));
    }
  }
  Ok(Document { name: String::new(), root: compound([("Data", Tag::Compound(data))]) })
}

/// Devuelve la carpeta del mundo creado.
fn create(saves: &Path, w: &NewWorld, jar: &Path, f: Format, version: (i64, &str), now: i64) -> Result<String> {
  check(w)?;
  let land = terrain(w, jar)?;
  let doc = level(w, land.is_some(), version, now)?;
  std::fs::create_dir_all(saves).map_err(|e| e.to_string())?;
  let dir = worlds::free_path(saves, &worlds::folder_from_name(w.name.trim()));
  let folder = dir.file_name().unwrap_or_default().to_string_lossy().to_string();
  let result = std::fs::create_dir(&dir).map_err(|e| format!("No se pudo crear la carpeta del mundo: {e}")).and_then(|_| {
    if let Some(land) = &land {
      worldpack::replace(&dir, PACK, false, |part| {
        worldpack::put(&part.join("pack.mcmeta"), &json!({"pack": f.meta("El terreno de este mundo, hecho con Metta Launcher")}))?;
        worldpack::put(&part.join("data/metta/worldgen/noise_settings/terreno.json"), land)
      })?;
    }
    doc.write_file(&dir.join("level.dat"), true)
  });
  if result.is_err() {
    let _ = std::fs::remove_dir_all(&dir);
  }
  result.map(|_| folder)
}

#[derive(Serialize)]
pub struct WorldChoices {
  biomes: Vec<String>,
  /// Los tipos de mundo que existen en esa versión.
  lands: Vec<&'static str>,
}

#[tauri::command(async)]
pub fn world_new_choices(state: State<'_, AppState>, version: String) -> Result<WorldChoices> {
  let (jar, f) = jar_of(&state, &version)?;
  if f.data < 10 {
    return Err("Los mundos a medida funcionan a partir de Minecraft 1.19.".into());
  }
  let zip = gamefiles::open_jar(&jar).ok_or("No se pueden leer los archivos del juego.")?;
  let list = |at: &str| -> Vec<String> { zip.file_names().filter_map(|n| Some(n.strip_prefix(at)?.strip_suffix(".json")?.to_string())).collect() };
  let mut biomes: Vec<String> = list("data/minecraft/worldgen/biome/").into_iter().map(|b| format!("minecraft:{b}")).collect();
  biomes.sort();
  let known = list("data/minecraft/worldgen/noise_settings/");
  let lands = ["normal", "large", "amplified", "islands"].into_iter().filter(|l| settings(l).is_ok_and(|s| known.iter().any(|k| k == s))).chain(["flat"]).collect();
  Ok(WorldChoices { biomes, lands })
}

#[tauri::command(async)]
pub fn world_new(state: State<'_, AppState>, instance_path: String, version: String, world: NewWorld) -> Result<String> {
  let (jar, f) = jar_of(&state, &version)?;
  let age = crate::gamedata::versions(&crate::launcher_root_path(&state.db)).into_iter().find(|v| v.1 == version).map(|v| v.0).unwrap_or(NEW_RULES);
  let saves = resolve_under_launcher_root(&state.db, &instance_path)?.join("saves");
  create(&saves, &world, &jar, f, (age, &version), chrono::Utc::now().timestamp_millis())
}

#[cfg(test)]
mod tests {
  use super::*;
  use crate::respack::fixture;

  fn plain(land: &str) -> NewWorld {
    NewWorld {
      name: "Mi: mundo".into(),
      seed: "hola".into(),
      mode: 0,
      difficulty: 2,
      hardcore: false,
      cheats: true,
      structures: true,
      bonus_chest: false,
      land: land.into(),
      biome: None,
      layers: vec![],
      decorated: false,
      sea: None,
      stone: None,
      rules: vec![StartRule { legacy: "keepInventory".into(), modern: "minecraft:keep_inventory".into(), value: true }],
    }
  }

  #[test]
  fn seeds_match_the_game() {
    // Los mismos números que da `"hola".hashCode()` en Java.
    assert_eq!((seed("hola"), seed(" 42 "), seed("-7")), (3208380, 42, -7));
    assert_eq!(seed("polygenelubricants"), i64::from(i32::MIN));
    assert_ne!(seed(""), seed(""));
    let many: Vec<i64> = (0..64).map(|_| seed("")).collect();
    assert!(many.iter().any(|s| *s > 0) && many.iter().any(|s| *s < 0));
  }

  #[test]
  fn writes_a_world_the_launcher_itself_can_read() {
    let root = fixture::temp("mundo");
    let noise = br#"{"sea_level":63,"default_fluid":{"Name":"minecraft:water"},"default_block":{"Name":"minecraft:stone"},"noise_router":{"x":0.5}}"#;
    let game = fixture::game(&root, "1.21.11", &[("data/minecraft/worldgen/noise_settings/overworld.json", noise)], &[]);
    let saves = root.join("inst/saves");
    let make = |w: &NewWorld, age| create(&saves, w, &game.jar, Format { data: 94 }, (age, "1.21.11"), 5).unwrap();
    let folder = make(&plain("normal"), 4671);
    assert!(!saves.join(&folder).join("datapacks").exists());
    assert_ne!(make(&plain("normal"), 4671), folder);
    let info = worlds::list(&root.join("inst")).unwrap();
    assert!(info.iter().all(|i| !i.damaged && i.name == "Mi: mundo" && i.cheats && i.seed.as_deref() == Some("3208380")));

    let lava = NewWorld { sea: Some(Sea { level: 80, fluid: "lava".into() }), stone: Some("minecraft:netherrack".into()), ..plain("normal") };
    let dir = saves.join(make(&lava, 4671));
    let land: Value = serde_json::from_slice(&std::fs::read(dir.join("datapacks/metta-terreno/data/metta/worldgen/noise_settings/terreno.json")).unwrap()).unwrap();
    assert_eq!((&land["sea_level"], &land["default_fluid"]["Name"], &land["default_block"]["Name"], &land["noise_router"]["x"]), (&json!(80), &json!("minecraft:lava"), &json!("minecraft:netherrack"), &json!(0.5)));
    let doc = Document::read_file(&dir.join("level.dat")).unwrap();
    let get = |p: &[&str]| doc.root.path(p).cloned();
    assert_eq!(get(&["Data", "WorldGenSettings", "dimensions", "minecraft:overworld", "generator", "settings"]), Some(Tag::String("metta:terreno".into())));
    assert_eq!(get(&["Data", "game_rules", "minecraft:keep_inventory"]), Some(Tag::Byte(1)));

    // Una versión posterior recibe el formato que sabe convertir; una anterior, el suyo.
    let later = Document::read_file(&saves.join(make(&plain("normal"), 4790)).join("level.dat")).unwrap();
    assert_eq!(later.root.path(&["Data", "DataVersion"]), Some(&Tag::Int(4671)));
    let before = Document::read_file(&saves.join(make(&plain("normal"), 3465)).join("level.dat")).unwrap();
    assert_eq!(before.root.path(&["Data", "GameRules", "keepInventory"]), Some(&Tag::String("true".into())));
    std::fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn refuses_impossible_worlds() {
    let bad = |w: NewWorld| check(&w).is_err();
    let layer = |h| vec![Layer { block: "minecraft:stone".into(), height: h }];
    assert!(check(&NewWorld { layers: layer(384), ..plain("flat") }).is_ok());
    assert!(bad(NewWorld { layers: layer(385), ..plain("flat") }) && bad(NewWorld { layers: layer(0), ..plain("flat") }));
    assert!(bad(NewWorld { name: " ".into(), ..plain("normal") }) && bad(NewWorld { biome: Some("#a:b".into()), ..plain("normal") }));
    assert!(bad(NewWorld { sea: Some(Sea { level: 999, fluid: "water".into() }), ..plain("normal") }));
    assert!(overworld(&plain("raro"), false).is_err());
  }

  /// Un mundo de cada, para que los lea el propio juego.
  #[test]
  #[ignore]
  fn worlds_for_the_real_game() {
    let (jar, out) = (std::path::PathBuf::from(std::env::var("METTA_JAR").unwrap()), std::path::PathBuf::from(std::env::var("METTA_OUT").unwrap()));
    let f = worldpack::format_of(&jar).unwrap();
    let layers = vec![Layer { block: "minecraft:bedrock".into(), height: 1 }, Layer { block: "minecraft:glass".into(), height: 9 }];
    for w in [
      plain("normal"), plain("large"), plain("amplified"), plain("islands"), NewWorld { layers, decorated: true, ..plain("flat") },
      NewWorld { biome: Some("minecraft:the_void".into()), structures: false, decorated: true, ..plain("flat") }, NewWorld { biome: Some("minecraft:cherry_grove".into()), ..plain("normal") },
      NewWorld { sea: Some(Sea { level: 100, fluid: "lava".into() }), stone: Some("minecraft:deepslate".into()), ..plain("amplified") }, NewWorld { sea: Some(Sea { level: -64, fluid: "air".into() }), hardcore: true, ..plain("normal") },
    ] {
      create(&out, &w, &jar, f, (4671, "1.21.11"), 1_700_000_000_000).unwrap();
    }
  }
}
