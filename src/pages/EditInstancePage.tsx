import { useEffect, useState } from "react";
import { useBlocker, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { open } from "@tauri-apps/plugin-dialog";
import { instanceGet, instanceSave, javaDetect, recommendedJava, type InstanceRow, systemMemory } from "../services/bridge";
import { applyPreset, JVM_PRESETS, jvmWarnings, matchPreset } from "../services/minecraft/jvmPresets";
import { parseResolution } from "../services/minecraft/launchArgs";
import { suggestedMemory } from "../services/minecraft/memory";
import { useRunningGames } from "../services/runningGames";
import { GameOptions } from "../components/instances/GameOptions";
import { PerformancePanel } from "../components/instances/PerformancePanel";
import { MemorySlider } from "../components/instances/MemorySlider";
import { PackPanel } from "../components/instances/PackPanel";
import { RepairPanel } from "../components/instances/RepairPanel";
import { useAsync } from "../hooks/useAsync";
import { isModded } from "../hooks/useInstances";
import { ask } from "../ui/dialogs/ask";
import { Card } from "../ui/Card";
import { Empty } from "../ui/Empty";
import { Field, FieldSelect, FieldTextarea } from "../ui/Field";
import { LoadError, Notice, Skeleton } from "../ui/Status";
import { Tabs } from "../ui/Tabs";
import { Topbar } from "../ui/Topbar";
import { cx } from "../ui/cx";
import { loaderLabel } from "../utils/format";
import { tap, toastOk } from "../utils/tap";

type Tab = "general" | "fluido" | "modpack" | "juego" | "java" | "mantenimiento";

const RESOLUTIONS = ["1280x720", "1600x900", "1920x1080", "2560x1440"];

/** Primer problema que impediría guardar, o `null`. */
export function instanceProblem(row: Pick<InstanceRow, "name" | "minRamMb" | "maxRamMb" | "gameResolution">): string | null {
  if (!row.name.trim()) return "Escribe el nombre de la instancia.";
  if (!Number.isInteger(row.minRamMb) || !Number.isInteger(row.maxRamMb) || row.minRamMb < 1 || row.maxRamMb < row.minRamMb)
    return "Comprueba la memoria.";
  if (row.gameResolution?.trim() && !parseResolution(row.gameResolution))
    return "El tamaño de la ventana se escribe así: 1920x1080.";
  return null;
}

export function EditInstancePage() {
  const { id = "" } = useParams<{ id: string }>();
  const nav = useNavigate();
  const { data, error, loading, reload } = useAsync(async () => {
    const row = await instanceGet(id);
    const java = row ? await recommendedJava(row.minecraftVersion).catch(() => null) : null;
    return { row, java };
  }, [id]);
  if (error) return <LoadError message={error} onRetry={() => void reload()} />;
  if (!data) return loading ? <Skeleton rows={3} className="h-40" /> : null;
  if (!data.row)
    return (
      <Empty
        title="Esta instancia ya no existe"
        action={
          <button type="button" className="btn" onClick={() => nav("/instances")}>
            Ver mis instancias
          </button>
        }
      />
    );
  return <Editor key={id} saved={data.row} java={data.java} />;
}

function Editor({ saved, java }: { saved: InstanceRow; java: number | null }) {
  const nav = useNavigate();
  const wanted = useSearchParams()[0].get("tab");
  const [stored, setStored] = useState(saved);
  const [row, setRow] = useState(saved);
  const [tab, setTab] = useState<Tab>(() => (wanted === "fluido" || wanted === "modpack" ? wanted : "general"));
  const { data: javas } = useAsync(javaDetect, []);
  const { data: total } = useAsync(systemMemory, []);
  const locked = useRunningGames().some((g) => g.instanceId === row.id);
  const dirty = JSON.stringify(row) !== JSON.stringify(stored);
  const problem = instanceProblem(row);
  const set = (change: Partial<InstanceRow>) => setRow((prev) => ({ ...prev, ...change }));

  const save = () =>
    tap("Guardar la instancia", async () => {
      if (problem) throw new Error(problem);
      const next = {
        ...row,
        name: row.name.trim(),
        gameResolution: row.gameResolution?.replace(/\s/g, "").replace("×", "x") || null,
        // Se conserva lo que haya cambiado mientras se editaba, como la última partida.
        lastPlayedAt: (await instanceGet(row.id))?.lastPlayedAt ?? row.lastPlayedAt,
        updatedAt: new Date().toISOString(),
      };
      await instanceSave(next);
      setRow(next);
      setStored(next);
      toastOk("Instancia guardada", next.name);
    });

  /** Otra parte de la pantalla ha guardado la instancia. */
  const refresh = async () => {
    const next = await instanceGet(row.id);
    if (!next) return;
    setStored(next);
    setRow(next);
  };

  useLeaveGuard(dirty);

  return (
    <div className="space-y-5">
      <Topbar
        title={stored.name}
        subtitle={`${loaderLabel(row.loaderType)} ${row.loaderVersion} · Minecraft ${row.minecraftVersion}`}
        actions={
          <>
            <button type="button" className="btn" onClick={() => nav("/instances")}>
              Volver
            </button>
            <button type="button" className="btn-gold" disabled={!dirty} onClick={() => void save()}>
              {dirty ? "Guardar" : "Guardado"}
            </button>
          </>
        }
      />
      <Tabs<Tab>
        label="Secciones de la instancia"
        value={tab}
        onChange={setTab}
        items={[
          { value: "general", label: "General" },
          { value: "fluido", label: "Que vaya más fluido" },
          { value: "juego", label: "Ajustes del juego" },
          ...(isModded(row) ? [{ value: "modpack" as const, label: "Modpack" }] : []),
          { value: "java", label: "Java" },
          { value: "mantenimiento", label: "Mantenimiento" },
        ]}
      />
      {locked && tab !== "juego" && tab !== "fluido" && tab !== "modpack" && tab !== "mantenimiento" && <Notice>El juego está abierto. Los cambios se aplicarán la próxima vez que lo abras.</Notice>}
      {tab === "general" && <General row={row} total={total} set={set} />}
      {tab === "fluido" && <PerformancePanel row={stored} java={java} locked={locked} dirty={dirty} onChanged={refresh} />}
      {tab === "modpack" && <PackPanel row={stored} locked={locked} dirty={dirty} onChanged={refresh} />}
      {tab === "juego" && <GameOptions instanceId={row.id} instancePath={row.instancePath} combos={/forge/i.test(row.loaderType)} locked={locked} />}
      {tab === "java" && <Java row={row} java={java} javas={javas ?? []} set={set} />}
      {tab === "mantenimiento" && <RepairPanel row={stored} locked={locked} />}
      {dirty && problem && <Notice tone="bad">{problem}</Notice>}
    </div>
  );
}

/** Pregunta antes de salir con cambios sin guardar. */
function useLeaveGuard(dirty: boolean) {
  const blocker = useBlocker(dirty);
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    void ask
      .confirm({ title: "¿Salir sin guardar?", message: "Perderás los cambios de esta instancia.", confirmLabel: "Salir", danger: true })
      .then((yes) => (yes ? blocker.proceed() : blocker.reset()));
  }, [blocker]);
}

