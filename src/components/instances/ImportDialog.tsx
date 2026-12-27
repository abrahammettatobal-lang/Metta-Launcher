import { useMemo, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { settingGet } from "../../services/bridge";
import { foreignDetect, foreignImport, foreignInspect, type ForeignInstance } from "../../services/api/foreign";
import { errorText, useAsync } from "../../hooks/useAsync";
import { Modal } from "../../ui/dialogs/Modal";
import { LoadError, Notice, Skeleton } from "../../ui/Status";
import { IconCheck, IconFolder } from "../../ui/icons";
import { loaderLabel } from "../../utils/format";
import { toastOk, toastWarn } from "../../utils/tap";

type State = "working" | "done" | { error: string };
const keyOf = (i: ForeignInstance) => [i.gameDir, i.minecraftVersion, i.loaderType, i.name].join("|");

/** Copia instancias de Prism, CurseForge, Modrinth App, ATLauncher o el launcher oficial. */
export function ImportDialog({ onClose, onImported }: { onClose: () => void; onImported: () => void }) {
  const { data, error, reload, setData } = useAsync(foreignDetect, []);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [states, setStates] = useState<Record<string, State>>({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const groups = useMemo(() => {
    const map = new Map<string, ForeignInstance[]>();
    for (const i of data ?? []) map.set(i.launcher, [...(map.get(i.launcher) ?? []), i]);
    return [...map];
  }, [data]);
  const pending = (data ?? []).filter((i) => chosen.has(keyOf(i)) && states[keyOf(i)] !== "done");

  const pickFolder = async () => {
    const dir = await open({ directory: true });
    if (typeof dir !== "string") return;
    setNotice("");
    try {
      const found = await foreignInspect(dir);
      if (!found.length) return setNotice("En esa carpeta no hay ninguna instancia que Metta reconozca.");
      setData((prev) => [...found, ...(prev ?? []).filter((p) => !found.some((f) => keyOf(f) === keyOf(p)))]);
      setChosen((prev) => new Set([...prev, ...found.filter((f) => !f.warning).map(keyOf)]));
    } catch (e) {
      setNotice(errorText(e));
    }
  };
  const run = async () => {
    setBusy(true);
    const min = Number(await settingGet("globalMinRamMb")) || 1024;
    const max = Math.max(min, Number(await settingGet("globalMaxRamMb")) || 4096);
    let done = 0;
    for (const i of pending) {
      const key = keyOf(i);
      setStates((s) => ({ ...s, [key]: "working" }));
      try {
        const { skippedLinks } = await foreignImport(i, min, max);
        if (skippedLinks) toastWarn("Enlaces sin copiar", `${i.name}: ${skippedLinks} accesos directos a otras carpetas.`);
        setStates((s) => ({ ...s, [key]: "done" }));
        done++;
      } catch (e) {
        setStates((s) => ({ ...s, [key]: { error: errorText(e) } }));
      }
    }
    setBusy(false);
    if (done) {
      toastOk(done === 1 ? "Instancia importada" : `${done} instancias importadas`);
      onImported();
    }
  };

  return (
    <Modal
      title="Traer de otro launcher"
      description="Se copian mundos, mods y ajustes. Las originales se quedan como están."
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn-ghost mr-auto" disabled={busy} onClick={() => void pickFolder()}>
            <IconFolder width={14} height={14} /> Elegir carpeta
          </button>
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            Cerrar
          </button>
          <button type="button" className="btn-gold" disabled={busy || !pending.length} onClick={() => void run()}>
            {busy ? "Copiando…" : pending.length ? `Importar ${pending.length}` : "Importar"}
          </button>
        </>
      }
    >
      {error && <LoadError message={error} onRetry={() => void reload()} />}
      {notice && <Notice tone="warn">{notice}</Notice>}
      {!data && !error && <Skeleton rows={3} className="h-12" />}
      {data?.length === 0 && (
        <p className="py-6 text-center text-[13.5px] text-ink-muted">
          No se ha encontrado otro launcher en este equipo. Si lo tienes en otro sitio, elige su carpeta.
        </p>
      )}
      <div className="space-y-5">
        {groups.map(([launcher, items]) => (
          <section key={launcher}>
            <h3 className="mb-1 text-[13px] font-semibold text-ink-soft">{launcher}</h3>
            {items.map((i) => {
              const key = keyOf(i);
              const state = states[key];
              return (
                <label key={key} className="check-row">
                  <input
                    type="checkbox"
                    checked={chosen.has(key)}
                    disabled={!!i.warning || busy || state === "done"}
                    onChange={(e) =>
                      setChosen((prev) => {
                        const next = new Set(prev);
                        if (e.target.checked) next.add(key);
                        else next.delete(key);
                        return next;
                      })
                    }
                  />
                  <span className="min-w-0 flex-1">
                    <b translate="no" className="block truncate">{i.name}</b>
                    <small className="block truncate" title={i.gameDir}>
                      {i.warning ??
                        [
                          `${loaderLabel(i.loaderType)} ${i.minecraftVersion}`,
                          i.worlds && `${i.worlds} ${i.worlds === 1 ? "mundo" : "mundos"}`,
                          i.mods && `${i.mods} mods`,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                    </small>
                    {typeof state === "object" && <small className="!text-red-300">{state.error}</small>}
                  </span>
                  {state === "working" && <small>Copiando…</small>}
                  {state === "done" && <IconCheck width={16} height={16} className="text-emerald-300" />}
                </label>
              );
            })}
          </section>
        ))}
      </div>
    </Modal>
  );
}
