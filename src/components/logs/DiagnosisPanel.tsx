import type { LaunchDiagnosis } from "../../services/minecraft/errorDiagnostics";
import { IconWarning, IconX } from "../../ui/icons";
import type { InstanceRow } from "../../services/bridge";
import { cx } from "../../ui/cx";
import { Culprits } from "./Culprits";
import { PauseLab } from "./PauseLab";

/** Qué pasó y qué hacer, tras un cierre inesperado. */
export function DiagnosisPanel({
  diagnosis,
  instance,
  text = "",
  onClose,
}: {
  diagnosis: LaunchDiagnosis;
  instance?: InstanceRow;
  /** Informe o registro del que salen los mods sospechosos. */
  text?: string;
  onClose?: () => void;
}) {
  return (
    <section className={cx("diagnosis", diagnosis.severity === "warn" && "mild")} role="alert">
      <IconWarning width={20} height={20} className="diagnosis-icon mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1">
        <h2>{diagnosis.title}</h2>
        <p>{diagnosis.cause}</p>
        {diagnosis.details.length > 0 && (
          <ul className="diagnosis-details">
            {diagnosis.details.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
        )}
        <ul className="diagnosis-steps">
          {diagnosis.suggestions.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
        {instance && <Culprits instance={instance} text={text} />}
        {instance && <PauseLab instancePath={instance.instancePath} />}
      </div>
      {onClose && (
        <button type="button" className="text-ink-faint hover:text-ink" aria-label="Cerrar diagnóstico" onClick={onClose}>
          <IconX width={16} height={16} />
        </button>
      )}
    </section>
  );
}
