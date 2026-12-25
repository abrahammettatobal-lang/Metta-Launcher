//! Paquetes de recursos y shaders de una instancia, y lectura de `pack.mcmeta`.

use crate::paths;
use serde::Serialize;
use std::io::Read;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Default, PartialEq)]
pub struct PackMeta {
  pub description: Option<String>,
  pub pack_format: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackInfo {
  pub file_name: String,
  pub description: Option<String>,
  pub pack_format: Option<i64>,
  /// PNG en base64 listo para `<img>`.
  pub icon: Option<String>,
  pub size_bytes: u64,
  pub enabled: bool,
  pub is_folder: bool,
}

const MAX_ICON: u64 = 512 * 1024;

fn read_inside(pack: &Path, name: &str, limit: u64) -> Option<Vec<u8>> {
  let mut out = Vec::new();
  if pack.is_dir() {
    let file = std::fs::File::open(pack.join(name)).ok()?;
    file.take(limit + 1).read_to_end(&mut out).ok()?;
  } else {
    let file = std::fs::File::open(pack).ok()?;
    let mut zip = zip::ZipArchive::new(std::io::BufReader::new(file)).ok()?;
    let entry = zip.by_name(name).ok()?;
    entry.take(limit + 1).read_to_end(&mut out).ok()?;
  }
  (out.len() as u64 <= limit).then_some(out)
}

/// La descripción puede ser texto, un componente JSON o una lista de componentes.
fn flatten_text(v: &serde_json::Value) -> String {
  match v {
    serde_json::Value::String(s) => s.clone(),
    serde_json::Value::Array(items) => items.iter().map(flatten_text).collect(),
    serde_json::Value::Object(o) => {
      let own = ["text", "fallback", "translate"]
        .iter()
        .find_map(|k| o.get(*k).and_then(|t| t.as_str()))
        .unwrap_or("")
        .to_string();
      own + &o.get("extra").map(flatten_text).unwrap_or_default()
    }
    _ => String::new(),
  }
}

/// Quita los códigos de color `§x`.
pub fn strip_formatting(s: &str) -> String {
  let mut out = String::with_capacity(s.len());
  let mut chars = s.chars();
  while let Some(c) = chars.next() {
    if c == '§' {
      chars.next();
    } else {
      out.push(c);
    }
  }
  out
}

pub fn read_pack_meta(pack: &Path) -> PackMeta {
  let Some(raw) = read_inside(pack, "pack.mcmeta", 1024 * 1024) else {
    return PackMeta::default();
  };
  let text = String::from_utf8_lossy(&raw);
  let Ok(json) = serde_json::from_str::<serde_json::Value>(text.trim_start_matches('\u{feff}')) else {
    return PackMeta::default();
  };
  let pack = &json["pack"];
  // Los formatos nuevos usan `min_format`, que puede ser número o [mayor, menor].
  let format = ["pack_format", "min_format"]
    .iter()
    .find_map(|k| pack[*k].as_i64().or_else(|| pack[*k][0].as_i64()));
  PackMeta {
    description: Some(strip_formatting(&flatten_text(&pack["description"])).trim().to_string())
      .filter(|s| !s.is_empty()),
    pack_format: format,
  }
}

fn icon_of(pack: &Path) -> Option<String> {
  use base64::{engine::general_purpose::STANDARD, Engine as _};
  let raw = read_inside(pack, "pack.png", MAX_ICON)?;
  raw
    .starts_with(b"\x89PNG")
    .then(|| format!("data:image/png;base64,{}", STANDARD.encode(raw)))
}

pub fn folder_for(kind: &str) -> Result<&'static str, String> {
  match kind {
    "resourcepack" => Ok("resourcepacks"),
    "shader" => Ok("shaderpacks"),
    "mod" => Ok("mods"),
    "plugin" => Ok("plugins"),
    other => Err(format!("Tipo de contenido desconocido: {other}")),
  }
}

