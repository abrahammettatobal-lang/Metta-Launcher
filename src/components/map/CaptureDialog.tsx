import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { blueprintCapture, type BlueprintFormat } from "../../services/api/blueprints";
import { area } from "../../services/blueprint/plan";
import { useInstances } from "../../hooks/useInstances";
import { Field, FieldSelect } from "../../ui/Field";
import { Notice } from "../../ui/Status";
import { Modal } from "../../ui/dialogs/Modal";
import { tap, toastOk } from "../../utils/tap";

export interface Corner {
  x: number;
  y: number;
  z: number;
}

interface Props {
  world: string;
  dimension: string;
  /** Instancia del mundo, si es de una. */
  instance?: string;
  corners: [Corner, Corner];
  onClose: () => void;
}

/** Más bloques que estos no caben en un plano. */
const LIMIT = 48_000_000;

/** Pregunta alturas y nombre, y guarda la zona como plano. */
export function CaptureDialog({ world, dimension, instance, corners, onClose }: Props) {
  const nav = useNavigate();
  const { rows, current } = useInstances();
  const [a, b] = corners;
  const zone = area(a, b);
  const [name, setName] = useState("");
  const [low, setLow] = useState(String(Math.min(a.y, b.y)));
  const [high, setHigh] = useState(String(Math.max(a.y, b.y) + 40));
  const [target, setTarget] = useState(instance ?? "");
  const [format, setFormat] = useState<BlueprintFormat>("litematic");
  const [busy, setBusy] = useState(false);
  const into = target || current?.instancePath || "";
  const [y0, y1] = [Number(low), Number(high)];
  const height = y1 - y0 + 1;
  const heights = low.trim() !== "" && high.trim() !== "" && Number.isInteger(y0) && Number.isInteger(y1) && height > 0 && height <= 4096;
  const tooBig = heights && zone.width * zone.depth * height > LIMIT;
  const valid = name.trim() !== "" && heights && !tooBig && into !== "";
  const run = async () => {
    if (!valid || busy) return;
    setBusy(true);
    await tap("Copiar como plano", async () => {
      const file = await blueprintCapture({ world, dimension, from: [zone.x0, y0, zone.z0], to: [zone.x1, y1, zone.z1], name: name.trim(), instancePath: into, format });
      toastOk("Plano guardado", name.trim());
      const id = rows.find((r) => r.instancePath === into)?.id;
      nav(`/blueprints?${new URLSearchParams({ ...(id && { i: id }), f: file })}`);
    });
    setBusy(false);
  };
  return (
    <Modal
      title="Copiar como plano"
      description={`Una zona de ${zone.width} × ${zone.depth} bloques. Tu mundo no se toca.`}
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="btn-gold" disabled={!valid || busy} onClick={() => void run()}>
            {busy ? "Copiando…" : "Guardar plano"}
          </button>
        </>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
      >
        <Field label="Nombre" autoFocus placeholder="Mi casa" maxLength={60} value={name} disabled={busy} onChange={(e) => setName(e.target.value)} />
        <div className="grid grid-cols-2 gap-4">
          <Field label="Desde la altura" type="number" value={low} disabled={busy} onChange={(e) => setLow(e.target.value)} />
          <Field label="Hasta la altura" type="number" value={high} disabled={busy} hint="El aire que sobre por arriba se quita." onChange={(e) => setHigh(e.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <FieldSelect label="Para usarlo en" value={into} disabled={busy} onChange={(e) => setTarget(e.target.value)}>
            {rows.map((r) => (
              <option translate="no" key={r.id} value={r.instancePath}>
                {r.name}
              </option>
            ))}
          </FieldSelect>
          <FieldSelect label="Con el mod" value={format} disabled={busy} onChange={(e) => setFormat(e.target.value as BlueprintFormat)}>
            <option value="litematic">Litematica</option>
            <option value="schem">WorldEdit</option>
          </FieldSelect>
        </div>
        {!heights && <Notice tone="warn">La segunda altura tiene que ser mayor que la primera.</Notice>}
        {tooBig && <Notice tone="warn">Es demasiado grande. Elige una zona menor o menos altura.</Notice>}
        <p className="text-[12.5px] text-ink-faint">Se copian los bloques, no lo que haya dentro de los cofres. Si acabas de jugar, sal del mundo antes para que esté todo guardado.</p>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
