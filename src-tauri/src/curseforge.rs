//! Lo que dice CurseForge de un archivo, además de su dirección.

use serde_json::Value;

/// Carpeta de la instancia donde va un archivo de un modpack.
///
/// CurseForge mezcla en la misma lista mods, paquetes de recursos y shaders;
/// se distinguen por lo que llevan dentro (`modules` son los nombres de la raíz).
pub fn folder_for(file: &Value) -> &'static str {
  let name = file["fileName"].as_str().unwrap_or_default().to_lowercase();
  if !name.ends_with(".zip") {
    return "mods";
  }
  let has = |wanted: &[&str]| file["modules"].as_array().is_some_and(|m| m.iter().any(|x| x["name"].as_str().is_some_and(|n| wanted.iter().any(|w| n.eq_ignore_ascii_case(w)))));
  if has(&["META-INF", "fabric.mod.json", "mcmod.info", "quilt.mod.json"]) {
    // Mods antiguos que se publicaban en .zip.
    "mods"
  } else if has(&["shaders"]) && !has(&["pack.mcmeta"]) {
    "shaderpacks"
  } else if has(&["pack.mcmeta", "assets", "pack.png"]) {
    "resourcepacks"
  } else {
    "mods"
  }
}

/// SHA-1 del archivo, para comprobar la descarga.
pub fn sha1_of(file: &Value) -> Option<String> {
  let found = file["hashes"].as_array()?.iter().find(|h| h["algo"] == 1)?["value"].as_str()?;
  (found.len() == 40 && found.bytes().all(|b| b.is_ascii_hexdigit())).then(|| found.to_lowercase())
}

#[cfg(test)]
mod tests {
  use super::*;
  use serde_json::json;

  fn file(name: &str, modules: &[&str]) -> Value {
    json!({ "fileName": name, "modules": modules.iter().map(|m| json!({ "name": m, "fingerprint": 1 })).collect::<Vec<_>>() })
  }

  #[test]
  fn each_file_goes_to_its_folder() {
    assert_eq!(folder_for(&file("jei.jar", &["META-INF", "assets", "pack.mcmeta"])), "mods");
    assert_eq!(folder_for(&file("Faithful.ZIP", &["assets", "pack.mcmeta", "pack.png"])), "resourcepacks");
    assert_eq!(folder_for(&file("BSL.zip", &["shaders", "LICENSE.txt"])), "shaderpacks");
    assert_eq!(folder_for(&file("viejo.zip", &["mcmod.info", "assets"])), "mods");
    assert_eq!(folder_for(&file("raro.zip", &[])), "mods");
    assert_eq!(folder_for(&json!({})), "mods");
  }

  #[test]
  fn only_a_real_sha1_is_used() {
    let sha = "A9993E364706816ABA3E25717850C26C9CD0D89D";
    assert_eq!(sha1_of(&json!({ "hashes": [{ "algo": 2, "value": "x" }, { "algo": 1, "value": sha }] })), Some(sha.to_lowercase()));
    assert_eq!(sha1_of(&json!({ "hashes": [{ "algo": 1, "value": "corto" }] })), None);
    assert_eq!(sha1_of(&json!({})), None);
  }
}
