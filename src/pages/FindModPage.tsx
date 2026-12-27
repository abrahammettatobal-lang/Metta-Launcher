import { useState } from "react";
import { Link } from "react-router-dom";
import type { InstanceRow } from "../services/bridge";
import { bisectAnswer, bisectFinish, bisectStart, bisectState, type BisectProgress } from "../services/api/culprits";
import { launchInstance } from "../services/launchInstance";
import { useRunningGames } from "../services/runningGames";
import { useLastCrash } from "../services/lastCrash";
import { useAsync } from "../hooks/useAsync";
import { isModded, useInstances } from "../hooks/useInstances";
import { ask } from "../ui/dialogs/ask";
import { Empty } from "../ui/Empty";
import { IconPlay, IconPuzzle } from "../ui/icons";
import { InstancePicker } from "../ui/InstancePicker";
import { LoadError, Notice, Skeleton } from "../ui/Status";
import { Topbar } from "../ui/Topbar";
import { tap, toastOk } from "../utils/tap";
import "../styles/find-mod.css";

/** Encuentra el mod que hace fallar el juego apagando la mitad cada vez. */
export function FindModPage() {
  const { rows, current, select, loaded, error, reload } = useInstances(isModded);
  return (
    <div className="space-y-6">
      <Topbar
        title="Buscar el mod culpable"
        subtitle="Para cuando el juego falla y no sabes por qué mod. Metta apaga la mitad, tú pruebas y se repite hasta dar con él."
        actions={<InstancePicker rows={rows} current={current} onSelect={select} />}
      />
      {error ? (
        <LoadError message={error} onRetry={() => void reload()} />
      ) : !loaded ? (
        <Skeleton rows={3} className="h-20" />
      ) : current ? (
        <Search key={current.id} instance={current} />
      ) : (
        <Empty icon={<IconPuzzle width={22} height={22} />} title="No tienes instancias con mods" description="Esta búsqueda es para Fabric, Forge y NeoForge." />
      )}
    </div>
  );
}

const pruebas = (n: number) => (n === 1 ? "1 prueba" : `${n} pruebas`);

function Search({ instance }: { instance: InstanceRow }) {
  const path = instance.instancePath;
  const { data, error, loading, reload } = useAsync(() => bisectState(path), [path]);
  const [busy, setBusy] = useState(false);
  const playing = useRunningGames().some((g) => g.instanceId === instance.id);
  const crash = useLastCrash();
  const run = (label: string, work: () => Promise<unknown>) =>
    tap(label, async () => {
      setBusy(true);
      try {
        await work();
        await reload();
      } finally {
        setBusy(false);
      }
    });
  if (error) return <LoadError message={error} onRetry={() => void reload()} />;
  if (loading && !data) return <Skeleton rows={3} className="h-20" />;
  const off = busy || playing;
  if (!data)
    return (
      <section className="find-mod">
        <ol>
          <li>Metta apaga la mitad de los mods, sin separar a ninguno de los que necesita.</li>
          <li>Abres el juego y miras si sigue fallando.</li>
          <li>Se lo dices aquí y se repite con la mitad que queda. Con 200 mods bastan unas 8 pruebas.</li>
        </ol>
        <p>Al terminar, todos los mods vuelven a estar como ahora.</p>
        <button type="button" className="btn-gold" disabled={off} onClick={() => void run("Empezar la búsqueda", () => bisectStart(path))}>
          Empezar
        </button>
      </section>
    );
  const cancel = () => run("Terminar la búsqueda", async () => {
    await bisectFinish(path, []);
    toastOk("Búsqueda terminada", "Tus mods están como al principio.");
  });
  if (data.done) return <Found instance={instance} found={data} busy={off} run={run} onCancel={() => void cancel()} />;
  const crashed = !playing && crash?.instanceId === instance.id;
  return (
    <section className="find-mod">
      <Notice tone="warn">No entres en tus mundos durante la búsqueda: sin todos los mods se pueden perder bloques y objetos. Si el fallo es jugando, crea un mundo nuevo.</Notice>
      <h2>Prueba {data.round}</h2>
      <p>
        Hay {data.on} de {data.total} mods encendidos y quedan {data.suspects.length} sospechosos: como mucho, {pruebas(data.left)} más.
      </p>
      <div className="find-mod-step">
        <button type="button" className="btn" disabled={off} onClick={() => void tap("Jugar", () => launchInstance(instance.id))}>
          <IconPlay width={14} height={14} /> {playing ? "Jugando…" : "Abrir el juego"}
        </button>
        {crashed && <span>La última vez se cerró solo: {crash.diagnosis.title.toLowerCase()}.</span>}
      </div>
      <h3>¿Qué ha pasado?</h3>
      <div className="find-mod-answers">
        <button type="button" className={crashed ? "btn-gold" : "btn"} disabled={off} onClick={() => void run("Siguiente prueba", () => bisectAnswer(path, false))}>
          Sigue fallando
        </button>
        <button type="button" className="btn" disabled={off} onClick={() => void run("Siguiente prueba", () => bisectAnswer(path, true))}>
          Ahora funciona
        </button>
      </div>
      <details>
        <summary>Ver los sospechosos</summary>
        <ul>
          {data.suspects.map((s) => (
            <li translate="no" key={s.fileName}>{s.name}</li>
          ))}
        </ul>
      </details>
      <button
        type="button"
        className="btn-ghost"
        disabled={off}
        onClick={() =>
          void ask
            .confirm({ title: "¿Dejar la búsqueda?", message: "Tus mods volverán a estar como al principio.", confirmLabel: "Dejarla" })
            .then((yes) => (yes ? cancel() : undefined))
        }
      >
        Dejar la búsqueda
      </button>
    </section>
  );
}

interface FoundProps {
  instance: InstanceRow;
  found: BisectProgress;
  busy: boolean;
  run: (label: string, work: () => Promise<unknown>) => Promise<unknown>;
  onCancel: () => void;
}

function Found({ instance, found, busy, run, onCancel }: FoundProps) {
  const names = found.suspects.map((s) => s.name);
  const one = names.length === 1;
  return (
    <section className="find-mod">
      <h2>{one ? `Es ${names[0]}` : "Es uno de estos"}</h2>
      {!one && (
        <ul>
          {found.suspects.map((s) => (
            <li translate="no" key={s.fileName}>{s.name}</li>
          ))}
        </ul>
      )}
      <p>
        {one ? "Con los demás mods, el juego funciona." : "Se necesitan entre ellos, así que no se pueden probar por separado."} Puede fallar solo cuando está junto a otro mod: una versión más nueva suele arreglarlo.
      </p>
      <div className="find-mod-answers">
        <button
          type="button"
          className="btn-gold"
          disabled={busy}
          onClick={() =>
            void run("Terminar la búsqueda", async () => {
              await bisectFinish(instance.instancePath, found.suspects.map((s) => s.fileName));
              toastOk("Listo", one ? `${names[0]} se queda apagado, junto con los mods que lo necesitan.` : "Esos mods se quedan apagados.");
            })
          }
        >
          {one ? "Dejarlo apagado" : "Dejarlos apagados"}
        </button>
        <button type="button" className="btn" disabled={busy} onClick={onCancel}>
          Encender todos
        </button>
        <Link className="btn-ghost" to={`/mods?i=${instance.id}`}>
          Ver el contenido
        </Link>
      </div>
    </section>
  );
}
