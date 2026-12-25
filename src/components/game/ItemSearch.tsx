import { useId, useMemo, useState } from "react";
import { allItems, searchItems, useItemIcons, type Findable, type GameNames } from "../../services/game/gameFiles";
import { cx } from "../../ui/cx";
import { Field } from "../../ui/Field";

/** Dibujo del objeto en su casilla, o sus dos primeras letras si no tiene. */
export function ItemPicture({ src, name, count }: { src: string | null; name: string; count?: number }) {
  return (
    <span className="slot" title={name}>
      {src ? <img src={src} alt="" /> : <em>{name.slice(0, 2)}</em>}
      {count !== undefined && count > 1 && <small>{count}</small>}
    </span>
  );
}

interface Props {
  names: GameNames;
  /** Lo que se puede elegir. */
  ids: string[];
  label: string;
  placeholder?: string;
  onPick: (item: Findable) => void;
  max?: number;
  /** Otras cosas que no son objetos: criaturas, biomas… */
  among?: Findable[];
  /** El objeto que las dibuja. */
  picture?: (id: string) => string;
  /** Sin escribir nada ya se ven todas. */
  browse?: boolean;
  /** Conserva lo escrito para añadir varios seguidos. */
  keep?: boolean;
}

/** Busca un objeto del juego por su nombre en español o su identificador. */
export function ItemSearch({ names, ids, label, placeholder = "Antorcha, pan, pico de hierro…", onPick, max = 8, among, picture = (id) => id, browse, keep }: Props) {
  const list = useId();
  const [text, setText] = useState("");
  const everything = useMemo(() => among ?? allItems(names, ids), [among, names, ids]);
  const results = useMemo(() => (browse && !text.trim() ? everything : searchItems(everything, text, max)), [browse, everything, text, max]);
  const icon = useItemIcons(results.map((r) => picture(r.id)));
  const pick = (r: Findable) => {
    onPick(r);
    if (!keep) setText("");
  };
  return (
    <div>
      <Field
        label={label}
        type="search"
        placeholder={placeholder}
        value={text}
        aria-controls={list}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && text.trim() && results[0]) {
            e.preventDefault();
            pick(results[0]);
          }
        }}
      />
      {(browse || text.trim()) && (
        <ul id={list} className={cx("bag-results", browse && "browse")}>
          {results.map((r) => (
            <li key={r.id}>
              <button type="button" onClick={() => pick(r)}>
                <ItemPicture src={icon(picture(r.id))} name={r.name} />
                {r.name}
              </button>
            </li>
          ))}
          {!results.length && <li className="p-2 text-[13px] text-ink-faint">{among ? "Nada se llama así." : "Ningún objeto se llama así."}</li>}
        </ul>
      )}
    </div>
  );
}
