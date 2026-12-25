//! Servidores de Forge y NeoForge. No son un archivo suelto: los monta su instalador oficial.

use super::{source::Kind, Result};
use crate::proc_util::NoConsole;
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};

const LIMIT: Duration = Duration::from_secs(20 * 60);

/// Carpeta del programa en el repositorio y dentro de `libraries`.
fn artifact(kind: Kind) -> &'static str {
  if kind == Kind::NeoForge { "net/neoforged/neoforge" } else { "net/minecraftforge/forge" }
}

/// Versión completa: Forge las llama `1.20.1-47.4.0` (y `1.7.10-10.13.4.1614-1.7.10`),
/// pero las instancias suelen guardar solo `47.4.0`.
fn pick(list: &[String], version: &str, wanted: Option<&str>) -> Option<String> {
  let Some(wanted) = wanted.map(str::trim).filter(|w| !w.is_empty() && *w != "latest" && *w != "recommended") else {
    return list.first().cloned();
  };
  let wanted = wanted.trim_start_matches("neoforge-").trim_start_matches("forge-");
  let prefix = format!("{version}-");
  let bare = |v: &str| v.strip_prefix(&prefix).unwrap_or(v).trim_end_matches(&format!("-{version}")).to_string();
  list.iter().find(|v| *v == wanted || bare(v) == bare(wanted)).cloned()
}

/// Versión que se instalará y de dónde se descarga.
pub async fn find(http: &reqwest::Client, kind: Kind, version: &str, wanted: Option<&str>) -> Result<(String, String)> {
  let (name, list, host) = if kind == Kind::NeoForge {
    ("NeoForge", crate::loaders::neoforge_versions(http, version).await?, "https://maven.neoforged.net/releases")
  } else {
    ("Forge", crate::loaders::forge_versions(http, version).await?, "https://maven.minecraftforge.net")
  };
  if list.is_empty() {
    return Err(format!("{name} no existe para Minecraft {version}."));
  }
  let build = pick(&list, version, wanted).ok_or_else(|| format!("No se encuentra {name} {} para Minecraft {version}.", wanted.unwrap_or_default()))?;
  let artifact = artifact(kind);
  let file = artifact.rsplit('/').next().unwrap_or_default();
  Ok((build.clone(), format!("{host}/{artifact}/{build}/{file}-{build}-installer.jar")))
}

/// Con qué se enciende: desde la 1.17 un archivo de argumentos; antes, un `.jar`.
pub fn entry(dir: &Path, kind: Kind, build: &str) -> Option<Vec<String>> {
  let args = format!("libraries/{}/{build}/{}_args.txt", artifact(kind), if cfg!(windows) { "win" } else { "unix" });
  if dir.join(&args).is_file() {
    return Some(vec![format!("@{args}")]);
  }
  [format!("forge-{build}.jar"), format!("forge-{build}-universal.jar")]
    .into_iter()
    .find(|f| dir.join(f).is_file())
    .map(|f| vec!["-jar".into(), f])
}

/// Lo que cuenta el instalador, en palabras normales. `None`: línea sin interés.
fn progress(line: &str, pieces: &mut usize) -> Option<String> {
  let line = line.trim();
  if line.starts_with("Downloading library from") || line.starts_with("Considering library") || line.starts_with("Considering minecraft") {
    *pieces += 1;
    return (*pieces % 5 == 1).then(|| format!("Descargando piezas · {pieces}"));
  }
  (line.starts_with("Building Processors") || line.starts_with("MainClass:")).then(|| "Montando el servidor…".into())
}

/// De todo lo que escribió, la línea que dice qué pasó.
fn reason(log: &[String]) -> String {
  let bad = |l: &&String| {
    let l = l.to_lowercase();
    ["error", "exception", "failed", "unable", "invalid"].iter().any(|w| l.contains(w)) && !l.trim_start().starts_with("at ")
  };
  let line = log.iter().find(bad).or_else(|| log.iter().rev().find(|l| !l.trim().is_empty()));
  line.map(|l| l.trim().chars().take(240).collect()).unwrap_or_else(|| "no dijo por qué".into())
}

