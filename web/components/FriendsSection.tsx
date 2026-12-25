const items = [
  {
    title: "Entra directo al servidor",
    text: "Escribe la IP o el dominio junto a Jugar y el juego se abre ya conectado. Guarda tus servidores recientes.",
    demo: (
      <div className="flex h-11 items-center justify-between rounded-lg border border-line-strong bg-canvas pl-3.5 pr-1">
        <span className="font-mono text-[13px]">192.168.1.40:25565</span>
        <span className="rounded-md bg-canvas-lift px-3 py-1.5 text-[12.5px] font-semibold">Jugar y entrar</span>
      </div>
    ),
  },
  {
    title: "Skin propia sin Premium",
    text: "Sube tu PNG o copia la de un jugador. Con cuenta offline se instala sola en cada instancia al pulsar Jugar.",
    demo: (
      <div className="flex items-center gap-3">
        <img src="/blocks/custom.png" alt="" width={40} height={46} />
        <div className="text-[13px]">
          <b className="block font-semibold">mi-skin.png</b>
          <span className="text-ink-faint">Brazos anchos · se aplica al jugar</span>
        </div>
      </div>
    ),
  },
  {
    title: "Cuenta offline o Microsoft",
    text: "Juega en solitario, en LAN y en servidores sin verificación con un perfil local. Para Hypixel y servidores Premium, inicia sesión con Microsoft.",
    demo: (
      <div className="flex flex-wrap gap-2 text-[12.5px]">
        <span className="rounded-full border border-line-strong px-3 py-1 text-ink-soft">Offline · LAN</span>
        <span className="rounded-full border border-line-strong px-3 py-1 text-ink-soft">Microsoft · Premium</span>
      </div>
    ),
  },
];

export function FriendsSection() {
  return (
    <section id="amigos" className="section">
      <div className="container-page">
        <h2 className="h2 max-w-[18ch] text-balance">Hecho para jugar con tus amigos.</h2>
        <div className="mt-14 grid gap-px overflow-hidden rounded-sm border border-line bg-line lg:grid-cols-3">
          {items.map((it) => (
            <article key={it.title} className="flex flex-col bg-canvas p-7">
              <div className="flex min-h-[64px] items-center">{it.demo}</div>
              <h3 className="h3 mt-8">{it.title}</h3>
              <p className="muted mt-2 text-pretty">{it.text}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
