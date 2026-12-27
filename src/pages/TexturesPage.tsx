import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { save as saveDialog } from "@tauri-apps/plugin-dialog";
import { textureExport, textureList, textureOpen, textureThumbs } from "../services/api/textures";
import { useGameNames } from "../services/game/gameFiles";
import { useRunningGames } from "../services/runningGames";
import { findTextures, FOLDERS, textureName } from "../services/textures/names";
import { PackOff } from "../components/textures/PackOff";
import { PersonalizeTabs } from "../components/textures/PersonalizeTabs";
import { TextureEditor } from "../components/textures/TextureEditor";
import { useAsync } from "../hooks/useAsync";
import { useInstances } from "../hooks/useInstances";
import { cx } from "../ui/cx";
import { Empty } from "../ui/Empty";
import { IconDownload } from "../ui/icons";
import { InstancePicker } from "../ui/InstancePicker";
import { LoadError, Skeleton } from "../ui/Status";
import { Topbar } from "../ui/Topbar";
import { tap, toastOk } from "../utils/tap";
import "../styles/textures.css";
import { t } from "../i18n";

const PAGE = 120;

export function TexturesPage() {
  const nav = useNavigate();
  const { rows, current, select, loaded } = useInstances();
  const running = useRunningGames();
  const names = useGameNames();
  const [params, setParams] = useSearchParams();
  const path = current?.instancePath ?? "";
  const version = current?.minecraftVersion ?? "";
  const chosen = params.get("t");
  const list = useAsync(async () => (path ? textureList(path, version) : null), [path, version]);
  const [folder, setFolder] = useState("block");
  const [text, setText] = useState("");
  const query = useDeferredValue(text);
  const [shown, setShown] = useState(PAGE);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const changed = useMemo(() => new Set(list.data?.changed), [list.data]);
  const found = useMemo(() => {
    if (!list.data) return [];
    if (folder === "changed") return findTextures(list.data.changed, names, null, query);
    // Al buscar se mira en todas partes.
    return findTextures(list.data.all, names, query.trim() ? null : folder, query);
  }, [list.data, names, folder, query]);
  const page = useMemo(() => found.slice(0, shown), [found, shown]);
  useEffect(() => setShown(PAGE), [folder, query, path]);
  useEffect(() => setThumbs({}), [path, version]);
  const asked = useRef(new Set<string>());
  useEffect(() => {
    asked.current = new Set();
  }, [path, version, list.data]);
  useEffect(() => {
    const missing = page.filter((t) => !asked.current.has(t));
    if (!missing.length || !path) return;
    let live = true;
    missing.forEach((t) => asked.current.add(t));
    textureThumbs(path, version, missing)
      .then((got) => live && setThumbs((old) => ({ ...old, ...got })))
      .catch(console.warn);
    return () => {
      live = false;
      missing.forEach((t) => asked.current.delete(t));
    };
  }, [page, path, version, list.data]);
  const go = (t: string | null) =>
    setParams((p) => {
      if (t) p.set("t", t);
      else p.delete("t");
      return p;
    });
  const picture = useAsync(async () => (path && chosen ? textureOpen(path, version, chosen) : null), [path, version, chosen]);
  const exportPack = () =>
    tap("Exportar texturas", async () => {
      const dest = await saveDialog({ defaultPath: "mis-texturas.zip", filters: [{ name: t("Paquete de recursos"), extensions: ["zip"] }] });
      if (!dest) return;
      await textureExport(path, dest);
      toastOk("Texturas exportadas", "Es un paquete de recursos normal: se puede compartir.");
    });

  if (chosen && current)
    return picture.error ? (
      <LoadError message={picture.error} onRetry={() => void picture.reload()} />
    ) : picture.data ? (
      <TextureEditor
        key={`${path}/${chosen}`}
        instance={path}
        version={version}
        texture={chosen}
        title={textureName(names, chosen)}
        data={picture.data}
        running={running.some((g) => g.instanceId === current.id)}
        onBack={() => go(null)}
        onSaved={() => void list.reload()}
      />
    ) : (
      <Skeleton rows={1} className="h-96" />
    );
  return (
    <div className="space-y-6">
      <Topbar
        title="Texturas"
        subtitle="Redibuja cualquier bloque, objeto o criatura del juego. Siempre puedes volver a la original."
        actions={
          current && (
            <>
              <InstancePicker rows={rows} current={current} onSelect={select} />
              {changed.size > 0 && (
                <button type="button" className="btn" onClick={() => void exportPack()}>
                  <IconDownload width={14} height={14} /> Exportar
                </button>
              )}
            </>
          )
        }
      />
      <PersonalizeTabs value="/textures" />
      {list.data && changed.size > 0 && !list.data.active && <PackOff instance={path} folder="metta-texturas" running={running.some((g) => g.instanceId === current?.id)} onDone={() => void list.reload()} />}
      {loaded && !current ? (
        <Empty title="Primero crea una instancia" action={<button type="button" className="btn-gold" onClick={() => nav("/create")}>Crear instancia</button>} />
      ) : list.error ? (
        <LoadError message={list.error} onRetry={() => void list.reload()} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <input className="field !w-64" type="search" placeholder="Buscar: diamante, vaca, hierba…" aria-label="Buscar una textura" value={text} onChange={(e) => setText(e.target.value)} />
            <div className="chips">
              {[...(changed.size ? [{ id: "changed", label: `Las tuyas (${changed.size})` }] : []), ...FOLDERS].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={cx("chip", f.id === folder && !(query.trim() && folder !== "changed") && "on")}
                  aria-pressed={f.id === folder}
                  onClick={() => {
                    setText("");
                    setFolder(f.id);
                  }}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
          {!list.data ? (
            <Skeleton rows={4} className="h-24" />
          ) : found.length ? (
            <>
              <ul className="texture-grid">
                {page.map((t) => (
                  <li key={t}>
                    <button type="button" onClick={() => go(t)} title={t}>
                      <span>{thumbs[t] && <img src={thumbs[t]} alt="" loading="lazy" />}</span>
                      {textureName(names, t)}
                      {changed.has(t) && <em>Cambiada</em>}
                    </button>
                  </li>
                ))}
              </ul>
              {found.length > shown && (
                <button type="button" className="btn mx-auto flex" onClick={() => setShown(shown + PAGE)}>
                  Ver más ({found.length - shown})
                </button>
              )}
            </>
          ) : (
            <Empty title={folder === "changed" ? "No queda ninguna textura cambiada" : "Ninguna textura se llama así"} />
          )}
        </>
      )}
    </div>
  );
}
