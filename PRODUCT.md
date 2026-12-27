# Producto

<!-- impeccable:product-schema 1 -->

## Plataforma

web

(App de escritorio con Tauri 2, React y Tailwind, dibujada en un webview en Windows, macOS y Linux. La página pública de descargas, en `web/`, es Next.js en Vercel.)

## Usuarios

Una mezcla: sobre todo jugadores casuales de habla hispana que juegan con amigos (muchos con cuentas offline), instalan modpacks y shaders y graban sus partidas, sin conocer la parte técnica. Junto a ellos, jugadores avanzados que llevan muchas instancias, loaders y versiones y necesitan llegar a cada opción y diagnóstico.

## Para qué sirve

Abrir y gestionar Minecraft (Java: Vanilla, Fabric, Forge, NeoForge; Bedrock en Windows) desde una sola app, sin fricción entre «quiero jugar» y estar dentro. Éxito: pulsar Jugar te mete en el mundo (o en el servidor de un amigo) sin leer guías.

## Posicionamiento

- **Todo en uno:** Java, Bedrock, mods, modpacks, skins, grabadora y servidores en una app.
- **Rápido y sin anuncios:** ligero (Tauri), gratis, de código abierto y con descargas verificadas por SHA1.
- **Pensado en español:** interfaz, errores y ayuda escritos en español, no traducidos.
- **Fácil jugar con amigos:** offline y LAN, entrar directo a un servidor, skins sin Premium.

## Contexto de uso

Se juega en un PC; el launcher se queda abierto junto al juego (registros, grabadora). Flujos típicos: crear una instancia → añadir mods o un modpack → Jugar; cambiar de cuenta (Microsoft u offline); ponerse una skin; entrar al servidor de un amigo; mirar los registros cuando algo falla.

## Capacidades y límites

- Cuentas de Microsoft (código de dispositivo) y offline (UUID offline). Los servidores en modo online (Hypixel, etc.) piden Microsoft; el launcher no se salta esa autenticación.
- Skins offline con un paquete de recursos local que se aplica solo al jugar.
- Entrar directo a un servidor al abrir el juego (quick play en 1.20+ / `--server` en versiones anteriores).
- Instancias con carpetas propias; historial, diagnóstico, copias, importar modpacks (CurseForge y Modrinth) y grabadora integrada en Windows.
- Actualizaciones automáticas dentro de la app; página web con instaladores para cada sistema.

## Marca

- Se conserva el nombre **Metta Launcher**.
- Logo: la M de bloques con hierba. Sale de `scripts/build-logo.py`, que genera todos los iconos.
- Diseño: cielo que cambia con la hora, suelo y bloques. Letra de bloques (Jersey 15) para títulos y Rubik para el resto. Esquinas en escalón, sin redondeos ni sombras difuminadas.

## Material disponible

- Historial real de versiones en `web/components/ChangelogSection.tsx`.
- Patrocinador: «The Mafia» (`web/public/sponsors/the-mafia.png`).
- No hay testimonios, cifras de usuarios ni comparativas: no se inventan.

## Principios

1. Primero jugar: la acción principal (Jugar o Entrar) está siempre a un clic.
2. Lenguaje claro: los errores y límites (p. ej. offline frente a Premium) se explican en español sencillo.
3. Potencia a petición: las opciones avanzadas existen, pero no estorban al jugador casual.
4. Honestidad: no prometer lo que el launcher no hace (saltarse Premium, cifras falsas).
