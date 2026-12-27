import { useState } from "react";
import { nbtCopies, nbtFind, nbtRestore, nbtSave, nbtView, type NbtEdit, type NbtFile, type NbtStep } from "../../services/api/nbt";
import { pathAfter, pushEdit } from "../../services/nbt/edits";
import { fileName, isBox, meaningOf, pathText, sizeText } from "../../services/nbt/explain";
import { errorText, useAsync, useDebounced } from "../../hooks/useAsync";
import { ask } from "../../ui/dialogs/ask";
import { LoadError, Skeleton } from "../../ui/Status";
import { relativeTime } from "../../utils/format";
import { tap, toastOk, toastWarn } from "../../utils/tap";
import { AddData } from "./AddData";
import { NbtRowView } from "./NbtRow";
import { locale } from "../../i18n";

interface Props {
  world: string;
  file: NbtFile;
  edits: NbtEdit[];
  onEdits: (next: NbtEdit[]) => void;
}

/** Contenido de un archivo: se entra en cada grupo como si fuera una carpeta. */
export function NbtEditor({ world, file, edits, onEdits }: Props) {
  // Casi todo lo de level.dat está dentro de «Data».
  const [path, setPath] = useState<NbtStep[]>(file.path === "level.dat" ? ["Data"] : []);
  const [text, setText] = useState("");
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const query = useDebounced(text.trim(), 250);
  const [stamp, setStamp] = useState(0);
  const { data, error, reload } = useAsync(() => nbtView(world, file.path, edits, path), [world, file.path, stamp, path.join("\n")]);
  const { data: hits } = useAsync(async () => (query ? nbtFind(world, file.path, edits, query) : null), [query, stamp, file.path]);

  /** El launcher prueba el cambio antes de darlo por bueno. */
  const change = async (edit: NbtEdit): Promise<boolean> => {
    const next = pushEdit(edits, edit);
    const where = pathAfter(path, edit);
    try {
      await nbtView(world, file.path, next, where);
    } catch (e) {
      toastWarn("No se puede hacer ese cambio", errorText(e));
      return false;
    }
    onEdits(next);
    setPath(where);
    setStamp((n) => n + 1);
    return true;
  };
  const undo = () => {
    onEdits(edits.slice(0, -1));
    setPath((p) => (p.length > 1 ? p.slice(0, 1) : p));
    setStamp((n) => n + 1);
  };
  const discard = () => {
    onEdits([]);
    setPath((p) => p.slice(0, 1));
    setStamp((n) => n + 1);
  };
  const save = () =>
    tap("Guardar los datos", async () => {
      setSaving(true);
      try {
        await nbtSave(world, file.path, edits);
        onEdits([]);
        setStamp((n) => n + 1);
        toastOk("Datos guardados", "Se ha hecho antes una copia: está en «Versiones anteriores».");
      } finally {
        setSaving(false);
      }
    });
  const older = () =>
    tap("Versiones anteriores", async () => {
      const copies = await nbtCopies(world, file.path);
      if (!copies.length) return toastOk("Todavía no hay ninguna", "Se guarda una cada vez que cambias algo aquí.");
      const copy = await ask.choose({
        title: "Volver a una versión anterior",
        message: `Solo cambia «${fileName(file)}». Lo que hay ahora también se guarda.`,
        options: copies.map((c) => ({ value: c.name, label: `${relativeTime(c.createdAt)} (${new Date(c.createdAt).toLocaleString(locale())})` })),
      });
      if (!copy) return;
      await nbtRestore(world, file.path, copy);
      discard();
      toastOk("Versión recuperada");
    });
  const rename = async (at: NbtStep[]) => {
    const name = await ask.text({ title: "Cambiar el nombre", label: "Nombre", initial: String(at.at(-1)), confirmLabel: "Cambiar" });
    if (name && name !== at.at(-1)) await change({ op: "rename", path: at, name });
  };

  return (
    <section className="nbt-main" aria-label={fileName(file)}>
      <div className="nbt-tools">
        <input className="field" type="search" aria-label="Buscar un dato" placeholder="Buscar por nombre o valor" value={text} onChange={(e) => setText(e.target.value)} />
        <button type="button" className="btn-ghost" onClick={() => void older()}>
          Versiones anteriores
        </button>
      </div>
      {query ? (
        !hits ? (
          <Skeleton rows={3} className="h-12" />
        ) : hits.length ? (
          <ul className="nbt-list">
            {hits.map((h) => (
              <li key={JSON.stringify(h.path)}>
                <button
                  type="button"
                  className="nbt-open"
                  onClick={() => {
                    setPath(isBox(h.kind) ? h.path : h.path.slice(0, -1));
                    setText("");
                  }}
                >
                  <span className="min-w-0">
                    <b>{meaningOf(h.path, file.path)?.title ?? String(h.path.at(-1))}</b>
                    <p className="truncate">{pathText(h.path.slice(0, -1), file.path)}</p>
                  </span>
                  <small className="truncate">{h.value ?? sizeText(h.kind, null)}</small>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-6 text-[13.5px] text-ink-muted">No hay ningún dato así en este archivo.</p>
        )
      ) : (
        <>
          <nav className="nbt-path" aria-label="Dónde estás">
            <button type="button" disabled={!path.length} onClick={() => setPath([])}>
              {fileName(file)}
            </button>
            {path.map((_, i) => (
              <button key={i} type="button" disabled={i === path.length - 1} onClick={() => setPath(path.slice(0, i + 1))}>
                {pathText(path.slice(0, i + 1), file.path).split(" › ").at(-1)}
              </button>
            ))}
          </nav>
          {error ? (
            <LoadError
              message={error}
              onRetry={() => {
                setPath([]);
                void reload();
              }}
            />
          ) : !data ? (
            <Skeleton rows={5} className="h-12" />
          ) : (
            <>
              <ul className="nbt-list">
                {data.rows.map((r) => {
                  const at = [...path, r.key];
                  return (
                    <NbtRowView
                      key={String(r.key)}
                      row={r}
                      meaning={meaningOf(at, file.path)}
                      label={typeof r.key === "number" ? `N.º ${r.key + 1}` : r.key || "(sin nombre)"}
                      onOpen={() => setPath(at)}
                      onSet={(value) => void change({ op: "set", path: at, value })}
                      menu={[
                        { label: "Duplicar", onSelect: () => void change({ op: "duplicate", path: at }) },
                        ...(typeof r.key === "string" ? [{ label: "Cambiar el nombre", onSelect: () => void rename(at) }] : []),
                        null,
                        { label: "Quitar", danger: true, onSelect: () => void change({ op: "remove", path: at }) },
                      ]}
                    />
                  );
                })}
              </ul>
              {!data.rows.length && <p className="py-6 text-[13.5px] text-ink-muted">Aquí no hay nada.</p>}
              {data.total > data.rows.length && <p className="mt-3 text-[13px] text-ink-faint">Se enseñan los primeros {data.rows.length.toLocaleString(locale())}. Usa el buscador para el resto.</p>}
              <button type="button" className="btn mt-4" onClick={() => setAdding(true)}>
                Añadir
              </button>
            </>
          )}
        </>
      )}
      {adding && data && (
        <AddData
          named={data.kind === "compound"}
          fixed={data.kind === "list" ? (data.rows[0]?.kind ?? null) : null}
          onClose={() => setAdding(false)}
          onAdd={(name, kind, value) => change({ op: "add", path, name, kind, value })}
        />
      )}
      {edits.length > 0 && (
        <div className="save-bar" role="status">
          <span>{edits.length === 1 ? "1 cambio sin guardar" : `${edits.length} cambios sin guardar`}</span>
          <button type="button" className="btn" disabled={saving} onClick={undo}>
            Deshacer
          </button>
          <button type="button" className="btn" disabled={saving} onClick={discard}>
            Descartar
          </button>
          <button type="button" className="btn-gold" disabled={saving} onClick={() => void save()}>
            Guardar
          </button>
        </div>
      )}
    </section>
  );
}