interface SectionProps {
  row: InstanceRow;
  set: (change: Partial<InstanceRow>) => void;
}

function General({ row, total, set }: SectionProps & { total: number | null }) {
  const modded = isModded(row);
  const suggested = suggestedMemory(total, modded);
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Card title="Datos">
        <div className="space-y-4">
          <Field label="Nombre" value={row.name} onChange={(e) => set({ name: e.target.value })} />
          <div>
            <Field
              label="Tamaño de la ventana"
              placeholder="Lo decide Minecraft"
              value={row.gameResolution ?? ""}
              onChange={(e) => set({ gameResolution: e.target.value || null })}
            />
            <div className="chips mt-2.5">
              {RESOLUTIONS.map((r) => (
                <button key={r} type="button" className={cx("chip", row.gameResolution === r && "on")} onClick={() => set({ gameResolution: r })}>
                  {r.replace("x", " × ")}
                </button>
              ))}
              {row.gameResolution && (
                <button type="button" className="chip" onClick={() => set({ gameResolution: null })}>
                  Automático
                </button>
              )}
            </div>
          </div>
          {row.loaderType === "custom" && (
            <div className="space-y-2.5">
              <Field
                label="Archivo client.jar"
                placeholder="shared/versions/26.2/26.2.jar"
                hint="Se usa tal cual: no se cambia por el oficial."
                value={row.customClientJar ?? ""}
                onChange={(e) => set({ customClientJar: e.target.value || null })}
              />
              <button
                type="button"
                className="btn"
                onClick={() =>
                  void tap("Elegir archivo", async () => {
                    const file = await open({ multiple: false, filters: [{ name: "JAR", extensions: ["jar"] }] });
                    if (typeof file === "string") set({ customClientJar: file });
                  })
                }
              >
                Elegir archivo…
              </button>
            </div>
          )}
        </div>
      </Card>
      <Card
        title="Memoria"
        action={
          row.maxRamMb !== suggested && (
            <button
              type="button"
              className="btn-ghost"
              onClick={() => set({ maxRamMb: suggested, minRamMb: Math.min(row.minRamMb, suggested) })}
            >
              Usar lo recomendado
            </button>
          )
        }
      >
        <MemorySlider
          min={row.minRamMb}
          max={row.maxRamMb}
          total={total}
          modded={modded}
          onChange={(minRamMb, maxRamMb) => set({ minRamMb, maxRamMb })}
        />
      </Card>
    </div>
  );
}

