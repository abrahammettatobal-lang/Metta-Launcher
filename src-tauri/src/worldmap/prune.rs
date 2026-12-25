//! Borra del disco las zonas por las que apenas se ha pasado. El juego las vuelve a
//! generar iguales si alguien regresa, porque dependen solo de la semilla.

use super::chunk::Chunk;
use super::region::{self, Region};
use crate::nbt::{Compound, Tag};
use serde::Serialize;
use std::path::{Path, PathBuf};

const SECTOR: usize = 4096;
/// Chunks que se conservan alrededor de lo importante.
const MARGIN: i32 = 12;
/// También los vecinos de lo que se queda: así no hay cortes al lado de una casa.
const BORDER: i32 = 2;

#[derive(Debug, Serialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PruneReport {
  pub total: u32,
  pub removed: u32,
  pub freed_bytes: u64,
}

/// Hay algo que alguien ha construido o guardado aquí.
fn has_belongings(root: &Compound) -> bool {
  let inner = root.get("Level").and_then(Tag::as_compound).unwrap_or(root);
  let list = inner.get("block_entities").or_else(|| inner.get("TileEntities")).and_then(Tag::as_list).unwrap_or(&[]);
  list.iter().filter_map(Tag::as_compound).any(|b| {
    // Los cofres de las estructuras sin abrir llevan su tabla de botín; uno tuyo, no.
    let id = b.get("id").and_then(Tag::as_str).unwrap_or("").rsplit(':').next().unwrap_or("").to_lowercase();
    let holds = ["chest", "barrel", "shulker", "furnace", "smoker", "sign", "bed", "banner", "beacon", "hopper", "skull"];
    holds.iter().any(|k| id.contains(k)) && b.get("LootTable").is_none() && b.get("Items").and_then(Tag::as_list).map_or(true, |i| !i.is_empty())
  })
}

fn rewrite(path: &Path, keep: &[bool]) -> Result<(), String> {
  let raw = std::fs::read(path).map_err(|e| e.to_string())?;
  if raw.len() < 2 * SECTOR {
    return Ok(());
  }
  let mut out = vec![0u8; 2 * SECTOR];
  for i in (0..1024).filter(|i| keep[*i]) {
    let entry = &raw[i * 4..i * 4 + 4];
    let start = u32::from_be_bytes([0, entry[0], entry[1], entry[2]]) as usize * SECTOR;
    let Some(len) = raw.get(start..start + 4).filter(|_| start >= 2 * SECTOR) else {
      continue;
    };
    let len = u32::from_be_bytes(len.try_into().unwrap_or_default()) as usize + 4;
    let Some(body) = raw.get(start..start + len) else {
      // Un chunk cortado se deja fuera igual que lo haría el juego.
      continue;
    };
    let sector = out.len() / SECTOR;
    out.extend_from_slice(body);
    out.resize(out.len().div_ceil(SECTOR) * SECTOR, 0);
    let count = (out.len() / SECTOR - sector).min(255) as u32;
    out[i * 4..i * 4 + 4].copy_from_slice(&((sector as u32) << 8 | count).to_be_bytes());
    let stamp: [u8; 4] = raw[SECTOR + i * 4..SECTOR + i * 4 + 4].try_into().unwrap_or_default();
    out[SECTOR + i * 4..SECTOR + i * 4 + 4].copy_from_slice(&stamp);
  }
  if out.len() == 2 * SECTOR {
    return std::fs::remove_file(path).map_err(|e| e.to_string());
  }
  crate::paths::write_atomic(path, &out)
}

