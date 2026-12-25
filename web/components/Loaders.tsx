const loaders = [
  {
    name: "Vanilla",
    mineral: "Esmeralda",
    color: "#2f9e63",
    text: "Cualquier versión oficial, de las clásicas a las snapshots.",
  },
  {
    name: "Fabric",
    mineral: "Amatista",
    color: "#8f6fd3",
    text: "Ligero y al día: Sodium, Iris y los mods de rendimiento.",
  },
  {
    name: "Forge",
    mineral: "Redstone",
    color: "#c4473d",
    text: "Los modpacks grandes de siempre, con su instalador resuelto por ti.",
  },
  {
    name: "NeoForge",
    mineral: "Oro",
    color: "#c49a37",
    text: "El sucesor de Forge para 1.20.2 en adelante, betas incluidas.",
  },
  {
    name: "Bedrock",
    mineral: "Lapislázuli",
    color: "#4371c4",
    text: "Detecta la edición de Microsoft Store y la abre en Windows.",
  },
];

export function Loaders() {
  return (
    <section id="loaders" className="section">
      <div className="container-page">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,440px)_1fr] lg:gap-16">
          <h2 className="h2 text-balance">Cada instancia, con su loader y sus mods.</h2>
          <p className="lead max-w-[56ch] text-pretty lg:pt-2">
            En el launcher cada loader tiene su mineral, así reconoces de un
            vistazo qué es cada instancia. Cada una guarda su versión, sus mods,
            sus mundos y su configuración por separado.
          </p>
        </div>

        <ul className="mt-14 grid border-l border-t border-line sm:grid-cols-2 lg:grid-cols-5">
          {loaders.map((l) => (
            <li key={l.name} className="border-b border-r border-line p-6">
              <img src={`/blocks/${l.name.toLowerCase()}.png`} alt="" width={56} height={64} />
              <h3 className="h3 mt-6">{l.name}</h3>
              <p className="mt-0.5 font-mono text-[12px] text-ink-faint">{l.mineral}</p>
              <p className="muted mt-3">{l.text}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
