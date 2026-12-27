import { useMemo, useState } from "react";
import type { ColorPart, Land, TerrainPlan } from "../../services/api/terrain";
import { gameName, plainText, useGameNames, useItemIcons } from "../../services/game/gameFiles";
import { biomeName, changeOf, COLOR_PARTS, EVERYWHERE, mobName, mobRows, NO_CHANGE, PLACES, setBiome, setColor, setMob, shownColors, WEATHERS } from "../../services/terrain/terrain";
import { Card } from "../../ui/Card";
import { cx } from "../../ui/cx";
import { FieldSelect } from "../../ui/Field";
import { IconUndo, IconX } from "../../ui/icons";
import { ItemPicture } from "../game/ItemSearch";
import { Times } from "./Times";
import { locale } from "../../i18n";

export function Biomes({ land, plan, onChange }: { land: Land; plan: TerrainPlan; onChange: (p: TerrainPlan) => void }) {
  const names = useGameNames();
  const [chosen, setChosen] = useState(EVERYWHERE);
  const [text, setText] = useState("");
  const groups = useMemo(() => {
    const want = plainText(text.trim());
    const all = land.biomes.map((b) => ({ ...b, name: gameName(names, "biome", b.id) })).filter((b) => plainText(b.name).includes(want));
    all.sort((a, b) => a.name.localeCompare(b.name, locale()));
    return (Object.keys(PLACES) as (keyof typeof PLACES)[]).map((place) => ({ place, rows: all.filter((b) => b.place === place) })).filter((g) => g.rows.length);
  }, [land, names, text]);
  const row = (id: string, name: string) => {
    const c = shownColors(land, plan, id);
    return (
      <li key={id}>
        <button type="button" className={cx(id === chosen && "on")} aria-pressed={id === chosen} onClick={() => setChosen(id)}>
          <span className="terrain-swatch" style={{ background: `linear-gradient(${c.sky} 45%, ${c.grass} 45% 78%, ${c.water} 78%)` }} aria-hidden />
          <span>{name}</span>
          {id in plan.biomes && <i title="Cambiado" />}
        </button>
      </li>
    );
  };
  return (
    <div className="terrain-biomes">
      <Card title="Biomas">
        <input type="search" className="field mb-3" placeholder="Buscar un bioma…" aria-label="Buscar un bioma" value={text} onChange={(e) => setText(e.target.value)} />
        <div className="terrain-list">
          {!text.trim() && <ul>{row(EVERYWHERE, biomeName(names, EVERYWHERE))}</ul>}
          {groups.map((g) => (
            <section key={g.place}>
              <h3>{PLACES[g.place]}</h3>
              <ul>{g.rows.map((b) => row(b.id, b.name))}</ul>
            </section>
          ))}
          {!groups.length && <p className="text-[13px] text-ink-muted">Ningún bioma se llama así.</p>}
        </div>
      </Card>
      <Editor key={chosen} land={land} plan={plan} biome={chosen} onChange={onChange} />
    </div>
  );
}

