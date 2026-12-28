import { useEffect, useId, useMemo, useState } from "react";
import { codeCatalogue, type CodeEdit, type CodeValue, type Dial, type Recipe } from "../../services/api/codelab";
import {
  changedValue,
  dialEdit,
  dialLabel,
  entriesOf,
  hasEdits,
  parseDial,
  SECTIONS,
  uncapEdits,
  type Entry,
  type SectionId,
} from "../../services/codelab/catalogue";
import { showValue } from "../../services/codelab/explain";
import { plainText, useGameNames } from "../../services/game/gameFiles";
import { useAsync } from "../../hooks/useAsync";
import { LoadError, Notice, Skeleton } from "../../ui/Status";
import { Toggle } from "../../ui/Toggle";
import { cx } from "../../ui/cx";

const PAGE = 40;

interface Props {
  version: string;
  recipe: Recipe;
  onEdits: (edits: CodeEdit[]) => void;
}

/** Todos los números que el juego da a bloques, objetos, criaturas, atributos… */
export function Catalogue({ version, recipe, onEdits }: Props) {
  const names = useGameNames();
  const [section, setSection] = useState<SectionId>("attributes");
  const [query, setQuery] = useState("");
  const [onlyChanged, setOnlyChanged] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const { data, error, loading, reload } = useAsync(async () => ({ section, dials: await codeCatalogue(version, section) }), [version, section]);
  const dials = data?.section === section ? data.dials : null;
  const entries = useMemo(() => (dials ? entriesOf(section, dials, names) : []), [section, dials, names]);
  const list = useMemo(() => {
    const q = plainText(query.trim());
    return entries.filter(
      (e) => (!q || plainText(`${e.name} ${e.code}`).includes(q)) && (!onlyChanged || e.dials.some((d) => changedValue(recipe, d) !== null)),
    );
  }, [entries, query, onlyChanged, recipe]);
  const info = SECTIONS.find((s) => s.id === section)!;
  const pick = (id: SectionId) => {
    setSection(id);
    setQuery("");
    setOnlyChanged(false);
    setShown(PAGE);
  };

  return (
    <div className="space-y-5">
      <div className="chips" role="group" aria-label="Lista">
        {SECTIONS.map((s) => (
          <button key={s.id} type="button" className={cx("chip", s.id === section && "on")} aria-pressed={s.id === section} onClick={() => pick(s.id)}>
            {s.label}
          </button>
        ))}
      </div>
      <p className="max-w-[72ch] text-[13.5px] text-ink-muted">{info.what}</p>
      {error && <LoadError message={error} onRetry={() => void reload()} />}
      {!dials && loading && <Skeleton rows={6} className="h-20" />}
      {dials?.length === 0 && <Notice>Minecraft {version} guarda estos datos de otra forma y no se pueden listar aquí.</Notice>}
      {entries.length > 0 && (
        <>
          {section === "attributes" && <Uncap entries={entries} recipe={recipe} onEdits={onEdits} />}
          <div className="toolbar">
            <input
              className="field grow"
              type="search"
              aria-label="Buscar en la lista"
              placeholder="Buscar por nombre…"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setShown(PAGE);
              }}
            />
            <button type="button" className={cx("chip", onlyChanged && "on")} aria-pressed={onlyChanged} onClick={() => setOnlyChanged(!onlyChanged)}>
              Solo lo cambiado
            </button>
          </div>
          {list.length === 0 && <p className="text-[13.5px] text-ink-muted">No hay nada que coincida.</p>}
          <ul className="dials">
            {list.slice(0, shown).map((e) => (
              <li key={e.key}>
                <h3 translate="no">{e.name}</h3>
                <div>
                  {e.dials.map((d) => (
                    <DialField key={`${d.method}${d.index}`} dial={d} entry={e} recipe={recipe} onEdits={onEdits} />
                  ))}
                </div>
              </li>
            ))}
          </ul>
          {list.length > shown && (
            <button type="button" className="btn" onClick={() => setShown(shown + PAGE * 2)}>
              Mostrar más ({list.length - shown})
            </button>
          )}
        </>
      )}
    </div>
  );
}

function Uncap({ entries, recipe, onEdits }: { entries: Entry[]; recipe: Recipe; onEdits: Props["onEdits"] }) {
  const edits = useMemo(() => uncapEdits(entries), [entries]);
  const on = hasEdits(recipe, edits);
  if (!edits.length) return null;
  const back = edits.map((e) => (e.change.kind === "constant" ? { ...e, change: { ...e.change, value: e.change.original } } : e));
  return (
    <section className={cx("tweak", on && "on")}>
      <header>
        <h3>Quitar todos los topes</h3>
        <Toggle checked={on} label="Quitar todos los topes" onChange={(v) => onEdits(v ? edits : back)} />
      </header>
      <p>El juego acepta cualquier número en /attribute, pero luego lo recorta: el tamaño, por ejemplo, nunca pasa de 16. Así deja de recortarlo.</p>
      <p>
        Para probarlo: <code translate="no">/attribute @s minecraft:scale base set 100</code>
      </p>
      <p className="tweak-note">
        Sube el tamaño poco a poco. El juego mira todos los bloques que ocupas, y con miles de bloques de alto se quedará congelado. Si te pasa, cierra el juego, quita este ajuste y vuelve a entrar.
      </p>
    </section>
  );
}

function DialField({ dial: d, entry, recipe, onEdits }: { dial: Dial; entry: Entry; recipe: Recipe; onEdits: Props["onEdits"] }) {
  const id = useId();
  const changed = changedValue(recipe, d);
  const current = changed ?? d.value;
  const label = dialLabel(d);
  const save = (value: CodeValue) => onEdits([dialEdit(d, value, `${entry.name}: ${label.toLowerCase()}`)]);
  const text = showValue(current).replace(/[«»]/g, "");
  const [raw, setRaw] = useState(text);
  useEffect(() => setRaw(text), [text]);
  const parsed = raw === text ? null : parseDial(d, raw, entry.dials, recipe);
  const error = parsed && "error" in parsed ? parsed.error : null;
  const commit = () => {
    if (parsed && "value" in parsed) {
      if (Number(parsed.value.value) === Number(current.value)) setRaw(text);
      else save(parsed.value);
    }
  };
  return (
    <div className={cx("dial", changed && "on")}>
      <label htmlFor={id} translate="no">
        {label}
      </label>
      {d.switch ? (
        <Toggle checked={Number(current.value) !== 0} label={`${entry.name}: ${label}`} onChange={(on) => save({ type: "int", value: on ? 1 : 0 })} />
      ) : (
        <input
          id={id}
          className="field"
          inputMode="decimal"
          aria-invalid={!!error}
          value={raw}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setRaw(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
            if (e.key === "Escape") setRaw(text);
          }}
        />
      )}
      {error && (
        <small role="alert" className="text-red-300">
          {error}
        </small>
      )}
      {changed && !error && (
        <button type="button" className="link" onClick={() => save(d.value)}>
          {d.switch ? "Volver al original" : `Volver a ${showValue(d.value)}`}
        </button>
      )}
    </div>
  );
}
