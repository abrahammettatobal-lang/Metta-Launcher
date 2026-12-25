import { useEffect, useState } from "react";
import { hostConfigure, hostProperties, hostPropertiesSave, hostUpdate, onHostInstall, type HostInfo } from "../../services/api/hosting";
import { checkValue, compareVersions, propsFor, PROP_GROUPS, shownValue, storedValue, type PropInfo } from "../../services/hosting/properties";
import { installerJava, KIND_NAMES, usesMods } from "../../services/hosting/hostActions";
import { refreshHosts } from "../../services/hosting/hostStore";
import { systemMemory } from "../../services/bridge";
import { fetchVersionCatalog } from "../../services/minecraft/versionCatalogService";
import { HostIcon } from "./HostIcon";
import { MemorySlider } from "../instances/MemorySlider";
import { useAsync } from "../../hooks/useAsync";
import { ask } from "../../ui/dialogs/ask";
import { Card } from "../../ui/Card";
import { Field, FieldSelect } from "../../ui/Field";
import { LoadError, Notice, Skeleton } from "../../ui/Status";
import { Toggle } from "../../ui/Toggle";
import { tap, toastOk } from "../../utils/tap";

export function SettingsTab({ host }: { host: HostInfo }) {
  const on = host.state.phase !== "off";
  const { data, error, reload } = useAsync(() => hostProperties(host.id), [host.id]);
  const { data: total } = useAsync(systemMemory, []);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [config, setConfig] = useState(host);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<string | null>(null);
  useEffect(() => {
    const off = onHostInstall((e) => e.id === host.id && setStep(e.text));
    return () => void off.then((f) => f());
  }, [host.id]);
  useEffect(() => {
    setDraft({});
    setConfig(host);
    // Solo al cambiar de servidor: un cambio de estado no debe borrar lo escrito.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [host.id]);

  const props = propsFor(host.version);
  const valueOf = (p: PropInfo) => draft[p.key] ?? shownValue(p, data ?? {});
  const changed = props.filter((p) => draft[p.key] !== undefined && draft[p.key] !== shownValue(p, data ?? {}));
  const wrong = changed.some((p) => checkValue(p, draft[p.key]!) !== null);
  const configChanged = (["name", "memoryMb", "restartOnCrash", "backupHours", "backupKeep"] as const).some((k) => config[k] !== host[k]);
  const save = () =>
    tap("Guardar los ajustes", async () => {
      setBusy(true);
      try {
        if (configChanged) await hostConfigure(host.id, config);
        if (changed.length) {
          await hostPropertiesSave(host.id, Object.fromEntries(changed.map((p) => [p.key, storedValue(p.key, draft[p.key]!.trim(), host.version)])));
        }
        await Promise.all([reload(), refreshHosts()]);
        setDraft({});
        toastOk("Ajustes guardados", on ? "Se aplicarán la próxima vez que lo enciendas." : undefined);
      } finally {
        setBusy(false);
      }
    });
  const update = () =>
    tap("Cambiar de versión", async () => {
      const catalog = await fetchVersionCatalog();
      const newer = catalog.all.filter((v) => v.category === "release" && compareVersions(v.id, host.version) > 0);
      const version = await ask.choose({
        title: newer.length ? "Actualizar a…" : "Ya tienes la versión más nueva",
        message: `Se guarda una copia del mundo antes. Después, los jugadores necesitan esa misma versión y el mundo ya no se puede abrir en una anterior.${usesMods(host.kind) ? " Los mods también hay que cambiarlos por los de esa versión." : ""}`,
        options: [
          { value: host.version, label: `Volver a instalar la ${host.version}`, detail: host.kind === "vanilla" ? "Por si falta algún archivo" : `Con el ${KIND_NAMES[host.kind]} más nuevo` },
          ...newer.slice(0, 20).map((v) => ({ value: v.id, label: v.id })),
        ],
      });
      if (!version) return;
      setBusy(true);
      try {
        await hostUpdate(host.id, version, await installerJava(host.kind, version, setStep));
        await refreshHosts();
        toastOk(version === host.version ? "Servidor instalado de nuevo" : "Servidor actualizado", version);
      } finally {
        setBusy(false);
        setStep(null);
      }
    });

  if (error) return <LoadError message={error} onRetry={() => void reload()} />;
  if (!data) return <Skeleton rows={4} />;
  return (
    <div className="space-y-6 pb-20">
      {on && <Notice>Puedes cambiar lo que quieras: se aplicará la próxima vez que enciendas el servidor.</Notice>}
      <Card title="Este servidor">
        <div className="space-y-5">
          <Field label="Nombre" maxLength={60} value={config.name} onChange={(e) => setConfig({ ...config, name: e.target.value })} />
          <MemorySlider label="Memoria para el servidor" hideReserve min={512} max={config.memoryMb} total={total ?? null} modded={usesMods(host.kind)} onChange={(_, max) => setConfig({ ...config, memoryMb: max })} />
          <div className="grid gap-4 sm:grid-cols-2">
            <FieldSelect label="Copias automáticas" hint="Solo si alguien ha jugado desde la última." value={config.backupHours} onChange={(e) => setConfig({ ...config, backupHours: Number(e.target.value) })}>
              <option value={0}>No hacer</option>
              {[1, 2, 6, 12, 24].map((h) => (
                <option key={h} value={h}>
                  {h === 1 ? "Cada hora" : `Cada ${h} horas`}
                </option>
              ))}
              {![0, 1, 2, 6, 12, 24].includes(config.backupHours) && <option value={config.backupHours}>Cada {config.backupHours} horas</option>}
            </FieldSelect>
            <Field label="Cuántas conservar" type="number" min={1} max={100} disabled={!config.backupHours} value={config.backupKeep} onChange={(e) => setConfig({ ...config, backupKeep: Math.max(1, Math.min(100, Number(e.target.value) || 1)) })} />
          </div>
          <ul className="rule-list">
            <HostIcon host={host} />
            <li>
              <div className="min-w-0">
                <b>Encender otra vez si se cae</b>
                <p>Hasta tres veces en diez minutos.</p>
              </div>
              <Toggle label="Encender otra vez si se cae" checked={config.restartOnCrash} onChange={(v) => setConfig({ ...config, restartOnCrash: v })} />
            </li>
            <li>
              <div className="min-w-0">
                <b>
                  Minecraft {host.version}
                  {host.build && host.kind !== "vanilla" && ` · ${KIND_NAMES[host.kind]} ${host.build.replace(`${host.version}-`, "")}`}
                </b>
                <p role="status">{busy && step ? step : "Los jugadores tienen que usar la misma versión."}</p>
              </div>
              <button type="button" className="btn" disabled={on || busy} title={on ? "Apaga el servidor primero" : undefined} onClick={() => void update()}>
                Actualizar
              </button>
            </li>
          </ul>
        </div>
      </Card>
      {PROP_GROUPS.map((g) => (
        <Card key={g.id} title={g.label}>
          <ul className="rule-list">
            {props
              .filter((p) => p.group === g.id)
              .map((p) => (
                <PropRow key={p.key} prop={p} value={valueOf(p)} onChange={(v) => setDraft((d) => ({ ...d, [p.key]: v }))} />
              ))}
          </ul>
        </Card>
      ))}
      {(changed.length > 0 || configChanged) && (
        <div className="save-bar" role="status">
          <span>{wrong ? "Revisa los números marcados." : "Tienes cambios sin guardar."}</span>
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => {
              setDraft({});
              setConfig(host);
            }}
          >
            Descartar
          </button>
          <button type="button" className="btn-gold" disabled={busy || wrong || !config.name.trim()} onClick={() => void save()}>
            Guardar
          </button>
        </div>
      )}
    </div>
  );
}

function PropRow({ prop: p, value, onChange }: { prop: PropInfo; value: string; onChange: (v: string) => void }) {
  const problem = checkValue(p, value);
  const warning = p.kind === "toggle" && p.warning?.when === value ? p.warning.text : null;
  const wide = p.kind === "text";
  return (
    <li className={wide ? "wide" : undefined}>
      <div className="min-w-0">
        <b>{p.title}</b>
        <p>{p.help}</p>
        {problem && <p className="!text-red-300">{problem}</p>}
        {warning && <p className="!text-[#e7c46d]">{warning}</p>}
      </div>
      {p.kind === "toggle" && <Toggle label={p.title} checked={value === "true"} onChange={(v) => onChange(String(v))} />}
      {p.kind === "choice" && (
        <select className="field !w-auto" aria-label={p.title} value={value} onChange={(e) => onChange(e.target.value)}>
          {p.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
      {p.kind === "number" && (
        <label className="rule-number">
          <input className="field" inputMode="numeric" aria-label={p.title} aria-invalid={!!problem} value={value} onChange={(e) => onChange(e.target.value)} />
          {p.unit && <span>{p.unit}</span>}
        </label>
      )}
      {p.kind === "text" && <input className="field" aria-label={p.title} placeholder={p.placeholder} value={value} onChange={(e) => onChange(e.target.value)} />}
    </li>
  );
}
