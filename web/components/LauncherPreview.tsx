/**
 * Recreación estática de la pantalla Inicio del launcher (mismo diseño que la
 * app: barra de iconos, paisaje de fondo, bloque flotante y estantería de
 * instancias). Los nombres de instancias son de ejemplo.
 */

type Icon = { label: string; d: string };

const railTop: Icon[] = [
  { label: "Inicio", d: "M4 11.5 12 5l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5h-5v5H5a1 1 0 0 1-1-1z" },
  { label: "Instancias", d: "M12 3.5 20 8v8l-8 4.5L4 16V8zM4 8l8 4.5L20 8M12 12.5v8" },
  { label: "Mods", d: "M5 5h6v6H5zM13 13h6v6h-6zM13 5h6v6h-6zM5 13h6v6H5z" },
  { label: "Bedrock", d: "m12 4 8 4.5-8 4.5-8-4.5zM4 12.5l8 4.5 8-4.5M4 16.5 12 21l8-4.5" },
];
const railMid: Icon[] = [
  { label: "Historial", d: "M12 7v5l3 2M20.5 12a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0Z" },
  { label: "Registros", d: "M4 5h16v14H4zM7.5 9.5l3 2.5-3 2.5M12.5 15h4" },
  { label: "Diagnóstico", d: "M3 12h4l2.5-6 5 12 2.5-6h4" },
];
const railBottom: Icon[] = [
  { label: "Perfiles", d: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM5 20a7 7 0 0 1 14 0" },
  { label: "Ajustes", d: "M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4" },
];

const shelf = [
  { name: "Supervivencia", m: "fabric", sel: true },
  { name: "Vanilla pura", m: "vanilla" },
  { name: "Create", m: "forge" },
  { name: "All the Mods", m: "neoforge" },
  { name: "Bedrock", m: "bedrock" },
];

function RailIcon({ icon, active }: { icon: Icon; active?: boolean }) {
  return (
    <div
      className={
        "grid h-11 w-11 place-items-center rounded-xl " +
        (active ? "bg-[#222326] text-gold-500" : "text-[#8d8c88]")
      }
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <path d={icon.d} />
      </svg>
    </div>
  );
}

export function LauncherPreview() {
  return (
    <div
      className="relative h-[620px] w-[1040px] select-none overflow-hidden rounded-[14px] bg-[#131415] text-[13px] shadow-[0_32px_80px_-24px_rgba(0,0,0,0.8)] ring-1 ring-white/[0.06]"
      aria-hidden
    >
      <div className="grid h-full grid-cols-[72px_1fr]">
        {/* Barra de iconos */}
        <aside className="relative z-10 flex flex-col items-center gap-1 border-r border-white/[0.04] bg-[#111213] py-3">
          <img src="/metta-logo.png" alt="" width={30} height={30} className="mb-3 rounded-lg" />
          {railTop.map((i) => (
            <RailIcon key={i.label} icon={i} active={i.label === "Inicio"} />
          ))}
          <span className="h-3" />
          {railMid.map((i) => (
            <RailIcon key={i.label} icon={i} />
          ))}
          <span className="h-3" />
          {railBottom.map((i) => (
            <RailIcon key={i.label} icon={i} />
          ))}
          <span className="mt-auto grid h-[34px] w-[34px] place-items-center rounded-full bg-[#3b4044] text-[13px] font-semibold text-white">
            A
          </span>
        </aside>

        {/* Escenario */}
        <main className="relative flex flex-col items-center overflow-hidden">
          <div
            className="preview-drift absolute inset-[-4%] bg-cover opacity-60"
            style={{ backgroundImage: "url(/art/cordillera.webp)", backgroundPosition: "center 35%" }}
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                "radial-gradient(60% 55% at 50% 45%, rgb(19 20 21 / 0.55), transparent 70%), linear-gradient(180deg, rgb(19 20 21 / 0.2) 0%, rgb(19 20 21 / 0.55) 50%, #131415 88%)",
            }}
          />

          <div className="relative flex flex-1 flex-col items-center justify-center pt-6 text-center">
            <img
              src="/blocks/fabric.png"
              alt=""
              width={118}
              height={136}
              className="preview-float drop-shadow-[0_28px_24px_rgba(0,0,0,0.45)]"
            />
            <b className="mt-6 block text-[40px] font-bold leading-[1.05] tracking-[-0.035em] text-white">
              Supervivencia con amigos
            </b>
            <span className="mt-2.5 text-[14px] text-[#8d8c88]">Fabric · 1.21.11</span>

            <span className="mt-8 inline-flex h-14 min-w-[200px] items-center justify-center gap-2.5 rounded-full bg-gold-500 px-9 text-[17px] font-semibold text-[#1a0f08] shadow-[0_12px_32px_-10px_rgba(232,121,58,0.6)]">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                <path d="M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5Z" />
              </svg>
              Jugar
            </span>
            <span className="mt-4 text-[13.5px] text-[#8d8c88]">Entrar a un servidor</span>
          </div>

          <div className="relative flex gap-2 pb-6 pt-3">
            {shelf.map((s) => (
              <div
                key={s.name}
                className={
                  "relative flex w-[92px] flex-col items-center gap-2 rounded-[14px] px-1 pb-3.5 pt-2.5 " +
                  (s.sel ? "opacity-100" : "opacity-[0.55]")
                }
              >
                <img src={`/blocks/${s.m}.png`} alt="" width={44} height={51} />
                <span className="max-w-full truncate text-[12px] text-[#d2d1cd]">{s.name}</span>
                {s.sel && <span className="absolute bottom-0.5 h-[3px] w-4 rounded-full bg-gold-500" />}
              </div>
            ))}
            <div className="flex w-[92px] flex-col items-center gap-2 px-1 pb-3.5 pt-2.5 opacity-[0.55]">
              <span className="grid h-[51px] w-11 place-items-center text-[26px] font-light text-[#8d8c88]">+</span>
              <span className="text-[12px] text-[#d2d1cd]">Nueva</span>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
