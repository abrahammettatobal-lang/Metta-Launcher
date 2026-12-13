/**
 * Recreación estática de la pantalla Inicio del launcher (mismo sistema visual
 * que la app). Los nombres de instancias y servidores son de ejemplo.
 */

const rail = [
  { group: "Jugar", items: ["Inicio", "Instancias", "Mods", "Bedrock"] },
  { group: "Herramientas", items: ["Grabación", "Historial", "Registros"] },
  { group: "Cuenta y ajustes", items: ["Perfiles", "Ajustes"] },
];

const collection = [
  { name: "Supervivencia con amigos", loader: "Fabric 0.20.1", v: "1.21.8", m: "fabric", sel: true },
  { name: "Vanilla pura", loader: "Vanilla", v: "1.21.11", m: "vanilla" },
  { name: "Create Above and Beyond", loader: "Forge 47.3.0", v: "1.20.1", m: "forge" },
  { name: "All the Mods 10", loader: "NeoForge 21.1.65", v: "1.21.1", m: "neoforge" },
];

const steps: Array<[string, "done" | "active" | ""]> = [
  ["Preparar instancia", "done"],
  ["Java", "done"],
  ["Librerías y nativos", "done"],
  ["Assets", "active"],
  ["Loader", ""],
  ["Abrir Minecraft", ""],
];

export function LauncherPreview() {
  return (
    <div
      className="relative w-[1040px] select-none overflow-hidden rounded-sm border border-line-strong bg-canvas text-[13px] shadow-[0_32px_80px_-24px_rgba(0,0,0,0.8)]"
      aria-hidden
    >
      <div className="grid grid-cols-[200px_1fr]">
        <aside className="border-r border-line bg-[#161718]">
          <div className="flex h-14 items-center gap-2.5 border-b border-line px-4">
            <img src="/metta-logo.png" alt="" width={24} height={24} className="rounded-md" />
            <b className="text-[15px] tracking-[-0.02em]">Metta</b>
            <span className="ml-auto font-mono text-[10.5px] text-ink-faint">v0.9.0</span>
          </div>
          <div className="px-2.5 py-3">
            {rail.map((g) => (
              <div key={g.group} className="mb-4">
                <div className="mb-1 px-2.5 text-[11px] font-medium text-ink-faint">{g.group}</div>
                {g.items.map((it) => (
                  <div
                    key={it}
                    className={
                      "flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-[12.5px] font-medium " +
                      (it === "Inicio" ? "bg-[#242527] text-white" : "text-[#bdbcb8]")
                    }
                  >
                    <span
                      className={
                        "h-3.5 w-3.5 rounded-[3px] border " +
                        (it === "Inicio" ? "border-gold-500 bg-gold-500/20" : "border-line-strong")
                      }
                    />
                    {it}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </aside>

        <div className="p-6">
          <div className="mb-5 flex items-baseline justify-between">
            <b className="text-[22px] tracking-[-0.025em]">Inicio</b>
            <span className="text-[11.5px] text-ink-faint">jueves, 11 de diciembre</span>
          </div>

          <div className="grid grid-cols-[1fr_240px] gap-3">
            <div className="grid grid-cols-[84px_1fr] rounded-sm border border-line bg-canvas-raised">
              <div className="grid place-items-center border-r border-line bg-[#161718]">
                <img src="/blocks/fabric.png" alt="" width={48} height={55} />
              </div>
              <div className="grid gap-4 p-5">
                <div>
                  <b className="block text-[21px] leading-tight tracking-[-0.025em]">Supervivencia con amigos</b>
                  <span className="mt-1 block text-[12px] text-ink-muted">Fabric 0.20.1 · Minecraft 1.21.8</span>
                </div>
                <dl className="grid grid-cols-4 gap-x-6 border-t border-line pt-3">
                  {[
                    ["Versión", "1.21.8"],
                    ["Mods activos", "38"],
                    ["Memoria", "6 GB"],
                    ["Última partida", "hace 2 h"],
                  ].map(([k, v]) => (
                    <div key={k}>
                      <dt className="text-[10.5px] text-ink-faint">{k}</dt>
                      <dd className="font-mono text-[12px]">{v}</dd>
                    </div>
                  ))}
                </dl>
                <div className="flex gap-2">
                  <span className="inline-flex h-10 items-center gap-2 rounded-lg bg-gold-500 px-6 text-[13.5px] font-semibold text-[#1a0f08]">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                      <path d="M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5Z" />
                    </svg>
                    Jugar
                  </span>
                  <span className="flex h-10 flex-1 items-center justify-between rounded-lg border border-line-strong bg-canvas pl-3 pr-1">
                    <span className="font-mono text-[12px]">play.miservidor.net</span>
                    <span className="rounded-md bg-canvas-lift px-3 py-1.5 text-[11.5px] font-semibold">
                      Jugar y entrar
                    </span>
                  </span>
                </div>
              </div>
            </div>

            <div className="rounded-sm border border-line bg-canvas-raised p-4">
              <div className="mb-2 flex items-baseline justify-between">
                <b className="text-[12.5px]">Preparando</b>
                <span className="font-mono text-[11px] text-ink-faint">62 %</span>
              </div>
              {steps.map(([s, st]) => (
                <div
                  key={s}
                  className={
                    "flex h-[30px] items-center gap-2 border-b border-dashed border-line text-[12px] last:border-0 " +
                    (st ? "text-ink" : "text-ink-faint")
                  }
                >
                  <i
                    className={
                      "h-2 w-2 rounded-[2px] border " +
                      (st === "done"
                        ? "border-[#3fae74] bg-[#3fae74]"
                        : st === "active"
                          ? "border-gold-500 bg-gold-500"
                          : "border-line-strong")
                    }
                  />
                  {s}
                  {st === "active" && <span className="ml-auto font-mono text-[10.5px] text-ink-faint">3120 / 4270</span>}
                </div>
              ))}
              <div className="mt-3 h-1 overflow-hidden rounded-full bg-canvas">
                <div className="h-full w-[62%] rounded-full bg-gold-500" />
              </div>
            </div>
          </div>

          <div className="mb-2 mt-5 flex items-baseline gap-2">
            <b className="text-[13.5px]">Colección</b>
            <span className="font-mono text-[11px] text-ink-faint">4</span>
          </div>
          <div className="rounded-sm border border-line bg-canvas-raised">
            {collection.map((c) => (
              <div
                key={c.name}
                className={
                  "grid h-11 grid-cols-[18px_1.4fr_1fr_70px] items-center gap-3 border-t border-line px-3 first:border-0 " +
                  (c.sel ? "bg-[#212224]" : "")
                }
              >
                <img src={`/blocks/${c.m}.png`} alt="" width={18} height={21} />
                <b className="truncate text-[12.5px] font-semibold">{c.name}</b>
                <span className="truncate text-[12px] text-ink-muted">{c.loader}</span>
                <span className="font-mono text-[11.5px] text-ink-muted">{c.v}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
