import { RELEASE_VERSION } from "@/data/downloads";

interface ChangeGroup {
  version: string;
  date: string;
  highlights: string[];
}

const CHANGELOG: ChangeGroup[] = [
  {
    version: "0.12.0",
    date: "Diciembre 2026",
    highlights: [
      "Laboratorio, sección «Límites»: cuántas criaturas caben en un bloque, hasta dónde y a qué altura te teletransportas, cantidad de /give y más.",
      "Laboratorio, pestaña «Listas completas»: los números de atributos, reglas, criaturas, bloques, objetos, comidas, herramientas, armaduras y efectos de tu versión.",
      "«Quitar todos los topes» de los atributos, para usar /attribute con cualquier tamaño.",
      "Muchos ajustes que solo existían en unas versiones del juego ahora también funcionan en otras, de la 1.20.1 a la 26.",
      "Corregido: «Sin fantasmas» impedía guardar los cambios en la 1.21.4 y anteriores.",
    ],
  },
  {
    version: "0.11.0",
    date: "Diciembre 2026",
    highlights: [
      "La app en once idiomas: español, inglés, portugués, francés, alemán, italiano, polaco, turco, ruso, japonés y chino simplificado.",
      "Sale en el idioma de tu sistema y se cambia en Ajustes, sin reiniciar.",
      "Fechas, números y nombres de los objetos del juego en el idioma elegido.",
      "Salvo el inglés, las traducciones son automáticas y solo están repasadas a mano las pantallas principales.",
    ],
  },
  {
    version: "0.10.0",
    date: "Diciembre 2026",
    highlights: [
      "Interfaz nueva de arriba abajo: el cielo cambia con tu hora y cada instancia tiene su propio paisaje pixelado.",
      "Barra de nueve huecos con nombres y teclas 1 a 9, y una Mochila (tecla E) con el resto de secciones y el buscador.",
      "Modo claro de día y oscuro de noche; se puede fijar en Ajustes, en «Cielo».",
      "Logo e iconos nuevos.",
    ],
  },
  {
    version: "0.9.0",
    date: "Diciembre 2026",
    highlights: [
      "Diseño nuevo, más limpio y con animaciones: barra de iconos, paisaje de fondo y tus instancias como bloques.",
      "Consola en tiempo real: recoge la salida del juego desde que abres el launcher, con filtros, búsqueda y seguimiento automático.",
      "Entrar directo a un servidor offline o LAN al abrir el juego, con lista de servidores recientes.",
      "Actualizaciones automáticas por defecto: se instalan solas cuando cierras Minecraft.",
      "Fix versiones antiguas con Java 8 (no arrancaban), skin offline en 1.21.9+ y la ventana de consola de Java ya no aparece en Windows.",
    ],
  },
  {
    version: "0.8.1",
    date: "Agosto 2026",
    highlights: [
      "Fix Forge: normaliza claves de versión (p. ej. 47.4.20 → 1.20.1-47.4.20) y corrige la descarga del instalador.",
      "Progreso visible al descargar el instalador de Forge; errores 404/401/403 ya no reintentan en bucle.",
      "Modpacks CurseForge guardan la clave Forge completa al importar.",
    ],
  },
  {
    version: "0.8.0",
    date: "Agosto 2026",
    highlights: [
      "Loader Client modificado: JAR personalizado sin verificar SHA1, reempaquetado automático de bundles MC 26.x.",
      "Fix vanilla/Fabric: prioriza shared/versions/ y evita el JAR bundle de NeoForge en versions/.",
      "NeoForge 26.2 betas, validación de client.jar y diagnósticos de crash mejorados.",
    ],
  },
  {
    version: "0.7.2",
    date: "Junio 2026",
    highlights: [
      "Fix imágenes rotas y pantalla negra en macOS: CSP automático de Tauri + assets inline.",
      "Modo offline: librerías, client.jar y manifiesto se guardan en disco y no se vuelven a descargar.",
      "Fabric y version JSON en caché; descargas omitidas si el archivo ya existe con SHA1 válido.",
    ],
  },
  {
    version: "0.7.1",
    date: "Junio 2026",
    highlights: [
      "Fix definitivo pantalla negra en macOS: sin crossorigin en assets (WebKit).",
      "Java en macOS: detección en /Library/Java, Homebrew y extracción .tar.gz de Temurin.",
      "Arquitectura real (Intel vs Apple Silicon) desde el sistema, no el navegador.",
      "Fuentes del sistema, pantalla de carga visible e inspector WebKit en Ajustes.",
    ],
  },
  {
    version: "0.7.0",
    date: "Junio 2026",
    highlights: [
      "Fix pantalla negra en macOS Intel: assets relativos y HashRouter para Tauri.",
      "Fabric: descarga correcta desde maven.fabricmc.net y progreso por librería.",
      "Eliminar instancia borra la carpeta en disco; reimportación tras reinstalar el launcher.",
      "Metadatos .metta-instance.json en cada instancia para recuperar mundos y configuración.",
    ],
  },
  {
    version: "0.6.0",
    date: "Junio 2026",
    highlights: [
      "Lanzamiento de Minecraft 26.x con Java 25 (Temurin) y detección automática de versión.",
      "Corrección crítica en Windows: rutas extendidas (//?/) ya no rompen el classpath.",
      "Extracción de natives para el formato MC 26 y validación de assets mucho más rápida.",
      "Lanzamiento vía @argfile, diagnóstico de crashes con log de stdout y menos conflictos JVM (G1GC vs ZGC).",
      "Selección inteligente de Java por versión de Minecraft y descarga automática desde Adoptium.",
    ],
  },
  {
    version: "0.5.0",
    date: "Junio 2026",
    highlights: [
      "Badge de patrocinador en app y web, logs en vivo y optimizaciones de lanzamiento.",
      "Mejoras de rendimiento en descargas y preparación de instancias.",
    ],
  },
  {
    version: "0.4.0",
    date: "Mayo 2026",
    highlights: [
      "Login Microsoft con refresh automático, logout y mensajes de error en español.",
      "Diagnóstico del sistema, comprobación de red, limpieza de caché y reparación de instancias.",
      "Backups ZIP, restauración e importación de instancias desde archivo.",
      "Historial de lanzamientos con duración y código de salida.",
      "Actualizaciones automáticas in-app: Metta se parchea solo y reinicia, sin desinstalar.",
      "Gestor de mods con metadata (Fabric/Forge/NeoForge) y detección de duplicados.",
      "Comprobador de actualizaciones del launcher desde GitHub Releases.",
      "UI premium renovada: toasts, onboarding, edición de instancias y animaciones.",
    ],
  },
  {
    version: "0.3.1",
    date: "2025",
    highlights: [
      "Soporte Bedrock en Windows con detección automática.",
      "Descargas concurrentes con verificación SHA-1.",
      "Gestión de instancias multi-loader (Vanilla, Fabric, Forge, NeoForge).",
    ],
  },
];

