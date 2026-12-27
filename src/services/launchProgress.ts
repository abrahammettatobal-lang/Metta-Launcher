/**
 * Progreso del lanzamiento.
 * Permite a launchInstance enviar a la interfaz los pasos con su progreso.
 */

export type LaunchPhase =
  | "idle"
  | "preparing"
  | "java"
  | "libraries"
  | "assets"
  | "natives"
  | "loader"
  | "starting"
  | "running"
  | "done"
  | "error";

export interface LaunchProgress {
  phase: LaunchPhase;
  label: string;
  /** Progreso total, de 0 a 100. null = indeterminado */
  percent: number | null;
  detail?: string;
  /** Instancia que se prepara. */
  instanceId?: string | null;
}

// ─── LaunchProfiler ──────────────────────────────────────────────────────────

export interface LaunchTiming {
  stage: string;
  startedAt: number;
  endedAt?: number;
  durationMs?: number;
}

class LaunchProfiler {
  private timings: Map<string, LaunchTiming> = new Map();
  private order: string[] = [];

  start(stage: string): void {
    this.timings.set(stage, { stage, startedAt: performance.now() });
    if (!this.order.includes(stage)) this.order.push(stage);
  }

  end(stage: string): void {
    const t = this.timings.get(stage);
    if (!t) return;
    t.endedAt = performance.now();
    t.durationMs = Math.round(t.endedAt - t.startedAt);
  }

  /** Todos los tiempos completados, como líneas de registro. */
  summary(): string[] {
    return this.order
      .map((s) => this.timings.get(s))
      .filter((t): t is LaunchTiming => !!t?.durationMs)
      .map((t) => `[LaunchProfiler] ${t.stage}: ${t.durationMs}ms`);
  }

  reset(): void {
    this.timings.clear();
    this.order = [];
  }

  getAll(): LaunchTiming[] {
    return this.order
      .map((s) => this.timings.get(s))
      .filter((t): t is LaunchTiming => !!t);
  }
}

export const profiler = new LaunchProfiler();

// ─── Progress pub/sub ─────────────────────────────────────────────────────────

type ProgressListener = (p: LaunchProgress) => void;

const listeners = new Set<ProgressListener>();

let _current: LaunchProgress = { phase: "idle", label: "", percent: null };
let _abortFlag = false;
let _target: string | null = null;

export function setLaunchTarget(instanceId: string): void {
  _target = instanceId;
}

const abortListeners = new Set<() => void>();

export function abortLaunch(): void {
  _abortFlag = true;
  abortListeners.forEach((cb) => cb());
}

/** Avisa al cancelar, para detener lo que esté en marcha. Devuelve cómo dejar de escuchar. */
export function onLaunchAbort(cb: () => void): () => void {
  abortListeners.add(cb);
  return () => abortListeners.delete(cb);
}

export function isLaunchAborted(): boolean {
  return _abortFlag;
}

export function resetAbortFlag(): void {
  _abortFlag = false;
}

export function subscribeLaunchProgress(cb: ProgressListener): () => void {
  listeners.add(cb);
  cb(_current); // da el estado actual al momento
  return () => listeners.delete(cb);
}

export function emitLaunchProgress(p: LaunchProgress): void {
  // Los cargadores vuelven a bajar librerías después de los recursos: la barra no retrocede.
  const onward = !["idle", "preparing", "error"].includes(p.phase) && p.percent !== null && p.phase !== "running";
  const percent = onward ? Math.max(p.percent!, _current.percent ?? 0) : p.percent;
  _current = { ...p, percent, instanceId: _target };
  listeners.forEach((cb) => cb(_current));
}

export function resetLaunchProgress(): void {
  profiler.reset();
  emitLaunchProgress({ phase: "idle", label: "", percent: null });
}

// ─── Phase helpers ────────────────────────────────────────────────────────────

export function progressPreparing(detail?: string): void {
  emitLaunchProgress({ phase: "preparing", label: "Preparando…", percent: 2, detail });
}

export function progressJava(detail?: string): void {
  emitLaunchProgress({ phase: "java", label: "Verificando Java…", percent: 5, detail });
}

export function progressLibraries(detail?: string, done?: number, total?: number): void {
  // Orden real: librerías (8–30), nativos (32), recursos (35–85), loader (88).
  let percent = 8;
  if (done !== undefined && total !== undefined && total > 0) {
    percent = 8 + Math.round((done / total) * 22);
  }
  emitLaunchProgress({
    phase: "libraries",
    label: "Descargando librerías…",
    percent,
    detail,
  });
}

export function progressAssets(done: number, total: number, detail?: string): void {
  const pct = total > 0 ? Math.round(35 + (done / total) * 50) : null;
  emitLaunchProgress({
    phase: "assets",
    label: "Descargando recursos…",
    percent: pct,
    detail: detail ?? `${done} / ${total}`,
  });
}

export function progressNatives(detail?: string): void {
  emitLaunchProgress({ phase: "natives", label: "Extrayendo nativos…", percent: 32, detail });
}

export function progressLoader(detail?: string): void {
  emitLaunchProgress({ phase: "loader", label: "Instalando loader…", percent: 88, detail });
}

export function progressStarting(detail?: string): void {
  emitLaunchProgress({ phase: "starting", label: "Iniciando juego…", percent: 96, detail });
}

export function progressRunning(): void {
  emitLaunchProgress({ phase: "running", label: "Juego en ejecución", percent: 100 });
}

export function progressError(detail: string): void {
  emitLaunchProgress({ phase: "error", label: "Error al lanzar", percent: null, detail });
}
