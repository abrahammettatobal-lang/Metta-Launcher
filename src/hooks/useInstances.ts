import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { instancesList, type InstanceRow } from "../services/bridge";
import { errorText } from "./useAsync";

const KEY = "metta.selectedInstance";

/**
 * Instancias y la elegida. La elección se comparte con Inicio y viaja en la URL
 * (`?i=…`) cuando se llega desde un enlace.
 */
export function useInstances(filter?: (row: InstanceRow) => boolean) {
  const [rows, setRows] = useState<InstanceRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [params, setParams] = useSearchParams();
  const wanted = params.get("i");
  const [picked, setPicked] = useState(() => wanted ?? localStorage.getItem(KEY) ?? "");
  const reload = useCallback(async () => {
    try {
      setRows(await instancesList());
      setError(null);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoaded(true);
    }
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);
  useEffect(() => {
    if (wanted) setPicked(wanted);
  }, [wanted]);
  const select = useCallback(
    (id: string) => {
      setPicked(id);
      localStorage.setItem(KEY, id);
      setParams(
        (prev) => {
          prev.delete("i");
          return prev;
        },
        { replace: true },
      );
    },
    [setParams],
  );
  const usable = filter ? rows.filter(filter) : rows;
  const current = usable.find((r) => r.id === picked) ?? usable[0] ?? null;
  return { rows: usable, current, select, loaded, error, reload };
}

export const isModded = (row: InstanceRow) => ["fabric", "forge", "neoforge"].includes(row.loaderType);
