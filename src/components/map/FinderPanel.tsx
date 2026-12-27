import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { worldFind, type Found } from "../../services/api/finder";
import { distance, findThings, GROUPS, placeName, totals, type Group, type Hit } from "../../services/map/finder";
import { dimensionName } from "../../services/map/places";
import { gameName, useItemIcons, type GameNames } from "../../services/game/gameFiles";
import { useAsync } from "../../hooks/useAsync";
import { cx } from "../../ui/cx";
import { IconArrowLeft } from "../../ui/icons";
import { LoadError, Skeleton } from "../../ui/Status";
import { ItemPicture } from "../game/ItemSearch";
import { locale } from "../../i18n";

interface Props {
  world: string;
  names: GameNames;
  dimension: string;
  /** Desde dónde se mide la distancia. */
  from: { x: number; z: number };
  selected: Found | null;
  onSelect: (f: Found) => void;
  onHits: (hits: Hit[]) => void;
  onClose: () => void;
}

const SHOWN = 60;
const EMPTY: Record<Group, string> = {
  items: "No hay nada guardado que se llame así.",
  creatures: "No hay ninguna mascota ni criatura con nombre.",
  signs: "No hay carteles escritos con ese texto.",
  spawners: "No hay generadores de monstruos en lo explorado.",
  unopened: "No quedan cofres por abrir en lo explorado.",
};

/** «¿Dónde lo dejé?»: busca en todo lo guardado del mundo. */
export function FinderPanel({ world, names, dimension, from, selected, onSelect, onHits, onClose }: Props) {
  const { data, error, loading, reload } = useAsync(() => worldFind(world), [world]);
  const [group, setGroup] = useState<Group>("items");
  const [text, setText] = useState("");
  const [near, setNear] = useState(false);
  const query = useDeferredValue(text);
  const hits = useMemo(() => (data ? findThings(data.found, group, query, names) : []), [data, group, query, names]);
  const sum = useMemo(() => (group === "items" ? totals(hits) : []), [group, hits]);
  const sorted = useMemo(() => {
    if (!near && group === "items") return hits;
    const here = (h: Hit) => (h.found.dimension === dimension ? 0 : 1e9) + distance(h.found, from.x, from.z);
    return [...hits].sort((a, b) => here(a) - here(b));
  }, [hits, near, group, dimension, from]);
  // Sin buscar nada, señalar cada cofre en el mapa solo estorba.
  const pinned = useMemo(() => (group === "items" && !query.trim() ? [] : hits), [group, query, hits]);
  useEffect(() => onHits(pinned), [pinned, onHits]);
  useEffect(() => () => onHits([]), [onHits]);
  const overview = group === "items" && !query.trim();
  const icon = useItemIcons([...(overview ? sum.slice(0, SHOWN).map(([id]) => id) : sorted.slice(0, SHOWN).flatMap((h) => h.items.slice(0, 4).map((i) => i.id)))]);
  const total = sum.reduce((n, [, c]) => n + c, 0);
  return (
    <section className="finder">
      <div className="finder-head">
        <button type="button" className="btn-ghost !p-1.5" aria-label="Volver" onClick={onClose}>
          <IconArrowLeft width={15} height={15} />
        </button>
        <h2>¿Dónde lo dejé?</h2>
      </div>
      <input className="field" type="search" autoFocus placeholder={group === "items" ? "Diamante, reparación…" : "Buscar…"} aria-label="Buscar en el mundo" value={text} onChange={(e) => setText(e.target.value)} />
      <div className="chips">
        {GROUPS.map((g) => (
          <button key={g.value} type="button" className={cx("chip", g.value === group && "on")} aria-pressed={g.value === group} onClick={() => setGroup(g.value)}>
            {g.label}
          </button>
        ))}
      </div>
      {error ? (
        <LoadError message={error} onRetry={() => void reload()} />
      ) : !data ? (
        <Skeleton rows={4} className="h-11" />
      ) : !hits.length ? (
        <p className="map-note">{EMPTY[group]}</p>
      ) : overview ? (
        <>
          <p className="map-note">
            Guardas {total.toLocaleString(locale())} objetos en {hits.length.toLocaleString(locale())} sitios.
          </p>
          <ul className="finder-list">
            {sum.slice(0, SHOWN).map(([id, n]) => (
              <li key={id}>
                <button type="button" onClick={() => setText(gameName(names, "item", id))}>
                  <ItemPicture src={icon(id)} name={gameName(names, "item", id)} />
                  <span>
                    <b>{gameName(names, "item", id)}</b>
                    <small>{n.toLocaleString(locale())}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <div className="finder-sum">
            <p className="map-note" aria-live="polite">
              {group === "items" ? `${total.toLocaleString(locale())} en ${hits.length} ${hits.length === 1 ? "sitio" : "sitios"}` : `${hits.length.toLocaleString(locale())} en total`}
            </p>
            {group === "items" && hits.length > 1 && (
              <button type="button" className={cx("chip", near && "on")} aria-pressed={near} onClick={() => setNear(!near)}>
                Más cerca primero
              </button>
            )}
          </div>
          <ul className="finder-list">
            {sorted.slice(0, SHOWN).map((h, i) => (
              <li key={i}>
                <button type="button" className={cx(h.found === selected && "on")} onClick={() => onSelect(h.found)}>
                  {h.items[0] && <ItemPicture src={icon(h.items[0].id)} name={gameName(names, "item", h.items[0].id)} />}
                  <span>
                    <b>{h.items.length ? describe(h, names) : (h.found.text ?? placeName(names, h.found))}</b>
                    <small>
                      {h.items.length > 0 && `${placeName(names, h.found)}${h.items[0].inside ? ` › ${gameName(names, "item", h.items[0].inside)}` : ""} · `}
                      {h.found.owner && `de ${h.found.owner} · `}
                      {h.found.at.join(" ")}
                      {h.found.dimension === dimension ? ` · a ${distance(h.found, from.x, from.z).toLocaleString(locale())} bloques` : ` · ${dimensionName(h.found.dimension)}`}
                    </small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {hits.length > SHOWN && <p className="map-note">Se muestran {SHOWN} de {hits.length.toLocaleString(locale())}. Escribe algo más concreto para ver el resto.</p>}
        </>
      )}
      {data && (
        <p className="map-note">
          {data.damaged > 0 && `${data.damaged} zonas del mundo están dañadas y no se pudieron leer. `}
          Es lo que había la última vez que se guardó el mundo.{" "}
          <button type="button" className="link" disabled={loading} onClick={() => void reload()}>
            Volver a mirar
          </button>
        </p>
      )}
    </section>
  );
}

function describe(h: Hit, names: GameNames): string {
  const [first, ...rest] = h.items;
  const label = first.name ? `«${first.name}»` : gameName(names, "item", first.id);
  return `${first.count > 1 ? `${first.count.toLocaleString(locale())} × ` : ""}${label}${rest.length ? ` y ${rest.length} más` : ""}`;
}
