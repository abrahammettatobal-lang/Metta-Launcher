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
    self
  }
}
