import { useNavigate, useSearchParams } from "react-router-dom";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { blueprintConvert, blueprintDelete, blueprintImport, blueprintList, blueprintOpen, type BlueprintFormat } from "../services/api/blueprints";
import { origin } from "../services/blueprint/plan";
import type { InstanceRow } from "../services/bridge";
import { useAsync } from "../hooks/useAsync";
import { useInstances } from "../hooks/useInstances";
import { PlanView } from "../components/blueprint/PlanView";
import { ask } from "../ui/dialogs/ask";
import { Empty } from "../ui/Empty";
import { InstancePicker } from "../ui/InstancePicker";
import { Menu } from "../ui/Menu";
import { LoadError, Notice, Skeleton } from "../ui/Status";
import { Topbar } from "../ui/Topbar";
import { IconArrowLeft, IconBlueprint, IconUpload } from "../ui/icons";
import { formatBytes, relativeTime } from "../utils/format";
import { fullPath } from "../utils/full-path";
import { tap, toastOk } from "../utils/tap";
import "../styles/map.css";
import "../styles/player.css";
import "../styles/blueprint.css";
import { t } from "../i18n";

const FORMATS: { value: BlueprintFormat; label: string }[] = [
  { value: "litematic", label: "Guardar para Litematica" },
  { value: "schem", label: "Guardar para WorldEdit" },
];

export function BlueprintsPage() {
  const nav = useNavigate();
  const { rows, current, select, loaded } = useInstances();
  const [params, setParams] = useSearchParams();
  const file = params.get("f");
  const path = current?.instancePath;
  const { data, error, reload } = useAsync(async () => (path ? blueprintList(path) : null), [path]);
  const open = (f: string | null) => setParams((p) => (f ? p.set("f", f) : p.delete("f"), p));
  const add = () =>
    tap("Añadir plano", async () => {
      if (!path) return;
      const source = await openDialog({ filters: [{ name: t("Planos"), extensions: ["litematic", "schem", "schematic", "nbt"] }] });
      if (typeof source !== "string") return;
      const added = await blueprintImport(path, source);
      await reload();
      open(added);
    });
  if (file && current) return <Detail key={current.id + file} instance={current} file={file} onBack={() => open(null)} onOpen={open} onChange={reload} />;
  return (
    <div className="space-y-5">
      <Topbar
        title="Planos"
        subtitle="Construcciones de Litematica, WorldEdit y bloques de estructura: míralas por capas y con su lista de materiales."
        actions={
          <>
            <InstancePicker rows={rows} current={current} onSelect={select} />
            <button type="button" className="btn-gold" disabled={!path} onClick={() => void add()}>
              <IconUpload width={14} height={14} /> Añadir
            </button>
          </>
        }
      />
      {loaded && !current ? (
        <Empty
          title="Primero crea una instancia"
          action={
            <button type="button" className="btn-gold" onClick={() => nav("/create")}>
              Crear instancia
            </button>
          }
        />
      ) : error ? (
        <LoadError message={error} onRetry={() => void reload()} />
      ) : !data ? (
        <Skeleton rows={3} />
      ) : !data.length ? (
        <Empty
          icon={<IconBlueprint width={22} height={22} />}
          title="Aquí no hay planos"
          description="Añade un archivo descargado, o copia una construcción de tus mundos: abre su mapa, haz clic en una esquina y elige «Copiar como plano»."
          action={
            <button type="button" className="btn" onClick={() => nav("/worlds")}>
              Ver mundos
            </button>
          }
        />
      ) : (
        <ul className="plan-list">
          {data.map((b) => (
            <li key={b.file}>
              <button type="button" onClick={() => open(b.file)}>
                <IconBlueprint width={20} height={20} />
                <span>
                  <b translate="no">{b.name}</b>
                  <small>{origin(b.file)}</small>
                </span>
                <small className="num">
                  {formatBytes(b.sizeBytes)}
                  {b.modified && ` · ${relativeTime(b.modified)}`}
                </small>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface DetailProps {
  instance: InstanceRow;
  file: string;
  onBack: () => void;
  onOpen: (file: string) => void;
  onChange: () => Promise<void>;
}

function Detail({ instance, file, onBack, onOpen, onChange }: DetailProps) {
  const path = instance.instancePath;
  const { data, error, reload } = useAsync(() => blueprintOpen(path, file), [path, file]);
  const convert = (format: BlueprintFormat) =>
    tap("Guardar el plano", async () => {
      const made = await blueprintConvert(path, file, format);
      await onChange();
      onOpen(made);
      toastOk("Plano guardado", made);
    });
  const remove = async () => {
    const yes = await ask.confirm({ title: `¿Borrar «${data?.name ?? file.split("/").pop()}»?`, message: "Va a la papelera del launcher: puedes recuperarlo desde Almacenamiento.", confirmLabel: "Borrar", danger: true });
    if (!yes) return;
    await tap("Borrar plano", async () => {
      await blueprintDelete(path, file);
      await onChange();
      onBack();
    });
  };
  return (
    <div className="map-page">
      <div className="map-head">
        <button type="button" className="btn-ghost" aria-label="Volver" onClick={onBack}>
          <IconArrowLeft width={16} height={16} />
        </button>
        <h1>{data?.name ?? file.split("/").pop()}</h1>
        <Menu
          label="Más opciones"
          items={[
            ...FORMATS.filter((f) => !file.endsWith(`.${f.value}`)).map((f) => ({ label: f.label, disabled: !data?.convertible, onSelect: () => void convert(f.value) })),
            { label: "Mostrar en la carpeta", onSelect: () => void tap("Abrir carpeta", async () => revealItemInDir(await fullPath(`${path}/${file}`))) },
            null,
            { label: "Borrar", danger: true, onSelect: () => void remove() },
          ]}
        />
      </div>
      {data && !data.convertible && <Notice>Es de antes de la 1.13: puedes verlo aquí, pero no pasarlo a los formatos de ahora.</Notice>}
      {error ? <LoadError message={error} onRetry={() => void reload()} /> : !data ? <Skeleton rows={1} className="map-skeleton" /> : <PlanView instancePath={path} file={file} info={data} />}
    </div>
  );
}