/** Las que se ven sin desplegar nada. */
const RECENT = 3;

function Entry({ entry }: { entry: ChangeGroup }) {
  const current = entry.version === RELEASE_VERSION;
  return (
    <article className={`glass p-7 sm:p-8 ${current ? "border-gold-500/35" : ""}`}>
      <div className="flex flex-wrap items-center gap-3">
        <span className={`font-mono text-[12px] ${current ? "pill-gold" : "chip"}`}>v{entry.version}</span>
        <span className="text-[12px] text-ink-faint">{entry.date}</span>
        {current && <span className="text-[12.5px] font-medium text-gold-300">Actual</span>}
      </div>
      <ul className="mt-5 space-y-2.5 text-[13.5px] text-ink-soft">
        {entry.highlights.map((h) => (
          <li key={h} className="flex gap-3">
            <span className="mt-2 h-1.5 w-1.5 shrink-0 bg-ink-faint" />
            <span>{h}</span>
          </li>
        ))}
      </ul>
    </article>
  );
}

export function ChangelogSection() {
  return (
    <section id="changelog" className="section">
      <div className="container-page">
        <div className="max-w-2xl">
          <h2 className="h2 text-balance">
            Qué trae la v{RELEASE_VERSION}
          </h2>
          <p className="lead mt-4 text-pretty">
            Metta Launcher evoluciona en cada release. Aquí tienes lo más
            relevante de la versión actual y las anteriores.
          </p>
        </div>

        <div className="mt-12 max-w-3xl space-y-6">
          {CHANGELOG.slice(0, RECENT).map((entry) => (
            <Entry key={entry.version} entry={entry} />
          ))}
          <details className="group">
            <summary className="btn-soft cursor-pointer list-none">
              <span className="group-open:hidden">Ver versiones anteriores</span>
              <span className="hidden group-open:inline">Ocultar versiones anteriores</span>
            </summary>
            <div className="mt-6 space-y-6">
              {CHANGELOG.slice(RECENT).map((entry) => (
                <Entry key={entry.version} entry={entry} />
              ))}
            </div>
          </details>
        </div>
      </div>
    </section>
  );
}
