//! De dónde sale el programa del servidor: Mojang, Fabric o Paper.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::Digest;
use std::path::Path;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
  Vanilla,
  Fabric,
  Paper,
  Forge,
  #[serde(rename = "neoforge")]
  NeoForge,
}

impl Kind {
  /// Se instala con su propio programa en vez de descargar un `.jar`.
  pub fn is_forge(self) -> bool {
    matches!(self, Kind::Forge | Kind::NeoForge)
  }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Jar {
  pub url: String,
  pub sha1: Option<String>,
  pub sha256: Option<String>,
  /// Versión del cargador o compilación, para enseñarla.
  pub build: Option<String>,
}

async fn json(http: &reqwest::Client, url: &str, missing: &str) -> Result<Value, String> {
  let res = http.get(url).send().await.map_err(|_| "No hay conexión con la página de descargas.".to_string())?;
  match res.status().as_u16() {
    400 | 404 => Err(missing.to_string()),
    s if s >= 400 => Err(format!("La página de descargas respondió con el error {s}. Prueba más tarde.")),
    _ => res.json().await.map_err(|e| format!("Respuesta inesperada: {e}")),
  }
}

/// El primero marcado como estable, o el primero de la lista.
fn best<'a>(list: &'a Value, at: impl Fn(&'a Value) -> &'a Value) -> Option<&'a str> {
  let all = list.as_array()?;
  let pick = all.iter().map(&at).find(|v| v["stable"] == true).or_else(|| all.first().map(&at))?;
  pick["version"].as_str()
}

fn vanilla_jar(version: &Value) -> Option<Jar> {
  let server = &version["downloads"]["server"];
  Some(Jar { url: server["url"].as_str()?.into(), sha1: server["sha1"].as_str().map(Into::into), sha256: None, build: None })
}

fn paper_jar(build: &Value) -> Option<Jar> {
  let file = &build["downloads"]["server:default"];
  Some(Jar {
    url: file["url"].as_str()?.into(),
    sha1: None,
    sha256: Some(file["checksums"]["sha256"].as_str()?.into()),
    build: build["id"].as_i64().map(|n| n.to_string()),
  })
}

/// `loader`: versión exacta de Fabric; sin ella, la estable más nueva.
pub async fn resolve(http: &reqwest::Client, kind: Kind, version: &str, loader: Option<&str>) -> Result<Jar, String> {
  let safe = |v: &str| !v.is_empty() && v.bytes().all(|b| b.is_ascii_alphanumeric() || b"._-+".contains(&b));
  if !safe(version) {
    return Err("Versión no válida.".into());
  }
  match kind {
    Kind::Vanilla => {
      let none = "Mojang no ofrece servidor para esa versión.";
      let manifest = json(http, "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json", none).await?;
      let url = manifest["versions"]
        .as_array()
        .and_then(|all| all.iter().find(|v| v["id"] == version))
        .and_then(|v| v["url"].as_str())
        .ok_or(none)?;
      vanilla_jar(&json(http, url, none).await?).ok_or_else(|| none.into())
    }
    Kind::Fabric => {
      let none = "Fabric todavía no funciona con esa versión.";
      let base = "https://meta.fabricmc.net/v2/versions";
      let loaders = json(http, &format!("{base}/loader/{version}"), none).await?;
      let installers = json(http, &format!("{base}/installer"), none).await?;
      let exact = loader.filter(|w| safe(w) && loaders.as_array().is_some_and(|all| all.iter().any(|v| v["loader"]["version"] == **w)));
      let loader = exact.or_else(|| best(&loaders, |v| &v["loader"])).ok_or(none)?;
      let installer = best(&installers, |v| v).ok_or(none)?;
      Ok(Jar {
        url: format!("{base}/loader/{version}/{loader}/{installer}/server/jar"),
        sha1: None,
        sha256: None,
        build: Some(loader.into()),
      })
    }
    Kind::Forge | Kind::NeoForge => Err("Este servidor lo monta su instalador.".into()),
    Kind::Paper => {
      let none = "Paper todavía no ofrece esa versión.";
      let url = format!("https://fill.papermc.io/v3/projects/paper/versions/{version}/builds/latest");
      paper_jar(&json(http, &url, none).await?).ok_or_else(|| none.into())
    }
  }
}

/// Comprueba que lo descargado es un programa entero y, si se sabe, el original.
pub fn verify(path: &Path, jar: &Jar) -> Result<(), String> {
  let bad = || "La descarga llegó dañada. Vuelve a intentarlo.".to_string();
  if let Some(sha1) = &jar.sha1 {
    if !crate::download::sha1_file_hex(path)?.eq_ignore_ascii_case(sha1) {
      return Err(bad());
    }
  }
  if let Some(sha256) = &jar.sha256 {
    let mut hash = sha2::Sha256::new();
    std::io::copy(&mut std::fs::File::open(path).map_err(|e| e.to_string())?, &mut hash).map_err(|e| e.to_string())?;
    if !hex::encode(hash.finalize()).eq_ignore_ascii_case(sha256) {
      return Err(bad());
    }
  }
  let file = std::fs::File::open(path).map_err(|e| e.to_string())?;
  zip::ZipArchive::new(std::io::BufReader::new(file)).map(|_| ()).map_err(|_| bad())
}

#[cfg(test)]
mod tests {
  use super::*;
  use serde_json::json;

  #[test]
  fn prefers_stable_builds() {
    let list = json!([{ "loader": { "version": "2-beta", "stable": false } }, { "loader": { "version": "1", "stable": true } }]);
    assert_eq!(best(&list, |v| &v["loader"]), Some("1"));
    assert_eq!(best(&json!([{ "version": "9", "stable": false }]), |v| v), Some("9"));
    assert_eq!(best(&json!([]), |v| v), None);
  }

  #[test]
  fn needs_a_download_and_its_checksum() {
    assert_eq!(vanilla_jar(&json!({ "downloads": { "client": {} } })), None);
    assert!(paper_jar(&json!({ "id": 3, "downloads": { "server:default": { "url": "u" } } })).is_none());
    let ok = paper_jar(&json!({ "id": 3, "downloads": { "server:default": { "url": "u", "checksums": { "sha256": "a" } } } }));
    assert_eq!(ok.unwrap().build.as_deref(), Some("3"));
  }

  #[test]
  fn damaged_downloads_are_rejected() {
    let p = std::env::temp_dir().join(format!("metta-jar-{}", uuid::Uuid::new_v4()));
    std::fs::write(&p, "<html>error</html>").unwrap();
    let mut jar = Jar { url: String::new(), sha1: None, sha256: None, build: None };
    assert!(verify(&p, &jar).is_err());
    jar.sha256 = Some("00".into());
    assert!(verify(&p, &jar).is_err());
    std::fs::remove_file(p).unwrap();
  }

  /// Consulta las tres páginas de verdad: `cargo test -- --ignored live_sources`.
  #[tokio::test]
  #[ignore]
  async fn live_sources() {
    let http = reqwest::Client::builder().user_agent("MettaLauncher/test").build().unwrap();
    for kind in [Kind::Vanilla, Kind::Fabric, Kind::Paper] {
      let jar = resolve(&http, kind, "1.21.11", None).await.unwrap();
      println!("{kind:?} {jar:?}");
      let head = http.head(&jar.url).send().await.unwrap();
      assert!(head.status().is_success(), "{kind:?}: {}", head.status());
      assert!(resolve(&http, kind, "9.99.9", None).await.is_err());
    }
  }
}
