const features: Array<{ title: string; description: string; note?: string }> = [
  {
    title: "Mods de Modrinth en un clic",
    description:
      "Busca mods, modpacks, recursos y shaders y se instalan con todo lo que necesitan. También importas modpacks de CurseForge desde su ZIP.",
  },
  {
    title: "Encuentra el mod que falla",
    description:
      "Si el juego se cierra y no sabes por qué, Metta apaga la mitad de los mods, tú pruebas y se repite hasta dar con el culpable.",
  },
  {
    title: "Ajustes de los mods, sin archivos",
    description:
      "Cambia cómo se comporta cada mod con interruptores y casillas. Se guarda al momento.",
  },
  {
    title: "Mundos y copias de seguridad",
    description:
      "Copia, restaura, traslada o exporta tus mundos, y míralos en un mapa sin abrir el juego.",
  },
  {
    title: "Ayudas para jugar",
    description:
      "Recetas, encantamientos, minerales, pociones y portales con los datos de tu versión, también con tus mods.",
  },
  {
    title: "Construcciones",
    description:
      "Abre archivos de Litematica y WorldEdit, míralos por capas y saca la lista de materiales.",
  },
  {
    title: "Consola en vivo y diagnóstico",
    description:
      "Lo que escribe Minecraft en tiempo real. Si el juego se cierra, te explica la causa y cómo arreglarla.",
  },
  {
    title: "Java y memoria a tu medida",
    description:
      "Elige el Java correcto para cada versión y lo descarga si te falta. RAM y argumentos por instancia.",
  },
  {
    title: "En once idiomas",
    description:
      "Español, inglés, portugués, francés, alemán, italiano, polaco, turco, ruso, japonés y chino simplificado.",
  },
  {
    title: "Se actualiza solo",
    description:
      "Las nuevas versiones se descargan e instalan solas. Si estás jugando, espera a que cierres Minecraft.",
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
