import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { packsList } from "../../services/api/content";
import { logFileRead, logFilesList, optionsRead } from "../../services/api/library";
import { machine, type InstanceRow } from "../../services/bridge";
import { listMods } from "../../services/modsService";
import { applyPlan, revertPlan, type Undo } from "../../services/performance/apply";
import { GOALS, makePlan, suggestedGoal, type Facts, type Goal } from "../../services/performance/plan";
import { gigas, readSigns, signsText } from "../../services/performance/signs";
import { useAsync } from "../../hooks/useAsync";
import { useStored } from "../../hooks/useStored";
import { ask } from "../../ui/dialogs/ask";
import { Card } from "../../ui/Card";
import { cx } from "../../ui/cx";
import { IconRefresh } from "../../ui/icons";
import { LoadError, Notice, Skeleton } from "../../ui/Status";
import { relativeTime } from "../../utils/format";
import { tap, toastOk, toastWarn } from "../../utils/tap";

const GAIN = { 3: "Se nota mucho", 2: "Se nota", 1: "Ayuda un poco" } as const;

interface Props {
  row: InstanceRow;
  java: number | null;
  locked: boolean;
  /** Hay cambios sin guardar en las otras pestañas. */
  dirty: boolean;
  onChanged: () => Promise<void>;
}

