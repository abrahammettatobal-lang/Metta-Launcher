import { useState } from "react";
import { across, linkOf, parseCoords, type Link, type Portal } from "../../services/tools/portals";
import { useStored } from "../../hooks/useStored";
import { Card } from "../../ui/Card";
import { Field, FieldSelect } from "../../ui/Field";
import { IconTrash } from "../../ui/icons";
import { cx } from "../../ui/cx";

const spot = (p: { x: number; z: number }) => `X ${p.x}, Z ${p.z}`;

export function PortalsTab() {
  const [text, setText] = useState("");
  const [nether, setNether] = useState(false);
  const [name, setName] = useState("");
  const [portals, setPortals] = useStored<Portal[]>("metta.guide.portals", []);
  const at = parseCoords(text);
  const to = at && across({ nether, x: at[0], z: at[2] });
  const add = () => {
    if (!at) return;
    const count = portals.filter((p) => p.nether === nether).length + 1;
    setPortals([...portals, { id: crypto.randomUUID(), name: name.trim() || `Portal ${count}`, nether, x: at[0], y: at[1], z: at[2] }]);
    setText("");
    setName("");
  };
  return (
    <div className="space-y-6">
      <Card title="¿Dónde pongo el otro portal?">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-[180px_1fr_1fr]">
            <FieldSelect label="Este portal está en" value={nether ? "n" : "o"} onChange={(e) => setNether(e.target.value === "n")}>
              <option value="o">Superficie</option>
              <option value="n">Nether</option>
            </FieldSelect>
            <Field label="Coordenadas X Y Z" placeholder="-240 70 1312" value={text} onChange={(e) => setText(e.target.value)} />
            <Field label="Nombre" placeholder="Casa, granja de hierro…" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
            <p className="text-[14px]">
              {to && at ? (
                <>
                  Constrúyelo en <b className="font-semibold">{nether ? "la superficie" : "el Nether"}</b>, en <b className="font-semibold">{spot(to)}</b>
                  <span className="text-ink-muted">, a una altura parecida{at[1] !== 64 ? ` a ${at[1]}` : ""}</span>
                </>
              ) : (
                <span className="text-ink-muted">{text.trim() ? "Escribe al menos la X y la Z." : "Escribe dónde está un portal y verás dónde va su pareja."}</span>
              )}
            </p>
            <button type="submit" className="btn-gold" disabled={!at}>
              Guardar portal
            </button>
          </div>
        </form>
      </Card>
      <Card title="Mis portales">
        {portals.length ? (
          <ul className="rule-list items">
            {portals.map((p) => {
              const link = linkOf(p, portals);
              return (
                <li key={p.id}>
                  <span className={cx("portal-dot", p.nether && "nether")} aria-hidden="true" />
                  <div>
                    <b translate="no">{p.name}</b>
                    <p>
                      {p.nether ? "Nether" : "Superficie"} · {p.x} {p.y} {p.z}
                    </p>
                  </div>
                  <p className={cx("portal-link", link.state !== "ok" && "warn")}>{explain(p, link)}</p>
                  <button type="button" className="btn-ghost" aria-label={`Quitar ${p.name}`} onClick={() => setPortals(portals.filter((x) => x !== p))}>
                    <IconTrash width={14} height={14} />
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-[13.5px] leading-relaxed text-ink-muted">Guarda aquí tus portales de los dos lados y sabrás a cuál lleva cada uno y si alguno te saca por donde no toca.</p>
        )}
      </Card>
    </div>
  );
}

function explain(p: Portal, link: Link): string {
  if (link.state === "ok") return `Lleva a ${link.to.name} y vuelve`;
  if (link.state === "one-way") return `Lleva a ${link.to.name}, pero al volver saldrás por otro portal`;
  return `Sin pareja: el juego creará uno cerca de ${spot(link)} ${p.nether ? "en la superficie" : "en el Nether"}`;
}
