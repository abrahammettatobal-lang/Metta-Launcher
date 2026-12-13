const features: Array<{ title: string; description: string; note?: string }> = [
  {
    title: "Modpacks de CurseForge y Modrinth",
    description:
      "Importa un modpack desde su ZIP y el launcher crea la instancia con el loader y los mods correctos.",
  },
  {
    title: "Mods con su información",
    description:
      "Lee el nombre, la versión y el loader de cada .jar, detecta duplicados y te deja activarlos o desactivarlos.",
  },
  {
    title: "Grabador integrado",
    description:
      "Graba tus partidas con el audio del juego desde el propio launcher y revísalas en su galería.",
    note: "Windows",
  },
  {
    title: "Diagnóstico en español",
    description:
      "Si Minecraft se cierra, el launcher lee los logs y te explica la causa y qué hacer, sin jerga.",
  },
  {
    title: "Historial y copias de seguridad",
    description:
      "Registro de cada sesión con su duración, y backups ZIP de instancias que puedes restaurar.",
  },
  {
    title: "Java y memoria a tu medida",
    description:
      "Detecta tus instalaciones de Java y elige la correcta para cada versión. RAM y argumentos por instancia.",
  },
  {
    title: "Descargas verificadas",
    description:
      "Todo se baja de los servidores oficiales y se comprueba por SHA-1. Lo que ya tienes no se vuelve a descargar.",
  },
  {
    title: "Se actualiza solo",
    description:
      "Las nuevas versiones se instalan desde el propio launcher, sin volver a descargar el instalador.",
  },
];

export function FeatureGrid() {
  return (
    <section id="features" className="section">
      <div className="container-page grid gap-12 lg:grid-cols-[minmax(0,440px)_1fr] lg:gap-16">
        <div>
          <h2 className="h2 text-balance">Lo demás, también incluido.</h2>
          <p className="lead mt-5 max-w-[38ch] text-pretty">
            Sin anuncios ni cuentas extra. Una app de escritorio ligera hecha con
            Tauri y Rust.
          </p>
        </div>
        <dl className="grid gap-x-12 sm:grid-cols-2">
          {features.map((f) => (
            <div key={f.title} className="border-t border-line py-6">
              <dt className="flex items-baseline gap-2">
                <span className="h3">{f.title}</span>
                {f.note && <span className="chip">{f.note}</span>}
              </dt>
              <dd className="muted mt-2 text-pretty">{f.description}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