pub fn list(instance: &Path, kind: &str) -> Result<Vec<PackInfo>, String> {
  let dir = instance.join(folder_for(kind)?);
  let active = if kind == "resourcepack" { active_resource_packs(instance) } else { Vec::new() };
  let shader = if kind == "shader" { active_shader(instance) } else { None };
  let mut out: Vec<PackInfo> = std::fs::read_dir(dir)
    .into_iter()
    .flatten()
    .flatten()
    .map(|e| e.path())
    .filter(|p| p.is_dir() || p.extension().is_some_and(|e| e.eq_ignore_ascii_case("zip")))
    .map(|p| {
      let file_name = p.file_name().unwrap_or_default().to_string_lossy().to_string();
      let meta = read_pack_meta(&p);
      PackInfo {
        enabled: active.contains(&file_name) || shader.as_deref() == Some(&file_name),
        description: meta.description,
        pack_format: meta.pack_format,
        icon: icon_of(&p),
        size_bytes: paths::dir_size(&p),
        is_folder: p.is_dir(),
        file_name,
      }
    })
    .filter(|p| !p.file_name.starts_with('.'))
    .collect();
  out.sort_by_key(|p| p.file_name.to_lowercase());
  Ok(out)
}

/// Paquetes activos según `options.txt`: `resourcePacks:["vanilla","file/x.zip"]`.
pub fn active_resource_packs(instance: &Path) -> Vec<String> {
  let options = crate::options::read(instance);
  let Some(raw) = options.get("resourcePacks") else {
    return options.get("skin").filter(|s| *s != "Default" && !s.is_empty()).cloned().into_iter().collect();
  };
  serde_json::from_str::<Vec<String>>(raw)
    .unwrap_or_default()
    .into_iter()
    .map(|s| s.strip_prefix("file/").map(String::from).unwrap_or(s))
    .collect()
}

/// Cómo apunta cada versión del juego los paquetes puestos en `options.txt`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum PackStyle {
  /// Hasta la 1.6: uno solo, en `skin:`.
  One,
  /// De la 1.7 a la 1.12: una lista con el nombre tal cual.
  Plain,
  /// Desde la 1.13: una lista con `file/` delante.
  Prefixed,
}

pub fn pack_style(version: &str) -> PackStyle {
  let numbers: Vec<u32> = version.split(|c: char| !c.is_ascii_digit()).filter_map(|n| n.parse().ok()).collect();
  match (numbers.first(), numbers.get(1)) {
    _ if version.starts_with(['a', 'b', 'c']) && version[1..].starts_with(|c: char| c.is_ascii_digit()) => PackStyle::One,
    // Versiones de prueba: 13w36a es la primera con lista y 17w43a la primera con `file/`.
    (Some(&year), Some(&week)) if version.contains('w') => match year * 100 + week {
      ..=1335 => PackStyle::One,
      ..=1742 => PackStyle::Plain,
      _ => PackStyle::Prefixed,
    },
    (Some(1), Some(..=6)) => PackStyle::One,
    (Some(1), Some(7..=12)) => PackStyle::Plain,
    _ => PackStyle::Prefixed,
  }
}

pub fn set_resource_pack(instance: &Path, file_name: &str, enabled: bool, style: PackStyle) -> Result<(), String> {
  let file_name = crate::worlds::safe_folder(file_name)?;
  let options = crate::options::read(instance);
  if style == PackStyle::One {
    let current = options.get("skin").map(String::as_str);
    let value = if enabled { file_name } else if current == Some(file_name) { "Default" } else { return Ok(()) };
    return crate::options::write(instance, &[("skin".into(), value.into())]);
  }
  let prefixed = format!("file/{file_name}");
  let id = if style == PackStyle::Plain { file_name } else { prefixed.as_str() };
  let list = |key: &str, start: &[&str]| -> Result<(String, String), String> {
    let mut packs: Vec<String> = options.get(key).and_then(|raw| serde_json::from_str(raw).ok()).unwrap_or_else(|| start.iter().map(|s| s.to_string()).collect());
    packs.retain(|p| *p != prefixed && p != file_name);
    if enabled {
      packs.push(id.to_string());
    }
    Ok((key.to_string(), serde_json::to_string(&packs).map_err(|e| e.to_string())?))
  };
  let base: &[&str] = if style == PackStyle::Plain { &[] } else { &["vanilla"] };
  // Si un paquete es de otra versión y no está en la segunda lista, el juego lo quita al
  // abrirse; si es compatible, es él quien lo borra de ahí.
  crate::options::write(instance, &[list("resourcePacks", base)?, list("incompatibleResourcePacks", &[])?])
}

