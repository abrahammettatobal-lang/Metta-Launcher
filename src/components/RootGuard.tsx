import { useCallback, useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { launcherSetRoot, rootProblem, rootRecreate } from "../services/bridge";
import { ask } from "../ui/dialogs/ask";
import { Notice } from "../ui/Status";
import { tap } from "../utils/tap";

/** Avisa cuando la carpeta del launcher no está, por ejemplo en un disco sin conectar. */
export function RootGuard() {
  const [problem, setProblem] = useState<string | null>(null);
  const check = useCallback(async () => setProblem(await rootProblem().catch(() => null)), []);
  useEffect(() => void check(), [check]);
  if (!problem) return null;
  // Todas las pantallas parten de esa carpeta: es más seguro empezar de nuevo que repasar cada una.
  const restart = () => window.location.reload();
  const retry = async () => {
    const still = await rootProblem().catch(() => problem);
    if (still) setProblem(still);
    else restart();
  };
  const move = () =>
    tap("Cambiar la carpeta", async () => {
      const to = await open({ directory: true });
      if (typeof to !== "string") return;
      await launcherSetRoot(to);
      restart();
    });
  const recreate = async () => {
    const yes = await ask.confirm({
      title: "¿Empezar con la carpeta vacía?",
      message: "Hazlo solo si la carpeta ya no existe. Si está en un disco sin conectar, tus instancias dejarán de verse hasta que vuelvas a elegir esa carpeta con el disco puesto.",
      confirmLabel: "Empezar de cero",
      danger: true,
    });
    if (yes) await tap("Crear la carpeta", async () => rootRecreate().then(restart));
  };
  return (
    <div className="mb-6" role="alert">
      <Notice tone="bad">
        <span className="flex w-full flex-wrap items-center justify-between gap-3">
          <span className="min-w-[260px] flex-1">{problem}</span>
          <span className="flex flex-wrap gap-2">
            <button type="button" className="btn" onClick={() => void retry()}>
              Reintentar
            </button>
            <button type="button" className="btn-ghost" onClick={() => void move()}>
              Elegir otra carpeta
            </button>
            <button type="button" className="btn-ghost" onClick={() => void recreate()}>
              Empezar de cero
            </button>
          </span>
        </span>
      </Notice>
    </div>
  );
}
