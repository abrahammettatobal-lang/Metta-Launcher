//! Qué ocupa espacio en la carpeta del launcher y qué se puede borrar sin riesgo.

use crate::db::InstanceRow;
use crate::paths;
use serde::Serialize;
use std::collections::HashSet;
use std::path::Path;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageSlice {
  pub key: String,
  pub label: String,
  pub bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupOption {
  pub key: String,
  pub label: String,
  pub detail: String,
  pub bytes: u64,
  pub count: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstanceUsage {
  pub id: String,
  pub name: String,
  pub total: u64,
  pub mods: u64,
  pub saves: u64,
  pub screenshots: u64,
  pub packs: u64,
  pub logs: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageReport {
  pub total: u64,
  /// Libre en ese disco, si el sistema lo dice.
  pub free: Option<u64>,
  pub slices: Vec<StorageSlice>,
  pub instances: Vec<InstanceUsage>,
  pub cleanup: Vec<CleanupOption>,
}

const OLD_LOG_DAYS: u64 = 14;

fn older_than(path: &Path, days: u64) -> bool {
  path
    .metadata()
    .and_then(|m| m.modified())
    .ok()
    .and_then(|t| t.elapsed().ok())
    .is_some_and(|age| age.as_secs() > days * 86_400)
}

fn children(dir: &Path) -> Vec<std::path::PathBuf> {
  std::fs::read_dir(dir).into_iter().flatten().flatten().map(|e| e.path()).collect()
}

fn name_of(path: &Path) -> String {
  path.file_name().unwrap_or_default().to_string_lossy().to_string()
}

/// Rutas que borraría cada limpieza. Solo contenido que el launcher vuelve a descargar o ya caducó.
fn targets(root: &Path, instances: &[InstanceRow], key: &str) -> Result<Vec<std::path::PathBuf>, String> {
  Ok(match key {
    "logs" => instances
      .iter()
      .flat_map(|i| {
        let dir = root.join(&i.instance_path);
        let mut files = children(&dir.join("logs"));
        files.extend(children(&dir.join("crash-reports")));
        files
      })
      .filter(|p| p.is_file() && name_of(p) != "latest.log" && older_than(p, OLD_LOG_DAYS))
      .collect(),
    "versions" => {
      let used: HashSet<&str> = instances.iter().map(|i| i.minecraft_version.as_str()).collect();
      children(&root.join("shared/versions"))
        .into_iter()
        // Las carpetas de Forge/NeoForge llevan otro nombre: ante la duda no se tocan.
        .filter(|p| {
          let name = name_of(p);
          p.is_dir() && p.join(format!("{name}.jar")).is_file() && !used.contains(name.as_str()) && is_plain_version(&name)
        })
        .collect()
    }
    "java" => children(&root.join("shared/java"))
      .into_iter()
      .filter(|p| p.is_file() && [".tar.gz", ".zip"].iter().any(|e| name_of(p).ends_with(e)))
      .collect(),
    "partial" => partial_files(&root.join("shared"), 6),
    "trash" => children(&root.join("trash")),
    other => return Err(format!("Limpieza desconocida: {other}")),
  })
}

fn is_plain_version(name: &str) -> bool {
  let mut parts = name.split('.');
  let numeric = parts.all(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_digit()));
  numeric && name.contains('.')
}

/// Descargas a medias de más de un día (una activa sigue escribiéndose).
fn partial_files(dir: &Path, depth: usize) -> Vec<std::path::PathBuf> {
  let mut out = Vec::new();
  for path in children(dir) {
    if path.is_dir() {
      if depth > 0 {
        out.extend(partial_files(&path, depth - 1));
      }
    } else if name_of(&path).ends_with(".part") && older_than(&path, 1) {
      out.push(path);
    }
  }
  out
}

const CLEANUPS: [(&str, &str, &str); 5] = [
  ("trash", "Papelera", "Mods, mundos y capturas que borraste desde el launcher."),
  ("versions", "Versiones sin usar", "Archivos de Minecraft que ninguna instancia necesita. Se descargan de nuevo si hacen falta."),
  ("java", "Instaladores de Java", "Los archivos comprimidos de los Java que ya están instalados."),
  ("logs", "Registros antiguos", "Registros e informes de error de hace más de 14 días."),
  ("partial", "Descargas a medias", "Restos de descargas interrumpidas."),
];

pub fn report(root: &Path, instances: &[InstanceRow]) -> StorageReport {
  let usage: Vec<InstanceUsage> = std::thread::scope(|s| {
    let jobs: Vec<_> = instances
      .iter()
      .map(|i| {
        s.spawn(move || {
          let dir = root.join(&i.instance_path);
          let size = |rel: &str| paths::dir_size(&dir.join(rel));
          InstanceUsage {
            id: i.id.clone(),
            name: i.name.clone(),
            total: paths::dir_size(&dir),
            mods: size("mods"),
            saves: size("saves"),
            screenshots: size("screenshots"),
            packs: size("resourcepacks") + size("shaderpacks"),
            logs: size("logs") + size("crash-reports"),
          }
        })
      })
      .collect();
    jobs.into_iter().filter_map(|j| j.join().ok()).collect()
  });
  let mut slices: Vec<StorageSlice> = [
    ("assets", "Recursos de Minecraft", "shared/assets"),
    ("libraries", "Librerías", "shared/libraries"),
    ("versions", "Versiones", "shared/versions"),
    ("java", "Java", "shared/java"),
    ("backups", "Copias de seguridad", "backups"),
    ("trash", "Papelera", "trash"),
  ]
  .iter()
  .map(|(key, label, rel)| StorageSlice {
    key: (*key).into(),
    label: (*label).into(),
    bytes: paths::dir_size(&root.join(rel)),
  })
  .collect();
  slices.insert(
    0,
    StorageSlice { key: "instances".into(), label: "Instancias".into(), bytes: usage.iter().map(|u| u.total).sum() },
  );
  let total = paths::dir_size(root);
  let known: u64 = slices.iter().map(|s| s.bytes).sum();
  slices.push(StorageSlice { key: "other".into(), label: "Otros".into(), bytes: total.saturating_sub(known) });
  slices.retain(|s| s.bytes > 0);
  let mut instances_usage = usage;
  instances_usage.sort_by(|a, b| b.total.cmp(&a.total));
  let cleanup = CLEANUPS
    .iter()
    .filter_map(|(key, label, detail)| {
      let list = targets(root, instances, key).ok()?;
      (!list.is_empty()).then(|| CleanupOption {
        key: (*key).into(),
        label: (*label).into(),
        detail: (*detail).into(),
        bytes: list.iter().map(|p| paths::dir_size(p)).sum(),
        count: list.len(),
      })
    })
    .collect();
  StorageReport { total, free: crate::checkup::free_space(root), slices, instances: instances_usage, cleanup }
}

/// Ejecuta las limpiezas elegidas y devuelve los bytes liberados.
pub fn clean(root: &Path, instances: &[InstanceRow], keys: &[String]) -> Result<u64, String> {
  let mut freed = 0;
  for key in keys {
    for path in targets(root, instances, key)? {
      let size = paths::dir_size(&path);
      let result = if path.is_dir() { std::fs::remove_dir_all(&path) } else { std::fs::remove_file(&path) };
      if result.is_ok() {
        freed += size;
      }
    }
  }
  Ok(freed)
}

#[cfg(test)]
mod tests {
  use super::*;

  fn row(id: &str, version: &str) -> InstanceRow {
    serde_json::from_value(serde_json::json!({
      "id": id, "name": id, "minecraftVersion": version, "loaderType": "vanilla", "loaderVersion": version,
      "instancePath": format!("instances/{id}"), "icon": "default", "minRamMb": 512, "maxRamMb": 2048,
      "javaPath": null, "jvmArgs": "", "gameArgs": "", "gameResolution": null, "customClientJar": null,
      "lastPlayedAt": null, "createdAt": "", "updatedAt": ""
    }))
    .unwrap()
  }

  #[test]
  fn unused_versions_only() {
    let root = std::env::temp_dir().join(format!("metta-sto-{}", uuid::Uuid::new_v4()));
    for v in ["1.21.8", "1.20.1", "1.20.1-forge-47.4.0"] {
      let dir = root.join("shared/versions").join(v);
      std::fs::create_dir_all(&dir).unwrap();
      std::fs::write(dir.join(format!("{v}.jar")), vec![0; 100]).unwrap();
    }
    std::fs::create_dir_all(root.join("instances/a/saves")).unwrap();
    std::fs::write(root.join("instances/a/saves/x"), vec![0; 50]).unwrap();
    let list = [row("a", "1.21.8")];
    let r = report(&root, &list);
    assert_eq!(r.total, 350);
    assert_eq!(r.instances[0].saves, 50);
    assert_eq!(r.cleanup.len(), 1);
    assert_eq!((r.cleanup[0].bytes, r.cleanup[0].count), (100, 1));
    assert_eq!(clean(&root, &list, &["versions".into()]).unwrap(), 100);
    assert!(root.join("shared/versions/1.21.8").exists());
    assert!(root.join("shared/versions/1.20.1-forge-47.4.0").exists());
    assert!(!root.join("shared/versions/1.20.1").exists());
    assert!(clean(&root, &list, &["instances".into()]).is_err());
    std::fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn plain_versions() {
    assert!(is_plain_version("1.21") && is_plain_version("26.2.1"));
    assert!(!is_plain_version("1.21-rc1") && !is_plain_version("fabric") && !is_plain_version("25w14a"));
  }
}
