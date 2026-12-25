//! Búsqueda guiada del mod culpable: se apaga una parte de los mods, se prueba
//! el juego y, según funcione o no, se descarta un lado. Con 200 mods bastan 8 pruebas.
//!
//! El estado se guarda en la instancia antes de tocar nada: aunque se cierre el
//! launcher a medias, siempre se puede volver a dejar todo como estaba.

use crate::modmeta;
use crate::{commands::ensure_closed, resolve_under_launcher_root, AppState};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashMap};
use std::path::Path;
use tauri::State;

type Result<T> = std::result::Result<T, String>;

const FILE: &str = "metta-busqueda.json";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Search {
  /// Mods que estaban activos al empezar.
  all: Vec<String>,
  names: HashMap<String, String>,
  /// Qué otros mods de la carpeta necesita cada uno.
  needs: HashMap<String, Vec<String>>,
  /// Los que todavía pueden ser, con cada uno detrás de los que necesita.
  suspects: Vec<String>,
  /// Los que ya se ha visto que funcionan juntos.
  good: BTreeSet<String>,
  /// Los que están puestos en la prueba de ahora.
  testing: BTreeSet<String>,
  round: u32,
  done: bool,
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
  pub round: u32,
  /// Pruebas que quedan, como mucho.
  pub left: u32,
  pub total: usize,
  pub on: usize,
  pub suspects: Vec<Named>,
  pub done: bool,
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Named {
  pub file_name: String,
  pub name: String,
}

impl Search {
  fn new(mods: Vec<(String, Option<modmeta::ModMetadata>)>) -> Result<Self> {
    if mods.len() < 2 {
      return Err("Hacen falta al menos dos mods activos para buscar.".into());
    }
    let mut by_id: HashMap<String, &str> = HashMap::new();
    for (file, meta) in &mods {
      for id in meta.iter().flat_map(|m| m.provides.iter()) {
        by_id.entry(id.clone()).or_insert(file);
      }
    }
    for (file, meta) in &mods {
      if let Some(id) = meta.as_ref().and_then(|m| m.mod_id.clone()) {
        by_id.insert(id, file);
      }
    }
    let mut s = Search::default();
    for (file, meta) in &mods {
      s.all.push(file.clone());
      let Some(m) = meta else { continue };
      s.names.extend(m.name.clone().map(|n| (file.clone(), n)));
      let needs = m.dependencies.iter().filter(|d| d.kind == "required").filter_map(|d| by_id.get(&d.mod_id)).filter(|f| *f != file);
      s.needs.insert(file.clone(), needs.map(|f| f.to_string()).collect());
    }
    // Cada mod detrás de lo que necesita: así cualquier principio de la lista arranca solo.
    let mut order: Vec<String> = Vec::new();
    for f in &s.all {
      let mut group = Vec::new();
      s.with_needs(f, &mut group);
      for g in group {
        if !order.contains(&g) {
          order.push(g);
        }
      }
    }
    s.suspects = order;
    s.next_round();
    Ok(s)
  }

  /// Un mod y todo lo que necesita, con lo necesario delante.
  fn with_needs(&self, file: &str, out: &mut Vec<String>) {
    fn walk(s: &Search, file: &str, seen: &mut BTreeSet<String>, out: &mut Vec<String>) {
      if !seen.insert(file.to_string()) {
        return;
      }
      s.needs.get(file).into_iter().flatten().for_each(|n| walk(s, n, seen, out));
      out.push(file.to_string());
    }
    walk(self, file, &mut BTreeSet::new(), out);
  }

  fn next_round(&mut self) {
    self.round += 1;
    // La mitad, o menos si los que se necesitan entre sí obligan a encenderlos todos.
    let mut take = self.suspects.len() / 2;
    while take > 0 {
      let mut on = Vec::new();
      self.suspects[..take].iter().for_each(|f| self.with_needs(f, &mut on));
      let on: BTreeSet<String> = on.into_iter().chain(self.good.iter().cloned()).collect();
      if self.suspects.iter().any(|s| !on.contains(s)) {
        self.testing = on;
        return;
      }
      take /= 2;
    }
    self.done = true;
    // Al acabar vuelve todo menos lo encontrado y lo que no puede ir sin ello.
    self.testing = self.without(&self.suspects.iter().cloned().collect());
  }

  /// Todos los mods menos esos y los que los necesitan.
  fn without(&self, out: &BTreeSet<String>) -> BTreeSet<String> {
    let needs_one = |f: &String| {
      let mut group = Vec::new();
      self.with_needs(f, &mut group);
      group.iter().any(|g| out.contains(g))
    };
    self.all.iter().filter(|f| !needs_one(f)).cloned().collect()
  }

  fn answer(&mut self, works: bool) {
    if self.done {
      return;
    }
    let testing = std::mem::take(&mut self.testing);
    self.suspects.retain(|s| testing.contains(s) != works);
    if works {
      self.good = testing;
    }
    self.next_round();
  }

  fn progress(&self) -> Progress {
    let named = |f: &String| Named { file_name: f.clone(), name: self.names.get(f).unwrap_or(f).clone() };
    Progress {
      round: self.round,
      left: if self.done { 0 } else { usize::BITS - (self.suspects.len() - 1).leading_zeros() },
      total: self.all.len(),
      on: self.testing.len(),
      suspects: self.suspects.iter().map(named).collect(),
      done: self.done,
    }
  }
}

/// Deja encendidos justo esos. Se puede repetir: lo que ya está bien no se toca.
pub(crate) fn apply(mods: &Path, all: &[String], on: &BTreeSet<String>) -> Result<()> {
  for f in all {
    let (jar, off) = (mods.join(f), mods.join(format!("{f}.disabled")));
    let (from, to) = if on.contains(f) { (off, jar) } else { (jar, off) };
    if from.is_file() && !to.exists() {
      std::fs::rename(&from, &to).map_err(|e| format!("No se pudo cambiar «{f}»: {e}"))?;
    }
  }
  Ok(())
}

/// Hay una búsqueda a medias: los mods apagados no son los que eligió el jugador.
pub(crate) fn ensure_not_searching(instance: &Path) -> Result<()> {
  if instance.join(FILE).is_file() { Err("Termina antes la búsqueda del mod culpable.".into()) } else { Ok(()) }
}

fn load(instance: &Path) -> Result<Option<Search>> {
  match std::fs::read(instance.join(FILE)) {
    Ok(raw) => serde_json::from_slice(&raw).map(Some).map_err(|_| "El archivo de la búsqueda está dañado.".into()),
    Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
    Err(e) => Err(e.to_string()),
  }
}

fn store(instance: &Path, s: &Search) -> Result<()> {
  crate::paths::write_atomic(&instance.join(FILE), &serde_json::to_vec(s).map_err(|e| e.to_string())?)?;
  apply(&instance.join("mods"), &s.all, &s.testing)
}

fn finish(instance: &Path, leave_off: &[String]) -> Result<()> {
  let Some(s) = load(instance)? else { return Ok(()) };
  let off: BTreeSet<String> = leave_off.iter().cloned().collect();
  let on = if off.is_empty() { s.all.iter().cloned().collect() } else { s.without(&off) };
  apply(&instance.join("mods"), &s.all, &on)?;
  std::fs::remove_file(instance.join(FILE)).map_err(|e| e.to_string())
}

type App<'a> = State<'a, AppState>;

#[tauri::command(async)]
pub fn bisect_state(state: App<'_>, instance_path: String) -> Result<Option<Progress>> {
  Ok(load(&resolve_under_launcher_root(&state.db, &instance_path)?)?.map(|s| s.progress()))
}

#[tauri::command(async)]
pub fn bisect_start(state: App<'_>, instance_path: String) -> Result<Progress> {
  ensure_closed(&state, &instance_path)?;
  let dir = resolve_under_launcher_root(&state.db, &instance_path)?;
  if let Some(s) = load(&dir)? {
    return Ok(s.progress());
  }
  let s = Search::new(modmeta::scan(&dir.join("mods")))?;
  store(&dir, &s)?;
  Ok(s.progress())
}

#[tauri::command(async)]
pub fn bisect_answer(state: App<'_>, instance_path: String, works: bool) -> Result<Progress> {
  ensure_closed(&state, &instance_path)?;
  let dir = resolve_under_launcher_root(&state.db, &instance_path)?;
  let mut s = load(&dir)?.ok_or("No hay ninguna búsqueda en marcha.")?;
  s.answer(works);
  store(&dir, &s)?;
  Ok(s.progress())
}

/// Termina y enciende todo, menos los que se quieran dejar apagados y los que los necesitan.
#[tauri::command(async)]
pub fn bisect_finish(state: App<'_>, instance_path: String, leave_off: Vec<String>) -> Result<()> {
  ensure_closed(&state, &instance_path)?;
  finish(&resolve_under_launcher_root(&state.db, &instance_path)?, &leave_off)
}

#[cfg(test)]
mod tests {
  use super::*;
  use crate::modmeta::{ModDependency, ModMetadata};

  fn pack(n: usize, needs: impl Fn(usize) -> Vec<usize>) -> Vec<(String, Option<ModMetadata>)> {
    let dep = |i: usize| ModDependency { mod_id: format!("m{i}"), range: None, kind: "required".into() };
    (0..n)
      .map(|i| (format!("{i:03}.jar"), Some(ModMetadata { mod_id: Some(format!("m{i}")), dependencies: needs(i).into_iter().map(dep).collect(), ..Default::default() })))
      .collect()
  }

  /// Busca con un juego de mentira y comprueba que cada prueba podría arrancar.
  fn solve(mods: &[(String, Option<ModMetadata>)], fails: impl Fn(&BTreeSet<String>) -> bool) -> (Vec<String>, u32) {
    let mut s = Search::new(mods.to_vec()).unwrap();
    while !s.done {
      for f in &s.testing {
        assert!(s.needs[f].iter().all(|n| s.testing.contains(n)), "a {f} le falta algo");
      }
      s.answer(!fails(&s.testing.clone()));
      assert!(s.round < 40);
    }
    (s.suspects.clone(), s.round - 1)
  }

  #[test]
  fn finds_any_mod_in_few_rounds() {
    // Cada mod necesita otro de más adelante: la lista no viene ordenada.
    let mods = pack(100, |i| if i % 3 == 0 && i + 7 < 100 { vec![i + 7] } else { vec![] });
    for bad in 0..100 {
      let bad = format!("{bad:03}.jar");
      let (found, rounds) = solve(&mods, |on| on.contains(&bad));
      assert_eq!(found, [bad]);
      assert!(rounds <= 9, "{rounds}");
    }
  }

  #[test]
  fn finds_one_of_two_that_clash() {
    let mods = pack(40, |_| vec![]);
    let (found, _) = solve(&mods, |on| on.contains("005.jar") && on.contains("033.jar"));
    assert!(found == ["005.jar"] || found == ["033.jar"], "{found:?}");
  }

  #[test]
  fn mods_that_need_each_other_come_out_together() {
    let mods = pack(5, |i| match i {
      1 => vec![2],
      2 => vec![1],
      _ => vec![],
    });
    let (found, _) = solve(&mods, |on| on.contains("002.jar"));
    assert_eq!(found.iter().map(String::as_str).collect::<BTreeSet<_>>(), ["001.jar", "002.jar"].into());
    assert!(Search::new(pack(1, |_| vec![])).is_err());
  }

  #[test]
  fn everything_goes_back_to_its_place() {
    let dir = std::env::temp_dir().join(format!("metta-bisect-{}", uuid::Uuid::new_v4()));
    let mods = dir.join("mods");
    std::fs::create_dir_all(&mods).unwrap();
    let pack = pack(6, |i| if i == 4 { vec![2] } else { vec![] });
    pack.iter().for_each(|(f, _)| std::fs::write(mods.join(f), f).unwrap());
    std::fs::write(mods.join("ya-apagado.jar.disabled"), "x").unwrap();
    let on = || {
      let mut v: Vec<String> = std::fs::read_dir(&mods).unwrap().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).filter(|f| f.ends_with(".jar")).collect();
      v.sort();
      v
    };
    let mut s = Search::new(pack.clone()).unwrap();
    store(&dir, &s).unwrap();
    assert_eq!(on().len(), 3);
    s = load(&dir).unwrap().unwrap();
    s.answer(false);
    store(&dir, &s).unwrap();
    finish(&dir, &[]).unwrap();
    assert_eq!(on().len(), 6, "todos como estaban, y el que ya estaba apagado sigue apagado");
    assert!(load(&dir).unwrap().is_none());
    store(&dir, &Search::new(pack).unwrap()).unwrap();
    finish(&dir, &["002.jar".into()]).unwrap();
    assert_eq!(on(), ["000.jar", "001.jar", "003.jar", "005.jar"], "el que lo necesita tampoco puede ir");
    std::fs::remove_dir_all(dir).unwrap();
  }
}
