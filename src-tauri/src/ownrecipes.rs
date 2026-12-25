//! Recetas propias: un paquete de datos que se escribe solo dentro del mundo.

use crate::worldpack::{self, valid_id, world_at, Format};
use crate::{gamedata, modgame, paths, AppState};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::path::{Path, PathBuf};
use tauri::State;

type Result<T> = std::result::Result<T, String>;

const PACK: &str = "metta-recetas";
/// Lo que se eligió en la pantalla, para poder seguir editándolo.
const SOURCE: &str = "metta.json";
const MAX: usize = 500;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct OwnRecipe {
  /// `shaped`, `shapeless`, `smelting`, `blasting`, `smoking`, `campfire` o `stonecutting`.
  pub kind: String,
  /// Las nueve casillas de la mesa; para lo demás, solo la primera.
  pub cells: Vec<Option<String>>,
  pub result: String,
  pub count: u32,
  /// Segundos en el horno.
  #[serde(default)]
  pub seconds: Option<u32>,
  #[serde(default)]
  pub xp: Option<f32>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct OwnRecipes {
  pub recipes: Vec<OwnRecipe>,
  /// Recetas del juego que se quitan, por el objeto que dan.
  #[serde(default)]
  pub removed: Vec<String>,
}

/// Los ingredientes son texto a secas desde la 1.21.2.
fn plain(f: Format) -> bool {
  f.data >= 57
}

/// El resultado lleva `id` desde la 1.20.5.
fn by_id(f: Format) -> bool {
  f.data >= 41
}

fn folder(f: Format) -> &'static str {
  if f.singular() { "recipe" } else { "recipes" }
}

fn ingredient(id: &str, f: Format) -> Value {
  match id.strip_prefix('#') {
    _ if plain(f) => json!(id),
    Some(tag) => json!({"tag": tag}),
    None => json!({"item": id}),
  }
}

/// La receta como la espera el juego.
fn build(r: &OwnRecipe, f: Format) -> Result<Value> {
  let used: Vec<&String> = r.cells.iter().flatten().collect();
  if used.is_empty() {
    return Err("Hay una receta sin ingredientes.".into());
  }
  if r.result.starts_with('#') || !valid_id(&r.result) || !used.iter().all(|i| valid_id(i)) {
    return Err("Hay un objeto que no existe.".into());
  }
  if !(1..=64).contains(&r.count) || r.cells.len() > 9 {
    return Err("La cantidad tiene que estar entre 1 y 64.".into());
  }
  let many = if by_id(f) { json!({"id": r.result, "count": r.count}) } else { json!({"item": r.result, "count": r.count}) };
  let first = || ingredient(used[0], f);
  Ok(match r.kind.as_str() {
    "shaped" => {
      let cell = |x: usize, y: usize| r.cells.get(y * 3 + x).and_then(Option::as_ref);
      let rows: Vec<usize> = (0..3).filter(|y| (0..3).any(|x| cell(x, *y).is_some())).collect();
      let cols: Vec<usize> = (0..3).filter(|x| (0..3).any(|y| cell(*x, y).is_some())).collect();
      let (mut key, mut known): (Map<String, Value>, Vec<&String>) = (Map::new(), Vec::new());
      let mut pattern = Vec::new();
      // Se recorta el borde vacío para que valga en cualquier parte de la mesa.
      for y in rows[0]..=rows[rows.len() - 1] {
        let mut line = String::new();
        for x in cols[0]..=cols[cols.len() - 1] {
          let Some(id) = cell(x, y) else {
            line.push(' ');
            continue;
          };
          let i = known.iter().position(|k| *k == id).unwrap_or_else(|| {
            known.push(id);
            known.len() - 1
          });
          let letter = char::from(b'A' + i as u8);
          key.insert(letter.to_string(), ingredient(id, f));
          line.push(letter);
        }
        pattern.push(line);
      }
      json!({"type": "minecraft:crafting_shaped", "category": "misc", "pattern": pattern, "key": key, "result": many})
    }
    "shapeless" => {
      let all: Vec<Value> = used.iter().map(|i| ingredient(i, f)).collect();
      json!({"type": "minecraft:crafting_shapeless", "category": "misc", "ingredients": all, "result": many})
    }
    "smelting" | "blasting" | "smoking" | "campfire" => {
      let kind = if r.kind == "campfire" { "campfire_cooking" } else { r.kind.as_str() };
      let seconds = r.seconds.unwrap_or(10).clamp(1, 3600);
      // En el horno siempre sale de uno en uno.
      let result = if by_id(f) { json!({"id": r.result}) } else { json!(r.result) };
      json!({
        "type": format!("minecraft:{kind}"), "category": "misc", "ingredient": first(), "result": result,
        "cookingtime": seconds * 20, "experience": r.xp.unwrap_or(0.0).clamp(0.0, 100.0),
      })
    }
    "stonecutting" if by_id(f) => json!({"type": "minecraft:stonecutting", "ingredient": first(), "result": many}),
    "stonecutting" => json!({"type": "minecraft:stonecutting", "ingredient": first(), "result": r.result, "count": r.count}),
    _ => return Err("Ese tipo de receta no existe.".into()),
  })
}