/** «Que vaya más fluido»: propone cambios, los aplica y sabe deshacerlos. */
export function PerformancePanel({ row, java, locked, dirty, onChanged }: Props) {
  const nav = useNavigate();
  const { data, error, reload } = useAsync(async () => {
    const [pc, options, mods, shaders, logs] = await Promise.all([
      machine(),
      optionsRead(row.instancePath),
      row.loaderType === "vanilla" ? [] : listMods(row.instancePath).catch(() => []),
      packsList(row.instancePath, "shader").catch(() => []),
      logFilesList(row.instancePath).catch(() => []),
    ]);
    const latest = logs.find((l) => l.kind === "log" && l.fileName === "latest.log");
    const log = latest ? await logFileRead(row.instancePath, "log", latest.fileName).catch(() => "") : "";
    const shader = shaders.find((s) => s.enabled)?.fileName ?? null;
    const facts: Facts = {
      row,
      options,
      mods: mods.map((m) => ({ id: m.metadata?.modId ?? "", fileName: m.fileName, enabled: m.enabled })),
      memoryMb: pc.memoryMb,
      cores: pc.cores,
      java,
      signs: log ? readSigns(log) : null,
      shaders: !!shader,
    };
    return { facts, shader };
  }, [row, java]);
  const [undo, setUndo] = useStored<Undo[]>(`metta.fluido.${row.id}`, []);
  const lastUndo = undo.at(-1);
  const [picked, setPicked] = useState<Goal | null>(null);
  const [flipped, setFlipped] = useState<Set<string>>(new Set());
  const [progress, setProgress] = useState<string | null>(null);
  const goal = picked ?? (data ? suggestedGoal(data.facts.memoryMb, data.facts.cores) : "balanced");
  const plan = useMemo(() => (data ? makePlan(data.facts, goal) : null), [data, goal]);
  useEffect(() => setFlipped(new Set()), [goal]);

  if (error) return <LoadError message={error} onRetry={() => void reload()} />;
  if (!data || !plan) return <Skeleton rows={3} className="h-28" />;
  const chosen = plan.improvements.filter((i) => i.on !== flipped.has(i.id));
  const { memoryMb, cores, signs } = data.facts;
  const blocked = locked || dirty || progress !== null;

  const run = (label: string, work: () => Promise<void>) => {
    setProgress(`${label}…`);
    void tap(label, work).finally(() => {
      setProgress(null);
      setFlipped(new Set());
      void onChanged().then(reload);
    });
  };
  const apply = () =>
    run("Aplicar mejoras", async () => {
      const result = await applyPlan(row.id, chosen, data.shader, setProgress);
      if (result.undo.titles.length) {
        setUndo((old) => [...old, result.undo]);
        toastOk(result.undo.titles.length === 1 ? "Una mejora aplicada" : `${result.undo.titles.length} mejoras aplicadas`);
      }
      if (result.failed.length) toastWarn("Algo no se pudo aplicar", result.failed.join("\n"));
    });
  const back = async (last: Undo) => {
    if (!(await ask.confirm({ title: "¿Dejarlo como estaba?", message: `Se deshace: ${last.titles.join(", ").toLowerCase()}. Los mods instalados van a la papelera.`, confirmLabel: "Deshacer" }))) return;
    run("Deshacer mejoras", async () => {
      const failed = await revertPlan(row.id, last);
      setUndo((old) => old.slice(0, -1));
      if (failed.length) toastWarn("Algo no se pudo deshacer", failed.join("\n"));
      else toastOk("Todo como estaba");
    });
  };

  return (
    <div className="space-y-4">
      {locked && <Notice tone="warn">Cierra el juego para aplicar mejoras.</Notice>}
      {dirty && <Notice tone="warn">Guarda primero los cambios de las otras pestañas.</Notice>}
      <Card title="¿Qué prefieres?">
        <div className="grid gap-3 sm:grid-cols-3">
          {GOALS.map((g) => (
            <button key={g.id} type="button" className={cx("option-card", g.id === goal && "on")} aria-pressed={g.id === goal} onClick={() => setPicked(g.id)}>
              <b>{g.label}</b>
              <span>{g.description}</span>
            </button>
          ))}
        </div>
        <p className="mt-4 text-[13px] text-ink-muted">
          {[memoryMb && `Tu equipo tiene ${gigas(memoryMb)} de memoria`, cores && `${cores} núcleos`].filter(Boolean).join(" y ")}
          {(memoryMb || cores) && ". "}
          {signs && `Última partida: ${signsText(signs).toLowerCase()}`}
        </p>
      </Card>
      {lastUndo && (
        <Notice>
          <span className="flex flex-wrap items-center justify-between gap-3">
            <span>
              {lastUndo.titles.length === 1 ? "Una mejora aplicada" : `${lastUndo.titles.length} mejoras aplicadas`} {relativeTime(lastUndo.when)}.
            </span>
            <button type="button" className="btn" disabled={blocked} onClick={() => void back(lastUndo)}>
              <IconRefresh width={14} height={14} /> Dejarlo como estaba
            </button>
          </span>
        </Notice>
      )}
      <Card
        title={plan.improvements.length ? "Lo que se puede mejorar" : "No hay nada que mejorar"}
        action={
          plan.improvements.length > 0 && (
            <button type="button" className="btn-gold" disabled={blocked || !chosen.length} onClick={apply}>
              {progress ?? (chosen.length ? `Aplicar ${chosen.length}` : "Aplicar")}
            </button>
          )
        }
      >
        {plan.improvements.length ? (
          <fieldset disabled={blocked}>
            <ul className="perf-list">
              {plan.improvements.map((i) => (
                <li key={i.id}>
                  <label>
                    <input
                      type="checkbox"
                      checked={i.on !== flipped.has(i.id)}
                      onChange={() =>
                        setFlipped((old) => {
                          const next = new Set(old);
                          if (!next.delete(i.id)) next.add(i.id);
                          return next;
                        })
                      }
                    />
                    <span>
                      <b>{i.title}</b>
                      <small>
                        {i.why}
                        {i.cost && ` A cambio: ${i.cost.charAt(0).toLowerCase()}${i.cost.slice(1)}`}
                      </small>
                    </span>
                    <em>{GAIN[i.gain]}</em>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
        ) : (
          <p className="text-[13px] text-ink-muted">Esta instancia ya está preparada para ir fluida con lo que has elegido.</p>
        )}
      </Card>
      {plan.notes.map((n) => (
        <Notice key={n}>
          {n}{" "}
          {n.includes("Fabric") && (
            <button type="button" className="link" onClick={() => nav("/create")}>
              Crear una de Fabric
            </button>
          )}
        </Notice>
      ))}
    </div>
  );
}
