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
    title: "Consola en vivo y diagnóstico",
    description:
      "Mira lo que escribe Minecraft en tiempo real, con avisos y errores resaltados. Si el juego se cierra, te explica la causa en español.",
  },
  {
    title: "Servidores offline y LAN",
    description:
      "Escribe la dirección y entras directo al servidor al abrir el juego. Recuerda los últimos a los que te conectaste.",
  },
  {
    title: "Historial y copias de seguridad",
    description:
      "Registro de cada sesión con su duración, y backups ZIP de instancias que puedes restaurar.",
  },
  {
    title: "Java y memoria a tu medida",
    description:
      "Detecta tus instalaciones de Java y elige la correcta para cada versión, desde las más antiguas con Java 8 hasta las nuevas. RAM y argumentos por instancia.",
  },
  {
    title: "Descargas verificadas",
    description:
      "Todo se baja de los servidores oficiales y se comprueba por SHA-1. Lo que ya tienes no se vuelve a descargar.",
  },
  {
    title: "Se actualiza solo",
    description:
      "Las nuevas versiones se descargan e instalan solas, sin volver a bajar el instalador. Si estás jugando, espera a que cierres Minecraft.",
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