/// Ejecuta el instalador en `into`. Tarda: descarga sus piezas y prepara el juego.
pub fn install(java: &Path, installer: &Path, into: &Path, step: &dyn Fn(String)) -> Result<()> {
  let mut child = Command::new(java)
    .no_console()
    .args(["-Xmx1024M", "-Djava.awt.headless=true", "-jar"])
    .arg(installer)
    .arg("--installServer")
    .current_dir(into)
    .stdin(Stdio::null())
    .stdout(Stdio::piped())
    .stderr(Stdio::piped())
    .spawn()
    .map_err(|e| crate::java::map_java_spawn_error(&java.to_string_lossy(), e))?;
  let (tx, rx) = mpsc::channel::<String>();
  let listen = |pipe: Option<Box<dyn Read + Send>>| {
    let tx = tx.clone();
    if let Some(pipe) = pipe {
      std::thread::spawn(move || {
        for line in BufReader::new(pipe).split(b'\n').map_while(std::result::Result::ok) {
          if tx.send(String::from_utf8_lossy(&line).trim_end().to_string()).is_err() {
            break;
          }
        }
      });
    }
  };
  listen(child.stdout.take().map(|p| Box::new(p) as _));
  listen(child.stderr.take().map(|p| Box::new(p) as _));
  drop(tx);

  let started = Instant::now();
  let (mut log, mut pieces): (Vec<String>, usize) = (Vec::new(), 0);
  let status = loop {
    while let Ok(line) = rx.recv_timeout(Duration::from_millis(100)) {
      if let Some(text) = progress(&line, &mut pieces) {
        step(text);
      }
      if log.len() < 5000 {
        log.push(line);
      }
    }
    if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
      break status;
    }
    if started.elapsed() > LIMIT {
      let _ = child.kill();
      let _ = child.wait();
      return Err("El instalador lleva más de 20 minutos y se ha cancelado. Comprueba tu conexión y prueba otra vez.".into());
    }
    // Con los pipes ya cerrados `recv_timeout` vuelve enseguida: que no gaste el procesador.
    std::thread::sleep(Duration::from_millis(50));
  };
  log.extend(rx.try_iter());
  if status.success() { Ok(()) } else { Err(format!("El instalador no pudo terminar: {}", reason(&log))) }
}

/// Lo que puso una instalación anterior; mundos, mods y ajustes no están aquí.
fn is_program(name: &str) -> bool {
  let lower = name.to_lowercase();
  matches!(lower.as_str(), "libraries" | "run.sh" | "run.bat" | "readme.txt")
    || (lower.ends_with(".jar") && (lower.starts_with("forge-") || lower.starts_with("neoforge-") || lower.starts_with("minecraft_server")))
}

/// Cambia el programa del servidor por el recién instalado. Si algo falla vuelve a dejar el que había.
pub fn adopt(staging: &Path, server: &Path) -> Result<()> {
  let aside = server.join(format!(".anterior-{}", uuid::Uuid::new_v4().as_simple()));
  std::fs::create_dir_all(&aside).map_err(|e| e.to_string())?;
  let mut moved: Vec<(PathBuf, PathBuf)> = Vec::new();
  let mut go = |from: PathBuf, to: PathBuf| -> Result<()> {
    std::fs::rename(&from, &to).map_err(|e| e.to_string())?;
    moved.push((from, to));
    Ok(())
  };
  let names = |dir: &Path| -> Vec<String> {
    std::fs::read_dir(dir).into_iter().flatten().flatten().map(|e| e.file_name().to_string_lossy().to_string()).collect()
  };
  let result = (|| {
    for name in names(server).into_iter().filter(|n| is_program(n)) {
      go(server.join(&name), aside.join(&name))?;
    }
    for name in names(staging) {
      // `user_jvm_args.txt` es del dueño del servidor: si ya lo tiene, se respeta.
      if is_program(&name) || (name == "user_jvm_args.txt" && !server.join(&name).exists()) {
        go(staging.join(&name), server.join(&name))?;
      }
    }
    Ok(())
  })();
  if result.is_err() {
    for (from, to) in moved.into_iter().rev() {
      let _ = std::fs::rename(to, from);
    }
  }
  let _ = std::fs::remove_dir_all(&aside);
  result
}

#[cfg(test)]
mod tests {
  use super::*;