/// Decide qué chunks se quedan. `None` si el formato no guarda el tiempo jugado.
fn plan(files: &[(i32, i32, PathBuf)], important: &[(i32, i32)], ticks: i64) -> Result<Vec<Vec<bool>>, String> {
  use std::collections::HashSet;
  let scanned = super::parallel(files.len(), |n| -> Result<(HashSet<(i32, i32)>, bool), String> {
    let (rx, rz, path) = &files[n];
    let mut keep = HashSet::new();
    let mut seen_time = false;
    let r = Region::open(path)?;
    for i in 0..1024 {
      let (cx, cz) = (i % 32, i / 32);
      let at = (rx * 32 + cx as i32, rz * 32 + cz as i32);
      match r.chunk(cx, cz) {
        None => {}
        // Lo que no se entiende no se borra.
        Some(Err(_)) => {
          keep.insert(at);
        }
        Some(Ok(doc)) => {
          let c = Chunk::read(&doc.root);
          let inner = doc.root.get("Level").and_then(Tag::as_compound).unwrap_or(&doc.root);
          seen_time |= inner.get("InhabitedTime").is_some();
          if c.inhabited > ticks || has_belongings(&doc.root) {
            keep.insert(at);
          }
        }
      }
    }
    Ok((keep, seen_time))
  });
  let mut keep = HashSet::new();
  let mut seen_time = false;
  for part in scanned {
    let (k, seen) = part?;
    keep.extend(k);
    seen_time |= seen;
  }
  if !seen_time {
    return Err("Este mundo es demasiado antiguo: no guarda por dónde se ha pasado.".into());
  }
  let near = |set: &HashSet<(i32, i32)>, (x, z): (i32, i32)| {
    (-BORDER..=BORDER).any(|dx| (-BORDER..=BORDER).any(|dz| set.contains(&(x + dx, z + dz))))
  };
  Ok(
    files
      .iter()
      .map(|(rx, rz, _)| {
        (0..1024)
          .map(|i| {
            let at = (rx * 32 + i % 32, rz * 32 + i / 32);
            near(&keep, at)
              || important.iter().any(|(x, z)| (x.div_euclid(16) - at.0).abs() <= MARGIN && (z.div_euclid(16) - at.1).abs() <= MARGIN)
          })
          .collect()
      })
      .collect(),
  )
}

pub fn run(dir: &Path, important: &[(i32, i32)], minutes: u32, apply: bool) -> Result<PruneReport, String> {
  let files: Vec<_> = region::list(&dir.join("region")).into_iter().filter(|(_, _, p)| p.extension().is_some_and(|e| e == "mca")).collect();
  if files.is_empty() {
    return Err("No hay zonas que limpiar aquí.".into());
  }
  let plans = plan(&files, important, i64::from(minutes) * 1200)?;
  let mut out = PruneReport::default();
  for ((x, z, path), keep) in files.iter().zip(plans) {
    let r = Region::open(path)?;
    let present: Vec<bool> = (0..1024).map(|i| r.has(i % 32, i / 32)).collect();
    let gone = (0..1024).filter(|i| present[*i] && !keep[*i]).count() as u32;
    out.total += present.iter().filter(|p| **p).count() as u32;
    out.removed += gone;
    if gone == 0 {
      continue;
    }
    // Las criaturas y los puntos de interés van en archivos gemelos.
    for part in ["region", "entities", "poi"] {
      let file = dir.join(part).join(format!("r.{x}.{z}.mca"));
      let Ok(before) = file.metadata().map(|m| m.len()) else {
        continue;
      };
      if apply {
        rewrite(&file, &keep)?;
        out.freed_bytes += before.saturating_sub(file.metadata().map(|m| m.len()).unwrap_or(0));
      } else if let Ok(raw) = std::fs::read(&file) {
        out.freed_bytes += (0..1024).filter(|i| !keep[*i]).map(|i| raw.get(i * 4 + 3).copied().unwrap_or(0) as u64 * SECTOR as u64).sum::<u64>();
      }
    }
  }
  Ok(out)
}

#[cfg(test)]
mod tests {
  use super::*;
  use crate::worldmap::chunk::tests::modern;
  use crate::worldmap::region::tests::write_region;

  fn chunk(minutes: i64, chest: Option<bool>) -> Compound {
    let mut c = modern([1; 16], &["minecraft:air", "minecraft:stone"]);
    c.set("InhabitedTime", Tag::Long(minutes * 1200));
    if let Some(loot) = chest {
      let mut b = Compound::new();
      b.set("id", Tag::String("minecraft:chest".into()));
      if loot {
        b.set("LootTable", Tag::String("x".into()));
      }
      c.set("block_entities", Tag::List(vec![Tag::Compound(b)]));
    }
    c
  }