const SKIN_PACK: &str = "MettaSkin";

/// La skin sin cuenta va como un paquete más; donde solo cabe uno no se quita el del jugador.
pub fn set_skin_pack(instance: &Path, enabled: bool, style: PackStyle) -> Result<(), String> {
  let options = crate::options::read(instance);
  if style == PackStyle::One {
    let other = options.get("skin").filter(|s| !s.is_empty() && *s != "Default" && *s != SKIN_PACK);
    if let (true, Some(other)) = (enabled, other) {
      return Err(format!("esta versión del juego solo admite un paquete a la vez y ya usas «{other}»"));
    }
  } else if enabled {
    // Se respeta el orden que haya elegido el jugador, salvo que el nombre esté mal puesto.
    let name = if style == PackStyle::Prefixed { format!("\"file/{SKIN_PACK}\"") } else { format!("\"{SKIN_PACK}\"") };
    let on = |key: &str| options.get(key).is_some_and(|raw| raw.contains(&name));
    if on("resourcePacks") && on("incompatibleResourcePacks") {
      return Ok(());
    }
  }
  set_resource_pack(instance, SKIN_PACK, enabled, style)
}

const SHADER_CONFIGS: [&str; 2] = ["config/iris.properties", "config/oculus.properties"];

fn shader_config(instance: &Path) -> PathBuf {
  SHADER_CONFIGS
    .iter()
    .map(|c| instance.join(c))
    .find(|p| p.is_file())
    .unwrap_or_else(|| instance.join(SHADER_CONFIGS[0]))
}

/// Los `.properties` de Java solo entienden ASCII: lo demás va como `\u00e1`.
fn to_properties(text: &str) -> String {
  text.encode_utf16().map(|c| match c {
    0x5c => "\\\\".to_string(),
    0x20..=0x7e => char::from(c as u8).to_string(),
    _ => format!("\\u{c:04x}"),
  }).collect()
}

fn from_properties(text: &str) -> String {
  let mut out: Vec<u16> = Vec::new();
  let mut chars = text.chars();
  while let Some(c) = chars.next() {
    let real = if c != '\\' { Some(c) } else { chars.next() };
    let code = if c == '\\' && real == Some('u') { chars.as_str().get(..4).and_then(|h| u16::from_str_radix(h, 16).ok()) } else { None };
    if let Some(code) = code {
      out.push(code);
      chars = chars.as_str()[4..].chars();
    } else if let Some(real) = real {
      out.extend(real.encode_utf16(&mut [0; 2]).iter());
    }
  }
  String::from_utf16_lossy(&out)
}

fn active_shader(instance: &Path) -> Option<String> {
  let text = std::fs::read_to_string(shader_config(instance)).ok()?;
  let get = |key: &str| {
    text
      .lines()
      .find_map(|l| l.strip_prefix(key)?.strip_prefix('='))
      .map(|v| from_properties(v.trim()))
  };
  if get("enableShaders").as_deref() == Some("false") {
    return None;
  }
  get("shaderPack").filter(|s| !s.is_empty())
}

/// Elige el shader que cargará Iris/Oculus al abrir el juego (`None` = sin shaders).
pub fn set_shader(instance: &Path, file_name: Option<&str>) -> Result<(), String> {
  if let Some(name) = file_name {
    crate::worlds::safe_folder(name)?;
  }
  let path = shader_config(instance);
  let text = std::fs::read_to_string(&path).unwrap_or_default();
  let mut lines: Vec<String> = text
    .lines()
    .filter(|l| !l.starts_with("enableShaders=") && !(file_name.is_some() && l.starts_with("shaderPack=")))
    .map(String::from)
    .collect();
  lines.push(format!("enableShaders={}", file_name.is_some()));
  if let Some(name) = file_name {
    lines.push(format!("shaderPack={}", to_properties(name)));
  }
  paths::write_atomic(&path, (lines.join("\n") + "\n").as_bytes())
}

