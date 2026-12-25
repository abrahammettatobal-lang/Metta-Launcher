//! Utilidades para lanzar procesos externos.

use std::process::Command;

/// En Windows, los programas de consola (java.exe, ffmpeg, powershell…) abren
/// una ventana de terminal si los lanza una app de escritorio. Esta marca la
/// oculta; la salida sigue llegando por los pipes. En otros sistemas no hace nada.
pub trait NoConsole {
  fn no_console(&mut self) -> &mut Self;
}

impl NoConsole for Command {
  fn no_console(&mut self) -> &mut Self {
    #[cfg(windows)]
    {
      use std::os::windows::process::CommandExt;
      const CREATE_NO_WINDOW: u32 = 0x0800_0000;
      self.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(target_os = "linux")]
    if let Some(dir) = std::env::var("APPDIR").ok().filter(|d| d.len() > 1) {
      // `vars_os`: con una variable que no sea texto normal, `vars` cerraría el launcher.
      for (key, value) in std::env::vars_os() {
        if let Some(clean) = value.to_str().and_then(|v| without_appimage(v, &dir)) {
          if clean.is_empty() { self.env_remove(&key) } else { self.env(&key, clean) };
        }
      }
    }
    self
  }
}

/// La AppImage pone sus librerías delante de las del sistema. Son para el launcher: a Java, a
/// FFmpeg o al navegador les pueden impedir arrancar. `None` si no hay nada que quitar.
#[cfg(target_os = "linux")]
fn without_appimage(value: &str, dir: &str) -> Option<String> {
  let inside = |part: &str| part.strip_prefix(dir).is_some_and(|rest| rest.is_empty() || rest.starts_with('/'));
  let parts: Vec<&str> = value.split(':').collect();
  parts.iter().any(|p| inside(p)).then(|| parts.into_iter().filter(|p| !p.is_empty() && !inside(p)).collect::<Vec<_>>().join(":"))
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
  use super::without_appimage;

  #[test]
  fn the_game_does_not_get_the_appimage_libraries() {
    let clean = |v: &str| without_appimage(v, "/tmp/.mount_Metta1");
    assert_eq!(clean("/tmp/.mount_Metta1/usr/lib:/tmp/.mount_Metta1/lib:/opt/x:").as_deref(), Some("/opt/x"));
    assert_eq!(clean("/tmp/.mount_Metta1").as_deref(), Some(""));
    assert_eq!(clean("/usr/bin:/bin"), None);
    assert_eq!(clean("/tmp/.mount_Metta10/x"), None);
  }
}
