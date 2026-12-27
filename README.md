# Metta Launcher

<img src="src/assets/metta-logo.png" width="128" alt="Logo de Metta Launcher">

Launcher de Minecraft para Windows, macOS y Linux, gratis y sin anuncios. Hecho con Tauri, React, TypeScript, Tailwind y SQLite.

Descarga la última versión en [Releases](https://github.com/abrahammettatobal-lang/Metta-Launcher/releases/latest).

## Requisitos para compilar

- [Node.js](https://nodejs.org/) 20 o superior
- [Rust](https://rustup.rs/) **estable**, instalado con **rustup** (1.78 o superior; el proyecto incluye `rust-toolchain.toml`)
- En Linux, las dependencias de Tauri y GTK (ver abajo)
- En Windows, WebView2 (suele venir instalado)

### Dependencias en Linux

```bash
sudo apt update
sudo apt install -y libwebkit2gtk-4.1-dev build-essential curl wget file libssl-dev libayatana-appindicator3-dev librsvg2-dev
```

Tras instalar rustup, asegúrate de que `~/.cargo/bin` esté en tu PATH (reabre la terminal o ejecuta `source "$HOME/.cargo/env"`).

Si ves `lock file version 4 requires ...`, estás usando el `cargo` del sistema (1.75). Usa el de rustup.

## Instalación

```bash
npm install
```

## Desarrollo

```bash
npm run tauri dev
```

Arranca Vite en `http://localhost:1420` y abre la ventana de escritorio.

Otros comandos útiles:

```bash
npm run lint    # comprueba los tipos
npm test        # pruebas
```

## Compilar para publicar

```bash
npm run tauri build
```

Los instaladores quedan en `src-tauri/target/release/bundle/`. Cómo se publica una versión y cómo se actualiza sola la app está en [.github/UPDATER.md](.github/UPDATER.md).

## Estructura del proyecto

- `src/`: interfaz en React y servicios del launcher (instalar y abrir Minecraft, mods, ajustes).
  - `src/scenery/`: el cielo y el paisaje de cada instancia.
  - `src/styles/theme.css`: los colores de día y de noche.
- `src-tauri/`: backend en Rust. SQLite, credenciales en el llavero del sistema, descargas verificadas con SHA1, procesos de Java y sus registros, y operaciones con archivos limitadas a la carpeta del launcher.
- `web/`: la página de descargas, en Next.js.
- `scripts/build-logo.py`: genera el logo y los iconos de todos los sistemas.

## Idiomas

La app sale en el idioma del sistema y se cambia en Ajustes: español, inglés, portugués, francés, alemán, italiano, polaco, turco, ruso, japonés y chino simplificado.

Los textos se escriben en español en el código y se traducen al pintarlos (`src/i18n/`). Cada idioma es un archivo de `src/i18n/locales/`, con el texto en español a la izquierda. El inglés está revisado a mano; los demás son traducción automática con las pantallas principales repasadas.

`node scripts/extract-texts.cjs` dice qué textos faltan por traducir en cada archivo.

## Datos

La carpeta del launcher es, por defecto, `%USERPROFILE%\MettaLauncher` en Windows o la carpeta de datos de cada sistema. Se puede cambiar en **Ajustes**. La primera vez, la app solo crea ahí el árbol de carpetas (`shared/...` e `instances`) y, si no hay nada elegido, toma el primer Java que encuentre y guarda estas opciones de la JVM (una por línea):

```
-XX:+UnlockExperimentalVMOptions
-XX:+UseG1GC
-XX:G1NewSizePercent=20
-XX:G1ReservePercent=20
-XX:MaxGCPauseMillis=50
-XX:G1HeapRegionSize=16M
```

Cada instancia vive en `instances/<id>/` con sus propias carpetas `mods`, `config`, `saves`, `resourcepacks`, `shaderpacks` y `natives`. Los archivos del juego que se comparten están en `shared/` (librerías, recursos, JSON de versiones e instalaciones de Forge y NeoForge).

Con la variable opcional `METTA_PROFILE_DIR` (una ruta absoluta) se usa una base de datos independiente, y los archivos del juego van a `game/` dentro de esa carpeta. Las credenciales de Microsoft siguen en el gestor de credenciales del sistema.

## Cuentas

El inicio de sesión con Microsoft usa el flujo oficial con código de dispositivo; los tokens se guardan en el gestor de credenciales del sistema, no en la base de datos. Las cuentas offline son solo locales y usan el UUID offline estándar.

## Licencia

[MIT](LICENSE)
