import { useMemo, useState } from "react";
import {
  codeClass,
  codeMethod,
  codeSearch,
  type CodeEdit,
  type CodeValue,
  type MethodSummary,
  type Recipe,
} from "../../services/api/codelab";
import { explainClass, explainMethod, explainPlace, isDelicate, methodTitle, resultKind, shortName, showValue } from "../../services/codelab/explain";
import { samePlace } from "../../services/codelab/recipe";
import { useAsync, useDebounced } from "../../hooks/useAsync";
import { Empty } from "../../ui/Empty";
import { LoadError, Notice, Skeleton } from "../../ui/Status";
import { IconSearch } from "../../ui/icons";
import { cx } from "../../ui/cx";
import { ValueDialog } from "./ValueDialog";

/** Puntos de partida para quien no conoce los nombres del código. */
const IDEAS: [label: string, query: string][] = [
  ["Jugador", "Player"],
  ["Creeper", "Creeper"],
  ["Enderman", "EnderMan"],
  ["TNT", "PrimedTnt"],
  ["Hambre", "FoodData"],
  ["Hornos", "AbstractFurnaceBlockEntity"],
  ["Lava", "LavaFluid"],
  ["Gallina", "Chicken"],
  ["Perla de ender", "ThrownEnderpearl"],
  ["Gólem de hierro", "IronGolem"],
  ["Marcadores", "Gui"],
  ["Menú principal", "TitleScreen"],
];

interface Props {
  version: string;
  recipe: Recipe;
  onEdit: (edit: CodeEdit) => void;
  onRemove: (edit: CodeEdit) => void;
}

