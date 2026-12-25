//! Objetos, comerciantes y criaturas inventados: un paquete de datos con una función por cosa.
//!
//! Las órdenes las escribe la pantalla. Aquí se comprueba que solo dan objetos y crean
//! criaturas, y se dejan en el mundo como `/function metta:nombre`.

use crate::worldpack::{self, jar_of, world_at, Format};
use crate::{paths, AppState};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use tauri::State;

type Result<T> = std::result::Result<T, String>;

const PACK: &str = "metta-creaciones";
const SOURCE: &str = "metta.json";
const MAX: usize = 1000;

fn pack_dir(world: &Path) -> PathBuf {
  world.join("datapacks").join(PACK)
}

fn check(functions: &BTreeMap<String, Vec<String>>) -> Result<()> {
  if functions.len() > MAX {
    return Err("Son demasiadas cosas para un solo mundo.".into());
  }
  for (name, lines) in functions {
    let plain = !name.is_empty() && name.len() <= 60 && name.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_');
    if !plain {
      return Err(format!("«{name}» no vale como nombre."));
    }
    // Una barra al final uniría la línea con la siguiente.
    let safe = |l: &String| (l.starts_with("give @s ") || l.starts_with("summon ")) && !l.contains(['\n', '\r']) && !l.ends_with('\\');
    if !lines.iter().all(safe) {
      return Err(format!("«{name}» lleva algo que no se puede guardar."));
    }
  }
  Ok(())
}

fn write(world: &Path, f: Format, source: &Value, functions: &BTreeMap<String, Vec<String>>) -> Result<()> {
  check(functions)?;
  worldpack::replace(world, PACK, functions.is_empty(), |part| {
    worldpack::put(&part.join("pack.mcmeta"), &json!({"pack": f.meta("Objetos, comerciantes y criaturas, hechos con Metta Launcher")}))?;
    worldpack::put(&part.join(SOURCE), source)?;
    let dir = part.join("data/metta").join(if f.singular() { "function" } else { "functions" });
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    for (name, lines) in functions {
      std::fs::write(dir.join(format!("{name}.mcfunction")), lines.join("\n") + "\n").map_err(|e| format!("No se pudo guardar en el mundo: {e}"))?;
    }
    Ok(())
  })
}

#[tauri::command(async)]
pub fn making_read(state: State<'_, AppState>, world: String) -> Result<Option<Value>> {
  let file = pack_dir(&world_at(&state, &world)?).join(SOURCE);
  Ok(std::fs::read(file).ok().and_then(|raw| serde_json::from_slice(&raw).ok()))
}

#[tauri::command(async)]
pub fn making_save(state: State<'_, AppState>, world: String, version: String, source: Value, functions: BTreeMap<String, Vec<String>>) -> Result<()> {
  let (_, format) = jar_of(&state, &version)?;
  write(&world_at(&state, &world)?, format, &source, &functions)
}

#[tauri::command(async)]
pub fn making_export(state: State<'_, AppState>, world: String, dest: String) -> Result<()> {
  let dir = pack_dir(&world_at(&state, &world)?);
  if !dir.is_dir() {
    return Err("Este mundo todavía no tiene nada que exportar.".into());
  }
  paths::zip_tree(&dir, Path::new(&dest), "", &[])
}

#[cfg(test)]
mod tests {
  use super::*;

  fn one(name: &str, line: &str) -> BTreeMap<String, Vec<String>> {
    BTreeMap::from([(name.to_string(), vec![line.to_string()])])
  }

  #[test]
  fn writes_one_function_per_thing() {
    let world = std::env::temp_dir().join(format!("metta-crear-{}", uuid::Uuid::new_v4()));
    let source = json!({"items": [{"id": "i1"}]});
    write(&world, Format { data: 94 }, &source, &one("espada", "give @s minecraft:stick 1")).unwrap();
    let dir = pack_dir(&world);
    assert_eq!(std::fs::read_to_string(dir.join("data/metta/function/espada.mcfunction")).unwrap(), "give @s minecraft:stick 1\n");
    write(&world, Format { data: 15 }, &source, &one("espada", "summon minecraft:cow ~ ~ ~ {}")).unwrap();
    assert!(dir.join("data/metta/functions/espada.mcfunction").is_file() && !dir.join("data/metta/function").exists());
    write(&world, Format { data: 15 }, &source, &BTreeMap::new()).unwrap();
    assert!(!dir.exists());
    std::fs::remove_dir_all(world).unwrap();
  }

  #[test]
  fn only_gives_and_summons() {
    assert!(check(&one("a_1", "give @s minecraft:stick 1")).is_ok());
    for (name, line) in [("../a", "give @s x"), ("A", "give @s x"), ("", "give @s x"), ("a", "op alguien"), ("a", "give @s x\nop alguien"), ("a", "give @s x\\"), ("a", "give @a x")] {
      assert!(check(&one(name, line)).is_err(), "{name} {line}");
    }
  }
}
