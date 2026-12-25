//! Botín: qué sueltan las criaturas, los bloques y los cofres.
//!
//! Cada cambio se hace sobre la tabla original de esa versión del juego, así que
//! todo lo que no se toca (Botín, Fortuna, Toque de seda…) sigue funcionando.

use crate::worldpack::{self, valid_id, Format};
use crate::{gamedata, launcher_root_path, modgame, paths, AppState};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;
use tauri::State;

type Result<T> = std::result::Result<T, String>;

const PACK: &str = "metta-botin";
const SOURCE: &str = "metta.json";
const FOLDERS: [&str; 2] = ["loot_table", "loot_tables"];
const MAX_COUNT: f64 = 640.0;
const MAX_TIMES: u32 = 20;

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Loot {
  /// Todas las criaturas sueltan tantas veces lo normal.
  pub mobs: u32,
  /// `entities/zombie`
  pub tables: BTreeMap<String, TableEdit>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct TableEdit {
  /// Tantas veces lo normal; 0 es como 1.
  pub times: u32,
  /// Cambios por su sitio en la tabla: `0` es un grupo, `0/2` lo tercero que tiene.
  pub drops: BTreeMap<String, DropEdit>,
  pub added: Vec<Added>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct DropEdit {
  pub count: Option<(f64, f64)>,
  /// De 0 a 1.
  pub chance: Option<f64>,
  pub weight: Option<u32>,
  pub removed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Added {
  pub item: String,
  pub count: (f64, f64),
  pub chance: f64,
  /// Solo si la mata un jugador.
  #[serde(default)]
  pub player: bool,
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Table {
  pub id: String,
  pub groups: Vec<Group>,
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Group {
  pub at: String,
  /// Cuántas veces se elige.
  pub rolls: (f64, f64),
  pub chance: Option<f64>,
  pub needs: Vec<&'static str>,
  pub drops: Vec<Entry>,
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
  pub at: String,
  /// `item`, `tag`, `table`, `empty` u `other`.
  pub kind: &'static str,
  pub id: String,
  /// `None` si depende del bloque y no se puede cambiar.
  pub count: Option<(f64, f64)>,
  pub chance: Option<f64>,
  pub weight: u32,
  /// Va por orden: sale lo primero que cumpla sus condiciones.
  pub ordered: bool,
  pub needs: Vec<&'static str>,
}

fn kind(v: &Value) -> &str {
  let t = v.as_str().unwrap_or("");
  t.strip_prefix("minecraft:").unwrap_or(t)
}

fn list(v: &Value) -> impl Iterator<Item = &Value> {
  v.as_array().into_iter().flatten()
}

/// Un número, un intervalo o una tirada de dados.
fn range(v: &Value) -> Option<(f64, f64)> {
  if let Some(n) = v.as_f64() {
    return Some((n, n));
  }
  match kind(&v["type"]) {
    "constant" => v["value"].as_f64().map(|n| (n, n)),
    "uniform" | "" => Some((range(&v["min"])?.0, range(&v["max"])?.1)),
    "binomial" => Some((0.0, range(&v["n"])?.1)),
    _ => None,
  }
}

fn chance_of(condition: &Value) -> Option<f64> {
  match kind(&condition["condition"]) {
    "random_chance" | "random_chance_with_looting" => range(&condition["chance"]).map(|r| r.0),
    "random_chance_with_enchanted_bonus" => condition["unenchanted_chance"].as_f64(),
    "table_bonus" => condition["chances"][0].as_f64(),
    _ => None,
  }
}

/// Qué hace falta para que salga, en claves que la pantalla traduce.
fn needs(conditions: &Value) -> Vec<&'static str> {
  fn one(c: &Value, out: &mut Vec<&'static str>) {
    match kind(&c["condition"]) {
      "killed_by_player" => out.push("player"),
      "match_tool" => {
        let text = c["predicate"].to_string();
        out.push(if text.contains("silk_touch") { "silk" } else if text.contains("shears") { "shears" } else { "tool" });
      }
      "any_of" | "alternative" => {
        let mut inner = Vec::new();
        list(&c["terms"]).for_each(|t| one(t, &mut inner));
        if inner.contains(&"silk") && inner.contains(&"shears") {
          inner = vec!["silkOrShears"];
        }
        out.extend(inner);
      }
      "all_of" => list(&c["terms"]).for_each(|t| one(t, out)),
      "inverted" => {
        let mut inner = Vec::new();
        one(&c["term"], &mut inner);
        out.push(if inner.iter().any(|n| n.starts_with("silk")) { "noSilk" } else { "special" });
      }
      "survives_explosion" | "random_chance" | "random_chance_with_looting" | "random_chance_with_enchanted_bonus" | "table_bonus" => {}
      "block_state_property" if c["properties"].get("age").is_some() => out.push("grown"),
      "entity_properties" if c.to_string().contains("is_on_fire") => out.push("fire"),
      _ => out.push("special"),
    }
  }
  let mut out = Vec::new();
  list(conditions).for_each(|c| one(c, &mut out));
  out.sort_unstable();
  out.dedup();
  out
}

fn is_count(f: &Value) -> bool {
  kind(&f["function"]) == "set_count"
}

fn entries(e: &Value, at: String, above: &[&'static str], ordered: bool, out: &mut Vec<Entry>) {
  let mut why = needs(&e["conditions"]);
  why.extend(above);
  why.sort_unstable();
  why.dedup();
  let k = kind(&e["type"]);
  if matches!(k, "alternatives" | "group" | "sequence") {
    for (i, c) in list(&e["children"]).enumerate() {
      entries(c, format!("{at}/{i}"), &why, k != "group", out);
    }
    return;
  }
  let (kind, id) = match k {
    "item" => ("item", &e["name"]),
    "tag" => ("tag", &e["name"]),
    "loot_table" => ("table", if e["value"].is_string() { &e["value"] } else { &e["name"] }),
    "empty" => ("empty", &Value::Null),
    _ => ("other", &e["name"]),
  };
  let counts: Vec<&Value> = list(&e["functions"]).filter(|f| is_count(f)).collect();
  let count = match counts[..] {
    [] => Some((1.0, 1.0)),
    [one] if one.get("conditions").is_none() && one["add"] != json!(true) => range(&one["count"]),
    _ => None,
  };
  out.push(Entry {
    at,
    kind,
    id: id.as_str().unwrap_or("").to_string(),
    count: if matches!(kind, "item" | "tag") { count } else { None },
    chance: list(&e["conditions"]).find_map(chance_of),
    weight: e["weight"].as_u64().unwrap_or(1) as u32,
    ordered,
    needs: why,
  });
}

fn view(id: &str, table: &Value) -> Table {
  let groups = list(&table["pools"])
    .enumerate()
    .map(|(i, p)| {
      let mut drops = Vec::new();
      for (n, e) in list(&p["entries"]).enumerate() {
        entries(e, format!("{i}/{n}"), &[], false, &mut drops);
      }
      Group {
        at: i.to_string(),
        rolls: range(&p["rolls"]).unwrap_or((1.0, 1.0)),
        chance: list(&p["conditions"]).find_map(chance_of),
        needs: needs(&p["conditions"]),
        drops,
      }
    })
    .collect();
  Table { id: id.to_string(), groups }
}

/// Las del juego van sin nombre delante y las de los mods, con él: `create:blocks/x`.
fn plain(id: &str) -> &str {
  id.strip_prefix("minecraft:").unwrap_or(id)
}

fn of_creature(id: &str) -> bool {
  id.split_once(':').map_or(id, |(_, path)| path).starts_with("entities/")
}

/// El trozo de la tabla que está en `0/2/1`.
fn find<'a>(table: &'a mut Value, at: &str) -> Option<&'a mut Value> {
  let mut steps = at.split('/').map(|s| s.parse::<usize>().ok());
  let mut node = table.get_mut("pools")?.get_mut(steps.next()??)?;
  for (depth, step) in steps.enumerate() {
    node = node.get_mut(if depth == 0 { "entries" } else { "children" })?.get_mut(step?)?;
  }
  Some(node)
}

fn array<'a>(node: &'a mut Value, key: &str) -> Option<&'a mut Vec<Value>> {
  node.as_object_mut()?.entry(key).or_insert_with(|| json!([])).as_array_mut()
}

fn set_chance(node: &mut Value, chance: f64) -> Option<()> {
  let all = array(node, "conditions")?;
  match all.iter_mut().find(|c| chance_of(c).is_some()) {
    // Siempre: la condición sobra.
    _ if chance >= 1.0 => all.retain(|c| chance_of(c).is_none()),
    None => all.push(json!({"condition": "minecraft:random_chance", "chance": chance})),
    Some(c) => {
      let before = chance_of(c)?;
      match kind(&c["condition"]) {
        "table_bonus" => {
          // Fortuna sigue ayudando en la misma proporción.
          let times = if before > 0.0 { chance / before } else { 1.0 };
          for v in c["chances"].as_array_mut()? {
            *v = json!((v.as_f64()? * times).min(1.0));
          }
        }
        "random_chance_with_enchanted_bonus" => {
          c["unenchanted_chance"] = json!(chance);
          let more = &mut c["enchanted_chance"];
          let base = if more.is_number() { more } else { &mut more["base"] };
          if let Some(b) = base.as_f64() {
            *base = json!((b - before + chance).clamp(0.0, 1.0));
          }
        }
        _ => c["chance"] = json!(chance),
      }
    }
  }
  if array(node, "conditions")?.is_empty() {
    node.as_object_mut()?.remove("conditions");
  }
  Some(())
}

fn count_value((min, max): (f64, f64)) -> Value {
  if min == max {
    json!(min)
  } else {
    json!({"type": "minecraft:uniform", "min": min, "max": max})
  }
}

fn good_count((min, max): (f64, f64)) -> bool {
  min.fract() == 0.0 && max.fract() == 0.0 && (0.0..=MAX_COUNT).contains(&min) && (min.max(1.0)..=MAX_COUNT).contains(&max)
}

fn set_count(node: &mut Value, count: (f64, f64)) -> Option<()> {
  let all = array(node, "functions")?;
  match all.iter_mut().find(|f| is_count(f)) {
    Some(f) => f["count"] = count_value(count),
    // Delante: Fortuna y Botín se suman después.
    None => all.insert(0, json!({"function": "minecraft:set_count", "count": count_value(count), "add": false})),
  }
  Some(())
}

fn multiply(table: &mut Value, times: u32) {
  let by = |v: &mut Value| {
    if let Some(n) = v.as_f64() {
      *v = json!(n * f64::from(times));
    }
  };
  for p in table.get_mut("pools").and_then(Value::as_array_mut).into_iter().flatten() {
    let Some(rolls) = p.get_mut("rolls") else { continue };
    if rolls.is_object() {
      for key in ["min", "max", "value", "n"] {
        if let Some(v) = rolls.get_mut(key) {
          by(v);
        }
      }
    } else {
      by(rolls);
    }
  }
}

fn apply(id: &str, vanilla: &Value, edit: &TableEdit, mobs: u32) -> Result<Value> {
  let mut table = vanilla.clone();
  let gone = || format!("«{id}» es distinto en esta versión del juego. Quita su cambio y vuelve a hacerlo.");
  let odds = |c: f64| (c > 0.0 && c <= 1.0).then_some(c).ok_or("La probabilidad tiene que estar entre 0 y 100 %.");
  for (at, d) in &edit.drops {
    let node = find(&mut table, at).ok_or_else(gone)?;
    if d.removed {
      // Un hueco vacío: lo demás conserva sus probabilidades.
      let mut empty = json!({"type": "minecraft:empty"});
      for key in ["weight", "quality", "conditions"] {
        if let Some(v) = node.get(key) {
          empty[key] = v.clone();
        }
      }
      *node = empty;
      continue;
    }
    if let Some(c) = d.count {
      if !good_count(c) {
        return Err(format!("Las cantidades van de 0 a {MAX_COUNT}, con el mínimo por debajo del máximo."));
      }
      set_count(node, c).ok_or_else(gone)?;
    }
    if let Some(c) = d.chance {
      set_chance(node, odds(c)?).ok_or_else(gone)?;
    }
    if let Some(w) = d.weight {
      if !(1..=100_000).contains(&w) {
        return Err("La frecuencia tiene que ser 1 o más.".into());
      }
      node["weight"] = json!(w);
    }
  }
  multiply(&mut table, edit.times.max(1) * mobs.max(1));
  for a in &edit.added {
    if !valid_id(&a.item) || a.item.starts_with('#') {
      return Err("Hay un objeto que no existe.".into());
    }
    if !good_count(a.count) {
      return Err(format!("Las cantidades van de 0 a {MAX_COUNT}, con el mínimo por debajo del máximo."));
    }
    let mut pool = json!({"rolls": 1.0, "bonus_rolls": 0.0, "entries": [{"type": "minecraft:item", "name": a.item}]});
    set_count(&mut pool["entries"][0], a.count);
    if a.player && of_creature(id) {
      pool["conditions"] = json!([{"condition": "minecraft:killed_by_player"}]);
    }
    if odds(a.chance)? < 1.0 {
      set_chance(&mut pool, a.chance);
    }
    array(&mut table, "pools").ok_or_else(gone)?.push(pool);
  }
  Ok(table)
}

/// Las que otra tabla ya incluye: multiplicarlas también contaría doble.
fn referenced(files: &[(&str, &Value)]) -> BTreeSet<String> {
  fn walk(v: &Value, out: &mut BTreeSet<String>) {
    if let Some(map) = v.as_object() {
      if kind(&v["type"]) == "loot_table" {
        for key in ["value", "name"] {
          if let Some(id) = v[key].as_str() {
            out.insert(plain(id).to_string());
          }
        }
      }
      map.values().for_each(|v| walk(v, out));
    } else {
      list(v).for_each(|v| walk(v, out));
    }
  }
  let mut out = BTreeSet::new();
  files.iter().filter(|(id, _)| of_creature(id)).for_each(|(_, v)| walk(v, &mut out));
  out
}

/// Todas las tablas que hay que escribir.
fn build(files: &[(&str, &Value)], loot: &Loot) -> Result<Vec<(String, Value)>> {
  let normal = TableEdit::default();
  let inside = if loot.mobs > 1 { referenced(files) } else { BTreeSet::new() };
  if loot.mobs > MAX_TIMES || loot.tables.values().any(|t| t.times > MAX_TIMES) {
    return Err(format!("Lo máximo es {MAX_TIMES} veces lo normal."));
  }
  if let Some(id) = loot.tables.keys().find(|id| !files.iter().any(|(f, _)| f == id)) {
    return Err(format!("«{id}» no existe en esta versión del juego."));
  }
  let mut out = Vec::new();
  for (id, vanilla) in files {
    let mobs = if of_creature(id) && !inside.contains(*id) && list(&vanilla["pools"]).next().is_some() { loot.mobs.max(1) } else { 1 };
    let edit = loot.tables.get(*id).unwrap_or(&normal);
    if mobs > 1 || *edit != normal {
      out.push((id.to_string(), apply(id, vanilla, edit, mobs)?));
    }
  }
  Ok(out)
}


fn write(world: &Path, loot: &Loot, f: Format, files: &gamedata::Files) -> Result<()> {
  let all = files.all(&FOLDERS);
  let tables = build(&all.iter().map(|(id, v)| (plain(id), *v)).collect::<Vec<_>>(), loot)?;
  let folder = if f.singular() { FOLDERS[0] } else { FOLDERS[1] };
  worldpack::replace(world, PACK, tables.is_empty(), |dir| {
    for (id, table) in &tables {
      let (space, name) = id.split_once(':').unwrap_or(("minecraft", id));
      worldpack::put(&dir.join("data").join(space).join(folder).join(format!("{name}.json")), table)?;
    }
    worldpack::put(&dir.join("pack.mcmeta"), &json!({"pack": f.meta("Botín cambiado con Metta Launcher")}))?;
    worldpack::put(&dir.join(SOURCE), &serde_json::to_value(loot).unwrap_or_default())
  })
}

/// Lo que suelta cada cosa en el juego sin cambiar.
#[tauri::command(async)]
pub fn loot_tables(state: State<'_, AppState>, world: String, version: String) -> Result<Vec<Table>> {
  let Some(jar) = gamedata::versions(&launcher_root_path(&state.db)).into_iter().find(|v| v.1 == version) else {
    return Ok(Vec::new());
  };
  let files = modgame::files_at(&state, &world, &jar.2, &modgame::LOOT)?;
  Ok(files.all(&FOLDERS).into_iter().map(|(id, v)| view(plain(&id), v)).collect())
}

#[tauri::command(async)]
pub fn loot_read(state: State<'_, AppState>, world: String) -> Result<Loot> {
  let path = worldpack::world_at(&state, &world)?.join("datapacks").join(PACK).join(SOURCE);
  Ok(std::fs::read(path).ok().and_then(|raw| serde_json::from_slice(&raw).ok()).unwrap_or_default())
}

#[tauri::command(async)]
pub fn loot_save(state: State<'_, AppState>, world: String, version: String, loot: Loot) -> Result<()> {
  let dir = worldpack::world_at(&state, &world)?;
  let (jar, format) = worldpack::jar_of(&state, &version)?;
  write(&dir, &loot, format, &modgame::files_at(&state, &world, &jar, &modgame::LOOT)?)
}

#[tauri::command(async)]
pub fn loot_export(state: State<'_, AppState>, world: String, dest: String) -> Result<()> {
  let dir = worldpack::world_at(&state, &world)?.join("datapacks").join(PACK);
  if !dir.is_dir() {
    return Err("Todavía no has cambiado ningún botín.".into());
  }
  paths::zip_tree(&dir, Path::new(&dest), "", &[])
}

#[cfg(test)]
mod tests {
  use super::*;

  fn zombie() -> Value {
    json!({"type": "minecraft:entity", "pools": [
      {"rolls": 1.0, "entries": [{"type": "minecraft:item", "name": "minecraft:rotten_flesh", "functions": [
        {"function": "minecraft:set_count", "add": false, "count": {"type": "minecraft:uniform", "min": 0.0, "max": 2.0}},
        {"function": "minecraft:enchanted_count_increase", "enchantment": "minecraft:looting", "count": 1.0}]}]},
      {"rolls": 1.0, "conditions": [{"condition": "minecraft:killed_by_player"},
        {"condition": "minecraft:random_chance_with_enchanted_bonus", "unenchanted_chance": 0.025, "enchanted_chance": {"type": "minecraft:linear", "base": 0.035, "per_level_above_first": 0.01}}],
       "entries": [{"type": "minecraft:item", "name": "minecraft:iron_ingot"}, {"type": "minecraft:item", "name": "minecraft:carrot", "weight": 3}]}]})
  }

  fn leaves() -> Value {
    json!({"type": "minecraft:block", "pools": [{"rolls": 1.0, "entries": [{"type": "minecraft:alternatives", "children": [
      {"type": "minecraft:item", "name": "minecraft:oak_leaves", "conditions": [{"condition": "minecraft:any_of", "terms": [
        {"condition": "minecraft:match_tool", "predicate": {"items": "minecraft:shears"}},
        {"condition": "minecraft:match_tool", "predicate": {"predicates": {"minecraft:enchantments": [{"enchantments": "minecraft:silk_touch"}]}}}]}]},
      {"type": "minecraft:item", "name": "minecraft:oak_sapling", "conditions": [{"condition": "minecraft:table_bonus", "chances": [0.05, 0.1, 0.9]}]}]}]}]})
  }

  fn edit(drops: &[(&str, DropEdit)]) -> TableEdit {
    TableEdit { drops: drops.iter().map(|(k, v)| (k.to_string(), v.clone())).collect(), ..Default::default() }
  }

  #[test]
  fn tables_are_explained() {
    let t = view("entities/zombie", &zombie());
    assert_eq!((t.groups[0].drops[0].count, t.groups[0].drops[0].at.as_str()), (Some((0.0, 2.0)), "0/0"));
    assert_eq!((t.groups[1].chance, &t.groups[1].needs[..], t.groups[1].drops[1].weight), (Some(0.025), &["player"][..], 3));
    let l = view("blocks/oak_leaves", &leaves());
    let d = &l.groups[0].drops;
    assert_eq!((&d[0].needs[..], d[1].at.as_str(), d[1].chance, d[1].ordered), (&["silkOrShears"][..], "0/0/1", Some(0.05), true));
  }

  #[test]
  fn edits_change_only_what_was_asked() {
    let e = edit(&[
      ("0/0", DropEdit { count: Some((3.0, 5.0)), ..Default::default() }),
      ("1", DropEdit { chance: Some(0.5), ..Default::default() }),
      ("1/0", DropEdit { removed: true, ..Default::default() }),
      ("1/1", DropEdit { weight: Some(9), count: Some((2.0, 2.0)), ..Default::default() }),
    ]);
    let t = apply("entities/zombie", &zombie(), &e, 1).unwrap();
    let f = &t["pools"][0]["entries"][0]["functions"];
    assert_eq!((f[0]["count"]["max"].clone(), f[1].clone()), (json!(5.0), zombie()["pools"][0]["entries"][0]["functions"][1].clone()));
    let c = &t["pools"][1]["conditions"][1];
    assert_eq!(c["unenchanted_chance"], 0.5);
    assert!((c["enchanted_chance"]["base"].as_f64().unwrap() - 0.51).abs() < 1e-9);
    assert_eq!(t["pools"][1]["entries"][0], json!({"type": "minecraft:empty"}));
    assert_eq!((t["pools"][1]["entries"][1]["weight"].clone(), t["pools"][1]["entries"][1]["functions"][0]["count"].clone()), (json!(9), json!(2.0)));
    let t = apply("blocks/oak_leaves", &leaves(), &edit(&[("0/0/1", DropEdit { chance: Some(0.2), ..Default::default() })]), 1).unwrap();
    assert_eq!(t["pools"][0]["entries"][0]["children"][1]["conditions"][0]["chances"], json!([0.2, 0.4, 1.0]));
    // Al 100 % ya no hace falta la condición.
    let t = apply("entities/zombie", &zombie(), &edit(&[("1", DropEdit { chance: Some(1.0), ..Default::default() })]), 1).unwrap();
    assert_eq!(t["pools"][1]["conditions"], json!([{"condition": "minecraft:killed_by_player"}]));
    assert_eq!(apply("entities/zombie", &zombie(), &TableEdit::default(), 1).unwrap(), zombie());
  }

  #[test]
  fn adds_and_multiplies() {
    let added = Added { item: "minecraft:emerald".into(), count: (1.0, 3.0), chance: 0.1, player: true };
    let t = apply("entities/zombie", &zombie(), &TableEdit { times: 2, added: vec![added.clone()], ..Default::default() }, 3).unwrap();
    assert_eq!((t["pools"][0]["rolls"].clone(), t["pools"][2]["rolls"].clone()), (json!(6.0), json!(1.0)));
    assert_eq!(t["pools"][2]["conditions"].as_array().unwrap().len(), 2);
    // Un bloque no «muere» a manos de nadie.
    let t = apply("blocks/oak_leaves", &leaves(), &TableEdit { added: vec![added.clone()], ..Default::default() }, 1).unwrap();
    assert_eq!(t["pools"][1]["conditions"].as_array().unwrap().len(), 1);
    // Una tabla sin nada también admite cosas nuevas.
    let t = apply("entities/bat", &json!({"type": "minecraft:entity"}), &TableEdit { added: vec![added], ..Default::default() }, 1).unwrap();
    assert_eq!(t["pools"][0]["entries"][0]["name"], "minecraft:emerald");
  }

  #[test]
  fn mod_tables_go_to_their_own_folder() {
    let world = std::env::temp_dir().join(format!("metta-botin-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&world).unwrap();
    let mut files = gamedata::Files::fake(vec![("loot_table/entities/zombie", zombie())]);
    files.add("beasts", "loot_table/entities/troll", zombie());
    files.add("beasts", "loot_table/blocks/lair", leaves());
    write(&world, &Loot { mobs: 2, tables: BTreeMap::new() }, Format { data: 90 }, &files).unwrap();
    let data = world.join("datapacks").join(PACK).join("data");
    assert!(data.join("minecraft/loot_table/entities/zombie.json").is_file() && data.join("beasts/loot_table/entities/troll.json").is_file());
    assert!(!data.join("beasts/loot_table/blocks").exists(), "los bloques no son criaturas");
    std::fs::remove_dir_all(world).unwrap();
  }

  #[test]
  fn nonsense_is_rejected() {
    let bad = |d: DropEdit, at: &str| apply("entities/zombie", &zombie(), &edit(&[(at, d)]), 1).is_err();
    assert!(bad(DropEdit { count: Some((3.0, 1.0)), ..Default::default() }, "0/0"));
    assert!(bad(DropEdit { count: Some((0.0, 0.0)), ..Default::default() }, "0/0"));
    assert!(bad(DropEdit { chance: Some(0.0), ..Default::default() }, "0"));
    assert!(bad(DropEdit { weight: Some(0), ..Default::default() }, "0/0"));
    assert!(bad(DropEdit { removed: true, ..Default::default() }, "7/0") && bad(DropEdit { removed: true, ..Default::default() }, "x"));
    let (z, l) = (zombie(), leaves());
    let files: Vec<(&str, &Value)> = vec![("entities/zombie", &z), ("blocks/oak_leaves", &l)];
    assert!(build(&files, &Loot { mobs: 99, ..Default::default() }).is_err());
    assert!(build(&files, &Loot { tables: [("entities/nada".to_string(), TableEdit::default())].into(), ..Default::default() }).is_err());
    assert_eq!(build(&files, &Loot { mobs: 2, ..Default::default() }).unwrap().len(), 1);
  }

  #[test]
  fn included_tables_are_not_multiplied_twice() {
    let sheep = json!({"type": "minecraft:entity", "pools": [{"rolls": 1.0, "entries": [{"type": "minecraft:loot_table", "value": "minecraft:entities/sheep/white"}]}]});
    let white = json!({"type": "minecraft:entity", "pools": [{"rolls": 1.0, "entries": [{"type": "minecraft:item", "name": "minecraft:white_wool"}]}]});
    let bat = json!({"type": "minecraft:entity"});
    let out = build(&[("entities/bat", &bat), ("entities/sheep", &sheep), ("entities/sheep/white", &white)], &Loot { mobs: 2, ..Default::default() }).unwrap();
    assert_eq!(out.iter().map(|(id, _)| id.as_str()).collect::<Vec<_>>(), ["entities/sheep"]);
  }

  /// Cambia todo lo que se puede en todas las tablas del juego: `METTA_ROOT=carpeta`.
  #[test]
  #[ignore]
  fn live_every_table_can_be_edited() {
    for (_, name, jar) in gamedata::versions(Path::new(&std::env::var("METTA_ROOT").unwrap())) {
      let files = gamedata::Files::load(&jar, &modgame::LOOT).unwrap();
      let all = files.within(&FOLDERS);
      let (mut drops, mut locked) = (0, 0);
      for (id, v) in &all {
        let t = view(id, v);
        let mut e = TableEdit::default();
        for d in t.groups.iter().flat_map(|g| &g.drops) {
          drops += 1;
          locked += usize::from(d.count.is_none());
          e.drops.insert(d.at.clone(), DropEdit { count: d.count.map(|_| (2.0, 7.0)), chance: Some(0.25), ..Default::default() });
        }
        for g in &t.groups {
          e.drops.insert(g.at.clone(), DropEdit { chance: Some(0.5), ..Default::default() });
        }
        let after = view(id, &apply(id, v, &e, 1).unwrap());
        for (a, b) in after.groups.iter().zip(&t.groups) {
          assert_eq!((a.chance, a.drops.len(), &a.needs), (Some(0.5), b.drops.len(), &b.needs), "{id}");
          for (x, y) in a.drops.iter().zip(&b.drops) {
            assert_eq!((x.chance.map(|c| (c * 1e6).round()), &x.id, &x.needs), (Some(250_000.0), &y.id, &y.needs), "{id} {}", x.at);
            assert_eq!(x.count, y.count.map(|_| (2.0, 7.0)), "{id} {}", x.at);
          }
        }
      }
      println!("botín {name}: {} tablas, {drops} cosas, {locked} sin cantidad que cambiar; al multiplicar criaturas cambian {}", all.len(), build(&all, &Loot { mobs: 2, ..Default::default() }).unwrap().len());
    }
  }
}