export function CodeExplorer({ version, recipe, onEdit, onRemove }: Props) {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const settled = useDebounced(query.trim(), 250);
  const { data: hits, error, loading } = useAsync(async () => (settled.length > 1 ? codeSearch(version, settled) : []), [version, settled]);
  const start = (q: string) => {
    setQuery(q);
    setPicked(null);
  };
  return (
    <div className="lab-explorer">
      <aside>
        <label className="lab-search">
          <IconSearch width={15} height={15} />
          <input
            className="field"
            type="search"
            aria-label="Buscar en el código"
            placeholder="Creeper, jump, explode…"
            value={query}
            onChange={(e) => start(e.target.value)}
          />
        </label>
        {error && <LoadError message={error} />}
        {settled.length < 2 ? (
          <div>
            <p className="mb-3 text-[13px] text-ink-muted">Los nombres del código están en inglés. Empieza por uno de estos:</p>
            <div className="chips">
              {IDEAS.map(([label, q]) => (
                <button key={q} type="button" className="chip" onClick={() => start(q)}>
                  {label}
                </button>
              ))}
            </div>
          </div>
        ) : loading && !hits ? (
          <Skeleton rows={5} className="h-12" />
        ) : hits?.length === 0 ? (
          <p className="text-[13px] text-ink-muted">Nada se llama así. Prueba con una palabra en inglés, como «bow» para el arco.</p>
        ) : (
          <ul className="lab-list">
            {hits?.map((h) => (
              <li key={h.name}>
                <button type="button" className={cx(picked === h.name && "on")} onClick={() => setPicked(h.name)}>
                  <b>{shortName(h.name)}</b>
                  <small>{explainClass(h.name)}</small>
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>
      <section>
        {picked ? (
          <ClassPanel key={picked} version={version} name={picked} filter={settled} recipe={recipe} onEdit={onEdit} onRemove={onRemove} />
        ) : (
          <Empty
            icon={<IconSearch width={22} height={22} />}
            title="Elige una pieza del juego"
            description="Verás lo que hace, paso a paso, y podrás cambiar cualquier número o texto resaltado."
          />
        )}
      </section>
    </div>
  );
}

function ClassPanel({ version, name, filter, recipe, onEdit, onRemove }: Props & { name: string; filter: string }) {
  const { data, error, loading, reload } = useAsync(() => codeClass(version, name), [version, name]);
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const methods = useMemo(() => {
    const list = data?.methods.filter((m) => m.hasCode && !m.name.includes("lambda$")) ?? [];
    // Primero lo que se buscaba y lo que tiene algo que cambiar.
    const q = filter.toLowerCase();
    const rank = (m: MethodSummary) =>
      (m.name.toLowerCase().includes(q) ? 0 : 2) + (m.constants || resultKind(m.returns) ? 0 : 1);
    return [...list].sort((a, b) => rank(a) - rank(b));
  }, [data, filter]);
  const useful = methods.filter((m) => m.constants > 0 || resultKind(m.returns));
  const shown = all ? methods : useful;
  if (error) return <LoadError message={error} onRetry={() => void reload()} />;
  if (!data) return loading ? <Skeleton rows={6} className="h-14" /> : null;
  return (
    <div className="space-y-4">
      <header>
        <h2 className="text-[19px] font-semibold tracking-tight">{shortName(name)}</h2>
        <p className="mt-1 text-[13px] text-ink-muted">
          {explainClass(name)}
          {data.parent && ` Hereda lo que no cambia de ${shortName(data.parent)}.`}
        </p>
      </header>
      {isDelicate(name) && <Notice tone="warn">Aquí es fácil que un cambio impida abrir el juego. Si pasa, desactiva tus cambios y volverá a funcionar.</Notice>}
      <details className="lab-help">
        <summary>Cómo leer el código</summary>
        <ul>
          <li>Cada fila es algo que el juego hace, de arriba abajo.</li>
          <li>
            <span className="lab-value">Lo resaltado</span> se puede cambiar: pulsa y escribe otro valor.
          </li>
          <li>«si … → ir a P2» significa que, cuando se cumple, salta a la fila marcada como P2.</li>
          <li>«devolver» es la respuesta que da esa parte. «this» es la propia criatura, bloque u objeto.</li>
          <li>v1, v2… son datos que se guardan un momento para usarlos más abajo.</li>
        </ul>
      </details>
      <ul className="lab-methods">
        {shown.map((m) => {
          const id = `${m.name}(${m.signature})`;
          const changes = recipe.edits.filter((e) => e.class === name && e.method === m.name && e.signature === m.signature).length;
          return (
            <li key={id}>
              <button type="button" aria-expanded={open === id} onClick={() => setOpen(open === id ? null : id)}>
                <span className="min-w-0">
                  <b>{methodTitle(m.name)}</b>
                  <small>{explainMethod(m)}</small>
                </span>
                {changes > 0 && <span className="pill">{changes === 1 ? "1 cambio" : `${changes} cambios`}</span>}
              </button>
              {open === id && <MethodPanel version={version} owner={name} method={m} recipe={recipe} onEdit={onEdit} onRemove={onRemove} />}
            </li>
          );
        })}
      </ul>
      {methods.length > useful.length && (
        <button type="button" className="link text-[13px]" onClick={() => setAll(!all)}>
          {all ? "Ocultar lo que no se puede cambiar" : `Mostrar ${methods.length - useful.length} más sin nada que cambiar`}
        </button>
      )}
    </div>
  );
}

function MethodPanel({
  version,
  owner,
  method,
  recipe,
  onEdit,
  onRemove,
}: Omit<Props, "version"> & { version: string; owner: string; method: MethodSummary }) {
  const { data, error, loading } = useAsync(
    () => codeMethod(version, owner, method.name, method.signature),
    [version, owner, method.name, method.signature],
  );
  const [editing, setEditing] = useState<number | "result" | null>(null);
  const place = { class: owner, method: method.name, signature: method.signature };
  const mine = recipe.edits.filter((e) => e.class === owner && e.method === method.name && e.signature === method.signature);
  // El último cambio manda, como al aplicar la receta.
  const at = (index: number) => mine.filter((e) => e.change.kind === "constant" && e.change.index === index).at(-1);
  const result = mine.filter((e) => e.change.kind === "result").at(-1);
  const kind = method.name.startsWith("<") ? null : resultKind(method.returns);
  const make = (change: CodeEdit["change"]): CodeEdit => ({ source: "manual", ...place, change });
  const manualAt = (probe: CodeEdit) => mine.find((e) => e.source === "manual" && samePlace(e, probe));

  if (error) return <LoadError message={error} />;
  if (!data) return loading ? <Skeleton rows={2} className="h-10" /> : null;
  const original = typeof editing === "number" ? data.constants[editing] : undefined;
  return (
    <div className="lab-method">
      {kind && (
        <div className="lab-result">
          <span>
            {result ? (
              <>
                Todo lo de abajo se ignora: {kind === "void" ? "ya no hace nada" : <>contesta siempre <b>{resultLabel(result.change.value, method.returns)}</b></>}.
              </>
            ) : kind === "void" ? (
              "Puedes hacer que esta parte no haga nada."
            ) : (
              "Puedes hacer que conteste siempre lo mismo."
            )}
          </span>
          {result ? (
            result.source === "manual" ? (
              <button type="button" className="btn-ghost" onClick={() => onRemove(result)}>
                Volver al original
              </button>
            ) : (
              <small>Viene de «Ajustes listos»</small>
            )
          ) : (
            <button
              type="button"
              className="btn"
              onClick={() => (kind === "void" ? onEdit(make({ kind: "result", value: null })) : setEditing("result"))}
            >
              {kind === "void" ? "Desactivar" : "Fijar resultado"}
            </button>
          )}
        </div>
      )}
      <pre className={cx("lab-code", result && "off")} tabIndex={0}>
        {data.lines.map((l, i) => (
          <div key={i}>
            <span className="lab-label">{l.label}</span>
            <span>
              {l.tokens.map((t, j) => {
                if (t.constant === null) return <span key={j}>{t.text}</span>;
                const n = t.constant;
                const edit = at(n);
                const now = edit?.change.kind === "constant" ? edit.change.value : null;
                return (
                  <button
                    key={j}
                    type="button"
                    className={cx("lab-value", now && "changed")}
                    title={now ? `Original: ${showValue(data.constants[n]!)}` : "Cambiar este valor"}
                    onClick={() => setEditing(n)}
                  >
                    {showValue(now ?? data.constants[n]!)}
                  </button>
                );
              })}
            </span>
          </div>
        ))}
      </pre>
      {data.truncated && <p className="text-[12.5px] text-ink-faint">Es muy largo: solo se muestra el principio.</p>}
      {typeof editing === "number" && original && (
        <ValueDialog
          title="Cambiar un valor"
          where={`${shortName(owner)} › ${methodTitle(method.name)}`}
          original={original}
          use={data.lines.map((l) => explainPlace(l, editing)).find(Boolean) ?? null}
          current={currentOf(at(editing))}
          type={original.type}
          delicate={isDelicate(owner)}
          onClose={() => setEditing(null)}
          onReset={(() => {
            const found = manualAt(make({ kind: "constant", index: editing, original, value: original }));
            return found && (() => (onRemove(found), setEditing(null)));
          })()}
          onSave={(value) => {
            onEdit(make({ kind: "constant", index: editing, original, value }));
            setEditing(null);
          }}
        />
      )}
      {editing === "result" && kind && kind !== "void" && (
        <ValueDialog
          title="Fijar el resultado"
          where={`${shortName(owner)} › ${methodTitle(method.name)}`}
          original={null}
          current={null}
          type={kind}
          exact={method.returns}
          delicate={isDelicate(owner)}
          onClose={() => setEditing(null)}
          onSave={(value) => {
            onEdit(make({ kind: "result", value }));
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}

const currentOf = (e: CodeEdit | undefined): CodeValue | null => (e?.change.kind === "constant" ? e.change.value : null);

export function resultLabel(value: CodeValue | null, returns?: string): string {
  if (returns === "boolean" && value) return value.value ? "que sí" : "que no";
  return showValue(value);
}