fn pack_dir(world: &Path) -> PathBuf {
  world.join("datapacks").join(PACK)
}

fn read(world: &Path) -> OwnRecipes {
  std::fs::read(pack_dir(world).join(SOURCE)).ok().and_then(|raw| serde_json::from_slice(&raw).ok()).unwrap_or_default()
}

fn write(world: &Path, own: &OwnRecipes, f: Format, vanilla: &dyn Fn(&str) -> Vec<String>) -> Result<()> {
  if own.recipes.len() > MAX {
    return Err(format!("Son demasiadas recetas: el máximo es {MAX}."));
  }
  let built: Vec<Value> = own.recipes.iter().map(|r| build(r, f)).collect::<Result<_>>()?;
  // Sin recetas no hace falta paquete.
  worldpack::replace(world, PACK, own.recipes.is_empty() && own.removed.is_empty(), |part| {
    for (i, (r, own)) in built.iter().zip(&own.recipes).enumerate() {
      let name = own.result.rsplit([':', '/']).next().unwrap_or("receta");
      worldpack::put(&part.join("data/metta").join(folder(f)).join(format!("{:03}_{name}.json", i + 1)), r)?;
    }
    let mut meta = json!({"pack": f.meta("Recetas propias, hechas con Metta Launcher")});
    // El filtro existe desde la 1.19.
    let block: Vec<Value> = own
      .removed
      .iter()
      .flat_map(|item| vanilla(item))
      .map(|id| {
        let (space, name) = id.split_once(':').unwrap_or(("minecraft", &id));
        json!({"namespace": space, "path": format!("{}/{}\\.json", folder(f), name.replace('.', "\\."))})
      })
      .collect();
    if !block.is_empty() {
      if f.data < 10 {
        return Err("Quitar recetas del juego solo funciona desde Minecraft 1.19.".into());
      }
      meta["filter"] = json!({"block": block});
    }
    worldpack::put(&part.join("pack.mcmeta"), &meta)?;
    worldpack::put(&part.join(SOURCE), &serde_json::to_value(own).unwrap_or_default())
  })
}

#[tauri::command(async)]
pub fn own_recipes(state: State<'_, AppState>, world: String) -> Result<OwnRecipes> {
  Ok(read(&world_at(&state, &world)?))
}

#[tauri::command(async)]
pub fn own_recipes_save(state: State<'_, AppState>, world: String, version: String, recipes: OwnRecipes) -> Result<()> {
  let dir = world_at(&state, &world)?;
  let (jar, format) = worldpack::jar_of(&state, &version)?;
  let known = gamedata::recipe_names(&modgame::files_at(&state, &world, &jar, &["recipe/", "recipes/"])?);
  let of = |item: &str| known.iter().filter(|(_, result)| result == item).map(|(name, _)| name.clone()).collect();
  write(&dir, &recipes, format, &of)
}

/// Para quien quiera compartirlas o usarlas en un servidor.
#[tauri::command(async)]
pub fn own_recipes_export(state: State<'_, AppState>, world: String, dest: String) -> Result<()> {
  let dir = pack_dir(&world_at(&state, &world)?);
  if !dir.is_dir() {
    return Err("Todavía no hay ninguna receta que exportar.".into());
  }
  paths::zip_tree(&dir, Path::new(&dest), "", &[])
}

#[cfg(test)]
mod tests {
  use super::*;

  fn own(kind: &str, cells: &[&str]) -> OwnRecipe {
    let cells = cells.iter().map(|c| (!c.is_empty()).then(|| if c.contains(':') { c.to_string() } else { format!("minecraft:{c}") })).collect();
    OwnRecipe { kind: kind.into(), cells, result: "minecraft:saddle".into(), count: 2, seconds: None, xp: None }
  }
  const NEW: Format = Format { data: 94 };

  #[test]
  fn shapes_are_trimmed_and_lettered() {
    let r = build(&own("shaped", &["", "leather", "leather", "", "#minecraft:planks", "", "", "", ""]), NEW).unwrap();
    assert_eq!(r["pattern"], json!(["AA", "B "]));
    assert_eq!(r["key"], json!({"A": "minecraft:leather", "B": "#minecraft:planks"}));
    assert_eq!(r["result"], json!({"id": "minecraft:saddle", "count": 2}));
    // Un hueco en medio se respeta.
    let r = build(&own("shaped", &["stick", "", "stick", "", "", "", "stick", "", "stick"]), NEW).unwrap();
    assert_eq!(r["pattern"], json!(["A A", "   ", "A A"]));
  }

