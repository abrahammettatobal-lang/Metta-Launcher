import { useCallback, useEffect, useRef, useState } from "react";
import { toastWarn } from "../utils/tap";
import { errorText } from "./useAsync";

export type SaveState = "saved" | "dirty" | "bad";
export const SAVE_TEXT: Record<SaveState, string> = { saved: "Guardado", dirty: "Guardando…", bad: "Sin guardar" };

/** Guarda lo último que se le dé, de uno en uno y en orden. */
export function saveQueue<T>(save: (value: T) => Promise<void>, onState: (s: SaveState, error?: unknown) => void, delay: number) {
  let waiting: { value: T } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let queued = 0;
  let running: Promise<void> = Promise.resolve();
  const settle = (): Promise<void> => {
    clearTimeout(timer);
    const next = waiting;
    waiting = null;
    if (next) {
      queued += 1;
      running = running.then(async () => {
        let error: unknown;
        const ok = await save(next.value).then(() => true, (e: unknown) => ((error = e), false));
        queued -= 1;
        const more = waiting !== null || queued > 0;
        if (!ok) onState(more ? "dirty" : "bad", error);
        else if (!more) onState("saved");
      });
    }
    return running;
  };
  return {
    settle,
    touch(value: T) {
      waiting = { value };
      onState("dirty");
      clearTimeout(timer);
      timer = setTimeout(() => void settle(), delay);
    },
  };
}

/** Guarda solo, un momento después del último cambio, y siempre al salir de la pantalla. */
export function useAutosave<T>(save: (value: T) => Promise<void>, delay = 600) {
  const [state, setState] = useState<SaveState>("saved");
  const latest = useRef(save);
  latest.current = save;
  const [queue] = useState(() =>
    saveQueue<T>(
      (v) => latest.current(v),
      (s, error) => {
        setState(s);
        if (error !== undefined) toastWarn("No se guardó", errorText(error));
      },
      delay,
    ),
  );
  useEffect(() => () => void queue.settle(), [queue]);
  return { state, touch: useCallback(queue.touch, [queue]), settle: useCallback(queue.settle, [queue]) };
}