pub fn add(instance: &Path, kind: &str, source: &Path) -> Result<String, String> {
  let dir = instance.join(folder_for(kind)?);
  let name = source.file_name().ok_or("Archivo no válido.")?.to_string_lossy().to_string();
  let lower = name.to_lowercase();
  let ok = match kind {
    "mod" | "plugin" => lower.ends_with(".jar"),
    "resourcepack" => read_pack_meta(source).pack_format.is_some(),
    _ => source.is_dir() || lower.ends_with(".zip"),
  };
  if !ok {
    return Err(format!("«{name}» no es un archivo válido para esta carpeta."));
  }
  std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
  let dest = dir.join(&name);
  if dest.exists() {
    return Err(format!("«{name}» ya está en esa carpeta."));
  }
  if source.is_dir() {
    paths::copy_tree(source, &dest)?;
  } else {
    std::fs::copy(source, &dest).map_err(|e| e.to_string())?;
  }
  Ok(name)
}

pub fn remove(root: &Path, instance: &Path, kind: &str, file_name: &str) -> Result<(), String> {
  let path = instance.join(folder_for(kind)?).join(crate::worlds::safe_folder(file_name)?);
  if !path.exists() {
    return Err(format!("«{file_name}» ya no existe."));
  }
  if kind == "resourcepack" && active_resource_packs(instance).iter().any(|p| p == file_name) {
    // Para quitarlo da igual cómo se llame en la lista; sin lista, es un juego antiguo.
    let old = !crate::options::read(instance).contains_key("resourcePacks");
    set_resource_pack(instance, file_name, false, if old { PackStyle::One } else { PackStyle::Prefixed })?;
  }
  crate::trash::move_to_trash(root, &path, kind)
}

#[cfg(test)]
mod tests {
  use super::*;

