//! Cuadros con imágenes propias y discos con música propia, dentro de un mundo y sin mods.
//! Lo que hace el juego va en un paquete de datos; las imágenes y canciones, en el `resources.zip`
//! del mundo, que Minecraft carga solo al entrar.

use crate::worldpack::{self, jar_of, valid_id, world_at, Format};
use crate::proc_util::NoConsole;
use crate::{gamefiles, respack, AppState};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use tauri::State;

type Result<T> = std::result::Result<T, String>;

const PACK: &str = "metta-arte";
const SAVED: &str = "metta.json";
const SPACE: &str = "metta_arte";
const WHAT: &str = "Cuadros y música, hechos con Metta Launcher";
/// Los cuadros y las canciones se pueden inventar desde la 1.21.
const FIRST: u32 = 48;
const MAX_THINGS: usize = 200;
const MAX_SONG: u64 = 40 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Painting {
  pub id: String,
  pub name: String,
  pub author: String,
  /// En bloques.
  pub width: u32,
  pub height: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Song {
  pub id: String,
  pub name: String,
  pub author: String,
  pub seconds: f64,
  /// El disco del juego que le presta su aspecto.
  pub disc: String,
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Art {
  pub paintings: Vec<Painting>,
  pub songs: Vec<Song>,
  /// Salen también al colocar un cuadro normal, al azar con los demás.
  pub wild: bool,
}

fn text_ok(s: &str) -> bool {
  s.chars().count() <= 80 && !s.chars().any(char::is_control)
}

fn plain(id: &str) -> bool {
  !id.is_empty() && id.len() <= 60 && id.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_')
}

impl Art {
  fn check(&self) -> Result<()> {
    if self.paintings.len() > MAX_THINGS || self.songs.len() > MAX_THINGS {
      return Err(format!("Caben hasta {MAX_THINGS} cuadros y {MAX_THINGS} canciones."));
    }
    for p in &self.paintings {
      if !plain(&p.id) || !text_ok(&p.name) || !text_ok(&p.author) || !(1..=16).contains(&p.width) || !(1..=16).contains(&p.height) {
        return Err(format!("El cuadro «{}» tiene algo que el juego no admite.", p.name));
      }
    }
    for s in &self.songs {
      if !plain(&s.id) || !text_ok(&s.name) || !text_ok(&s.author) || !valid_id(&s.disc) || !s.seconds.is_finite() || s.seconds <= 0.0 {
        return Err(format!("La canción «{}» tiene algo que el juego no admite.", s.name));
      }
    }
    Ok(())
  }

  fn is_empty(&self) -> bool {
    self.paintings.is_empty() && self.songs.is_empty()
  }

  /// Los archivos del `resources.zip` que le corresponden.
  fn files(&self) -> Vec<String> {
    self.paintings.iter().map(|p| image_at(&p.id)).chain(self.songs.iter().map(|s| sound_at(&s.id))).collect()
  }
}

fn image_at(id: &str) -> String {
  format!("assets/{SPACE}/textures/painting/{id}.png")
}

fn sound_at(id: &str) -> String {
  format!("assets/{SPACE}/sounds/discos/{id}.ogg")
}

/// Un identificador corto a partir del nombre, que no esté usado.
fn new_id<'a>(name: &str, used: impl Iterator<Item = &'a str> + Clone) -> String {
  let plain = |c: char| match c {
    'á' | 'à' | 'ä' | 'â' | 'ã' => 'a',
    'é' | 'è' | 'ë' | 'ê' => 'e',
    'í' | 'ì' | 'ï' | 'î' => 'i',
    'ó' | 'ò' | 'ö' | 'ô' | 'õ' => 'o',
    'ú' | 'ù' | 'ü' | 'û' => 'u',
    'ñ' => 'n',
    'ç' => 'c',
    c if c.is_ascii_alphanumeric() => c,
    _ => '_',
  };
  let all: String = name.to_lowercase().chars().map(plain).collect();
  let short: String = all.split('_').filter(|w| !w.is_empty()).collect::<Vec<_>>().join("_").chars().take(40).collect();
  let base = if short.is_empty() { "sin_nombre".to_string() } else { short };
  (1..).map(|n| if n == 1 { base.clone() } else { format!("{base}_{n}") }).find(|id| !used.clone().any(|u| u == id)).unwrap_or(base)
}

fn pack_dir(world: &Path) -> PathBuf {
  world.join("datapacks").join(PACK)
}

fn saved(world: &Path) -> Art {
  std::fs::read(pack_dir(world).join(SAVED)).ok().and_then(|raw| serde_json::from_slice(&raw).ok()).unwrap_or_default()
}

fn failed(e: impl std::fmt::Display) -> String {
  format!("No se pudieron guardar los recursos del mundo: {e}")
}

/// Rehace el `resources.zip` del mundo con lo nuestro, sin tocar lo que ya llevara de otro.
fn write_resources(world: &Path, art: &Art, meta: &Value, new: Option<(&str, &[u8])>) -> Result<()> {
  let path = world.join("resources.zip");
  let mut old = if path.is_file() {
    Some(gamefiles::open_jar(&path).ok_or("El resources.zip de este mundo está dañado. Quítalo de su carpeta y vuelve a probar.")?)
  } else {
    None
  };
  let keep = art.files();
  let ours = format!("assets/{SPACE}/");
  let part = path.with_file_name(format!(".resources-{}.zip", uuid::Uuid::new_v4().as_simple()));
  let mut foreign = false;
  let mut fill = || -> Result<()> {
    let mut out = zip::ZipWriter::new(std::fs::File::create(&part).map_err(failed)?);
    // Las imágenes y las canciones ya vienen comprimidas.
    let raw = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
    let packed = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    let mut has_meta = false;
    if let Some(zip) = old.as_mut() {
      for i in 0..zip.len() {
        let e = zip.by_index_raw(i).map_err(failed)?;
        let name = e.name().to_string();
        if name == "pack.mcmeta" {
          let mut text = Vec::new();
          drop(e);
          zip.by_index(i).map_err(failed)?.take(256 * 1024).read_to_end(&mut text).map_err(failed)?;
          let theirs = serde_json::from_slice::<Value>(&text).ok().is_none_or(|v| v["pack"]["description"] != WHAT);
          if theirs {
            has_meta = true;
            foreign = true;
            out.start_file(name, packed).map_err(failed)?;
            out.write_all(&text).map_err(failed)?;
          }
          continue;
        }
        let mine = name.starts_with(&ours);
        if mine && (!keep.contains(&name) || new.is_some_and(|(n, _)| n == name)) {
          continue;
        }
        foreign |= !mine && !name.ends_with('/');
        out.raw_copy_file(e).map_err(failed)?;
      }
    }
    if !has_meta {
      out.start_file("pack.mcmeta", packed).map_err(failed)?;
      out.write_all(&serde_json::to_vec_pretty(meta).unwrap_or_default()).map_err(failed)?;
    }
    if !art.songs.is_empty() {
      let sounds: serde_json::Map<String, Value> =
        art.songs.iter().map(|s| (format!("disco.{}", s.id), json!({"sounds": [{"name": format!("{SPACE}:discos/{}", s.id), "stream": true}]}))).collect();
      out.start_file(format!("{ours}sounds.json"), packed).map_err(failed)?;
      out.write_all(&serde_json::to_vec_pretty(&sounds).unwrap_or_default()).map_err(failed)?;
    }
    if let Some((name, bytes)) = new {
      out.start_file(name, raw).map_err(failed)?;
      out.write_all(bytes).map_err(failed)?;
    }
    out.finish().map_err(failed)?.sync_all().map_err(failed)
  };
  let result = fill().and_then(|_| {
    // En Windows no se puede cambiar un archivo que sigue abierto.
    drop(old.take());
    if art.is_empty() && !foreign {
      if path.is_file() { std::fs::remove_file(&path).map_err(failed) } else { Ok(()) }
    } else {
      std::fs::rename(&part, &path).map_err(failed)
    }
  });
  let _ = std::fs::remove_file(&part);
  result
}

fn write_data(world: &Path, f: Format, art: &Art, discs: &[String]) -> Result<()> {
  worldpack::replace(world, PACK, art.is_empty(), |part| {
    worldpack::put(&part.join("pack.mcmeta"), &json!({"pack": f.meta(WHAT)}))?;
    worldpack::put(&part.join(SAVED), &serde_json::to_value(art).map_err(|e| e.to_string())?)?;
    let own = part.join("data").join(SPACE);
    // Los ingredientes se escriben de otra forma desde la 1.21.2, y los datos de los objetos desde la 1.21.5.
    let ingredient = |id: &str| if f.data < 57 { json!({"item": id}) } else { json!(id) };
    let cut = |file: String, from: Value, id: &str, component: &str, value: Value| {
      let recipe = json!({"type": "minecraft:stonecutting", "ingredient": from, "result": {"id": id, "count": 1, "components": {component: value}}});
      worldpack::put(&own.join("recipe").join(format!("{file}.json")), &recipe)
    };
    for p in &art.paintings {
      let id = format!("{SPACE}:{}", p.id);
      let mut variant = json!({"asset_id": id, "width": p.width, "height": p.height, "title": {"text": p.name, "color": "yellow"}});
      if !p.author.trim().is_empty() {
        variant["author"] = json!({"text": p.author.trim(), "color": "gray"});
      }
      worldpack::put(&own.join("painting_variant").join(format!("{}.json", p.id)), &variant)?;
      let (component, value) = if f.data < 71 { ("minecraft:entity_data", json!({"id": "minecraft:painting", "variant": id})) } else { ("minecraft:painting/variant", json!(id)) };
      cut(format!("cuadro_{}", p.id), ingredient("minecraft:painting"), "minecraft:painting", component, value)?;
    }
    if art.wild && !art.paintings.is_empty() {
      let all: Vec<String> = art.paintings.iter().map(|p| format!("{SPACE}:{}", p.id)).collect();
      worldpack::put(&part.join("data/minecraft/tags/painting_variant/placeable.json"), &json!({"values": all}))?;
    }
    for (i, s) in art.songs.iter().enumerate() {
      let id = format!("{SPACE}:{}", s.id);
      let title = if s.author.trim().is_empty() { s.name.clone() } else { format!("{} - {}", s.author.trim(), s.name) };
      let song = json!({"sound_event": {"sound_id": format!("{SPACE}:disco.{}", s.id)}, "description": {"text": title}, "length_in_seconds": s.seconds, "comparator_output": i % 15 + 1});
      worldpack::put(&own.join("jukebox_song").join(format!("{}.json", s.id)), &song)?;
      let value = if f.data < 71 { json!({"song": id}) } else { json!(id) };
      cut(format!("disco_{}", s.id), discs.iter().map(|d| ingredient(d)).collect(), &s.disc, "minecraft:jukebox_playable", value)?;
    }
    Ok(())
  })
}

/// Duración de un Ogg Vorbis en segundos y sus canales; falla si es otra cosa.
fn ogg_info(raw: &[u8]) -> Result<(f64, u8)> {
  let bad = || "Ese archivo no es un Ogg Vorbis, el único formato que entiende Minecraft.".to_string();
  let head = raw.get(..256.min(raw.len())).unwrap_or_default();
  let at = head.windows(7).position(|w| w == b"\x01vorbis").filter(|_| raw.starts_with(b"OggS")).ok_or_else(bad)?;
  let info = raw.get(at + 11..at + 16).ok_or_else(bad)?;
  let rate = u32::from_le_bytes([info[1], info[2], info[3], info[4]]);
  // La última página dice cuántas muestras hay en total.
  let last = raw.windows(4).rposition(|w| w == b"OggS").ok_or_else(bad)?;
  let samples = raw.get(last + 6..last + 14).and_then(|b| b.try_into().ok()).map(i64::from_le_bytes).ok_or_else(bad)?;
  if rate == 0 || samples <= 0 {
    return Err(bad());
  }
  Ok((samples as f64 / f64::from(rate), info[0]))
}

/// Deja la canción como la quiere el juego. En mono, para que suene más floja al alejarse.
fn song_bytes(file: &Path) -> Result<Vec<u8>> {
  let read = |path: &Path| -> Result<Vec<u8>> {
    let size = path.metadata().map_err(|e| format!("No se pudo abrir la canción: {e}"))?.len();
    if size > MAX_SONG {
      return Err("Esa canción pasa de 40 MB.".into());
    }
    std::fs::read(path).map_err(|e| format!("No se pudo abrir la canción: {e}"))
  };
  if !file.is_file() {
    return Err("Esa canción ya no está ahí.".into());
  }
  let is_ogg = file.extension().is_some_and(|e| e.eq_ignore_ascii_case("ogg"));
  let ready = if is_ogg { read(file).ok().filter(|raw| ogg_info(raw).is_ok()) } else { None };
  if let Some(raw) = &ready {
    if ogg_info(raw).is_ok_and(|(_, channels)| channels == 1) {
      return Ok(raw.clone());
    }
  }
  let out = std::env::temp_dir().join(format!("metta-{}.ogg", uuid::Uuid::new_v4().as_simple()));
  let mut run = std::process::Command::new("ffmpeg");
  run.args(["-nostdin", "-v", "error", "-y", "-i"]).arg(file).args(["-map", "0:a:0", "-vn", "-map_metadata", "-1", "-ac", "1", "-ar", "44100", "-c:a", "libvorbis", "-q:a", "5"]).arg(&out);
  let made = run.no_console().output();
  let result = match made {
    Ok(o) if o.status.success() => read(&out),
    // Sin conversor, un Ogg en estéreo también vale: solo que se oye igual de lejos que de cerca.
    _ if ready.is_some() => Ok(ready.unwrap_or_default()),
    Err(_) => Err("Para usar canciones que no sean .ogg hace falta el programa ffmpeg. Instálalo o pásala antes a .ogg (Vorbis).".into()),
    Ok(_) => Err("Ese archivo no tiene sonido o está dañado.".into()),
  };
  let _ = std::fs::remove_file(out);
  result
}

struct Place {
  world: PathBuf,
  jar: PathBuf,
  format: Format,
}

impl Place {
  fn open(state: &AppState, world: &str, version: &str) -> Result<Self> {
    let (jar, format) = jar_of(state, version)?;
    Ok(Place { world: world_at(state, world)?, jar, format })
  }

  fn store(&self, art: &Art, new: Option<(&str, &[u8])>) -> Result<()> {
    if self.format.data < FIRST {
      return Err("Los cuadros y las canciones propias funcionan desde la 1.21.".into());
    }
    art.check()?;
    let meta = respack::Pack { folder: PACK, what: WHAT }.meta_for(&self.jar)?;
    let discs: Vec<String> = gamefiles::open_jar(&self.jar).map(|mut z| gamefiles::items_of(&mut z)).unwrap_or_default().into_iter().filter(|i| i.starts_with("minecraft:music_disc_")).collect();
    write_resources(&self.world, art, &meta, new)?;
    write_data(&self.world, self.format, art, &discs)
  }
}

#[derive(Serialize)]
pub struct ArtRead {
  art: Art,
  available: bool,
  /// Cada cuadro, como `data:`.
  images: BTreeMap<String, String>,
  discs: Vec<String>,
}

#[tauri::command(async)]
pub fn art_read(state: State<'_, AppState>, world: String, version: String) -> Result<ArtRead> {
  let at = Place::open(&state, &world, &version)?;
  let art = saved(&at.world);
  let mut images = BTreeMap::new();
  if let Some(mut zip) = gamefiles::open_jar(&at.world.join("resources.zip")) {
    for p in &art.paintings {
      let mut raw = Vec::new();
      if zip.by_name(&image_at(&p.id)).is_ok_and(|f| f.take(24 * 1024 * 1024).read_to_end(&mut raw).is_ok()) {
        images.insert(p.id.clone(), format!("data:image/png;base64,{}", STANDARD.encode(raw)));
      }
    }
  }
  let discs = gamefiles::open_jar(&at.jar).map(|mut z| gamefiles::items_of(&mut z)).unwrap_or_default().into_iter().filter(|i| i.starts_with("minecraft:music_disc_")).collect();
  Ok(ArtRead { art, available: at.format.data >= FIRST, images, discs })
}

/// Cambia nombres y opciones, y quita lo que ya no esté en la lista.
#[tauri::command(async)]
pub fn art_save(state: State<'_, AppState>, world: String, version: String, art: Art) -> Result<()> {
  let at = Place::open(&state, &world, &version)?;
  let old = saved(&at.world);
  // Lo nuevo entra solo con su imagen o su canción.
  let known = |id: &str| old.paintings.iter().any(|p| p.id == id) || old.songs.iter().any(|s| s.id == id);
  if !art.paintings.iter().map(|p| &p.id).chain(art.songs.iter().map(|s| &s.id)).all(|id| known(id)) {
    return Err("La lista ha cambiado mientras tanto. Vuelve a abrir esta pantalla.".into());
  }
  at.store(&art, None)
}

#[tauri::command(async)]
pub fn art_add_painting(state: State<'_, AppState>, world: String, version: String, painting: Painting, image: String) -> Result<Painting> {
  let at = Place::open(&state, &world, &version)?;
  let raw = STANDARD.decode(image.split_once(',').map_or(image.as_str(), |x| x.1)).map_err(|_| "No se pudo leer la imagen.")?;
  if !raw.starts_with(b"\x89PNG\r\n\x1a\n") {
    return Err("No se pudo leer la imagen.".into());
  }
  let mut art = saved(&at.world);
  let painting = Painting { id: new_id(&painting.name, art.paintings.iter().map(|p| p.id.as_str())), ..painting };
  art.paintings.push(painting.clone());
  at.store(&art, Some((&image_at(&painting.id), &raw)))?;
  Ok(painting)
}

#[tauri::command(async)]
pub fn art_add_song(state: State<'_, AppState>, world: String, version: String, file: String, disc: String) -> Result<Song> {
  let at = Place::open(&state, &world, &version)?;
  let file = PathBuf::from(file);
  let raw = song_bytes(&file)?;
  let (seconds, _) = ogg_info(&raw)?;
  let stem = file.file_stem().unwrap_or_default().to_string_lossy().replace('_', " ");
  // «Autor - Canción» es como suelen llamarse los archivos.
  let (author, name) = stem.split_once(" - ").unwrap_or(("", &stem));
  let short = |s: &str| s.trim().chars().filter(|c| !c.is_control()).take(80).collect::<String>();
  let mut art = saved(&at.world);
  let song = Song { id: new_id(name, art.songs.iter().map(|s| s.id.as_str())), name: short(name), author: short(author), seconds: (seconds * 100.0).round() / 100.0, disc };
  art.songs.push(song.clone());
  at.store(&art, Some((&sound_at(&song.id), &raw)))?;
  Ok(song)
}

#[cfg(test)]
mod tests {
  use super::*;

  fn world() -> PathBuf {
    let dir = std::env::temp_dir().join(format!("metta-arte-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    dir
  }

  fn art() -> Art {
    Art {
      paintings: vec![Painting { id: "gato".into(), name: "Gato".into(), author: "Yo".into(), width: 3, height: 2 }],
      songs: vec![Song { id: "marcha".into(), name: "Marcha".into(), author: String::new(), seconds: 12.5, disc: "minecraft:music_disc_cat".into() }],
      wild: true,
    }
  }

  fn names(world: &Path) -> Vec<String> {
    let mut all: Vec<String> = gamefiles::open_jar(&world.join("resources.zip")).unwrap().file_names().map(String::from).collect();
    all.sort();
    all
  }

  /// Una cabecera de Ogg Vorbis con su página final.
  fn ogg(channels: u8, rate: u32, samples: i64) -> Vec<u8> {
    let page = |granule: i64, body: &[u8]| [b"OggS\0\0".as_slice(), &granule.to_le_bytes(), &[0; 13], body].concat();
    let head = [b"\x01vorbis\0\0\0\0".as_slice(), &[channels], &rate.to_le_bytes(), &[0; 14]].concat();
    [page(0, &head), page(samples, b"fin")].concat()
  }

  #[test]
  fn ogg_files_say_how_long_they_are() {
    assert_eq!(ogg_info(&ogg(1, 44100, 441_000)).unwrap(), (10.0, 1));
    assert_eq!(ogg_info(&ogg(2, 48000, 24_000)).unwrap(), (0.5, 2));
    for bad in [&b"ID3 mp3"[..], b"", b"OggS OpusHead", &ogg(1, 0, 5), &ogg(1, 44100, 0)] {
      assert!(ogg_info(bad).is_err());
    }
  }

  #[test]
  fn ids_are_short_and_unique() {
    assert_eq!(new_id("¡Mi Ñu número 1!", ["x"].into_iter()), "mi_nu_numero_1");
    assert_eq!(new_id("Gato", ["gato", "gato_2"].into_iter()), "gato_3");
    assert_eq!(new_id("夜", [].into_iter()), "sin_nombre");
  }

  #[test]
  fn resources_keep_what_was_there() {
    let dir = world();
    let mut zip = zip::ZipWriter::new(std::fs::File::create(dir.join("resources.zip")).unwrap());
    let o = zip::write::SimpleFileOptions::default();
    for (name, body) in [("pack.mcmeta", r#"{"pack":{"description":"De otro","pack_format":1}}"#), ("assets/minecraft/a.txt", "hola")] {
      zip.start_file(name, o).unwrap();
      zip.write_all(body.as_bytes()).unwrap();
    }
    zip.finish().unwrap();
    let mut a = art();
    a.songs.clear();
    write_resources(&dir, &a, &json!({}), Some((&image_at("gato"), b"PNG"))).unwrap();
    assert_eq!(names(&dir), ["assets/metta_arte/textures/painting/gato.png", "assets/minecraft/a.txt", "pack.mcmeta"]);
    write_resources(&dir, &art(), &json!({}), Some((&sound_at("marcha"), b"OGG"))).unwrap();
    assert_eq!(names(&dir).len(), 5);
    write_resources(&dir, &Art::default(), &json!({}), None).unwrap();
    assert_eq!(names(&dir), ["assets/minecraft/a.txt", "pack.mcmeta"]);
    let mut text = String::new();
    gamefiles::open_jar(&dir.join("resources.zip")).unwrap().by_name("pack.mcmeta").unwrap().read_to_string(&mut text).unwrap();
    assert!(text.contains("De otro"));
    std::fs::remove_dir_all(dir).unwrap();
  }

  #[test]
  fn nothing_left_leaves_no_file() {
    let dir = world();
    let meta = json!({"pack": {"description": WHAT, "pack_format": 34}});
    write_resources(&dir, &art(), &meta, Some((&image_at("gato"), b"PNG"))).unwrap();
    write_resources(&dir, &Art::default(), &meta, None).unwrap();
    assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 0);
    std::fs::write(dir.join("resources.zip"), "roto").unwrap();
    assert!(write_resources(&dir, &art(), &meta, None).is_err());
    assert_eq!(std::fs::read_to_string(dir.join("resources.zip")).unwrap(), "roto");
    std::fs::remove_dir_all(dir).unwrap();
  }

  #[test]
  fn each_version_gets_its_own_shape() {
    for (data, component, ingredient) in [(48, "minecraft:entity_data", json!({"item": "minecraft:painting"})), (61, "minecraft:entity_data", json!("minecraft:painting")), (94, "minecraft:painting/variant", json!("minecraft:painting"))] {
      let dir = world();
      write_data(&dir, Format { data }, &art(), &["minecraft:music_disc_13".into()]).unwrap();
      let read = |p: &str| -> Value { serde_json::from_slice(&std::fs::read(pack_dir(&dir).join("data").join(p)).unwrap()).unwrap() };
      let r = read("metta_arte/recipe/cuadro_gato.json");
      assert_eq!(r["ingredient"], ingredient);
      assert!(r["result"]["components"].get(component).is_some());
      assert_eq!(read("metta_arte/recipe/disco_marcha.json")["result"]["id"], "minecraft:music_disc_cat");
      assert_eq!(read("minecraft/tags/painting_variant/placeable.json"), json!({"values": ["metta_arte:gato"]}));
      assert_eq!(saved(&dir), art());
      write_data(&dir, Format { data }, &Art::default(), &[]).unwrap();
      assert!(!pack_dir(&dir).exists());
      std::fs::remove_dir_all(dir).unwrap();
    }
  }

  #[test]
  fn bad_values_are_refused() {
    let change = |f: fn(&mut Art)| {
      let mut a = art();
      f(&mut a);
      a.check()
    };
    assert!(change(|_| {}).is_ok());
    assert!(change(|a| a.paintings[0].width = 17).is_err());
    assert!(change(|a| a.paintings[0].id = "../x".into()).is_err());
    assert!(change(|a| a.songs[0].name = "a\nb".into()).is_err());
    assert!(change(|a| a.songs[0].seconds = f64::NAN).is_err());
  }

  /// Para que lo lea el juego de verdad: METTA_WORLDS es una carpeta con mundos y METTA_JAR, el juego.
  #[test]
  #[ignore]
  fn art_for_the_real_game() {
    let jar = PathBuf::from(std::env::var("METTA_JAR").unwrap());
    let format = worldpack::format_of(&jar).unwrap();
    for e in std::fs::read_dir(std::env::var("METTA_WORLDS").unwrap()).unwrap().flatten() {
      Place { world: e.path(), jar: jar.clone(), format }.store(&art(), Some((&image_at("gato"), b"PNG"))).unwrap();
      println!("{} {:?}", e.path().display(), names(&e.path()));
    }
  }

  /// Convierte de verdad con ffmpeg: METTA_SONG es un archivo de sonido.
  #[test]
  #[ignore]
  fn a_real_song() {
    let raw = song_bytes(Path::new(&std::env::var("METTA_SONG").unwrap())).unwrap();
    println!("{:?} {} bytes", ogg_info(&raw).unwrap(), raw.len());
  }
}
