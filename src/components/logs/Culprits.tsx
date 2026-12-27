import { useState } from "react";
import { Link } from "react-router-dom";
import type { InstanceRow } from "../../services/bridge";
import { crashCulprits, type Culprit } from "../../services/api/culprits";
import { setModEnabled } from "../../services/modsService";
import { isModded } from "../../hooks/useInstances";
import { useAsync } from "../../hooks/useAsync";
import { tap, toastOk } from "../../utils/tap";

export const findModLink = (instanceId: string) => `/find-mod?i=${encodeURIComponent(instanceId)}`;

/** Mods de la instancia que salen en el error, con un botón para apagarlos. */
export function Culprits({ instance, text }: { instance: InstanceRow; text: string }) {
  const { data } = useAsync(() => (isModded(instance) ? crashCulprits(instance.instancePath, text) : Promise.resolve([])), [instance.instancePath, text]);
  const [off, setOff] = useState<string[]>([]);
  if (!isModded(instance) || !data) return null;
  const toggle = (c: Culprit) =>
    tap("Cambiar el mod", async () => {
      const enable = off.includes(c.fileName);
      await setModEnabled(instance.instancePath, c.fileName, enable);
      setOff((list) => (enable ? list.filter((f) => f !== c.fileName) : [...list, c.fileName]));
      if (!enable) toastOk(`${c.name} desactivado`, "Vuelve a jugar para comprobar si era él.");
    });
  return (
    <div className="culprits">
      {data.length > 0 && (
        <>
          <h3>{data[0]!.sure ? "El juego señala a:" : "Aparecen en el error:"}</h3>
          <ul>
            {data.map((c) => (
              <li key={c.fileName}>
                <span className="min-w-0">
                  <b translate="no">{c.name}</b>
                  <small translate="no" className="truncate">{c.fileName}</small>
                </span>
                <button type="button" className="btn" aria-label={`${off.includes(c.fileName) ? "Activar" : "Desactivar"} ${c.name}`} onClick={() => void toggle(c)}>
                  {off.includes(c.fileName) ? "Volver a activar" : "Desactivar"}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <p>
        {data.length ? "¿No era ninguno?" : "¿No sabes qué mod es?"} <Link to={findModLink(instance.id)}>Búscalo paso a paso</Link>
      </p>
    </div>
  );
}
