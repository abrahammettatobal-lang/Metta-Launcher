//! Comprobaciones del equipo: red, reloj, espacio y permisos.

use reqwest::Client;
use serde::Serialize;
use std::path::Path;
use std::time::{Duration, Instant};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkEndpoint {
  pub name: String,
  pub url: String,
  pub ok: bool,
  pub latency_ms: Option<u64>,
  pub error: Option<String>,
  /// Segundos que el reloj del equipo va adelantado respecto al servidor.
  pub clock_skew: Option<i64>,
}

/// Lo que se usa de verdad, con el nombre de lo que deja de funcionar si falla.
const ENDPOINTS: [(&str, &str); 8] = [
  ("Versiones de Minecraft", "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json"),
  ("Archivos del juego", "https://resources.download.minecraft.net/"),
  ("Inicio de sesión de Microsoft", "https://login.microsoftonline.com/consumers/v2.0/.well-known/openid-configuration"),
  ("Modrinth", "https://api.modrinth.com/v2/tag/loader"),
  ("Fabric", "https://meta.fabricmc.net/v2/versions/loader"),
  ("Forge", "https://maven.minecraftforge.net/net/minecraftforge/forge/maven-metadata.xml"),
  ("NeoForge", "https://maven.neoforged.net/releases/net/neoforged/neoforge/maven-metadata.xml"),
  ("Actualizaciones de Metta", "https://api.github.com/repos/abrahammettatobal-lang/Metta-Launcher/releases/latest"),
];

/// Explica un fallo de red sin tecnicismos.
fn reason(e: &reqwest::Error) -> String {
  let mut text = e.to_string();
  let mut source = std::error::Error::source(e);
  while let Some(s) = source {
    text += &format!(" {s}");
    source = s.source();
  }
  let text = text.to_lowercase();
  if e.is_timeout() {
    "Tarda demasiado en responder"
  } else if text.contains("dns") || text.contains("resolve") || text.contains("lookup") {
    "No se encuentra el servidor (DNS)"
  } else if text.contains("certificate") {
    "El certificado no es válido: revisa el reloj, el antivirus o el proxy"
  } else if text.contains("refused") {
    "La conexión se rechazó: puede ser un cortafuegos"
  } else {
    "No se pudo conectar"
  }
  .into()
}

/// Diferencia entre el reloj del equipo y la hora que da un servidor.
fn skew(date: Option<&str>, now: i64) -> Option<i64> {
  Some(now - chrono::DateTime::parse_from_rfc2822(date?).ok()?.timestamp())
}

async fn probe(client: &Client, name: &str, url: &str) -> NetworkEndpoint {
  let start = Instant::now();
  let result = client.get(url).timeout(Duration::from_secs(12)).send().await;
  let latency_ms = Some(start.elapsed().as_millis() as u64);
  let make = |ok, latency_ms, error, clock_skew| NetworkEndpoint { name: name.into(), url: url.into(), ok, latency_ms, error, clock_skew };
  match result {
    Ok(r) => {
      let date = r.headers().get("date").and_then(|d| d.to_str().ok());
      let late = skew(date, chrono::Utc::now().timestamp());
      // La raíz del servidor de archivos no existe, pero que conteste ya vale.
      let ok = r.status().is_success() || (url.ends_with(".net/") && r.status().is_client_error());
      make(ok, latency_ms, (!ok).then(|| format!("El servidor respondió con un error ({})", r.status().as_u16())), late)
    }
    Err(e) => make(false, None, Some(reason(&e)), None),
  }
}

pub async fn network(client: &Client) -> Vec<NetworkEndpoint> {
  futures_util::future::join_all(ENDPOINTS.iter().map(|(name, url)| probe(client, name, url))).await
}

/// Espacio libre en el disco de esa carpeta. `None` si el sistema no lo dice.
#[cfg(unix)]
pub fn free_space(path: &Path) -> Option<u64> {
  use std::os::unix::ffi::OsStrExt;
  let existing = path.ancestors().find(|p| p.exists())?;
  let c = std::ffi::CString::new(existing.as_os_str().as_bytes()).ok()?;
  let mut s = std::mem::MaybeUninit::<libc::statvfs>::uninit();
  // SAFETY: `c` termina en nulo y `s` solo se lee si la llamada tuvo éxito.
  let s = unsafe {
    if libc::statvfs(c.as_ptr(), s.as_mut_ptr()) != 0 {
      return None;
    }
    s.assume_init()
  };
  #[allow(clippy::unnecessary_cast)]
  Some(s.f_bavail as u64 * s.f_frsize as u64)
}

#[cfg(not(unix))]
pub fn free_space(_path: &Path) -> Option<u64> {
  None
}

/// Prueba a escribir de verdad: los permisos no siempre lo cuentan todo.
pub fn writable(dir: &Path) -> bool {
  let probe = dir.join(format!(".metta-prueba-{}", uuid::Uuid::new_v4()));
  let ok = std::fs::write(&probe, b"ok").is_ok();
  let _ = std::fs::remove_file(probe);
  ok
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn compares_the_clock() {
    let date = Some("Thu, 25 Dec 2026 06:00:00 +0000");
    // El día de la semana de la cabecera se comprueba: uno equivocado no vale.
    assert_eq!(skew(date, 0), None);
    let at = chrono::DateTime::parse_from_rfc3339("2026-12-25T06:00:00Z").unwrap().timestamp();
    assert_eq!(skew(Some("Fri, 25 Dec 2026 06:00:00 GMT"), at + 90), Some(90));
    assert_eq!(skew(None, at), None);
  }

  #[test]
  fn measures_the_disk() {
    let tmp = std::env::temp_dir();
    assert!(writable(&tmp));
    assert!(!writable(&tmp.join("metta-no-existe")));
    if cfg!(unix) {
      assert!(free_space(&tmp).unwrap() > 0);
      // Aunque la carpeta aún no exista, el disco sí.
      assert!(free_space(&tmp.join("a/b/c")).is_some());
    }
  }

  /// Consulta de verdad los servidores.
  #[test]
  #[ignore]
  fn live_network() {
    let client = Client::builder().user_agent("MettaLauncher").build().unwrap();
    let all = tokio::runtime::Runtime::new().unwrap().block_on(network(&client));
    for e in &all {
      println!("red {} {:?} ms, reloj {:?}, {:?}", e.name, e.latency_ms, e.clock_skew, e.error);
    }
    assert!(all.iter().all(|e| e.ok));
  }
}