  fn temp() -> PathBuf {
    let p = std::env::temp_dir().join(format!("metta-forge-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&p).unwrap();
    p
  }

  #[test]
  fn finds_the_version_however_it_is_written() {
    let forge: Vec<String> = ["1.20.1-47.4.32", "1.20.1-47.4.0"].map(String::from).into();
    for w in ["47.4.0", "1.20.1-47.4.0", "forge-47.4.0", " 47.4.0 "] {
      assert_eq!(pick(&forge, "1.20.1", Some(w)).as_deref(), Some("1.20.1-47.4.0"), "{w}");
    }
    assert_eq!(pick(&forge, "1.20.1", None).as_deref(), Some("1.20.1-47.4.32"));
    assert_eq!(pick(&forge, "1.20.1", Some("latest")).as_deref(), Some("1.20.1-47.4.32"));
    assert_eq!(pick(&forge, "1.20.1", Some("47.4")), None, "a medias no vale");
    let old = ["1.7.10-10.13.4.1614-1.7.10".to_string()];
    for w in ["10.13.4.1614", "1.7.10-10.13.4.1614", "1.7.10-10.13.4.1614-1.7.10"] {
      assert_eq!(pick(&old, "1.7.10", Some(w)).as_deref(), Some(old[0].as_str()), "{w}");
    }
    let neo = ["21.1.268".to_string(), "21.1.26".to_string()];
    assert_eq!(pick(&neo, "1.21.1", Some("21.1.26")).as_deref(), Some("21.1.26"));
  }

  #[test]
  fn every_generation_has_its_way_to_start() {
    let d = temp();
    assert_eq!(entry(&d, Kind::Forge, "1.16.5-36.2.42"), None);
    std::fs::write(d.join("forge-1.16.5-36.2.42.jar"), "").unwrap();
    std::fs::write(d.join("forge-1.7.10-10-1.7.10-universal.jar"), "").unwrap();
    assert_eq!(entry(&d, Kind::Forge, "1.16.5-36.2.42").unwrap(), ["-jar", "forge-1.16.5-36.2.42.jar"]);
    assert_eq!(entry(&d, Kind::Forge, "1.7.10-10-1.7.10").unwrap(), ["-jar", "forge-1.7.10-10-1.7.10-universal.jar"]);
    let neo = d.join("libraries/net/neoforged/neoforge/21.1.1");
    std::fs::create_dir_all(&neo).unwrap();
    std::fs::write(neo.join("unix_args.txt"), "").unwrap();
    std::fs::write(neo.join("win_args.txt"), "").unwrap();
    assert!(entry(&d, Kind::NeoForge, "21.1.1").unwrap()[0].starts_with("@libraries/net/neoforged/neoforge/21.1.1/"));
    std::fs::remove_dir_all(d).unwrap();
  }

  #[test]
  fn changing_version_keeps_what_is_not_the_program() {
    let d = temp();
    let new = d.join(".instalando");
    std::fs::create_dir_all(new.join("libraries")).unwrap();
    std::fs::create_dir_all(d.join("libraries")).unwrap();
    std::fs::create_dir_all(d.join("mods")).unwrap();
    for (f, t) in [("libraries/a", "vieja"), ("forge-1.jar", "vieja"), ("mods/forge-addon.jar", "mod"), ("user_jvm_args.txt", "mío"), ("server.properties", "p")] {
      std::fs::write(d.join(f), t).unwrap();
    }
    for (f, t) in [("libraries/b", "nueva"), ("forge-2.jar", "nueva"), ("user_jvm_args.txt", "suyo"), ("installer.jar", "x"), ("installer.jar.log", "x")] {
      std::fs::write(new.join(f), t).unwrap();
    }
    adopt(&new, &d).unwrap();
    assert!(d.join("libraries/b").is_file() && !d.join("libraries/a").exists());
    assert!(d.join("forge-2.jar").is_file() && !d.join("forge-1.jar").exists() && !d.join("installer.jar").exists());
    assert!(d.join("mods/forge-addon.jar").is_file());
    assert_eq!(std::fs::read_to_string(d.join("user_jvm_args.txt")).unwrap(), "mío");
    assert!(!std::fs::read_dir(&d).unwrap().flatten().any(|e| e.file_name().to_string_lossy().starts_with(".anterior")));
    std::fs::remove_dir_all(d).unwrap();
  }

  #[test]
  fn the_installer_is_translated() {
    let mut n = 0;
    assert_eq!(progress("Downloading library from https://x", &mut n).as_deref(), Some("Descargando piezas · 1"));
    assert_eq!(progress("Considering library a:b", &mut n), None);
    assert_eq!(progress("Building Processors", &mut n).as_deref(), Some("Montando el servidor…"));
    let log = ["Cargando".to_string(), "java.net.ConnectException: Connection refused".into(), "\tat x.y(error)".into(), "fin".into()];
    assert!(reason(&log).contains("Connection refused"));
    assert_eq!(reason(&["a".to_string(), "último".into(), " ".into()]), "último");
    assert_eq!(reason(&[]), "no dijo por qué");
  }

  #[cfg(unix)]
  #[test]
  fn a_failed_installer_says_why() {
    use std::os::unix::fs::PermissionsExt;
    let d = temp();
    let java = d.join("java");
    std::fs::write(&java, "#!/bin/sh\necho 'Downloading library from x'\necho 'Failed to download x' >&2\nexit 1\n").unwrap();
    std::fs::set_permissions(&java, std::fs::Permissions::from_mode(0o755)).unwrap();
    let said = std::cell::RefCell::new(Vec::new());
    let e = install(&java, &d.join("i.jar"), &d, &|t| said.borrow_mut().push(t)).unwrap_err();
    assert!(e.contains("Failed to download x"), "{e}");
    assert_eq!(said.borrow().len(), 1);
    std::fs::remove_dir_all(d).unwrap();
  }

  /// Instala de verdad en una carpeta temporal: `METTA_JAVA=… cargo test -- --ignored live_forge`.
  #[tokio::test]
  #[ignore]
  async fn live_forge_versions() {
    let http = reqwest::Client::builder().user_agent("MettaLauncher/test").build().unwrap();
    for (kind, version) in [(Kind::Forge, "1.7.10"), (Kind::Forge, "1.12.2"), (Kind::Forge, "1.21.11"), (Kind::NeoForge, "1.21.1"), (Kind::NeoForge, "1.21.11")] {
      let (build, url) = find(&http, kind, version, None).await.unwrap();
      let head = http.head(&url).send().await.unwrap();
      println!("{kind:?} {version}: {build} {}", head.status());
      assert!(head.status().is_success(), "{url}");
    }
    assert!(find(&http, Kind::NeoForge, "1.12.2", None).await.is_err());
    assert!(find(&http, Kind::Forge, "1.21.1", Some("0.0.1")).await.is_err());
  }
}
