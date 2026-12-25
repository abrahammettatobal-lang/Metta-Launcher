//! Reglas del juego y ajustes de un mundo ya creado.
//!
//! Minecraft las ha guardado de tres maneras: textos en `GameRules` (hasta 1.21.10),
//! números en `game_rules` (1.21.11) y un archivo aparte (26.x).

use crate::nbt::{Compound, Document, Tag};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WorldRules {
  /// Nombres nuevos (`minecraft:keep_inventory`) en vez de `keepInventory`.
  pub modern: bool,
  /// `true`, `false` o un número, siempre como texto.
  pub rules: BTreeMap<String, String>,
  pub game_mode: Option<i64>,
  pub difficulty: Option<i64>,
  pub hardcore: Option<bool>,
  pub cheats: Option<bool>,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct RuleChanges {
  pub rules: BTreeMap<String, String>,
  pub game_mode: Option<i64>,
  pub difficulty: Option<i64>,
  pub hardcore: Option<bool>,
  pub cheats: Option<bool>,
}

const DIFFICULTIES: [&str; 4] = ["peaceful", "easy", "normal", "hard"];

fn rules_file(world: &Path) -> PathBuf {
  world.join("data/minecraft/game_rules.dat")
}

fn data(doc: &Document) -> Result<&Compound, String> {
  doc.root.get("Data").and_then(Tag::as_compound).ok_or_else(|| "El archivo del mundo está dañado.".into())
}

fn show(tag: &Tag) -> Option<String> {
  match tag {
    Tag::Byte(v) => Some((*v != 0).to_string()),
    Tag::String(s) => Some(s.clone()),
    other => other.as_i64().map(|v| v.to_string()),
  }
}

/// El valor nuevo con el mismo tipo que el antiguo; error si no encaja.
fn convert(old: &Tag, key: &str, value: &str) -> Result<Tag, String> {
  let bad = || format!("«{value}» no vale para {key}.");
  let flag = |v: &str| v.parse::<bool>().map_err(|_| bad());
  Ok(match old {
    Tag::Byte(_) => Tag::Byte(flag(value)? as i8),
    Tag::Int(_) => Tag::Int(value.parse().map_err(|_| bad())?),
    Tag::String(s) if s == "true" || s == "false" => Tag::String(flag(value)?.to_string()),
    Tag::String(s) if s.parse::<i32>().is_ok() => Tag::String(value.parse::<i32>().map_err(|_| bad())?.to_string()),
    // Reglas de mods con decimales u otros textos.
    Tag::String(s) if s.parse::<f64>().is_ok() => {
      value.parse::<f64>().map_err(|_| bad())?;
      Tag::String(value.into())
    }
    _ => return Err(bad()),
  })
}

fn collect(from: &Compound) -> BTreeMap<String, String> {
  from.entries().filter_map(|(k, v)| Some((k.to_string(), show(v)?))).collect()
}

fn apply(to: &mut Compound, changes: &BTreeMap<String, String>) -> Result<(), String> {
  for (key, value) in changes {
    let old = to.get(key).ok_or_else(|| format!("Este mundo no tiene la regla {key}."))?;
    let next = convert(old, key, value)?;
    to.set(key, next);
  }
  Ok(())
}

pub fn read(world: &Path) -> Result<WorldRules, String> {
  let doc = Document::read_file(&world.join("level.dat"))?;
  let data = data(&doc)?;
  let grouped = data.get("difficulty_settings").and_then(Tag::as_compound);
  let mut out = WorldRules {
    game_mode: data.get("GameType").and_then(Tag::as_i64),
    difficulty: data.get("Difficulty").and_then(Tag::as_i64).or_else(|| {
      let name = grouped?.get("difficulty")?.as_str()?;
      DIFFICULTIES.iter().position(|d| *d == name).map(|i| i as i64)
    }),
    hardcore: data.get("hardcore").or_else(|| grouped?.get("hardcore")).and_then(Tag::as_bool),
    cheats: data.get("allowCommands").and_then(Tag::as_bool),
    ..Default::default()
  };
  if let Some(old) = data.get("GameRules").and_then(Tag::as_compound) {
    out.rules = collect(old);
  } else if let Some(new) = data.get("game_rules").and_then(Tag::as_compound) {
    out.modern = true;
    out.rules = collect(new);
  } else if rules_file(world).is_file() {
    out.modern = true;
    let doc = Document::read_file(&rules_file(world))?;
    out.rules = doc.root.get("data").and_then(Tag::as_compound).map(collect).unwrap_or_default();
  }
  Ok(out)
}

/// El modo de juego se guarda también en cada jugador, y es el que manda al entrar.
fn set_player_mode(world: &Path, data: &mut Compound, mode: i64) -> Result<Option<(PathBuf, Document)>, String> {
  if let Some(player) = data.get_mut("Player").and_then(Tag::as_compound_mut) {
    player.set("playerGameType", Tag::Int(mode as i32));
    return Ok(None);
  }
  let Some(Tag::IntArray(id)) = data.get("singleplayer_uuid") else {
    return Ok(None);
  };
  let bytes: Vec<u8> = id.iter().flat_map(|v| v.to_be_bytes()).collect();
  let Ok(uuid) = uuid::Uuid::from_slice(&bytes) else {
    return Ok(None);
  };
  let file = world.join(format!("players/data/{uuid}.dat"));
  if !file.is_file() {
    return Ok(None);
  }
  let mut doc = Document::read_file(&file)?;
  doc.root.set("playerGameType", Tag::Int(mode as i32));
  Ok(Some((file, doc)))
}

pub fn write(world: &Path, changes: &RuleChanges) -> Result<(), String> {
  let level = world.join("level.dat");
  let mut doc = Document::read_file(&level)?;
  data(&doc)?;
  let data = doc.root.get_mut("Data").and_then(Tag::as_compound_mut).ok_or("El archivo del mundo está dañado.")?;

  // Primero se prepara todo; si algo no encaja no se escribe nada.
  let mut extra: Vec<(PathBuf, Document)> = Vec::new();
  if !changes.rules.is_empty() {
    let key = ["GameRules", "game_rules"].into_iter().find(|k| data.get(k).is_some());
    if let Some(inside) = key.and_then(|k| data.get_mut(k)).and_then(Tag::as_compound_mut) {
      apply(inside, &changes.rules)?;
    } else {
      let mut file = Document::read_file(&rules_file(world))
        .map_err(|_| "Este mundo no guarda reglas todavía: ábrelo una vez en el juego.".to_string())?;
      let inside = file.root.get_mut("data").and_then(Tag::as_compound_mut).ok_or("Las reglas del mundo están dañadas.")?;
      apply(inside, &changes.rules)?;
      extra.push((rules_file(world), file));
    }
  }
  if let Some(mode) = changes.game_mode {
    if !(0..=3).contains(&mode) {
      return Err("Modo de juego no válido.".into());
    }
    data.set("GameType", Tag::Int(mode as i32));
    extra.extend(set_player_mode(world, data, mode)?);
  }
  if let Some(cheats) = changes.cheats {
    data.set("allowCommands", Tag::Byte(cheats as i8));
  }
  let grouped = data.get("difficulty_settings").is_some();
  if let Some(level) = changes.difficulty {
    let name = usize::try_from(level).ok().and_then(|i| DIFFICULTIES.get(i)).ok_or("Dificultad no válida.")?;
    match data.get_mut("difficulty_settings").and_then(Tag::as_compound_mut) {
      Some(g) => g.set("difficulty", Tag::String((*name).into())),
      None => data.set("Difficulty", Tag::Byte(level as i8)),
    }
  }
  if let Some(hardcore) = changes.hardcore {
    let target = if grouped { data.get_mut("difficulty_settings").and_then(Tag::as_compound_mut) } else { Some(data) };
    if let Some(target) = target {
      target.set("hardcore", Tag::Byte(hardcore as i8));
    }
  }
  for (path, file) in &extra {
    file.write_file(path, true)?;
  }
  doc.write_file(&level, true)
}

#[cfg(test)]
mod tests {
  use super::*;

  fn compound(entries: Vec<(&str, Tag)>) -> Compound {
    let mut c = Compound::new();
    for (k, v) in entries {
      c.set(k, v);
    }
    c
  }

  fn save(path: &Path, key: &str, inside: Compound) {
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    let mut doc = Document { name: String::new(), root: Compound::new() };
    doc.root.set(key, Tag::Compound(inside));
    doc.write_file(path, true).unwrap();
  }

  fn world() -> PathBuf {
    std::env::temp_dir().join(format!("metta-rules-{}", uuid::Uuid::new_v4()))
  }

  fn changes(rules: &[(&str, &str)]) -> RuleChanges {
    RuleChanges { rules: rules.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect(), ..Default::default() }
  }

  #[test]
  fn classic_worlds_keep_rules_as_text() {
    let w = world();
    let rules = compound(vec![("keepInventory", Tag::String("false".into())), ("randomTickSpeed", Tag::String("3".into()))]);
    let player = compound(vec![("playerGameType", Tag::Int(0)), ("Health", Tag::Float(7.5))]);
    save(
      &w.join("level.dat"),
      "Data",
      compound(vec![
        ("GameRules", Tag::Compound(rules)),
        ("Player", Tag::Compound(player)),
        ("GameType", Tag::Int(0)),
        ("Difficulty", Tag::Byte(1)),
        ("hardcore", Tag::Byte(1)),
        ("LevelName", Tag::String("Ñu".into())),
      ]),
    );
    let mut c = changes(&[("keepInventory", "true"), ("randomTickSpeed", "10")]);
    (c.game_mode, c.difficulty, c.hardcore, c.cheats) = (Some(1), Some(3), Some(false), Some(true));
    write(&w, &c).unwrap();
    let r = read(&w).unwrap();
    assert!(!r.modern && r.rules["keepInventory"] == "true" && r.rules["randomTickSpeed"] == "10");
    assert_eq!((r.game_mode, r.difficulty, r.hardcore, r.cheats), (Some(1), Some(3), Some(false), Some(true)));
    let doc = Document::read_file(&w.join("level.dat")).unwrap();
    assert_eq!(doc.root.path(&["Data", "Player", "playerGameType"]), Some(&Tag::Int(1)));
    assert_eq!(doc.root.path(&["Data", "Player", "Health"]), Some(&Tag::Float(7.5)));
    assert_eq!(doc.root.path(&["Data", "LevelName"]).and_then(Tag::as_str), Some("Ñu"));
    std::fs::remove_dir_all(w).unwrap();
  }

  #[test]
  fn newest_worlds_use_separate_files() {
    let w = world();
    let settings = compound(vec![("difficulty", Tag::String("easy".into())), ("hardcore", Tag::Byte(0))]);
    save(
      &w.join("level.dat"),
      "Data",
      compound(vec![
        ("difficulty_settings", Tag::Compound(settings)),
        ("GameType", Tag::Int(0)),
        ("singleplayer_uuid", Tag::IntArray(vec![0, 0, 0, 1])),
      ]),
    );
    let rules = compound(vec![("minecraft:keep_inventory", Tag::Byte(0)), ("minecraft:random_tick_speed", Tag::Int(3))]);
    save(&rules_file(&w), "data", rules);
    let player = w.join("players/data/00000000-0000-0000-0000-000000000001.dat");
    save(&player, "x", Compound::new());
    let mut c = changes(&[("minecraft:keep_inventory", "true"), ("minecraft:random_tick_speed", "0")]);
    (c.game_mode, c.difficulty, c.hardcore) = (Some(1), Some(0), Some(true));
    write(&w, &c).unwrap();
    let r = read(&w).unwrap();
    assert!(r.modern && r.rules["minecraft:keep_inventory"] == "true" && r.rules["minecraft:random_tick_speed"] == "0");
    assert_eq!((r.difficulty, r.hardcore), (Some(0), Some(true)));
    assert_eq!(Document::read_file(&player).unwrap().root.get("playerGameType"), Some(&Tag::Int(1)));
    std::fs::remove_dir_all(w).unwrap();
  }

  #[test]
  fn a_wrong_value_changes_nothing() {
    let w = world();
    let rules = compound(vec![("minecraft:pvp", Tag::Byte(1)), ("minecraft:random_tick_speed", Tag::Int(3))]);
    save(&w.join("level.dat"), "Data", compound(vec![("game_rules", Tag::Compound(rules))]));
    let before = std::fs::read(w.join("level.dat")).unwrap();
    for bad in [("minecraft:pvp", "2"), ("minecraft:random_tick_speed", "muchos"), ("minecraft:no_existe", "true")] {
      assert!(write(&w, &changes(&[bad])).is_err(), "{bad:?}");
    }
    let mut c = changes(&[]);
    c.difficulty = Some(9);
    assert!(write(&w, &c).is_err());
    assert_eq!(std::fs::read(w.join("level.dat")).unwrap(), before);
    std::fs::remove_dir_all(w).unwrap();
  }

  /// Lee mundos de verdad sin tocarlos: `METTA_WORLDS=carpeta cargo test -- --ignored live_rules`.
  #[test]
  #[ignore]
  fn live_rules() {
    let root = PathBuf::from(std::env::var("METTA_WORLDS").unwrap());
    for instance in std::fs::read_dir(root).unwrap().flatten() {
      for w in std::fs::read_dir(instance.path().join("saves")).into_iter().flatten().flatten() {
        let Ok(r) = read(&w.path()) else { continue };
        println!("{} reglas, nuevas={}, modo={:?} dif={:?} hc={:?}", r.rules.len(), r.modern, r.game_mode, r.difficulty, r.hardcore);
        // Escribirlo otra vez en una copia tiene que dar lo mismo.
        let copy = world();
        crate::paths::copy_tree(&w.path().join("data"), &copy.join("data")).ok();
        std::fs::create_dir_all(&copy).unwrap();
        std::fs::copy(w.path().join("level.dat"), copy.join("level.dat")).unwrap();
        write(&copy, &RuleChanges { rules: r.rules.clone(), ..Default::default() }).unwrap();
        assert_eq!(read(&copy).unwrap(), r);
        std::fs::remove_dir_all(copy).unwrap();
      }
    }
  }
}
