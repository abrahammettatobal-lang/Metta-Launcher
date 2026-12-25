import { useState } from "react";
import type { OreInfo } from "../../services/api/gameData";
import { gameName, useItemIcons, type GameNames } from "../../services/game/gameFiles";
import { bestHeight, curve, PLACES } from "../../services/tools/ores";
import { Card } from "../../ui/Card";
import { Notice } from "../../ui/Status";
import { ItemPicture } from "../game/ItemSearch";

const WORLDS = [
  { nether: false, title: "Superficie", min: -64, max: 256, marks: [-64, 0, 64, 128, 192, 256] },
  { nether: true, title: "Nether", min: 0, max: 128, marks: [0, 32, 64, 96, 128] },
];
/** De lo más buscado a lo más común. */
const ORDER = ["diamond", "ancient_debris", "emerald", "gold", "iron", "redstone", "lapis", "copper", "coal", "quartz"];
const order = (o: OreInfo) => ORDER.findIndex((k) => o.block.includes(k)) + (o.place ? 0.5 : 0);
const STEPS = 80;

export function OresTab({ ores, names }: { ores: OreInfo[]; names: GameNames }) {
  const icon = useItemIcons(ores.map((o) => o.block));
  if (!ores.length) return <Notice tone="info">Esta versión no trae las alturas de los minerales en sus archivos. Elige una más reciente.</Notice>;
  return (
    <div className="space-y-6">
      <p className="text-[13.5px] leading-relaxed text-ink-muted">Pulsa F3 en el juego para ver tu altura: es el número del medio en «XYZ». Cada curva muestra dónde aparece más ese mineral.</p>
      {WORLDS.map((w) => {
        const list = ores.filter((o) => o.nether === w.nether).sort((a, b) => order(a) - order(b));
        return list.length > 0 && <OreCard key={w.title} world={w} list={list} icon={icon} names={names} />;
      })}
    </div>
  );
}

function OreCard({ world: w, list, icon, names }: { world: (typeof WORLDS)[number]; list: OreInfo[]; icon: (id: string) => string | null; names: GameNames }) {
  const [hover, setHover] = useState<number | null>(null);
  const x = (y: number) => ((y - w.min) / (w.max - w.min)) * 100;
  return (
    <Card title={w.title}>
      <ul className="ores" onPointerLeave={() => setHover(null)}>
        {list.map((o) => {
          const name = gameName(names, "block", o.block);
          const best = bestHeight(o);
          const points = curve(o, w.min, w.max, STEPS);
          const here = hover === null ? 0 : (o.amount[hover - o.from] ?? 0);
          const total = Math.max(...o.amount);
          return (
            <li key={o.block + o.place}>
              <ItemPicture src={icon(o.block)} name={name} />
              <div className="ore-name">
                <b>{name}</b>
                <p>
                  {o.place ? `Solo ${PLACES[o.place] ?? "en algunos biomas"}. ` : ""}
                  {best?.peak ? `En montañas altas, Y ${best.peak}` : ""}
                </p>
              </div>
              <strong>{!best ? "—" : best.flat ? `Y ${best.flat[0]}–${best.flat[1]}` : `Y ${best.y}`}</strong>
              <div
                className="ore-plot"
                role="img"
                aria-label={best ? `${name}: lo mejor es la altura ${best.y}` : name}
                onPointerMove={(e) => {
                  const box = e.currentTarget.getBoundingClientRect();
                  setHover(Math.round(w.min + ((e.clientX - box.left) / box.width) * (w.max - w.min)));
                }}
              >
                <svg viewBox={`0 0 ${STEPS} 1`} preserveAspectRatio="none" aria-hidden="true">
                  <path d={`M0 1${points.map((p, i) => `L${i + 0.5} ${1 - p}`).join("")}L${STEPS} 1Z`} />
                </svg>
                {best && !best.flat && <i className="ore-best" style={{ left: `${x(best.y)}%` }} />}
                {hover !== null && (
                  <>
                    <i className="ore-line" style={{ left: `${x(hover)}%` }} />
                    <span className="ore-tip" style={{ left: `${Math.min(82, x(hover))}%` }}>
                      Y {hover} · {here ? `${Math.max(1, Math.round((here / total) * 100))} %` : "nada"}
                    </span>
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="ore-foot" aria-hidden="true">
        <div className="ore-axis col-start-4">
          {w.marks.map((m) => (
            <span key={m} style={{ left: `${x(m)}%` }}>
              {m}
            </span>
          ))}
        </div>
      </div>
    </Card>
  );
}
