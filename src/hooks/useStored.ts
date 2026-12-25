import { useCallback, useState } from "react";

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    const value = raw === null ? fallback : (JSON.parse(raw) as T);
    return Array.isArray(fallback) === Array.isArray(value) && typeof value === typeof fallback ? value : fallback;
  } catch {
    return fallback;
  }
}

/** Como `useState`, pero se recuerda al volver a abrir la app. */
export function useStored<T>(key: string, fallback: T): [T, (next: T | ((old: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => read(key, fallback));
  const update = useCallback(
    (next: T | ((old: T) => T)) =>
      setValue((old) => {
        const result = typeof next === "function" ? (next as (old: T) => T)(old) : next;
        try {
          localStorage.setItem(key, JSON.stringify(result));
        } catch {
          /* sin sitio: vale mientras la app siga abierta */
        }
        return result;
      }),
    [key],
  );
  return [value, update];
}