function Editor({ land, plan, biome, onChange }: { land: Land; plan: TerrainPlan; biome: string; onChange: (p: TerrainPlan) => void }) {
  const names = useGameNames();
  const change = changeOf(plan, biome);
  const info = land.biomes.find((b) => b.id === biome);
  const colors = shownColors(land, plan, biome);
  const rows = mobRows(land, plan, biome).map((r) => ({ ...r, name: mobName(names, r.id) }));
  const icon = useItemIcons(rows.map((r) => `${r.id}_spawn_egg`));
  const outside = info?.place === "nether" || info?.place === "end";
  const others = useMemo(
    () => Object.keys(land.mobs).filter((id) => !rows.some((r) => r.id === id)).map((id) => ({ id, name: mobName(names, id) })).sort((a, b) => a.name.localeCompare(b.name, locale())),
    [land, names, rows.length],
  );
  const kinds = [
    { title: "Monstruos", rows: rows.filter((r) => land.mobs[r.id] === "monster") },
    { title: "Animales y demás", rows: rows.filter((r) => land.mobs[r.id] !== "monster") },
  ].filter((k) => k.rows.length);
  return (
    <Card
      title={biomeName(names, biome)}
      action={
        biome in plan.biomes && (
          <button type="button" className="btn-ghost" onClick={() => onChange(setBiome(plan, biome, NO_CHANGE))}>
            <IconUndo width={14} height={14} /> Como estaba
          </button>
        )
      }
    >
      <div className="space-y-6">
        <div>
          <Scene colors={colors} snow={(change.weather ?? info?.weather) === "snow"} />
          <div className="terrain-colors">
            {COLOR_PARTS.map((c) => (
              <span key={c.id}>
                <label>
                  <input type="color" value={colors[c.id]} onChange={(e) => onChange(setColor(plan, biome, c.id, e.target.value))} />
                  {c.label}
                </label>
                {change.colors[c.id] && (
                  <button type="button" className="btn-ghost !p-1" aria-label={`${c.label}: volver al de siempre`} title="Volver al de siempre" onClick={() => onChange(setColor(plan, biome, c.id, null))}>
                    <IconX width={12} height={12} />
                  </button>
                )}
              </span>
            ))}
          </div>
        </div>
        {!outside && (
          <FieldSelect label="El tiempo" value={change.weather ?? ""} onChange={(e) => onChange(setBiome(plan, biome, { ...change, weather: (e.target.value || null) as typeof change.weather }))}>
            <option value="">{info ? `Como siempre: ${WEATHERS.find((w) => w.id === info.weather)!.label.toLowerCase()}` : "El de cada bioma"}</option>
            {WEATHERS.map((w) => (
              <option key={w.id} value={w.id}>
                {w.label}
              </option>
            ))}
          </FieldSelect>
        )}
        <div>
          <span className="field-label">Quién vive aquí</span>
          {kinds.map((k) => (
            <ul key={k.title} className="terrain-rows" aria-label={k.title}>
              {k.rows.map((r) => (
                <li key={r.id}>
                  <ItemPicture src={icon(`${r.id}_spawn_egg`)} name={r.name} />
                  <span className="terrain-name">
                    {r.name}
                    {r.normal === null && <small>Añadida por ti</small>}
                  </span>
                  <Times label={`Cuánto sale ${r.name}`} value={r.times} onChange={(n) => onChange(setMob(land, plan, biome, r.id, n))} />
                  {r.normal === null && (
                    <button type="button" className="btn-ghost !p-1" aria-label={`Quitar ${r.name}`} onClick={() => onChange(setMob(land, plan, biome, r.id, null))}>
                      <IconX width={13} height={13} />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ))}
          <div className="mt-3">
            <FieldSelect label="Añadir otra criatura" value="" onChange={(e) => e.target.value && onChange(setMob(land, plan, biome, e.target.value, 1))}>
              <option value="">Elegir…</option>
              {others.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </FieldSelect>
          </div>
        </div>
      </div>
    </Card>
  );
}

/** Un paisaje pequeño con los colores elegidos. */
function Scene({ colors, snow }: { colors: Record<ColorPart, string>; snow: boolean }) {
  const tree = (x: number, y: number, s: number) => (
    <g key={x} transform={`translate(${x} ${y}) scale(${s})`}>
      <rect x="-4" y="-24" width="8" height="24" fill="#6b4f2e" />
      <path d="M-20-40h40v18h-40zM-12-56h24v16h-24z" fill={colors.foliage} />
      {snow && <path d="M-20-40h8v4h-8zM12-40h8v4h-8zM-12-56h24v4h-24z" fill="#fff" />}
    </g>
  );
  return (
    <svg className="terrain-scene" viewBox="0 0 640 150" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Así se verán los colores">
      <defs>
        <linearGradient id="terrain-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0.1" stopColor={colors.sky} />
          <stop offset="0.75" stopColor={colors.fog} />
        </linearGradient>
      </defs>
      <rect width="640" height="150" fill="url(#terrain-sky)" />
      <rect x="430" y="20" width="24" height="24" fill="#fff6c9" />
      <path d="M0 88h90v-12h100v-10h90v14h80v14h280v56H0z" fill={colors.grass} style={{ filter: "brightness(0.82)" }} />
      <path d="M0 110h150v-8h130v10h90v10h270v28H0z" fill={snow ? "#f1f6f9" : colors.grass} />
      <path d="M340 128h300v22H320v-10h20z" fill={snow ? "#a9cdf5" : colors.water} />
      {tree(88, 110, 1.05)}
      {tree(226, 102, 0.85)}
      {tree(520, 128, 0.7)}
    </svg>
  );
}
