//! Retos propios: logros inventados, con su pestaña en el juego, su aviso y su premio.
//!
//! Es un paquete de datos dentro del mundo. Cómo se escribe cada cosa se mira en los
//! logros que trae esa versión del juego, que han cambiado varias veces de formato.

use crate::respack::from_jar;
use crate::worldpack::{self, jar_of, valid_id, world_at, Format};
use crate::{gamefiles, paths, AppState};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use tauri::State;

type Result<T> = std::result::Result<T, String>;

const PACK: &str = "metta-retos";
const SOURCE: &str = "metta.json";
const SPACE: &str = "metta_retos";
const MAX: usize = 300;
const OLD: &str = "Los retos funcionan a partir de Minecraft 1.17.";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Prize {
  pub id: String,
  pub count: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Goal {
  /// `r12`: no cambia al editarlo, para no perder lo que ya se ha conseguido.
  pub id: String,
  pub title: String,
  pub text: String,
  pub icon: String,
  /// `task`, `goal` o `challenge`.
  pub frame: String,
  /// El reto del que sale; sin él, sale del principio.
  #[serde(default)]
  pub after: Option<String>,
  /// `have`, `use`, `mine`, `craft`, `fish`, `trade`, `kill`, `tame`, `breed`, `visit`,
  /// `dimension`, `stat`, `sleep`, `raid`, `height` o `depth`.
  pub kind: String,
  /// Objetos, bloques, criaturas, biomas, dimensiones o estadísticas.
  #[serde(default)]
  pub targets: Vec<String>,
  /// Basta con uno de ellos.
  #[serde(default)]
  pub any: bool,
  /// Cuántos o cuánto, o la altura.
  #[serde(default)]
  pub amount: i32,
  /// No se ve hasta conseguirlo.
  #[serde(default)]
  pub hidden: bool,
  #[serde(default)]
  pub xp: u32,
  #[serde(default)]
  pub prizes: Vec<Prize>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Goals {
  pub title: String,
  pub icon: String,
  pub list: Vec<Goal>,
}

impl Default for Goals {
  fn default() -> Self {
    Self { title: "Mis retos".into(), icon: "minecraft:filled_map".into(), list: Vec::new() }
  }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GoalsView {
  pub goals: Goals,
  /// Biomas de esta versión, con los de sus paquetes; vacío si no se saben.
  pub biomes: Vec<String>,
  /// Quién ha conseguido cada reto: identificador → cuántos jugadores.
  pub done: BTreeMap<String, usize>,
}

/// Cómo se le ponen condiciones a una criatura o a un jugador.
#[derive(Debug, Clone, Copy, PartialEq)]
enum Era {
  /// 1.17 y 1.18: lo del jugador va en `player`.
  Player,
  /// Desde la 1.19, en `type_specific`.
  Specific,
  /// Desde la 26.2, todo lleva el nombre completo.
  Named,
}

/// Cómo escribe los logros esa versión.
#[derive(Debug, Clone, PartialEq)]
struct Style {
  folder: &'static str,
  loot: &'static str,
  /// Los objetos van con `id` y las condiciones admiten texto a secas.
  by_id: bool,
  biome: &'static str,
  background: String,
  era: Era,
}

impl Style {
  fn of(jar: &Path, f: Format) -> Option<Self> {
    let folder = if f.singular() { "advancement" } else { "advancements" };
    let read = |name: &str| -> Option<Value> { serde_json::from_slice(&from_jar(jar, &format!("data/minecraft/{folder}/{name}.json"))?).ok() };
    let root = read("story/root")?;
    let time = read("adventure/adventuring_time")?.to_string();
    // Es de la 1.17, y la única que mira algo propio del jugador.
    let look = read("adventure/spyglass_at_parrot")?.to_string();
    Some(Self {
      folder,
      loot: if f.singular() { "loot_table" } else { "loot_tables" },
      by_id: root["display"]["icon"].get("id").is_some(),
      biome: if time.contains("\"biomes\"") { "biomes" } else { "biome" },
      background: root["display"]["background"].as_str()?.to_string(),
      era: match () {
        _ if look.contains("\"minecraft:type_specific/player\"") => Era::Named,
        _ if look.contains("\"type_specific\"") => Era::Specific,
        _ => Era::Player,
      },
    })
  }

  fn item(&self, id: &str, count: i32) -> Value {
    let mut out = match id.strip_prefix('#') {
      _ if self.by_id => json!({"items": id}),
      Some(tag) => json!({"tag": tag}),
      None => json!({"items": [id]}),
    };
    if count > 1 {
      out["count"] = json!({"min": count});
    }
    out
  }

  /// El jugador lleva al menos tanto en una de sus estadísticas.
  fn stat(&self, kind: &str, id: &str, least: i32) -> Value {
    let stats = json!([{"type": kind, "stat": id, "value": {"min": least}}]);
    match self.era {
      Era::Player => json!({"player": {"stats": stats}}),
      Era::Specific => json!({"type_specific": {"type": "player", "stats": stats}}),
      Era::Named => json!({"minecraft:type_specific/player": {"stats": stats}}),
    }
  }

  fn creature(&self, id: &str) -> Value {
    json!({ if self.era == Era::Named { "minecraft:entity_type" } else { "type" }: id })
  }

  fn place(&self, location: Value) -> Value {
    json!({ if self.era == Era::Named { "minecraft:location" } else { "location" }: location })
  }

  fn icon(&self, id: &str) -> Value {
    json!({ if self.by_id { "id" } else { "item" }: id })
  }
}

fn entity(predicate: Value) -> Value {
  json!([{"condition": "minecraft:entity_properties", "entity": "this", "predicate": predicate}])
}

/// Qué tiene que pasar para darlo por hecho.
fn criterion(g: &Goal, target: &str, s: &Style) -> Result<Value> {
  // El juego lo mira una vez por segundo.
  let player = |predicate: Value| json!({"trigger": "minecraft:location", "conditions": {"player": entity(predicate)}});
  let at = |location: Value| player(s.place(location));
  Ok(match g.kind.as_str() {
    "have" => json!({"trigger": "minecraft:inventory_changed", "conditions": {"items": [s.item(target, g.amount)]}}),
    "use" => json!({"trigger": "minecraft:consume_item", "conditions": {"item": s.item(target, 1)}}),
    "fish" => json!({"trigger": "minecraft:fishing_rod_hooked", "conditions": {"item": s.item(target, 1)}}),
    "trade" => json!({"trigger": "minecraft:villager_trade", "conditions": {"item": s.item(target, 1)}}),
    "mine" => player(s.stat("minecraft:mined", target, g.amount)),
    "craft" => player(s.stat("minecraft:crafted", target, g.amount)),
    "stat" => player(s.stat("minecraft:custom", target, g.amount)),
    "kill" if g.amount > 1 => player(s.stat("minecraft:killed", target, g.amount)),
    "kill" => json!({"trigger": "minecraft:player_killed_entity", "conditions": {"entity": entity(s.creature(target))}}),
    "tame" => json!({"trigger": "minecraft:tame_animal", "conditions": {"entity": entity(s.creature(target))}}),
    "breed" => json!({"trigger": "minecraft:bred_animals", "conditions": {"child": entity(s.creature(target))}}),
    "visit" => at(json!({s.biome: target})),
    "dimension" => json!({"trigger": "minecraft:changed_dimension", "conditions": {"to": target}}),
    "sleep" => json!({"trigger": "minecraft:slept_in_bed"}),
    "raid" => json!({"trigger": "minecraft:hero_of_the_village"}),
    "height" => at(json!({"position": {"y": {"min": g.amount}}})),
    "depth" => at(json!({"position": {"y": {"max": g.amount}}})),
    _ => return Err("Ese tipo de reto no existe.".into()),
  })
}

fn needs_target(kind: &str) -> bool {
  !matches!(kind, "sleep" | "raid" | "height" | "depth")
}

fn check(goals: &Goals) -> Result<()> {
  if goals.list.len() > MAX {
    return Err(format!("Son demasiados retos: el máximo es {MAX}."));
  }
  let ids: BTreeSet<&str> = goals.list.iter().map(|g| g.id.as_str()).collect();
  if ids.len() != goals.list.len() {
    return Err("Hay dos retos con el mismo identificador.".into());
  }
  if !valid_id(&goals.icon) {
    return Err("El dibujo de la pestaña no es un objeto.".into());
  }
  for g in &goals.list {
    let bad = |what: &str| Err(format!("«{}»: {what}", if g.title.trim().is_empty() { "Sin nombre" } else { g.title.trim() }));
    if !g.id.starts_with('r') || g.id.len() > 20 || !g.id[1..].bytes().all(|b| b.is_ascii_digit()) || g.id.len() < 2 {
      return bad("identificador no válido.");
    }
    if g.title.trim().is_empty() {
      return bad("ponle un nombre.");
    }
    if !matches!(g.frame.as_str(), "task" | "goal" | "challenge") {
      return bad("marco no válido.");
    }
    if needs_target(&g.kind) && g.targets.is_empty() {
      return bad("elige qué hay que conseguir.");
    }
    if g.targets.len() > 100 || !g.targets.iter().chain([&g.icon]).chain(g.prizes.iter().map(|p| &p.id)).all(|i| valid_id(i)) || g.icon.starts_with('#') {
      return bad("hay algo elegido que no existe.");
    }
    if g.prizes.iter().any(|p| p.id.starts_with('#') || !(1..=6400).contains(&p.count)) || g.xp > 100_000 {
      return bad("el premio no es válido.");
    }
    // Más de lo que cabe encima no se puede llevar a la vez.
    let most = match g.kind.as_str() {
      "have" => 64,
      "stat" => i32::MAX,
      "mine" | "craft" | "kill" => 1_000_000,
      _ => 0,
    };
    if most > 0 && !(1..=most).contains(&g.amount) {
      return bad(&format!("la cantidad tiene que estar entre 1 y {most}."));
    }
    // Una etiqueta vale por muchos objetos; las cuentas van de uno en uno.
    if !matches!(g.kind.as_str(), "have" | "use" | "fish" | "trade") && g.targets.iter().any(|t| t.starts_with('#')) {
      return bad("aquí no se pueden elegir grupos.");
    }
    // Un reto no puede salir de sí mismo, ni dando un rodeo.
    let (mut seen, mut next) = (BTreeSet::from([g.id.as_str()]), g.after.as_deref());
    while let Some(id) = next {
      if !ids.contains(id) {
        return bad("sale de un reto que ya no existe.");
      }
      if !seen.insert(id) {
        return bad("los retos se llaman unos a otros en círculo.");
      }
      next = goals.list.iter().find(|o| o.id == id).and_then(|o| o.after.as_deref());
    }
  }
  Ok(())
}

fn build(g: &Goal, s: &Style) -> Result<Value> {
  let none = String::new();
  let targets: Vec<&String> = if needs_target(&g.kind) { g.targets.iter().collect() } else { vec![&none] };
  let mut criteria = Map::new();
  for (i, t) in targets.iter().enumerate() {
    criteria.insert(format!("c{i}"), criterion(g, t, s)?);
  }
  let names: Vec<&String> = criteria.keys().collect();
  let requirements = if g.any { json!([names]) } else { json!(names.iter().map(|n| [n]).collect::<Vec<_>>()) };
  let mut out = json!({
    "parent": format!("{SPACE}:{}", g.after.as_deref().unwrap_or("root")),
    "display": {
      "icon": s.icon(&g.icon), "title": {"text": g.title.trim()}, "description": {"text": g.text.trim()},
      "frame": g.frame, "hidden": g.hidden,
    },
    "criteria": criteria,
    "requirements": requirements,
  });
  let mut rewards = Map::new();
  if g.xp > 0 {
    rewards.insert("experience".into(), json!(g.xp));
  }
  if !g.prizes.is_empty() {
    rewards.insert("loot".into(), json!([format!("{SPACE}:{}", g.id)]));
  }
  if !rewards.is_empty() {
    out["rewards"] = Value::Object(rewards);
  }
  Ok(out)
}

fn prize_table(prizes: &[Prize]) -> Value {
  // Se reparte en montones: la tabla no da más de 64 de una vez.
  let stacks = prizes.iter().flat_map(|p| {
    let full = p.count / 64;
    (0..full).map(|_| 64).chain((p.count % 64 > 0).then_some(p.count % 64)).map(|n| (&p.id, n)).collect::<Vec<_>>()
  });
  let pools: Vec<Value> = stacks
    .map(|(id, n)| json!({"rolls": 1, "entries": [{"type": "minecraft:item", "name": id, "functions": [{"function": "minecraft:set_count", "count": n}]}]}))
    .collect();
  json!({"type": "minecraft:advancement_reward", "pools": pools})
}

fn root(goals: &Goals, s: &Style) -> Value {
  json!({
    "display": {
      "icon": s.icon(&goals.icon), "title": {"text": goals.title.trim()}, "description": {"text": "Retos de este mundo"},
      "background": s.background, "show_toast": false, "announce_to_chat": false,
    },
    // Se da nada más entrar: si no, la pestaña no saldría hasta conseguir el primero.
    "criteria": {"entrar": {"trigger": "minecraft:tick"}},
  })
}

fn pack_dir(world: &Path) -> PathBuf {
  world.join("datapacks").join(PACK)
}

fn read(world: &Path) -> Goals {
  std::fs::read(pack_dir(world).join(SOURCE)).ok().and_then(|raw| serde_json::from_slice(&raw).ok()).unwrap_or_default()
}

fn write(world: &Path, goals: &Goals, f: Format, s: &Style) -> Result<()> {
  check(goals)?;
  let built: Vec<Value> = goals.list.iter().map(|g| build(g, s)).collect::<Result<_>>()?;
  worldpack::replace(world, PACK, goals.list.is_empty(), |part| {
    worldpack::put(&part.join("pack.mcmeta"), &json!({"pack": f.meta("Retos propios, hechos con Metta Launcher")}))?;
    worldpack::put(&part.join(SOURCE), &json!(goals))?;
    let data = part.join("data").join(SPACE);
    worldpack::put(&data.join(s.folder).join("root.json"), &root(goals, s))?;
    for (g, v) in goals.list.iter().zip(&built) {
      worldpack::put(&data.join(s.folder).join(format!("{}.json", g.id)), v)?;
      if !g.prizes.is_empty() {
        worldpack::put(&data.join(s.loot).join(format!("{}.json", g.id)), &prize_table(&g.prizes))?;
      }
    }
    Ok(())
  })
}

fn biomes(jar: &Path) -> Vec<String> {
  const AT: &str = "data/minecraft/worldgen/biome/";
  let Some(zip) = gamefiles::open_jar(jar) else { return Vec::new() };
  let mut out: Vec<String> = zip.file_names().filter_map(|n| Some(format!("minecraft:{}", n.strip_prefix(AT)?.strip_suffix(".json")?))).collect();
  out.sort();
  out
}

/// Cuántos jugadores han conseguido cada reto.
fn done(world: &Path) -> BTreeMap<String, usize> {
  let mut out = BTreeMap::new();
  let files = ["advancements", "players/advancements"].into_iter().flat_map(|d| std::fs::read_dir(world.join(d)).into_iter().flatten().flatten());
  for file in files {
    let Some(Value::Object(all)) = std::fs::read(file.path()).ok().and_then(|raw| serde_json::from_slice(&raw).ok()) else { continue };
    for (id, v) in all {
      if let (Some(id), true) = (id.strip_prefix(&format!("{SPACE}:")), v["done"] == true) {
        *out.entry(id.to_string()).or_default() += 1;
      }
    }
  }
  out
}

#[tauri::command(async)]
pub fn goals_read(state: State<'_, AppState>, world: String, version: String) -> Result<GoalsView> {
  let (jar, f) = jar_of(&state, &version)?;
  Style::of(&jar, f).filter(|_| f.data >= 7).ok_or(OLD)?;
  let dir = world_at(&state, &world)?;
  Ok(GoalsView { goals: read(&dir), biomes: biomes(&jar), done: done(&dir) })
}

#[tauri::command(async)]
pub fn goals_save(state: State<'_, AppState>, world: String, version: String, goals: Goals) -> Result<()> {
  let (jar, f) = jar_of(&state, &version)?;
  let style = Style::of(&jar, f).filter(|_| f.data >= 7).ok_or(OLD)?;
  write(&world_at(&state, &world)?, &goals, f, &style)
}

#[tauri::command(async)]
pub fn goals_export(state: State<'_, AppState>, world: String, dest: String) -> Result<()> {
  let dir = pack_dir(&world_at(&state, &world)?);
  if !dir.is_dir() {
    return Err("Este mundo no tiene retos propios.".into());
  }
  paths::zip_tree(&dir, Path::new(&dest), "", &[])
}

#[cfg(test)]
mod tests {
  use super::*;
  use crate::respack::fixture;

  fn goal(id: &str, kind: &str, targets: &[&str]) -> Goal {
    Goal {
      id: id.into(),
      title: format!("Reto {id}"),
      text: "Hazlo".into(),
      icon: "minecraft:stone".into(),
      frame: "task".into(),
      after: None,
      kind: kind.into(),
      targets: targets.iter().map(|t| t.to_string()).collect(),
      any: false,
      amount: 1,
      hidden: false,
      xp: 0,
      prizes: Vec::new(),
    }
  }

  fn goals(list: Vec<Goal>) -> Goals {
    Goals { list, ..Goals::default() }
  }

  fn modern() -> Style {
    Style { folder: "advancement", loot: "loot_table", by_id: true, biome: "biomes", background: "minecraft:gui/x".into(), era: Era::Specific }
  }

  fn old() -> Style {
    Style { folder: "advancements", loot: "loot_tables", by_id: false, biome: "biome", background: "minecraft:textures/x.png".into(), era: Era::Player }
  }

  #[test]
  fn learns_the_style_from_the_game() {
    let root = fixture::temp("retos");
    let make = |v: &str, folder: &str, icon: &str, biome: &str| {
      let (a, b) = (format!("data/minecraft/{folder}/story/root.json"), format!("data/minecraft/{folder}/adventure/adventuring_time.json"));
      let x = json!({"display": {"icon": {icon: "minecraft:grass_block"}, "background": "fondo"}}).to_string();
      let look = format!("data/minecraft/{folder}/adventure/spyglass_at_parrot.json");
      let y = json!({"criteria": {"a": {"location": {biome: "x"}}}}).to_string();
      fixture::game(&root, v, &[(&a, x.as_bytes()), (&b, y.as_bytes()), (&look, br#"{"type_specific":{}}"#), ("data/minecraft/worldgen/biome/plains.json", b"{}")], &[])
    };
    let new = make("1.21.11", "advancement", "id", "biomes");
    let s = Style::of(&new.jar, Format { data: 94 }).unwrap();
    assert_eq!((s.folder, s.by_id, s.biome, s.background.as_str()), ("advancement", true, "biomes", "fondo"));
    assert_eq!(s.era, Era::Specific);
    assert_eq!(biomes(&new.jar), ["minecraft:plains"]);
    let s = Style::of(&make("1.20.1", "advancements", "item", "biome").jar, Format { data: 15 }).unwrap();
    assert_eq!((s.folder, s.loot, s.by_id, s.biome), ("advancements", "loot_tables", false, "biome"));
    std::fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn every_kind_is_written_like_the_game_does() {
    let mut g = goal("r1", "have", &["minecraft:diamond", "#minecraft:logs"]);
    g.amount = 5;
    let v = build(&g, &modern()).unwrap();
    assert_eq!(v["criteria"]["c0"]["conditions"]["items"][0], json!({"items": "minecraft:diamond", "count": {"min": 5}}));
    assert_eq!(v["criteria"]["c1"]["conditions"]["items"][0]["items"], "#minecraft:logs");
    assert_eq!(v["requirements"], json!([["c0"], ["c1"]]));
    assert_eq!(v["parent"], "metta_retos:root");
    g.any = true;
    let v = build(&g, &old()).unwrap();
    assert_eq!(v["requirements"], json!([["c0", "c1"]]));
    assert_eq!(v["criteria"]["c0"]["conditions"]["items"][0]["items"], json!(["minecraft:diamond"]));
    assert_eq!(v["criteria"]["c1"]["conditions"]["items"][0]["tag"], "minecraft:logs");
    assert_eq!(v["display"]["icon"], json!({"item": "minecraft:stone"}));
    let place = |s| build(&goal("r1", "visit", &["minecraft:plains"]), &s).unwrap()["criteria"]["c0"]["conditions"]["player"][0]["predicate"]["location"].clone();
    assert_eq!((place(modern()), place(old())), (json!({"biomes": "minecraft:plains"}), json!({"biome": "minecraft:plains"})));
    for kind in ["mine", "craft", "stat", "fish", "trade", "raid", "use", "kill", "tame", "breed", "dimension", "sleep", "height", "depth"] {
      assert_eq!(build(&goal("r1", kind, &["minecraft:cow"]), &modern()).unwrap()["criteria"].as_object().unwrap().len(), 1, "{kind}");
    }
    let many = |s| build(&Goal { amount: 100, ..goal("r1", "kill", &["minecraft:zombie"]) }, &s).unwrap()["criteria"]["c0"]["conditions"]["player"][0]["predicate"].clone();
    let stats = json!([{"type": "minecraft:killed", "stat": "minecraft:zombie", "value": {"min": 100}}]);
    assert_eq!((many(modern()), many(old())), (json!({"type_specific": {"type": "player", "stats": stats}}), json!({"player": {"stats": stats}})));
    let named = |kind| build(&goal("r1", kind, &["minecraft:cow"]), &Style { era: Era::Named, ..modern() }).unwrap()["criteria"]["c0"]["conditions"].to_string();
    assert!(named("tame").contains(r#""predicate":{"minecraft:entity_type":"minecraft:cow"}"#) && named("visit").contains("minecraft:location"));
    assert!(named("mine").contains("minecraft:type_specific/player"));
    assert!(build(&goal("r1", "volar", &["a:b"]), &modern()).is_err());
  }

  #[test]
  fn big_prizes_are_split_into_stacks() {
    let t = prize_table(&[Prize { id: "minecraft:dirt".into(), count: 130 }, Prize { id: "minecraft:cake".into(), count: 1 }]);
    let counts: Vec<_> = t["pools"].as_array().unwrap().iter().map(|p| p["entries"][0]["functions"][0]["count"].as_u64().unwrap()).collect();
    assert_eq!(counts, [64, 64, 2, 1]);
  }

  #[test]
  fn refuses_what_would_break_the_tab() {
    let ok = |g: Goal| check(&goals(vec![g]));
    assert!(ok(goal("r1", "sleep", &[])).is_ok());
    assert!(ok(goal("r1", "have", &[])).unwrap_err().contains("elige"));
    assert!(ok(goal("../x", "sleep", &[])).is_err() && ok(goal("r", "sleep", &[])).is_err());
    assert!(ok(goal("r1", "kill", &["Vaca"])).is_err());
    assert!(ok(Goal { title: " ".into(), ..goal("r1", "sleep", &[]) }).is_err());
    assert!(ok(Goal { amount: 0, ..goal("r1", "have", &["a:b"]) }).is_err());
    assert!(ok(goal("r1", "mine", &["#a:b"])).unwrap_err().contains("grupos") && ok(goal("r1", "have", &["#a:b"])).is_ok());
    assert!(ok(Goal { after: Some("r9".into()), ..goal("r1", "sleep", &[]) }).unwrap_err().contains("ya no existe"));
    let after = |id: &str, a: &str| Goal { after: Some(a.into()), ..goal(id, "sleep", &[]) };
    assert!(check(&goals(vec![after("r1", "r2"), after("r2", "r1")])).unwrap_err().contains("círculo"));
    assert!(check(&goals(vec![goal("r1", "sleep", &[]), after("r2", "r1")])).is_ok());
    assert!(check(&goals(vec![goal("r1", "sleep", &[]), goal("r1", "sleep", &[])])).is_err());
  }

  /// Deja un mundo con un reto de cada tipo, para que lo lea el propio juego:
  /// `METTA_JAR=… METTA_OUT=… cargo test pack_for_the_real_game -- --ignored`
  #[test]
  #[ignore]
  fn pack_for_the_real_game() {
    let (jar, out) = (PathBuf::from(std::env::var("METTA_JAR").unwrap()), PathBuf::from(std::env::var("METTA_OUT").unwrap()));
    let f = worldpack::format_of(&jar).unwrap();
    let s = Style::of(&jar, f).unwrap();
    let kinds = [
      ("have", "#minecraft:logs"), ("use", "minecraft:bread"), ("mine", "minecraft:stone"), ("craft", "minecraft:torch"), ("fish", "minecraft:cod"),
      ("trade", "minecraft:emerald"), ("kill", "minecraft:zombie"), ("tame", "minecraft:wolf"), ("breed", "minecraft:cow"), ("visit", "minecraft:plains"),
      ("dimension", "minecraft:the_nether"), ("stat", "minecraft:walk_one_cm"), ("sleep", ""), ("raid", ""), ("height", ""), ("depth", ""),
    ];
    let mut list: Vec<Goal> = Vec::new();
    for (i, (kind, target)) in kinds.iter().enumerate() {
      let targets: Vec<&str> = [*target].into_iter().filter(|t| !t.is_empty()).collect();
      let mut g = goal(&format!("r{}", i + 1), kind, &targets);
      g.amount = 20;
      g.xp = 10;
      g.after = i.checked_sub(1).map(|n| format!("r{n}")).filter(|n| n != "r0");
      g.frame = ["task", "goal", "challenge"][i % 3].into();
      g.prizes = vec![Prize { id: "minecraft:diamond".into(), count: 70 }];
      list.push(g);
    }
    list.push(goal("r90", "kill", &["minecraft:zombie", "minecraft:creeper"]));
    write(&out, &goals(list), f, &s).unwrap();
  }

  #[test]
  fn writes_the_pack_and_counts_who_did_it() {
    let world = fixture::temp("retos-mundo");
    let mut g = goal("r1", "kill", &["minecraft:zombie"]);
    g.prizes = vec![Prize { id: "minecraft:diamond".into(), count: 3 }];
    g.xp = 50;
    let all = goals(vec![g, Goal { after: Some("r1".into()), ..goal("r2", "sleep", &[]) }]);
    write(&world, &all, Format { data: 94 }, &modern()).unwrap();
    assert_eq!(read(&world), all);
    let data = pack_dir(&world).join("data/metta_retos");
    let v: Value = serde_json::from_slice(&std::fs::read(data.join("advancement/r1.json")).unwrap()).unwrap();
    assert_eq!(v["rewards"], json!({"experience": 50, "loot": ["metta_retos:r1"]}));
    assert!(data.join("loot_table/r1.json").is_file() && !data.join("loot_table/r2.json").exists());
    std::fs::create_dir_all(world.join("advancements")).unwrap();
    std::fs::write(world.join("advancements/a.json"), r#"{"DataVersion":1,"metta_retos:r1":{"done":true},"metta_retos:r2":{"done":false}}"#).unwrap();
    assert_eq!(done(&world), BTreeMap::from([("r1".into(), 1)]));
    write(&world, &goals(vec![]), Format { data: 94 }, &modern()).unwrap();
    assert!(!pack_dir(&world).exists());
    std::fs::remove_dir_all(world).unwrap();
  }
}
