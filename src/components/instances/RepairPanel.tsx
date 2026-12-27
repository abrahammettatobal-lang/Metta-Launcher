import { useState } from "react";
import { instanceBackup, instanceRepair, type InstanceRow, type RepairReport } from "../../services/bridge";
import { Card } from "../../ui/Card";
import { Notice } from "../../ui/Status";
import { IconCheck, IconWarning } from "../../ui/icons";
import { tap, toastOk } from "../../utils/tap";

/** Comprobar archivos y copia de seguridad de una instancia. */
export function RepairPanel({ row, locked }: { row: InstanceRow; locked: boolean }) {
  const [busy, setBusy] = useState<"repair" | "backup" | null>(null);
  const [report, setReport] = useState<RepairReport | null>(null);
  const run = (kind: "repair" | "backup", label: string, work: () => Promise<unknown>) => {
    setBusy(kind);
    void tap(label, work).finally(() => setBusy(null));
  };
  const pending = report?.checks.some((c) => !c.ok);
  return (
    <div className="space-y-4">
      {locked && <Notice tone="warn">Cierra el juego antes de repararlo o copiarlo.</Notice>}
      <Card title="Comprobar y reparar">
        <p className="mb-4 max-w-[62ch] text-[13px] text-ink-muted">
          Compara los archivos de Minecraft con los originales y retira los dañados para que se descarguen de nuevo. Tus mundos, mods y
          ajustes no se tocan.
        </p>
        <button
          type="button"
          className="btn-gold"
          disabled={locked || busy !== null}
          onClick={() => run("repair", "Reparar la instancia", async () => setReport(await instanceRepair(row.instancePath, row.minecraftVersion)))}
        >
          {busy === "repair" ? "Comprobando…" : "Comprobar archivos"}
        </button>
        {report && (
          <div className="mt-5" role="status">
            <p className="mb-2 text-[13.5px] font-medium">
              {pending ? "Listo. Lo que falta se descargará la próxima vez que juegues." : "Todo está en su sitio."}
            </p>
            <ul className="lab-changes">
              {report.checks.map((c) => (
                <li key={c.name}>
                  <span>
                    <b>{c.name}</b>
                    <small>{c.detail}</small>
                  </span>
                  {c.ok ? (
                    <IconCheck width={16} height={16} className="text-ink-faint" aria-label="Correcto" />
                  ) : (
                    <IconWarning width={16} height={16} className="text-amber-300" aria-label="Pendiente" />
                  )}
                </li>
              ))}
            </ul>
            {report.errors.map((e) => (
              <Notice key={e} tone="bad">
                {e}
              </Notice>
            ))}
          </div>
        )}
      </Card>
      <Card title="Copia de seguridad">
        <p className="mb-4 max-w-[62ch] text-[13px] text-ink-muted">
          Guarda la instancia entera en un ZIP: mundos, mods, configuración y capturas.
        </p>
        <button
          type="button"
          className="btn"
          disabled={locked || busy !== null}
          onClick={() =>
            run("backup", "Crear la copia", async () => {
              const b = await instanceBackup(row.instancePath, row.name);
              toastOk("Copia creada", b.path);
            })
          }
        >
          {busy === "backup" ? "Copiando…" : "Crear copia"}
        </button>
      </Card>
    </div>
  );
}
