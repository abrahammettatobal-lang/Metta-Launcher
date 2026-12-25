//! Lo que necesitan las versiones antiguas para arrancar bien y sin peligro.

use crate::{hosting, launcher_root_path, paths, resolve_under_launcher_root, AppState};
use serde::Deserialize;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use tauri::State;

type Result<T> = std::result::Result<T, String>;

#[derive(Deserialize)]
struct Index {
  /// De la 1.6 a la 1.7.2: una carpeta compartida con cada archivo por su nombre.
  #[serde(default, rename = "virtual")]
  shared: bool,
  /// Antes de la 1.6: los busca en `resources`, dentro de la partida.
  #[serde(default)]
  map_to_resources: bool,
  objects: HashMap<String, Object>,
}

#[derive(Deserialize)]
struct Object {
  hash: String,
  size: u64,
}

/// Las versiones modernas buscan los archivos por su huella; las antiguas, por su nombre.
fn prepare(assets: &Path, id: &str, instance: &Path) -> Result<PathBuf> {
  let raw = std::fs::read(assets.join("indexes").join(format!("{}.json", crate::worlds::safe_folder(id)?))).map_err(|e| format!("Falta la lista de recursos: {e}"))?;
  let index: Index = serde_json::from_slice(&raw).map_err(|e| format!("La lista de recursos está dañada: {e}"))?;
  let dest = if index.map_to_resources {
    instance.join("resources")
  } else if index.shared {
    assets.join("virtual").join(id)
  } else {
    return Ok(assets.to_path_buf());
  };
  for (name, object) in &index.objects {
    let Ok(to) = paths::normalize_join(&dest, name) else { continue };
    if to.metadata().is_ok_and(|m| m.len() == object.size) {
      continue;
    }
    let Some(from) = object.hash.get(..2).map(|two| assets.join("objects").join(two).join(&object.hash)) else { continue };
    if let Some(parent) = to.parent() {
      std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    // Copia, no enlace: el juego antiguo puede escribir ahí y los originales son de todos.
    std::fs::copy(&from, &to).map_err(|e| format!("No se pudo preparar {name}: {e}"))?;
  }
  Ok(dest)
}

#[tauri::command(async)]
pub fn assets_prepare_old(state: State<'_, AppState>, index_id: String, instance_path: String) -> Result<String> {
  let instance = resolve_under_launcher_root(&state.db, &instance_path)?;
  let dir = prepare(&launcher_root_path(&state.db).join("shared/assets"), &index_id, &instance)?;
  Ok(dir.to_string_lossy().to_string())
}

#[tauri::command(async)]
pub fn client_log4j_config(state: State<'_, AppState>) -> Result<String> {
  let path = launcher_root_path(&state.db).join("shared/log4j2-seguro.xml");
  if std::fs::read(&path).ok().as_deref() != Some(hosting::LOG4J_CONFIG.as_bytes()) {
    paths::write_atomic(&path, hosting::LOG4J_CONFIG.as_bytes())?;
  }
  Ok(path.to_string_lossy().to_string())
}

// ─── Forge anterior a 1.12.2 ─────────────────────────────────────────────────

const FORGE_MAVEN: &str = "https://maven.minecraftforge.net/";

/// `grupo:nombre:versión` → `grupo/nombre/versión/nombre-versión`.
fn maven_path(name: &str) -> Option<String> {
  let mut parts = name.split(':');
  let (group, artifact, version) = (parts.next()?, parts.next()?, parts.next()?);
  Some(format!("{}/{artifact}/{version}/{artifact}-{version}", group.replace('.', "/")))
}

/// Aquellos instaladores solo funcionan con su ventana: se hace lo mismo que harían.
/// `None` si el instalador es de los nuevos, que sí se pueden ejecutar solos.
fn install_forge(root: &Path, installer: &Path, key: &str) -> Result<Option<serde_json::Value>> {
  use std::io::Read;
  let file = std::fs::File::open(installer).map_err(|e| e.to_string())?;
  let mut zip = zip::ZipArchive::new(std::io::BufReader::new(file)).map_err(|e| format!("El instalador de Forge está dañado: {e}"))?;
  let mut read = |name: &str| -> Result<Vec<u8>> {
    let mut out = Vec::new();
    zip.by_name(name).map_err(|_| format!("Al instalador de Forge le falta {name}."))?.read_to_end(&mut out).map_err(|e| e.to_string())?;
    Ok(out)
  };
  let profile: serde_json::Value = serde_json::from_slice(&read("install_profile.json")?).map_err(|e| format!("El instalador de Forge está dañado: {e}"))?;
  let (Some(jar), Some(name), true) = (profile["install"]["filePath"].as_str(), profile["install"]["path"].as_str(), profile["versionInfo"].is_object()) else { return Ok(None) };
  let data = read(jar)?;
  let base = maven_path(name).ok_or("El instalador de Forge está dañado.")?;
  let path = format!("{base}.jar");
  let dest = paths::normalize_join(&root.join("shared/libraries"), &path)?;
  paths::write_atomic(&dest, &data)?;
  let sha1 = crate::download::sha1_file_hex(&dest)?;

  let mut version = profile["versionInfo"].clone();
  if version["inheritsFrom"].is_null() {
    // Los más viejos lo repetían todo sin decir de dónde salía.
    version["inheritsFrom"] = profile["install"]["minecraft"].clone();
  }
  let libraries = version["libraries"].as_array_mut().ok_or("El instalador de Forge está dañado.")?;
  // Algunas son solo para servidores.
  libraries.retain(|l| l["clientreq"] != serde_json::json!(false));
  for lib in libraries.iter_mut() {
    if lib["name"] == serde_json::json!(name) {
      // En la web lleva otro final: así también se puede reparar.
      lib["downloads"] = serde_json::json!({"artifact": {"path": path, "sha1": sha1, "size": data.len(), "url": format!("{FORGE_MAVEN}{base}-universal.jar")}});
    } else if lib["url"].as_str().is_some_and(|u| u.contains("minecraftforge.net")) {
      // Las direcciones de entonces ya no contestan.
      lib["url"] = serde_json::json!(FORGE_MAVEN);
    }
  }
  let key = crate::worlds::safe_folder(key)?;
  let json = serde_json::to_vec_pretty(&version).map_err(|e| e.to_string())?;
  paths::write_atomic(&root.join("versions").join(key).join(format!("{key}.json")), &json)?;
  Ok(Some(version))
}

#[tauri::command(async)]
pub fn forge_old_install(state: State<'_, AppState>, installer: String, key: String) -> Result<Option<serde_json::Value>> {
  install_forge(&launcher_root_path(&state.db), &resolve_under_launcher_root(&state.db, &installer)?, &key)
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn old_versions_get_their_files_by_name() {
    let root = std::env::temp_dir().join(format!("metta-viejas-{}", uuid::Uuid::new_v4()));
    let (assets, instance) = (root.join("assets"), root.join("inst"));
    std::fs::create_dir_all(assets.join("indexes")).unwrap();
    std::fs::create_dir_all(assets.join("objects/ab")).unwrap();
    std::fs::write(assets.join("objects/ab/abcd"), b"ogg").unwrap();
    let index = |id: &str, kind: &str| std::fs::write(assets.join(format!("indexes/{id}.json")), format!(r#"{{{kind}"objects":{{"sounds/a.ogg":{{"hash":"abcd","size":3}},"../../fuera":{{"hash":"abcd","size":3}}}}}}"#)).unwrap();
    index("legacy", r#""virtual":true,"#);
    index("pre-1.6", r#""map_to_resources":true,"#);
    index("1.8", "");
    let virtual_dir = prepare(&assets, "legacy", &instance).unwrap();
    assert_eq!(std::fs::read(virtual_dir.join("sounds/a.ogg")).unwrap(), b"ogg");
    assert!(prepare(&assets, "pre-1.6", &instance).unwrap().ends_with("inst/resources") && instance.join("resources/sounds/a.ogg").is_file());
    assert_eq!(prepare(&assets, "1.8", &instance).unwrap(), assets);
    assert!(!root.join("fuera").exists() && !assets.join("fuera").exists());
    assert!(prepare(&assets, "no-existe", &instance).is_err());
    std::fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn old_forge_installs_without_its_window() {
    use std::io::Write;
    let root = std::env::temp_dir().join(format!("metta-forge-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&root).unwrap();
    let installer = |name: &str, profile: &str| {
      let path = root.join(name);
      let mut zip = zip::ZipWriter::new(std::fs::File::create(&path).unwrap());
      for (n, d) in [("install_profile.json", profile), ("forge-universal.jar", "jar")] {
        zip.start_file(n, zip::write::SimpleFileOptions::default()).unwrap();
        zip.write_all(d.as_bytes()).unwrap();
      }
      zip.finish().unwrap();
      path
    };
    let old = installer("viejo.jar", r#"{"install":{"path":"net.minecraftforge:forge:1.8.9-11","filePath":"forge-universal.jar","minecraft":"1.8.9"},"versionInfo":{"id":"x","libraries":[
      {"name":"net.minecraftforge:forge:1.8.9-11","url":"http://files.minecraftforge.net/maven/"},{"name":"a:b:1","url":"http://files.minecraftforge.net/maven/","clientreq":true},{"name":"jline:jline:2","clientreq":false},{"name":"c:d:1"}]}}"#);
    let v = install_forge(&root, &old, "1.8.9-11").unwrap().unwrap();
    assert_eq!(v["inheritsFrom"], "1.8.9");
    let libs = v["libraries"].as_array().unwrap();
    assert_eq!((libs.len(), libs[1]["url"].as_str(), libs[2]["url"].as_str()), (3, Some(FORGE_MAVEN), None));
    assert_eq!(libs[0]["downloads"]["artifact"]["url"], "https://maven.minecraftforge.net/net/minecraftforge/forge/1.8.9-11/forge-1.8.9-11-universal.jar");
    assert_eq!(std::fs::read(root.join("shared/libraries/net/minecraftforge/forge/1.8.9-11/forge-1.8.9-11.jar")).unwrap(), b"jar");
    assert!(root.join("versions/1.8.9-11/1.8.9-11.json").is_file());
    let new = installer("nuevo.jar", r#"{"spec":1,"version":"1.20.1-forge-47"}"#);
    assert_eq!(install_forge(&root, &new, "k").unwrap(), None);
    std::fs::remove_dir_all(root).unwrap();
  }
}