function Java({ row, java, javas, set }: SectionProps & { java: number | null; javas: { path: string; version: string | null }[] }) {
  const preset = matchPreset(row.jvmArgs);
  const warnings = jvmWarnings(row.jvmArgs, java);
  // Un Java elegido antes puede no aparecer en la búsqueda (otro disco, un USB…).
  const unknown = row.javaPath && !javas.some((j) => j.path === row.javaPath);
  return (
    <div className="space-y-4">
      <Card title="Versión de Java">
        <FieldSelect
          label={java ? `Minecraft ${row.minecraftVersion} necesita Java ${java}` : "Java de esta instancia"}
          value={row.javaPath ?? ""}
          onChange={(e) => set({ javaPath: e.target.value || null })}
          hint="En automático, el launcher elige el adecuado y lo descarga si falta."
        >
          <option value="">Automático</option>
          {unknown && <option value={row.javaPath!}>{row.javaPath}</option>}
          {javas.map((j) => (
            <option key={j.path} value={j.path}>
              Java {j.version ?? "desconocido"} ({j.path})
            </option>
          ))}
        </FieldSelect>
      </Card>
      <Card title="Rendimiento">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {JVM_PRESETS.map((p) => {
            const tooNew = java !== null && java < p.minJava;
            return (
              <button
                key={p.id}
                type="button"
                className={cx("option-card", preset?.id === p.id && "on")}
                aria-pressed={preset?.id === p.id}
                disabled={tooNew}
                onClick={() => set({ jvmArgs: applyPreset(row.jvmArgs, p) })}
              >
                <b>{p.label}</b>
                <span>{tooNew ? `Necesita Java ${p.minJava} o posterior.` : p.description}</span>
              </button>
            );
          })}
        </div>
      </Card>
      <Card title="Argumentos avanzados">
        <div className="space-y-4">
          <FieldTextarea
            label="Para Java, uno por línea"
            rows={5}
            inputClassName="font-mono text-[12.5px]"
            spellCheck={false}
            value={row.jvmArgs}
            onChange={(e) => set({ jvmArgs: e.target.value })}
          />
          {warnings.map((w) => (
            <Notice key={w} tone="warn">
              {w}
            </Notice>
          ))}
          <FieldTextarea
            label="Para Minecraft, uno por línea"
            rows={3}
            inputClassName="font-mono text-[12.5px]"
            spellCheck={false}
            value={row.gameArgs}
            onChange={(e) => set({ gameArgs: e.target.value })}
          />
        </div>
      </Card>
    </div>
  );
}
