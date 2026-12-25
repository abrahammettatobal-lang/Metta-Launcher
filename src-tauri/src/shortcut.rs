//! Accesos directos que abren una instancia sin pasar por Metta.

use crate::proc_util::NoConsole;
use crate::{db, paths, AppState};
use std::path::{Path, PathBuf};
use tauri::State;

type Result<T> = std::result::Result<T, String>;

const ICON: &[u8] = include_bytes!("../icons/128x128.png");

/// El programa que hay que abrir: un AppImage se ejecuta desde una carpeta temporal.
fn program() -> Result<PathBuf> {
  if let Some(image) = std::env::var_os("APPIMAGE").map(PathBuf::from).filter(|p| p.is_file()) {
    return Ok(image);
  }
  std::env::current_exe().map_err(|e| format!("No se encuentra el programa: {e}"))
}

/// Un argumento de `Exec`, según la norma de los archivos .desktop.
fn quoted(arg: &str) -> String {
  let mut out = String::from("\"");
  for c in arg.chars() {
    match c {
      // Se interpreta dos veces: como texto del archivo y como línea de órdenes.
      '\\' => out.push_str("\\\\\\\\"),
      '"' | '`' | '$' => {
        out.push_str("\\\\");
        out.push(c);
      }
      '%' => out.push_str("%%"),
      c => out.push(c),
    }
  }
  out + "\""
}

fn desktop_entry(name: &str, program: &Path, icon: &Path, id: &str) -> String {
  let text = |s: &str| s.replace('\\', "\\\\").replace(['\n', '\r'], " ");
  format!(
    "[Desktop Entry]\nType=Application\nVersion=1.0\nName={}\nComment=Abrir con Metta Launcher\nExec={} --play {id}\nIcon={}\nTerminal=false\nCategories=Game;\n",
    text(name),
    quoted(&program.to_string_lossy()),
    text(&icon.to_string_lossy()),
  )
}

/// Un nombre libre, o el del acceso directo que ya tenía esta instancia.
fn free_path(dir: &Path, name: &str, ext: &str, id: &str) -> PathBuf {
  let own = |p: &Path| {
    let wide: Vec<u8> = id.encode_utf16().flat_map(u16::to_le_bytes).collect();
    let file = if p.is_dir() { p.join("Contents/MacOS/jugar") } else { p.to_path_buf() };
    std::fs::read(file).is_ok_and(|raw| [id.as_bytes(), &wide].iter().any(|n| raw.windows(n.len()).any(|w| w == *n)))
  };
  let clean: String = name.chars().map(|c| if c.is_control() || "<>:\"/\\|?*".contains(c) { ' ' } else { c }).collect();
  let clean = clean.trim().trim_matches('.');
  let clean = if clean.is_empty() { "Minecraft" } else { clean };
  (1..)
    .map(|n| dir.join(if n == 1 { format!("{clean}.{ext}") } else { format!("{clean} ({n}).{ext}") }))
    .find(|p| !p.exists() || own(p))
    .unwrap_or_else(|| dir.join(format!("{clean}.{ext}")))
}

#[cfg(unix)]
fn executable(path: &Path) -> Result<()> {
  use std::os::unix::fs::PermissionsExt;
  std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755)).map_err(|e| e.to_string())
}
#[cfg(not(unix))]
fn executable(_: &Path) -> Result<()> {
  Ok(())
}

fn linux(dir: &Path, name: &str, program: &Path, icon: &Path, id: &str) -> Result<PathBuf> {
  let path = free_path(dir, name, "desktop", id);
  paths::write_atomic(&path, desktop_entry(name, program, icon, id).as_bytes())?;
  executable(&path)?;
  Ok(path)
}

fn windows(dir: &Path, name: &str, program: &Path, id: &str) -> Result<PathBuf> {
  let path = free_path(dir, name, "lnk", id);
  // Los datos van aparte para que ningún nombre se pueda leer como una orden.
  let script = "$s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:METTA_LNK);$s.TargetPath=$env:METTA_EXE;$s.Arguments=$env:METTA_ARGS;$s.Description='Abrir con Metta Launcher';$s.Save()";
  let out = std::process::Command::new("powershell")
    .no_console()
    .args(["-NoProfile", "-NonInteractive", "-Command", script])
    .env("METTA_LNK", &path)
    .env("METTA_EXE", program)
    .env("METTA_ARGS", format!("--play {id}"))
    .output()
    .map_err(|e| format!("No se pudo crear el acceso directo: {e}"))?;
  (out.status.success() && path.is_file()).then_some(path).ok_or_else(|| "Windows no ha dejado crear el acceso directo.".into())
}

