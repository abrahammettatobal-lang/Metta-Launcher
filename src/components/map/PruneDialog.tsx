import { useState } from "react";
import { mapPrune, mapPrunePreview } from "../../services/api/map";
import { dimensionName } from "../../services/map/places";
import { useAsync } from "../../hooks/useAsync";
import { FieldSelect } from "../../ui/Field";
import { LoadError, Notice, Skeleton } from "../../ui/Status";
import { Modal } from "../../ui/dialogs/Modal";
import { formatBytes } from "../../utils/format";
import { tap, toastOk } from "../../utils/tap";
import { locale } from "../../i18n";

interface Props {
  world: string;
  instancePath: string;
  folder: string;
  dimension: string;
  playing: boolean;
  onClose: () => void;
  onDone: () => void;
}

/** Quita del disco las zonas por las que solo se pasó de largo. */
export function PruneDialog({ world, instancePath, folder, dimension, playing, onClose, onDone }: Props) {
  const [minutes, setMinutes] = useState(1);
  const [busy, setBusy] = useState(false);
  const { data, error, loading, reload } = useAsync(() => mapPrunePreview(world, dimension, minutes), [world, dimension, minutes]);
  const run = () =>
    tap("Liberar espacio", async () => {
      setBusy(true);
      try {
        const done = await mapPrune(instancePath, folder, dimension, minutes);
        toastOk(`${formatBytes(done.freedBytes)} liberados`, "La copia de antes está en Mundos › Copias.");
        onDone();
        onClose();
      } finally {
        setBusy(false);
      }
    });
  return (
    <Modal
      title="Liberar espacio"
      description={`Borra las zonas de «${dimensionName(dimension)}» por las que solo pasaste de largo. Si vuelves, el juego las crea de nuevo con la misma semilla.`}
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="btn-gold" disabled={busy || playing || loading || !data?.removed} onClick={() => void run()}>
            {busy ? "Haciendo la copia y limpiando…" : "Hacer copia y liberar"}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <FieldSelect label="Borrar donde estuviste menos de" value={minutes} disabled={busy} onChange={(e) => setMinutes(Number(e.target.value))}>
          <option value={0}>Ni un momento</option>
          <option value={1}>1 minuto</option>
          <option value={5}>5 minutos</option>
          <option value={15}>15 minutos</option>
        </FieldSelect>
        {error ? (
          <LoadError message={error} onRetry={() => void reload()} />
        ) : !data ? (
          <Skeleton rows={1} className="h-16" />
        ) : data.removed ? (
          <p className="map-prune">
            <b>{formatBytes(data.freedBytes)}</b>
            <span>
              {data.removed.toLocaleString(locale())} de {data.total.toLocaleString(locale())} chunks
            </span>
          </p>
        ) : (
          <Notice tone="info">No hay nada que borrar con ese tiempo.</Notice>
        )}
        <p className="map-note">
          Se conserva todo lo que tenga cofres, camas, carteles u hornos usados, el punto de inicio, donde está cada jugador y un margen alrededor.
          Un edificio sin nada de eso, en un sitio donde apenas estuviste, sí se borraría.
        </p>
        {playing && <Notice tone="warn">Cierra el juego antes de liberar espacio.</Notice>}
      </div>
    </Modal>
  );
}
