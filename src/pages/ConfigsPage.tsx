import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { openPath } from "@tauri-apps/plugin-opener";
import { configFiles, configRead, configSave, configSearch, configUndo, type ConfigContent, type ConfigFile } from "../services/api/configs";
import { explainSetting, sectionTitle } from "../services/config/explain";
import { bySection, groupFiles } from "../services/config/groups";
import { useRunningGames } from "../services/runningGames";
import { SettingRow } from "../components/config/SettingRow";
import { errorText, useAsync, useDebounced } from "../hooks/useAsync";
import { useInstances } from "../hooks/useInstances";
import { ask } from "../ui/dialogs/ask";
import { cx } from "../ui/cx";
import { Empty } from "../ui/Empty";
import { IconFolder, IconRefresh } from "../ui/icons";
import { InstancePicker } from "../ui/InstancePicker";
import { LoadError, Notice, Skeleton } from "../ui/Status";
import { Topbar } from "../ui/Topbar";
import { fullPath } from "../utils/full-path";
import { tap, toastOk, toastWarn } from "../utils/tap";
import "../styles/lists.css";
import "../styles/configs.css";

export function ConfigsPage() {
  const nav = useNavigate();
  const { rows, current, select, loaded } = useInstances();
  const running = useRunningGames();
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState("");
  const wanted = useDebounced(query.trim(), 250);
  const filter = useDeferredValue(query.trim().toLowerCase());
  const path = current?.instancePath ?? "";
  const files = useAsync(async () => (path ? configFiles(path) : []), [path]);
  const hits = useAsync(async () => (path && wanted.length > 2 ? configSearch(path, wanted) : []), [path, wanted]);
  const groups = useMemo(() => groupFiles(files.data ?? []), [files.data]);
  const shown = useMemo(() => groups.filter((g) => !filter || g.name.toLowerCase().includes(filter) || g.id.includes(filter)), [groups, filter]);
  const selected = params.get("f");
  const group = groups.find((g) => g.files.some((f) => f.file.path === selected)) ?? null;
  const file = group?.files.find((f) => f.file.path === selected)?.file ?? null;
  const [marked, setMarked] = useState<number | null>(null);
  const open = (f: string, index: number | null = null) => {
    setMarked(index);
    setParams(
      (p) => {
        p.set("f", f);
        return p;
      },
      { replace: true },
    );
  };
  const nameOf = (p: string) => groups.find((g) => g.files.some((f) => f.file.path === p));
  const top = (
    <Topbar
      title="Ajustes de los mods"
      subtitle="Cambia cómo se comporta cada mod sin abrir sus archivos. Se guarda al momento."
      actions={current && <InstancePicker rows={rows} current={current} onSelect={select} />}
    />
  );
  if (loaded && !current)
    return (
      <div className="space-y-6">
        {top}
        <Empty title="Primero crea una instancia" action={<button type="button" className="btn-gold" onClick={() => nav("/create")}>Crear instancia</button>} />
      </div>
    );
  if (files.error) return <LoadError message={files.error} onRetry={() => void files.reload()} />;
  return (
    <div className="space-y-6">
      {top}
      {running.some((g) => g.instanceId === current?.id) && (
        <Notice tone="warn">Esta instancia está abierta. Al cerrarse, algunos mods vuelven a escribir sus ajustes y se perdería lo que cambies ahora.</Notice>
      )}
      {files.data && !groups.length ? (
        <Empty title="Aún no hay ajustes" description="Los mods los crean la primera vez que abres el juego con ellos. Entra una vez y vuelve aquí." />
      ) : (
        <div className="configs">
          <aside>
            <input className="field" type="search" placeholder="Buscar un mod o un ajuste" aria-label="Buscar un mod o un ajuste" value={query} onChange={(e) => setQuery(e.target.value)} />
            {!files.data ? (
              <Skeleton rows={6} className="h-9" />
            ) : (
              <nav aria-label="Mods">
                {shown.map((g) => (
                  <button key={g.id} type="button" className={cx(g === group && "on")} aria-current={g === group || undefined} onClick={() => open(g.files[0]!.file.path)}>
                    {g.name}
                    {g.files.some((f) => f.file.changed) && <i title="Lo has cambiado" />}
                  </button>
                ))}
                {wanted.length > 2 && (hits.data?.length ?? 0) > 0 && (
                  <>
                    <h2>Ajustes</h2>
                    {hits.data!.slice(0, 60).map((h) => {
                      const g = nameOf(h.path);
                      return (
                        <button key={`${h.path}:${h.index}`} type="button" onClick={() => open(h.path, h.index)}>
                          <span>
                            {explainSetting(g?.id ?? "", { ...h, kind: "text", value: "", list: [], default: null, min: null, max: null, options: [], secret: false }).title}
                            <small>{g?.name}</small>
                          </span>
                        </button>
                      );
                    })}
                  </>
                )}
                {!shown.length && !hits.loading && !hits.data?.length && <p>Nada se llama así.</p>}
              </nav>
            )}
          </aside>
          <section>
            {file && group ? (
              <>
                <div className="configs-head">
                  <h2>{group.name}</h2>
                  <button type="button" className="btn" onClick={() => void tap("Abrir archivo", async () => openPath(await fullPath(`${path}/${file.path}`)))}>
                    <IconFolder width={14} height={14} /> Ver archivo
                  </button>
                </div>
                {group.files.length > 1 && (
                  <div className="chips">
                    {group.files.map((f) => (
                      <button key={f.file.path} type="button" className={cx("chip", f.file === file && "on")} aria-pressed={f.file === file} onClick={() => open(f.file.path)}>
                        {f.label}
                      </button>
                    ))}
                  </div>
                )}
                <FileSettings key={`${path}/${file.path}`} instance={path} group={group.id} file={file} marked={marked} onChanged={() => void files.reload()} />
              </>
            ) : (
              files.data && <Empty title="Elige un mod" description={`${groups.length} mods de esta instancia tienen ajustes. También puedes buscar uno concreto, como «distancia» o «particle».`} />
            )}
          </section>
        </div>
      )}
    </div>
  );
}