  #[test]
  fn each_era_gets_its_own_format() {
    let r = own("shapeless", &["#minecraft:planks", "stone"]);
    let (mid, old) = (Format { data: 48 }, Format { data: 15 });
    assert_eq!(build(&r, NEW).unwrap()["ingredients"], json!(["#minecraft:planks", "minecraft:stone"]));
    assert_eq!(build(&r, mid).unwrap()["ingredients"], json!([{"tag": "minecraft:planks"}, {"item": "minecraft:stone"}]));
    assert_eq!(build(&r, old).unwrap()["result"], json!({"item": "minecraft:saddle", "count": 2}));
    let s = own("smelting", &["stone"]);
    assert_eq!((build(&s, NEW).unwrap()["cookingtime"].clone(), build(&s, old).unwrap()["result"].clone()), (json!(200), json!("minecraft:saddle")));
    assert_eq!(build(&own("stonecutting", &["stone"]), old).unwrap()["count"], json!(2));
    assert_eq!((folder(NEW), folder(mid), folder(old)), ("recipe", "recipe", "recipes"));
  }

  #[test]
  fn nonsense_is_rejected() {
    assert!(build(&own("shaped", &["", ""]), NEW).is_err());
    assert!(build(&own("shaped", &["minecraft:Mal Escrito"]), NEW).is_err());
    assert!(build(&own("magia", &["stone"]), NEW).is_err());
    assert!(build(&OwnRecipe { count: 0, ..own("shaped", &["stone"]) }, NEW).is_err());
    assert!(build(&OwnRecipe { result: "#minecraft:planks".into(), ..own("shaped", &["stone"]) }, NEW).is_err());
  }

  #[test]
  fn the_pack_is_replaced_whole() {
    let world = std::env::temp_dir().join(format!("metta-recetas-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&world).unwrap();
    let vanilla = |item: &str| if item == "minecraft:tnt" { vec!["minecraft:tnt".to_string()] } else { vec![] };
    let mut all = OwnRecipes { recipes: vec![own("shaped", &["stone"]), own("smelting", &["dirt"])], removed: vec!["minecraft:tnt".into()] };
    write(&world, &all, NEW, &vanilla).unwrap();
    let dir = pack_dir(&world);
    let meta: Value = serde_json::from_slice(&std::fs::read(dir.join("pack.mcmeta")).unwrap()).unwrap();
    assert_eq!(meta["filter"]["block"][0]["path"], "recipe/tnt\\.json");
    assert_eq!(read(&world), all);
    all.recipes.pop();
    write(&world, &all, NEW, &vanilla).unwrap();
    assert_eq!(std::fs::read_dir(dir.join("data/metta/recipe")).unwrap().count(), 1);
    // Si algo está mal, lo anterior se queda como estaba.
    let bad = OwnRecipes { recipes: vec![own("magia", &["stone"])], removed: vec![] };
    assert!(write(&world, &bad, NEW, &vanilla).is_err());
    assert_eq!(read(&world), all);
    assert!(write(&world, &all, Format { data: 7 }, &vanilla).unwrap_err().contains("1.19"));
    assert_eq!(read(&world), all);
    write(&world, &OwnRecipes::default(), NEW, &vanilla).unwrap();
    assert_eq!(std::fs::read_dir(world.join("datapacks")).unwrap().count(), 0);
    std::fs::remove_dir_all(world).unwrap();
  }

  /// Las recetas que se escriben tienen los mismos campos que las del juego: `METTA_ROOT=carpeta`.
  #[test]
  #[ignore]
  fn live_same_shape_as_the_game() {
    for (_, name, jar) in gamedata::versions(Path::new(&std::env::var("METTA_ROOT").unwrap())) {
      let f = worldpack::format_of(&jar).unwrap();
      let files = gamedata::Files::load(&jar, &["recipe/", "recipes/"]).unwrap();
      let all = files.within(&["recipe", "recipes"]);
      let mut seen = 0;
      for (kind, vanilla) in [("shaped", "crafting_shaped"), ("shapeless", "crafting_shapeless"), ("smelting", "smelting"), ("stonecutting", "stonecutting"), ("campfire", "campfire_cooking")] {
        let mine = build(&own(kind, &["stone"]), f).unwrap();
        let theirs: Vec<_> = all.iter().filter(|(_, v)| v["type"].as_str().is_some_and(|t| t.trim_start_matches("minecraft:") == vanilla)).collect();
        assert!(!theirs.is_empty(), "{name} {kind}");
        // Cada campo mío existe en alguna receta suya y con el mismo tipo de dato.
        for (k, v) in mine.as_object().unwrap() {
          let same = |t: &Value| std::mem::discriminant(&t[k]) == std::mem::discriminant(v) || k == "category";
          assert!(theirs.iter().any(|(_, t)| same(t)), "{name} {kind}: {k} = {v}");
        }
        seen += theirs.len();
      }
      println!("recetas {name}: formato {}, {seen} comparadas, {} con nombre", f.data, gamedata::recipe_names(&files).len());
    }
  }
}
