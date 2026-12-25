//! Logros y estadísticas de cada jugador de un mundo.

use crate::gamedata::{self, Files};
use crate::{gamefiles, launcher_root_path, players, resolve_under_launcher_root, AppState};
use serde::Serialize;
use serde_json::{Map, Value};
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use tauri::State;

type Result<T> = std::result::Result<T, String>;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Advancement {
  /// `story/mine_diamond`
  pub id: String,
  pub parent: Option<String>,
  pub title: String,
  pub description: String,
  pub icon: String,
  /// `task`, `goal` o `challenge`.
  pub frame: String,
  pub hidden: bool,
  /// Hay que cumplir algo de cada grupo.
  pub needs: Vec<Vec<String>>,
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Reached {
  pub done: bool,
  /// Cuándo se avanzó por última vez.
  pub date: Option<String>,
  pub got: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayerProgress {
  pub uuid: String,
  pub name: Option<String>,
  pub advancements: BTreeMap<String, Reached>,
  /// `minecraft:mined` → `minecraft:stone` → 120
  pub stats: BTreeMap<String, BTreeMap<String, i64>>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
  /// Vacío si no hay ninguna versión descargada con logros.
  pub advancements: Vec<Advancement>,
  pub players: Vec<PlayerProgress>,
}

fn text(v: &Value, lang: &Map<String, Value>) -> String {
  match v {
    Value::String(s) => s.clone(),
    Value::Array(a) => a.iter().map(|v| text(v, lang)).collect(),
    Value::Object(o) => {
      let key = o.get("translate").and_then(Value::as_str);
      let own = key.and_then(|k| lang.get(k)?.as_str()).or(o.get("fallback").and_then(Value::as_str)).or(o.get("text").and_then(Value::as_str)).or(key);
      own.unwrap_or_default().to_string() + &o.get("extra").map(|v| text(v, lang)).unwrap_or_default()
    }
    _ => String::new(),
  }
}

fn definition(id: &str, v: &Value, lang: &Map<String, Value>) -> Option<Advancement> {
  let d = v.get("display")?;
  let icon = &d["icon"];
  let criteria = v["criteria"].as_object()?;
  let needs: Vec<Vec<String>> = match v["requirements"].as_array() {
    Some(r) => r.iter().filter_map(|g| Some(g.as_array()?.iter().filter_map(|c| Some(c.as_str()?.to_string())).collect())).collect(),
    // Sin decir nada, hacen falta todos.
    None => criteria.keys().map(|k| vec![k.clone()]).collect(),
  };
  Some(Advancement {
    id: id.into(),
    parent: v["parent"].as_str().map(|p| p.trim_start_matches("minecraft:").to_string()),
    title: text(&d["title"], lang),
    description: text(&d["description"], lang),
    icon: icon["id"].as_str().or(icon["item"].as_str()).unwrap_or_default().to_string(),
    frame: d["frame"].as_str().unwrap_or("task").into(),
    hidden: d["hidden"].as_bool().unwrap_or(false),
    needs,
  })
}

/// En el orden en que se consiguen: cada uno detrás del que lo abre.
fn definitions(files: &Files, lang: &Map<String, Value>) -> Vec<Advancement> {
  let all: Vec<Advancement> = files.within(&["advancement", "advancements"]).into_iter().filter_map(|(id, v)| definition(id, v, lang)).collect();
  fn add(all: &[Advancement], parent: Option<&str>, out: &mut Vec<Advancement>, seen: &mut BTreeSet<String>) {
    for a in all.iter().filter(|a| a.parent.as_deref() == parent) {
      if seen.insert(a.id.clone()) {
        out.push(a.clone());
        add(all, Some(&a.id), out, seen);
      }
    }
  }
  let (mut out, mut seen) = (Vec::new(), BTreeSet::new());
  add(&all, None, &mut out, &mut seen);
  out
}

fn json(path: &Path) -> Option<Value> {
  serde_json::from_slice(&std::fs::read(path).ok()?).ok()
}

fn reached(v: &Value) -> Reached {
  let criteria = v["criteria"].as_object();
  Reached {
    done: v["done"].as_bool().unwrap_or(false),
    // `2026-12-07 18:58:49 -0600`: el orden de las letras es el del tiempo.
    date: criteria.and_then(|c| c.values().filter_map(Value::as_str).max()).map(String::from),
    got: criteria.map(|c| c.keys().cloned().collect()).unwrap_or_default(),
  }
}

fn stats(v: &Value) -> BTreeMap<String, BTreeMap<String, i64>> {
  let mut out: BTreeMap<String, BTreeMap<String, i64>> = BTreeMap::new();
  for (kind, list) in v["stats"].as_object().into_iter().flatten() {
    let list = list.as_object().into_iter().flatten().filter_map(|(k, n)| {
      // Antes de la 1.17 el tiempo jugado se llamaba «play_one_minute», aunque ya iba en ticks.
      let k = if k == "minecraft:play_one_minute" { "minecraft:play_time" } else { k };
      Some((k.to_string(), n.as_i64()?))
    });
    out.entry(kind.clone()).or_default().extend(list);
  }
  out
}

fn read_players(world: &Path) -> Vec<PlayerProgress> {
  let names = players::known_names(world);
  // Desde la 26.x van dentro de «players».
  let folder = |name: &str| -> PathBuf {
    let new = world.join("players").join(name);
    if new.is_dir() { new } else { world.join(name) }
  };
  let (adv, st) = (folder("advancements"), folder("stats"));
  let ids: BTreeSet<String> = [&adv, &st]
    .into_iter()
    .flat_map(|d| std::fs::read_dir(d).into_iter().flatten().flatten())
    .filter_map(|e| e.file_name().to_str()?.strip_suffix(".json").map(String::from))
    .collect();
  let mut out: Vec<PlayerProgress> = ids
    .into_iter()
    .map(|uuid| {
      let file = format!("{uuid}.json");
      let all = json(&adv.join(&file)).unwrap_or_default();
      let advancements = all
        .as_object()
        .into_iter()
        .flatten()
        .filter(|(k, v)| v.is_object() && !k.contains("recipes/"))
        .map(|(k, v)| (k.trim_start_matches("minecraft:").to_string(), reached(v)))
        .collect();
      PlayerProgress { name: names.get(&uuid.to_lowercase()).cloned(), uuid, advancements, stats: json(&st.join(&file)).map(|v| stats(&v)).unwrap_or_default() }
    })
    .collect();
  let played = |p: &PlayerProgress| p.stats.get("minecraft:custom").and_then(|s| s.get("minecraft:play_time")).copied().unwrap_or(0);
  out.sort_by_key(|p| std::cmp::Reverse(played(p)));
  out
}

fn progress(root: &Path, world: &Path, version: Option<&str>) -> Result<Progress> {
  let advancements = match gamedata::choose(root, version) {
    Some(((_, _, jar), _)) => definitions(&Files::load(&jar, &["advancement/", "advancements/"])?, &gamefiles::language(root)),
    None => Vec::new(),
  };
  Ok(Progress { advancements, players: read_players(world) })
}

#[tauri::command(async)]
pub fn world_progress(state: State<'_, AppState>, world: String, version: Option<String>) -> Result<Progress> {
  let world = resolve_under_launcher_root(&state.db, &world)?;
  if !world.is_dir() {
    return Err("Ese mundo ya no existe.".into());
  }
  progress(&launcher_root_path(&state.db), &world, version.as_deref())
}

#[cfg(test)]
mod tests {
  use super::*;
  use serde_json::json;

  #[test]
  fn definitions_come_in_order_and_translated() {
    let lang = json!({"t.a": "Raíz", "t.b": "Hijo"});
    let adv = |parent: Option<&str>, title: Value| json!({"parent": parent, "criteria": {"x": {}, "y": {}}, "display": {"title": title, "description": {"translate": "t.falta"}, "icon": {"item": "minecraft:stone"}}});
    let files = Files::fake(vec![
      ("advancement/story/a_child", adv(Some("minecraft:story/root"), json!({"translate": "t.b"}))),
      ("advancement/story/root", adv(None, json!({"translate": "t.a", "extra": ["!"]}))),
      ("advancement/recipes/x", json!({"criteria": {}})),
      ("advancement/story/z_lost", adv(Some("minecraft:story/nada"), json!("x"))),
    ]);
    let d = definitions(&files, lang.as_object().unwrap());
    assert_eq!(d.iter().map(|a| (a.id.as_str(), a.title.as_str())).collect::<Vec<_>>(), [("story/root", "Raíz!"), ("story/a_child", "Hijo")]);
    assert_eq!((d[0].needs.len(), d[0].icon.as_str(), d[0].description.as_str()), (2, "minecraft:stone", "t.falta"));
  }

  #[test]
  fn reads_players_in_both_layouts() {
    for inside in ["", "players/"] {
      let world = std::env::temp_dir().join(format!("metta-logros-{}", uuid::Uuid::new_v4()));
      let write = |p: String, v: Value| {
        let p = world.join(p);
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(p, v.to_string()).unwrap();
      };
      let id = "3ec786d0-0a59-390b-a3bb-e038a7f06600";
      write(
        format!("{inside}advancements/{id}.json"),
        json!({"DataVersion": 1, "minecraft:recipes/a": {"done": true}, "minecraft:story/root": {"done": true, "criteria": {"b": "2026-01-02 00:00:00 +0000", "a": "2026-01-01 00:00:00 +0000"}}}),
      );
      write(format!("{inside}stats/{id}.json"), json!({"stats": {"minecraft:custom": {"minecraft:play_one_minute": 1200}}}));
      write(format!("{inside}stats/otro.json"), json!({"stats": {"minecraft:custom": {"minecraft:play_time": 9000}}}));
      let p = read_players(&world);
      assert_eq!(p.iter().map(|p| p.uuid.as_str()).collect::<Vec<_>>(), ["otro", id]);
      assert_eq!(p[1].advancements.len(), 1);
      assert_eq!(p[1].advancements["story/root"], Reached { done: true, date: Some("2026-01-02 00:00:00 +0000".into()), got: vec!["a".into(), "b".into()] });
      assert_eq!(p[1].stats["minecraft:custom"]["minecraft:play_time"], 1200);
      std::fs::remove_dir_all(world).unwrap();
    }
  }

  /// `METTA_ROOT=carpeta`, solo lectura.
  #[test]
  #[ignore]
  fn live_progress() {
    let root = PathBuf::from(std::env::var("METTA_ROOT").unwrap());
    for i in std::fs::read_dir(root.join("instances")).unwrap().flatten() {
      for w in std::fs::read_dir(i.path().join("saves")).into_iter().flatten().flatten() {
        let started = std::time::Instant::now();
        let r = progress(&root, &w.path(), None).unwrap();
        for p in &r.players {
          let done = r.advancements.iter().filter(|a| p.advancements.get(&a.id).is_some_and(|x| x.done)).count();
          println!("logros {:?}: {done} de {}, {} tipos de estadística, {:?}", w.file_name(), r.advancements.len(), p.stats.len(), started.elapsed());
        }
        assert!(r.advancements.iter().all(|a| !a.title.is_empty() && !a.title.contains("advancements.") && !a.icon.is_empty()));
      }
    }
  }
}