interface FileProps {
  instance: string;
  group: string;
  file: ConfigFile;
  marked: number | null;
  onChanged: () => void;
}

function FileSettings({ instance, group, file, marked, onChanged }: FileProps) {
  const { data, error, reload, setData } = useAsync(() => configRead(instance, file.path), [instance, file.path]);
  const box = useRef<HTMLDivElement>(null);
  // Los cambios se guardan de uno en uno: cada uno parte de cómo quedó el anterior.
  const last = useRef<ConfigContent | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    if (data) last.current = data;
  }, [data]);
  const change = useCallback(
    (index: number, value: string | string[]) => {
      queue.current = queue.current.then(async () => {
        const from = last.current;
        if (!from) return;
        try {
          const next = await configSave(instance, file.path, from.stamp, [[index, value]]);
          last.current = next;
          setData(() => next);
          if (!file.changed) onChanged();
        } catch (e) {
          toastWarn("No se guardó", errorText(e));
          await reload();
        }
      });
    },
    [instance, file, setData, onChanged, reload],
  );
  const ready = !!data;
  useEffect(() => {
    if (ready && marked !== null) box.current?.querySelector(".marked")?.scrollIntoView({ block: "center" });
  }, [ready, marked]);
  const undo = async () => {
    if (!(await ask.confirm({ title: "¿Dejar el archivo como estaba?", message: "Se pierden todos los cambios que hayas hecho aquí en este archivo.", confirmLabel: "Dejar como estaba" }))) return;
    await tap("Dejar como estaba", async () => {
      await configUndo(instance, file.path);
      await reload();
      onChanged();
      toastOk("Ajustes como al principio");
    });
  };
  if (error) return <Notice tone="warn">Este archivo no se puede cambiar desde aquí. {error}</Notice>;
  if (!data) return <Skeleton rows={6} className="h-12" />;
  if (!data.settings.length) return <p className="text-[13.5px] text-ink-faint">Este archivo está vacío.</p>;
  return (
    <div ref={box} className="space-y-7">
      {file.changed && (
        <button type="button" className="btn" onClick={() => void undo()}>
          <IconRefresh width={14} height={14} /> Dejar como estaba
        </button>
      )}
      {bySection(data.settings).map((s, n) => (
        <section key={n} className="setting-section">
          {s.title && <h3>{sectionTitle(s.title)}</h3>}
          <ul className="rule-list">
            {s.items.map(({ index, setting }) => (
              <SettingRow key={index} group={group} setting={setting} marked={index === marked} onChange={(v) => change(index, v)} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
