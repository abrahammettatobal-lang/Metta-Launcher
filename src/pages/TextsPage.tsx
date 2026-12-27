import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { save as saveDialog } from "@tauri-apps/plugin-dialog";
import { textExport, textList, textResetAll, type TextList } from "../services/api/texts";
import { useRunningGames } from "../services/runningGames";
import { findTexts, prepareTexts, TEXT_GROUPS, type TextGroup } from "../services/texts/texts";
import { Rich } from "../components/texts/Rich";
import { SplashEditor } from "../components/texts/SplashEditor";
import { TextDialog } from "../components/texts/TextDialog";
import { PackOff } from "../components/textures/PackOff";
import { PersonalizeTabs } from "../components/textures/PersonalizeTabs";
import { useAsync } from "../hooks/useAsync";
import { useInstances } from "../hooks/useInstances";
import { cx } from "../ui/cx";
import { ask } from "../ui/dialogs/ask";
import { Empty } from "../ui/Empty";
import { IconDownload } from "../ui/icons";
import { InstancePicker } from "../ui/InstancePicker";
import { Menu } from "../ui/Menu";
import { LoadError, Skeleton } from "../ui/Status";
import { Topbar } from "../ui/Topbar";
import { tap, toastOk } from "../utils/tap";
import "../styles/personalize.css";
import { t } from "../i18n";

const PAGE = 100;
type Shown = TextGroup | "splashes" | "changed";

export function TextsPage() {
  const nav = useNavigate();
  const { rows, current, select, loaded } = useInstances();
  const running = useRunningGames().some((g) => g.instanceId === current?.id);
  const path = current?.instancePath ?? "";
  const version = current?.minecraftVersion ?? "";
  const { data, error, reload } = useAsync(async () => (path ? textList(path, version) : null), [path, version]);
  const changed = data ? data.texts.filter((t) => t.own !== null).length + data.splashes.own.length : 0;

  const exportPack = () =>
    tap("Exportar textos", async () => {
      const dest = await saveDialog({ defaultPath: "mis-textos.zip", filters: [{ name: t("Paquete de recursos"), extensions: ["zip"] }] });
      if (!dest) return;
      await textExport(path, dest);
      toastOk("Textos exportados", "Es un paquete de recursos normal: se puede compartir.");
    });
  const resetAll = async () => {
    if (!(await ask.confirm({ title: "¿Volver a los textos originales?", message: "Se borran todos tus textos y frases de esta instancia, en todos los idiomas.", confirmLabel: "Borrarlos", danger: true }))) return;
    await tap("Quitar los cambios", () => textResetAll(path).then(reload));
  };
  return (
    <div className="space-y-6">
      <Topbar
        title="Textos"
        subtitle="Cambia lo que dice el juego: nombres de objetos, menús, muertes… y la frase del título."
        actions={
          current && (
            <>
              <InstancePicker rows={rows} current={current} onSelect={select} />
              {changed > 0 && (
                <Menu
                  label="Más opciones"
                  items={[
                    { label: "Exportar como paquete", icon: <IconDownload width={14} height={14} />, onSelect: () => void exportPack() },
                    { label: "Quitar todos los cambios", danger: true, onSelect: () => void resetAll() },
                  ]}
                />
              )}
            </>
          )
        }
      />
      <PersonalizeTabs value="/texts" />
      {loaded && !current ? (
        <Empty title="Primero crea una instancia" action={<button type="button" className="btn-gold" onClick={() => nav("/create")}>Crear instancia</button>} />
      ) : error ? (
        <LoadError message={error} onRetry={() => void reload()} />
      ) : !data ? (
        <Skeleton rows={6} className="h-14" />
      ) : (
        <>
          {changed > 0 && !data.active && <PackOff instance={path} folder="metta-textos" running={running} onDone={() => void reload()} />}
          <Texts key={path} instance={path} version={version} data={data} running={running} reload={reload} />
        </>
      )}
    </div>
  );
}

function Texts({ instance, version, data, running, reload }: { instance: string; version: string; data: TextList; running: boolean; reload: () => Promise<void> }) {
  const [params, setParams] = useSearchParams();
  const [group, setGroup] = useState<Shown>("menu");
  const [text, setText] = useState("");
  const query = useDeferredValue(text);
  const [shown, setShown] = useState(PAGE);
  const all = useMemo(() => prepareTexts(data.texts), [data.texts]);
  const mine = useMemo(() => all.filter((t) => t.own !== null), [all]);
  const searching = !!query.trim();
  const found = useMemo(() => (searching ? findTexts(all, query) : group === "changed" ? mine : all.filter((t) => t.group === group)), [all, mine, query, searching, group]);
  useEffect(() => setShown(PAGE), [query, group]);
  const editing = data.texts.find((t) => t.key === params.get("t"));
  const edit = (key: string | null) =>
    setParams((p) => {
      if (key) p.set("t", key);
      else p.delete("t");
      return p;
    });
  const chips: { id: Shown; label: string }[] = [...(mine.length ? [{ id: "changed" as const, label: `Los tuyos (${mine.length})` }] : []), { id: "splashes", label: "Frase del título" }, ...TEXT_GROUPS];
  return (
    <>
      <div className="space-y-3">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2">
          <input className="field !w-80" type="search" placeholder="Escribe lo que pone en el juego…" aria-label="Buscar un texto" value={text} onChange={(e) => setText(e.target.value)} />
          <span className="text-[12.5px] text-ink-muted">Idioma de esta instancia: {data.language}.</span>
        </div>
        <div className="chips">
          {chips.map((c) => (
            <button
              key={c.id}
              type="button"
              className={cx("chip", c.id === group && !searching && "on")}
              aria-pressed={c.id === group && !searching}
              onClick={() => {
                setText("");
                setGroup(c.id);
              }}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>
      {group === "splashes" && !searching ? (
        <SplashEditor instance={instance} version={version} saved={data.splashes} factory={data.factory} onSaved={() => void reload()} />
      ) : found.length ? (
        <>
          <ul className="text-list">
            {found.slice(0, shown).map((t) => (
              <li key={t.key}>
                <button type="button" title={t.key} onClick={() => edit(t.key)}>
                  <span>
                    <Rich text={t.own ?? t.original} />
                  </span>
                  {t.own !== null && <small>Antes: {t.original}</small>}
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
        <Empty title="Ningún texto dice eso" description="Prueba con menos palabras. Los textos de los mods no salen aquí." />
      )}
      {editing && <TextDialog key={editing.key} instance={instance} version={version} text={editing} running={running} onClose={() => edit(null)} onSaved={() => void reload()} />}
    </>
  );
}