  #[test]
  fn keeps_homes_borders_and_important_places() {
    let dir = std::env::temp_dir().join(format!("metta-prune-{}", uuid::Uuid::new_v4()));
    let file = dir.join("region/r.0.0.mca");
    let mut all = Vec::new();
    for i in 0..1024usize {
      let (x, z) = (i % 32, i / 32);
      let c = match (x, z) {
        (5, 5) => chunk(30, None),
        (28, 28) => chunk(0, Some(false)),
        (28, 5) => chunk(0, Some(true)),
        _ => chunk(0, None),
      };
      all.push((x, z, c));
    }
    write_region(&file, &all);
    write_region(&dir.join("entities/r.0.0.mca"), &all[..700]);
    let before = std::fs::read(&file).unwrap();

    let preview = run(&dir, &[], 5, false).unwrap();
    assert_eq!((preview.total, preview.removed), (1024, 1024 - 25 - 25));
    assert_eq!(std::fs::read(&file).unwrap(), before, "mirar no cambia nada");
    let done = run(&dir, &[], 5, true).unwrap();
    assert_eq!(done, preview, "lo anunciado es lo que se libera");

    let r = Region::open(&file).unwrap();
    assert!(r.has(5, 5) && r.has(7, 7) && !r.has(8, 8) && r.has(28, 28) && !r.has(28, 5));
    assert_eq!(Chunk::read(&r.chunk(5, 5).unwrap().unwrap().root).inhabited, 36_000);
    let e = Region::open(&dir.join("entities/r.0.0.mca")).unwrap();
    assert!(e.has(5, 5) && !e.has(20, 0));
    std::fs::remove_dir_all(dir).unwrap();
  }

  #[test]
  fn spawn_is_safe_and_empty_regions_disappear() {
    let dir = std::env::temp_dir().join(format!("metta-prune-{}", uuid::Uuid::new_v4()));
    for name in ["r.0.0.mca", "r.4.4.mca"] {
      write_region(&dir.join("region").join(name), &[(0, 0, chunk(0, None)), (20, 0, chunk(0, None))]);
    }
    let done = run(&dir, &[(0, 0)], 5, true).unwrap();
    assert_eq!((done.total, done.removed), (4, 3));
    assert!(!dir.join("region/r.4.4.mca").exists());
    let r = Region::open(&dir.join("region/r.0.0.mca")).unwrap();
    assert!(r.has(0, 0) && !r.has(20, 0));
    std::fs::remove_dir_all(dir).unwrap();
  }

  /// Limpia una copia de un mundo real: `METTA_COPY=carpeta del mundo copiado`.
  #[test]
  #[ignore]
  fn live_prune() {
    let world = PathBuf::from(std::env::var("METTA_COPY").unwrap());
    let keep = crate::worldmap::keep_area(&world, "minecraft:overworld");
    let preview = run(&world, &keep, 1, false).unwrap();
    let start = std::time::Instant::now();
    let done = run(&world, &keep, 1, true).unwrap();
    println!("previsto {preview:?}, hecho {done:?} en {:?}", start.elapsed());
    assert_eq!((preview.total, preview.removed), (done.total, done.removed));
    assert_eq!(run(&world, &keep, 1, false).unwrap().removed, 0, "repetir no borra más");
  }

  #[test]
  fn worlds_without_visit_time_are_left_alone() {
    let dir = std::env::temp_dir().join(format!("metta-prune-{}", uuid::Uuid::new_v4()));
    let mut c = chunk(0, None);
    c.remove("InhabitedTime");
    write_region(&dir.join("region/r.0.0.mca"), &[(0, 0, c)]);
    assert!(run(&dir, &[], 5, true).is_err());
    assert!(dir.join("region/r.0.0.mca").exists());
    std::fs::remove_dir_all(dir).unwrap();
  }
}
