use futures_util::StreamExt;
use reqwest::Client;
use serde::Serialize;
use sha1::{Digest, Sha1};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;
use tauri::AppHandle;
use tauri::Emitter;
use tokio::io::AsyncWriteExt;

/// Sin recibir nada durante este tiempo, la descarga se reintenta.
const STALL_TIMEOUT: Duration = Duration::from_secs(45);
const MAX_DOWNLOAD_TIME: Duration = Duration::from_secs(6 * 3600);

/// Archivo temporal único por descarga. Con `with_extension("part")`, `1.21.jar` y
/// `1.21.json` compartían `1.21.part` y se corrompían al bajar a la vez.
fn temp_path_for(dest: &Path) -> PathBuf {
  static NEXT: AtomicU64 = AtomicU64::new(0);
  let n = NEXT.fetch_add(1, Ordering::Relaxed);
  let mut name = dest.file_name().unwrap_or_default().to_os_string();
  name.push(format!(".{n}.part"));
  dest.with_file_name(name)
}

/// Borra el archivo a medias si la descarga falla o se cancela.
struct Partial(PathBuf);

impl Drop for Partial {
  fn drop(&mut self) {
    let _ = std::fs::remove_file(&self.0);
  }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgressPayload {
  pub id: String,
  pub url: String,
  pub dest_path: String,
  pub received: u64,
  pub total: Option<u64>,
  pub state: String,
  pub error: Option<String>,
}

pub async fn download_to_path(
  app: &AppHandle,
  client: &Client,
  id: &str,
  url: &str,
  dest: &Path,
  expected_sha1_hex: Option<&str>,
  curseforge_api_key: Option<&str>,
) -> Result<(), String> {
  if dest.is_file() {
    if let Some(expected) = expected_sha1_hex {
      if let Ok(actual) = sha1_file_hex(dest) {
        if actual.eq_ignore_ascii_case(expected) {
          return Ok(());
        }
      }
    } else if dest.metadata().map(|m| m.len() > 0).unwrap_or(false) {
      return Ok(());
    }
  }

  let parent = dest
    .parent()
    .ok_or_else(|| "Destino inválido.".to_string())?;
  std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;

  let tmp = Partial(temp_path_for(dest));

  app
    .emit(
      "download://progress",
      DownloadProgressPayload {
        id: id.to_string(),
        url: url.to_string(),
        dest_path: dest.to_string_lossy().to_string(),
        received: 0,
        total: None,
        state: "downloading".into(),
        error: None,
      },
    )
    .ok();

  let mut attempt = 0u32;
  loop {
    attempt += 1;
    let report = |received: u64, total: Option<u64>| {
      app
        .emit(
          "download://progress",
          DownloadProgressPayload {
            id: id.to_string(),
            url: url.to_string(),
            dest_path: dest.to_string_lossy().to_string(),
            received,
            total,
            state: "downloading".into(),
            error: None,
          },
        )
        .ok();
    };
    match download_once(
      client,
      &report,
      url,
      &tmp.0,
      dest,
      expected_sha1_hex,
      curseforge_api_key,
    )
    .await
    {
      Ok(()) => {
        let len = dest.metadata().map(|m| m.len()).unwrap_or(0);
        app
          .emit(
            "download://progress",
            DownloadProgressPayload {
              id: id.to_string(),
              url: url.to_string(),
              dest_path: dest.to_string_lossy().to_string(),
              received: len,
              total: Some(len),
              state: "completed".into(),
              error: None,
            },
          )
          .ok();
        return Ok(());
      }
      Err(e) => {
        if is_non_retryable_download_error(&e) || attempt >= 5 {
          app
            .emit(
              "download://progress",
              DownloadProgressPayload {
                id: id.to_string(),
                url: url.to_string(),
                dest_path: dest.to_string_lossy().to_string(),
                received: 0,
                total: None,
                state: "failed".into(),
                error: Some(e.clone()),
              },
            )
            .ok();
          return Err(e);
        }
        tokio::time::sleep(std::time::Duration::from_millis(400 * attempt as u64)).await;
      }
    }
  }
}

fn is_curseforge_cdn(url: &str) -> bool {
  // Por el servidor, no por el texto: la clave no puede acabar en otro sitio.
  let host = reqwest::Url::parse(url).ok().filter(|u| u.scheme() == "https").and_then(|u| u.host_str().map(str::to_ascii_lowercase));
  host.is_some_and(|h| ["forgecdn.net", "curseforge.com"].iter().any(|d| h == *d || h.ends_with(&format!(".{d}"))))
}

fn is_non_retryable_download_error(err: &str) -> bool {
  err.contains("Error 404:")
    || err.contains("Error 403:")
    || err.contains("Error 401:")
}

async fn download_once(
  client: &Client,
  // Bytes recibidos y tamaño total; se llama cada 256 KB.
  report: &(dyn Fn(u64, Option<u64>) + Send + Sync),
  url: &str,
  tmp: &Path,
  dest: &Path,
  expected_sha1_hex: Option<&str>,
  curseforge_api_key: Option<&str>,
) -> Result<(), String> {
  // El límite global del cliente corta descargas grandes en conexiones lentas;
  // aquí solo se aborta si dejan de llegar datos (ver STALL_TIMEOUT).
  let mut req = client.get(url).timeout(MAX_DOWNLOAD_TIME);
  if is_curseforge_cdn(url) {
    if let Some(key) = curseforge_api_key.map(str::trim).filter(|k| !k.is_empty()) {
      req = req.header("x-api-key", key);
    }
  }
  let res = req.send().await.map_err(|e| format!("Red: {e}"))?;
  if !res.status().is_success() {
    let status = res.status();
    let msg = match status.as_u16() {
      404 => format!("Error 404: archivo no encontrado en el servidor.\n{url}"),
      403 => format!("Error 403: acceso denegado al descargar.\n{url}"),
      401 => format!("Error 401: API key de CurseForge inválida o ausente.\n{url}"),
      500..=599 => format!(
        "Error {}: el servidor de descarga no responde correctamente.\n{url}",
        status.as_u16()
      ),
      _ => format!("Error HTTP {} al descargar.\n{url}", status.as_u16()),
    };
    return Err(msg);
  }
  let total = res.content_length();
  let mut stream = res.bytes_stream();
  let mut file = tokio::fs::File::create(tmp)
    .await
    .map_err(|e| format!("No se pudo crear archivo temporal: {e}"))?;
  let mut received: u64 = 0;
  let mut hasher = Sha1::new();
  loop {
    let next = tokio::time::timeout(STALL_TIMEOUT, stream.next())
      .await
      .map_err(|_| "La descarga se quedó sin recibir datos.".to_string())?;
    let Some(chunk) = next else { break };
    let chunk = chunk.map_err(|e| format!("Lectura de red: {e}"))?;
    hasher.update(&chunk);
    file
      .write_all(&chunk)
      .await
      .map_err(|e| format!("Escritura en disco: {e}"))?;
    received += chunk.len() as u64;
    if received % (256 * 1024) < chunk.len() as u64 {
      report(received, total);
    }
  }
  file.flush().await.map_err(|e| e.to_string())?;
  drop(file);

  if let Some(expected) = total {
    if received < expected {
      return Err(format!(
        "Descarga incompleta: {received} de {expected} bytes."
      ));
    }
  }

  if let Some(expected) = expected_sha1_hex {
    let digest = hasher.finalize();
    let hex = hex::encode(digest);
    if !hex.eq_ignore_ascii_case(expected) {
      return Err(format!(
        "SHA1 incorrecto. Esperado {expected}, obtenido {hex}"
      ));
    }
  }

  if dest.exists() {
    let _ = std::fs::remove_file(dest);
  }
  std::fs::rename(tmp, dest).map_err(|e| format!("No se pudo finalizar la descarga: {e}"))?;
  Ok(())
}

pub fn sha1_file_hex(path: &Path) -> Result<String, String> {
  let file = std::fs::File::open(path).map_err(|e| e.to_string())?;
  let mut reader = std::io::BufReader::with_capacity(256 * 1024, file);
  let mut hasher = Sha1::new();
  std::io::copy(&mut reader, &mut hasher).map_err(|e| e.to_string())?;
  Ok(hex::encode(hasher.finalize()))
}

// ─── Descargas en grupo ──────────────────────────────────────────────────────

/// Los servidores de Mojang admiten de sobra estas conexiones; más no acelera.
const PARALLEL: usize = 16;
const BATCH_ATTEMPTS: u32 = 4;
pub const CANCELLED: &str = "Descarga cancelada.";

#[derive(Debug, Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchFile {
  pub url: String,
  /// Relativa a la carpeta del launcher.
  pub path: String,
  pub sha1: Option<String>,
  #[serde(default)]
  pub size: u64,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchProgress {
  pub id: String,
  pub done: usize,
  pub total: usize,
  pub bytes: u64,
  /// 0 si el tamaño no se sabe de antemano.
  pub total_bytes: u64,
}

/// Descarga muchos archivos a la vez. Al primer fallo definitivo se detiene; lo
/// que ya bajó se conserva y no se repite en el siguiente intento.
pub async fn download_batch(
  client: &Client,
  files: Vec<(BatchFile, PathBuf)>,
  cancel: &std::sync::atomic::AtomicBool,
  key: Option<&str>,
  on_progress: &(dyn Fn(BatchProgress) + Send + Sync),
) -> Result<(), String> {
  let total = files.len();
  let total_bytes = files.iter().map(|(f, _)| f.size).sum();
  let bytes = AtomicU64::new(0);
  let done = AtomicU64::new(0);
  let last = std::sync::Mutex::new(std::time::Instant::now());
  let snapshot = || BatchProgress {
    id: String::new(),
    done: done.load(Ordering::Relaxed) as usize,
    total,
    bytes: bytes.load(Ordering::Relaxed),
    total_bytes,
  };
  // Miles de avisos por segundo atascarían la ventana: basta con unos diez.
  let tick = || {
    let Ok(mut at) = last.try_lock() else { return };
    if at.elapsed() >= Duration::from_millis(100) {
      *at = std::time::Instant::now();
      on_progress(snapshot());
    }
  };
  on_progress(snapshot());
  let work = futures_util::stream::iter(files).map(|(file, dest)| {
    let (bytes, done, tick) = (&bytes, &done, &tick);
    async move {
      if !dest.is_file() {
        fetch_one(client, &file, &dest, cancel, key, bytes, tick).await?;
      }
      done.fetch_add(1, Ordering::Relaxed);
      tick();
      Ok::<(), String>(())
    }
  });
  let mut work = std::pin::pin!(work.buffer_unordered(PARALLEL));
  let mut watch = tokio::time::interval(Duration::from_millis(100));
  loop {
    tokio::select! {
      next = work.next() => match next {
        Some(result) => result?,
        None => break,
      },
      // Una descarga parada también tiene que poder cancelarse.
      _ = watch.tick() => if cancel.load(Ordering::Relaxed) {
        return Err(CANCELLED.into());
      },
    }
  }
  on_progress(snapshot());
  Ok(())
}

async fn fetch_one(
  client: &Client,
  file: &BatchFile,
  dest: &Path,
  cancel: &std::sync::atomic::AtomicBool,
  key: Option<&str>,
  bytes: &AtomicU64,
  tick: &(dyn Fn() + Send + Sync),
) -> Result<(), String> {
  let parent = dest.parent().ok_or("Destino inválido.")?;
  std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
  let mut attempt = 0;
  loop {
    attempt += 1;
    if cancel.load(Ordering::Relaxed) {
      return Err(CANCELLED.into());
    }
    let tmp = Partial(temp_path_for(dest));
    let counted = AtomicU64::new(0);
    let report = |received: u64, _| {
      let before = counted.swap(received, Ordering::Relaxed);
      bytes.fetch_add(received.saturating_sub(before), Ordering::Relaxed);
      tick();
    };
    match download_once(client, &report, &file.url, &tmp.0, dest, file.sha1.as_deref(), key).await {
      Ok(()) => {
        let size = std::fs::metadata(dest).map_or(file.size, |m| m.len());
        bytes.fetch_add(size.saturating_sub(counted.load(Ordering::Relaxed)), Ordering::Relaxed);
        return Ok(());
      }
      Err(e) => {
        // Lo de un intento fallido no cuenta como descargado.
        bytes.fetch_sub(counted.load(Ordering::Relaxed), Ordering::Relaxed);
        if is_non_retryable_download_error(&e) || attempt >= BATCH_ATTEMPTS {
          let name = file.path.rsplit('/').next().unwrap_or(&file.path);
          return Err(format!("No se pudo descargar {name}. {e}"));
        }
        tokio::time::sleep(Duration::from_millis(300 * u64::from(attempt))).await;
      }
    }
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::collections::HashMap;
  use std::sync::atomic::{AtomicBool, AtomicUsize};
  use std::sync::{Arc, Mutex};
  use tokio::io::AsyncReadExt;

  #[derive(Default)]
  struct Seen {
    hits: Mutex<HashMap<String, usize>>,
    now: AtomicUsize,
    peak: AtomicUsize,
  }

  /// Servidor mínimo: `/flaky` falla la primera vez, `/bad` llega corrupto la primera, `/none` no existe.
  async fn serve() -> (String, Arc<Seen>) {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let seen = Arc::new(Seen::default());
    let shared = seen.clone();
    tokio::spawn(async move {
      while let Ok((mut socket, _)) = listener.accept().await {
        let seen = shared.clone();
        tokio::spawn(async move {
          let mut buf = [0u8; 2048];
          let n = socket.read(&mut buf).await.unwrap_or(0);
          let path = String::from_utf8_lossy(&buf[..n]).split(' ').nth(1).unwrap_or("").to_string();
          let hit = {
            let mut hits = seen.hits.lock().unwrap();
            let h = hits.entry(path.clone()).or_default();
            *h += 1;
            *h
          };
          let now = seen.now.fetch_add(1, Ordering::SeqCst) + 1;
          seen.peak.fetch_max(now, Ordering::SeqCst);
          let wait = if path == "/slow" { 30_000 } else { 30 };
          tokio::time::sleep(Duration::from_millis(wait)).await;
          let (status, body) = match (path.as_str(), hit) {
            ("/flaky", 1) => ("500 Error", "x"),
            ("/bad", 1) => ("200 OK", "roto"),
            ("/none", _) => ("404 Not Found", ""),
            _ => ("200 OK", "abc"),
          };
          seen.now.fetch_sub(1, Ordering::SeqCst);
          let head = format!("HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len());
          let _ = socket.write_all((head + body).as_bytes()).await;
        });
      }
    });
    (base, seen)
  }

  const ABC: &str = "a9993e364706816aba3e25717850c26c9cd0d89d";

  fn plan(base: &str, dir: &Path, names: &[&str]) -> Vec<(BatchFile, PathBuf)> {
    names
      .iter()
      .map(|n| {
        let file = BatchFile { url: format!("{base}/{n}"), path: format!("a/{n}"), sha1: Some(ABC.into()), size: 3 };
        (file, dir.join("a").join(n))
      })
      .collect()
  }

  fn scratch() -> PathBuf {
    std::env::temp_dir().join(format!("metta-batch-{}", uuid::Uuid::new_v4()))
  }

  #[tokio::test]
  async fn a_batch_runs_in_parallel_and_recovers_from_bad_answers() {
    let (base, seen) = serve().await;
    let dir = scratch();
    let names: Vec<String> = (0..40).map(|i| format!("f{i}")).chain(["flaky".into(), "bad".into()]).collect();
    let names: Vec<&str> = names.iter().map(String::as_str).collect();
    let last = Mutex::new(BatchProgress::default());
    let keep = |p: BatchProgress| *last.lock().unwrap() = p;
    let client = Client::new();
    let off = AtomicBool::new(false);
    download_batch(&client, plan(&base, &dir, &names), &off, None, &keep).await.unwrap();
    let end = last.lock().unwrap().clone();
    assert_eq!((end.done, end.total, end.bytes, end.total_bytes), (42, 42, 126, 126));
    let peak = seen.peak.load(Ordering::SeqCst);
    assert!(peak > 4 && peak <= PARALLEL, "{peak}");
    assert_eq!(seen.hits.lock().unwrap()["/bad"], 2);
    // Ni un archivo a medias, y lo que ya está no se vuelve a pedir.
    assert_eq!(std::fs::read_dir(dir.join("a")).unwrap().count(), 42);
    download_batch(&client, plan(&base, &dir, &names), &off, None, &keep).await.unwrap();
    assert_eq!(seen.hits.lock().unwrap()["/f0"], 1);
    std::fs::remove_dir_all(dir).unwrap();
  }

  #[tokio::test]
  async fn a_missing_file_names_itself_and_cancelling_is_quick() {
    let (base, seen) = serve().await;
    let dir = scratch();
    let client = Client::new();
    let off = AtomicBool::new(false);
    let e = download_batch(&client, plan(&base, &dir, &["none"]), &off, None, &|_| {}).await.unwrap_err();
    assert!(e.contains("descargar none") && e.contains("404"), "{e}");
    assert_eq!(seen.hits.lock().unwrap()["/none"], 1);

    let cancel = AtomicBool::new(false);
    let started = std::time::Instant::now();
    let files = plan(&base, &dir, &["slow"]);
    let run = download_batch(&client, files, &cancel, None, &|_| {});
    let stop = async {
      tokio::time::sleep(Duration::from_millis(80)).await;
      cancel.store(true, Ordering::Relaxed);
    };
    let (result, ()) = tokio::join!(run, stop);
    assert_eq!(result.unwrap_err(), CANCELLED);
    assert!(started.elapsed() < Duration::from_secs(3));
    assert_eq!(std::fs::read_dir(dir.join("a")).unwrap().count(), 0);
    std::fs::remove_dir_all(dir).unwrap();
  }

  /// Con red: baja recursos reales de una lista de Mojang, de uno en uno y en grupo.
  /// `METTA_ASSET_INDEX=…/29.json cargo test live_batch -- --ignored --nocapture`
  #[tokio::test]
  #[ignore]
  async fn live_batch() {
    let index = std::fs::read(std::env::var("METTA_ASSET_INDEX").unwrap()).unwrap();
    let index: serde_json::Value = serde_json::from_slice(&index).unwrap();
    let mut all: Vec<BatchFile> = index["objects"]
      .as_object()
      .unwrap()
      .values()
      .map(|o| {
        let hash = o["hash"].as_str().unwrap();
        let url = format!("https://resources.download.minecraft.net/{}/{hash}", &hash[..2]);
        BatchFile { url, path: hash.into(), sha1: Some(hash.into()), size: o["size"].as_u64().unwrap() }
      })
      .filter(|f| f.size < 60_000)
      .collect();
    all.sort_by(|a, b| a.path.cmp(&b.path));
    all.dedup_by(|a, b| a.path == b.path);
    let dir = scratch();
    let client = Client::new();
    let off = AtomicBool::new(false);
    let with_dest = |files: &[BatchFile]| files.iter().map(|f| (f.clone(), dir.join(&f.path))).collect::<Vec<_>>();
    let t = std::time::Instant::now();
    for file in with_dest(&all[..60]) {
      download_batch(&client, vec![file], &off, None, &|_| {}).await.unwrap();
    }
    let single = t.elapsed().as_secs_f64() / 60.0;
    let t = std::time::Instant::now();
    download_batch(&client, with_dest(&all[60..660]), &off, None, &|_| {}).await.unwrap();
    let batch = t.elapsed().as_secs_f64() / 600.0;
    println!("uno a uno {:.1} ms/archivo, en grupo {:.1} ms/archivo, x{:.1}", single * 1e3, batch * 1e3, single / batch);
    assert!(batch < single);
    std::fs::remove_dir_all(dir).unwrap();
  }

  #[test]
  fn the_curseforge_key_only_goes_to_curseforge() {
    for good in ["https://edge.forgecdn.net/files/1/2/a.jar", "https://mediafilez.forgecdn.net/a", "https://api.curseforge.com/v1"] {
      assert!(is_curseforge_cdn(good), "{good}");
    }
    for bad in ["https://malo.com/forgecdn.net/a.jar", "https://forgecdn.net.malo.com/a", "https://miforgecdn.net/a", "http://edge.forgecdn.net/a", "x"] {
      assert!(!is_curseforge_cdn(bad), "{bad}");
    }
  }

  #[test]
  fn temp_files_never_collide() {
    let jar = temp_path_for(Path::new("/x/1.21.jar"));
    let json = temp_path_for(Path::new("/x/1.21.json"));
    let again = temp_path_for(Path::new("/x/1.21.jar"));
    assert_ne!(jar, json);
    assert_ne!(jar, again);
    assert_eq!(jar.parent(), Some(Path::new("/x")));
    assert!(jar.to_string_lossy().ends_with(".part"));
  }

  #[test]
  fn sha1_matches_known_value() {
    let path = std::env::temp_dir().join(format!("metta-sha1-{}", uuid::Uuid::new_v4()));
    std::fs::write(&path, b"abc").unwrap();
    assert_eq!(
      sha1_file_hex(&path).unwrap(),
      "a9993e364706816aba3e25717850c26c9cd0d89d"
    );
    std::fs::remove_file(path).unwrap();
  }
}