fn mac(dir: &Path, name: &str, program: &Path, id: &str) -> Result<PathBuf> {
  let path = free_path(dir, name, "app", id);
  let program = program.to_string_lossy().replace('\'', "'\\''");
  let script = path.join("Contents/MacOS/jugar");
  paths::write_atomic(&script, format!("#!/bin/sh\nexec '{program}' --play {id}\n").as_bytes())?;
  executable(&script)?;
  let plist = r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>CFBundleExecutable</key><string>jugar</string><key>CFBundlePackageType</key><string>APPL</string></dict></plist>
"#;
  paths::write_atomic(&path.join("Contents/Info.plist"), plist.as_bytes())?;
  Ok(path)
}

fn place(desktop: bool) -> Option<PathBuf> {
  if desktop {
    return dirs::desktop_dir();
  }
  match std::env::consts::OS {
    "windows" => dirs::config_dir().map(|d| d.join("Microsoft/Windows/Start Menu/Programs")),
    "macos" => dirs::home_dir().map(|d| d.join("Applications")),
    _ => dirs::data_dir().map(|d| d.join("applications")),
  }
}

/// Crea el acceso directo y devuelve dónde ha quedado.
#[tauri::command(async)]
pub fn shortcut_create(state: State<'_, AppState>, instance_id: String, desktop: bool) -> Result<String> {
  let row = db::instance_get(&state.db, &instance_id)?.ok_or("Esa instancia ya no existe.")?;
  let dir = place(desktop).ok_or("No se encuentra esa carpeta en tu equipo.")?;
  std::fs::create_dir_all(&dir).map_err(|e| format!("No se pudo usar la carpeta: {e}"))?;
  let exe = program()?;
  let path = match std::env::consts::OS {
    "windows" => windows(&dir, &row.name, &exe, &row.id)?,
    "macos" => mac(&dir, &row.name, &exe, &row.id)?,
    _ => {
      let icon = crate::launcher_root_path(&state.db).join("shared/icono.png");
      paths::write_atomic(&icon, ICON)?;
      let path = linux(&dir, &row.name, &exe, &icon, &row.id)?;
      if desktop {
        // GNOME pide confirmar los accesos directos del escritorio; en otros no existe.
        let _ = std::process::Command::new("gio").arg("set").arg(&path).args(["metadata::trusted", "true"]).output();
      }
      path
    }
  };
  Ok(path.to_string_lossy().into())
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn desktop_files_survive_odd_names_and_paths() {
    let e = desktop_entry("Mi\nmundo \\ ñ", Path::new("/opt/a b/$x%\"/metta"), Path::new("/i.png"), "abc");
    assert!(e.contains("Name=Mi mundo \\\\ ñ\n"));
    assert!(e.contains("Exec=\"/opt/a b/\\\\$x%%\\\\\"/metta\" --play abc\n"), "{e}");
  }

  #[test]
  fn repeats_reuse_the_file_and_never_step_on_others() {
    let dir = std::env::temp_dir().join(format!("metta-atajo-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    let make = |id| linux(&dir, "Con: amigos", Path::new("/bin/x"), Path::new("/i.png"), id).unwrap();
    let first = make("id-uno");
    assert_eq!(first, dir.join("Con  amigos.desktop"));
    assert_eq!(make("id-uno"), first);
    assert_eq!(make("id-dos"), dir.join("Con  amigos (2).desktop"));
    std::fs::write(dir.join("Mío.desktop"), "del usuario").unwrap();
    assert_eq!(linux(&dir, "Mío", Path::new("/bin/x"), Path::new("/i"), "z9").unwrap(), dir.join("Mío (2).desktop"));
    assert_eq!(std::fs::read_to_string(dir.join("Mío.desktop")).unwrap(), "del usuario");
    let app = mac(&dir, "Mac", Path::new("/Apps/L'app"), "id-uno").unwrap();
    assert_eq!(std::fs::read_to_string(app.join("Contents/MacOS/jugar")).unwrap(), "#!/bin/sh\nexec '/Apps/L'\\''app' --play id-uno\n");
    assert_eq!(mac(&dir, "Mac", Path::new("/x"), "id-uno").unwrap(), app);
    std::fs::remove_dir_all(dir).unwrap();
  }
}