  fn tmp() -> PathBuf {
    let p = std::env::temp_dir().join(format!("metta-packs-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(p.join("resourcepacks/Fácil")).unwrap();
    p
  }

  fn meta(json: &str) -> PackMeta {
    let root = tmp();
    let pack = root.join("resourcepacks/Fácil");
    std::fs::write(pack.join("pack.mcmeta"), json).unwrap();
    let m = read_pack_meta(&pack);
    std::fs::remove_dir_all(root).unwrap();
    m
  }

  #[test]
  fn reads_every_description_style() {
    let m = meta(r#"{"pack":{"pack_format":34,"description":"§6Dorado§r y §lgordo"}}"#);
    assert_eq!(m, PackMeta { description: Some("Dorado y gordo".into()), pack_format: Some(34) });
    let m = meta(r#"{"pack":{"min_format":[88,0],"description":["A",{"text":"B","extra":[{"text":"C"}]}]}}"#);
    assert_eq!(m, PackMeta { description: Some("ABC".into()), pack_format: Some(88) });
    assert_eq!(meta("no es json"), PackMeta::default());
  }

  #[test]
  fn toggling_packs_keeps_the_rest_of_options() {
    let root = tmp();
    std::fs::write(root.join("options.txt"), "fov:0.5\nresourcePacks:[\"vanilla\",\"file/otro.zip\"]\n").unwrap();
    set_resource_pack(&root, "Fácil", true, PackStyle::Prefixed).unwrap();
    assert_eq!(active_resource_packs(&root), ["vanilla", "otro.zip", "Fácil"]);
    set_resource_pack(&root, "Fácil", true, PackStyle::Prefixed).unwrap();
    assert_eq!(active_resource_packs(&root).len(), 3);
    set_resource_pack(&root, "Fácil", false, PackStyle::Prefixed).unwrap();
    assert_eq!(active_resource_packs(&root), ["vanilla", "otro.zip"]);
    assert!(std::fs::read_to_string(root.join("options.txt")).unwrap().contains("fov:0.5"));
    std::fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn every_game_version_reads_its_own_format() {
    let styles = ["b1.7.3", "1.5.2", "1.6.4", "13w24a", "1.7.10", "1.12.2", "17w06a", "1.13", "1.21.11", "18w01a", "26.1"].map(pack_style);
    use PackStyle::*;
    assert_eq!(styles, [One, One, One, One, Plain, Plain, Plain, Prefixed, Prefixed, Prefixed, Prefixed]);
    let root = tmp();
    let text = || std::fs::read_to_string(root.join("options.txt")).unwrap();
    // Lo que hubiera dejado mal una versión anterior del launcher se arregla solo.
    std::fs::write(root.join("options.txt"), "resourcePacks:[\"a.zip\",\"file/Fácil\"]\n").unwrap();
    set_resource_pack(&root, "Fácil", true, Plain).unwrap();
    assert_eq!(text(), "resourcePacks:[\"a.zip\",\"Fácil\"]\nincompatibleResourcePacks:[\"Fácil\"]\n");
    std::fs::write(root.join("options.txt"), "skin:otro.zip\n").unwrap();
    set_resource_pack(&root, "Fácil", false, One).unwrap();
    assert_eq!(text(), "skin:otro.zip\n");
    set_resource_pack(&root, "Fácil", true, One).unwrap();
    assert_eq!(active_resource_packs(&root), ["Fácil"]);
    set_resource_pack(&root, "Fácil", false, One).unwrap();
    assert_eq!((text().as_str(), active_resource_packs(&root).len()), ("skin:Default\n", 0));
    std::fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn the_skin_pack_respects_the_players_choice() {
    let root = tmp();
    let text = || std::fs::read_to_string(root.join("options.txt")).unwrap();
    std::fs::write(root.join("options.txt"), "skin:otro.zip\n").unwrap();
    assert!(set_skin_pack(&root, true, PackStyle::One).unwrap_err().contains("otro.zip"));
    // Restos de una versión anterior del launcher, que un juego antiguo no lee.
    std::fs::write(root.join("options.txt"), "resourcePacks:[\"file/MettaSkin\"]\n").unwrap();
    set_skin_pack(&root, true, PackStyle::One).unwrap();
    assert!(text().contains("skin:MettaSkin"));
    let kept = "resourcePacks:[\"vanilla\",\"file/MettaSkin\",\"file/a.zip\"]\nincompatibleResourcePacks:[\"file/MettaSkin\"]\n";
    std::fs::write(root.join("options.txt"), kept).unwrap();
    set_skin_pack(&root, true, PackStyle::Prefixed).unwrap();
    assert_eq!(text(), kept);
    // Nombre de una versión moderna en un juego antiguo: allí no se activaba.
    set_skin_pack(&root, true, PackStyle::Plain).unwrap();
    assert!(text().contains("\"file/a.zip\",\"MettaSkin\"]"));
    set_skin_pack(&root, false, PackStyle::Plain).unwrap();
    assert!(!text().contains("MettaSkin"));
    std::fs::remove_dir_all(root).unwrap();
  }

  #[test]
  fn shader_selection_round_trips() {
    let root = tmp();
    std::fs::create_dir_all(root.join("shaderpacks")).unwrap();
    std::fs::write(root.join("shaderpacks/BSL v8.zip"), b"").unwrap();
    std::fs::create_dir_all(root.join("config")).unwrap();
    std::fs::write(root.join("config/iris.properties"), "maxShadowRenderDistance=32\n").unwrap();
    set_shader(&root, Some("BSL v8.zip")).unwrap();
    assert!(list(&root, "shader").unwrap()[0].enabled);
    for name in ["Añil ñ 🌈.zip", "a\\b", "x\\u12"] {
      assert_eq!(from_properties(&to_properties(name)), name);
    }
    assert_eq!(to_properties("Fácil.zip"), "F\\u00e1cil.zip");
    assert_eq!(from_properties("BSL\\ v8\\:x.zip"), "BSL v8:x.zip");
    set_shader(&root, None).unwrap();
    assert!(!list(&root, "shader").unwrap()[0].enabled);
    let text = std::fs::read_to_string(root.join("config/iris.properties")).unwrap();
    assert!(text.contains("maxShadowRenderDistance=32") && text.contains("shaderPack=BSL v8.zip"));
    std::fs::remove_dir_all(root).unwrap();
  }
}
