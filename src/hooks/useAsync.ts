import { useCallback, useEffect, useRef, useState, type DependencyList } from "react";

export interface AsyncState<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  reload: () => Promise<void>;
  setData: (update: (prev: T | null) => T | null) => void;
}

export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Carga datos y descarta las respuestas que llegan tarde: si cambian las
 * dependencias, el resultado de la consulta anterior ya no pinta nada.
 */
export function useAsync<T>(load: () => Promise<T>, deps: DependencyList): AsyncState<T> {
  const [data, setState] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const turn = useRef(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const fetcher = useCallback(load, deps);
  const reload = useCallback(async () => {
    const mine = ++turn.current;
    setLoading(true);
    try {
      const next = await fetcher();
      if (mine !== turn.current) return;
      setState(next);
      setError(null);
    } catch (e) {
      if (mine === turn.current) setError(errorText(e));
    } finally {
      if (mine === turn.current) setLoading(false);
    }
  }, [fetcher]);
  useEffect(() => {
    setState(null);
    void reload();
    return () => {
      turn.current++;
    };
  }, [reload]);
  const setData = useCallback((update: (prev: T | null) => T | null) => setState(update), []);
  return { data, error, loading, reload, setData };
}

/** Valor que se estabiliza `ms` después del último cambio (búsquedas). */
export function useDebounced<T>(value: T, ms = 300): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const t = window.setTimeout(() => setSettled(value), ms);
    return () => window.clearTimeout(t);
  }, [value, ms]);
  return settled;
}
