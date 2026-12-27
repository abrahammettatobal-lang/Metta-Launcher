import { useState } from "react";
import { save } from "@tauri-apps/plugin-dialog";
import { listDirCmd, type InstanceRow } from "../../services/bridge";
import { mrpackExport } from "../../services/api/content";
import { errorText, useAsync } from "../../hooks/useAsync";
import { Field, FieldTextarea } from "../../ui/Field";
import { Modal } from "../../ui/dialogs/Modal";
import { LoadError, Notice } from "../../ui/Status";
import { toastOk } from "../../utils/tap";
import { t } from "../../i18n";

/** Lo normal en un modpack; lo personal (mundos, registros, capturas) no se marca solo. */
const DEFAULT = ["mods", "config", "resourcepacks", "shaderpacks", "defaultconfigs", "kubejs", "scripts", "global_packs"];
const HIDDEN = ["logs", "crash-reports", "natives", "screenshots", "server-resource-packs", "downloads"];

export function exportChoices(entries: { name: string; isDir: boolean }[]): { name: string; on: boolean }[] {
  return entries
    .filter((e) => !e.name.startsWith(".") && !HIDDEN.includes(e.name) && (e.isDir || /\.(txt|dat|json|toml|properties)$/i.test(e.name)))
    .filter((e) => !/^usercache|^usernamecache|^realms_|launcher/i.test(e.name))
    .map((e) => ({ name: e.name, on: DEFAULT.includes(e.name) }))
    .sort((a, b) => Number(b.on) - Number(a.on) || a.name.localeCompare(b.name));
}

export function ExportDialog({ instance, onClose }: { instance: InstanceRow; onClose: () => void }) {
  const [name, setName] = useState(instance.name);
  const [version, setVersion] = useState("1.0.0");
  const [summary, setSummary] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const { data, error, reload, setData } = useAsync(
    async () => exportChoices(await listDirCmd(instance.instancePath)),
    [instance.instancePath],
  );
  const include = data?.filter((c) => c.on).map((c) => c.name) ?? [];
  const submit = async () => {
    setFailure("");
    const dest = await save({
      defaultPath: `${name.replace(/[/\\:*?"<>|]/g, "_")}-${version}.mrpack`,
      filters: [{ name: t("Modpack de Modrinth"), extensions: ["mrpack"] }],
    });
    if (!dest) return;
    setBusy(true);
    try {
      const pack = await mrpackExport(
        instance.instancePath,
        {
          name,
          version,
          summary: summary || null,
          minecraftVersion: instance.minecraftVersion,
          loaderType: instance.loaderType,
          loaderVersion: instance.loaderVersion,
          include,
        },
        dest,
      );
      toastOk("Modpack exportado", `${pack.fileCount} archivos enlazados a Modrinth; el resto va dentro.`);
      onClose();
    } catch (e) {
      setFailure(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title="Exportar modpack"
      description="Crea un archivo .mrpack que se abre en Metta, Modrinth App, Prism y otros launchers."
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="btn-gold" disabled={busy || !include.length || !name.trim() || !version.trim()} onClick={() => void submit()}>
            {busy ? "Exportando…" : "Exportar"}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {failure && <Notice tone="bad">{failure}</Notice>}
        {error && <LoadError message={error} onRetry={() => void reload()} />}
        <div className="grid grid-cols-[1fr_120px] gap-3">
          <Field label="Nombre" value={name} onChange={(e) => setName(e.target.value)} />
          <Field label="Versión" value={version} onChange={(e) => setVersion(e.target.value)} />
        </div>
        <FieldTextarea label="Descripción (opcional)" rows={2} value={summary} onChange={(e) => setSummary(e.target.value)} />
        <fieldset>
          <legend className="field-label">Qué incluir</legend>
          <div className="space-y-1">
            {data?.map((c) => (
              <label key={c.name} className="check-row">
                <input
                  type="checkbox"
                  checked={c.on}
                  onChange={(e) => setData((prev) => prev?.map((x) => (x.name === c.name ? { ...x, on: e.target.checked } : x)) ?? null)}
                />
                <b className="font-mono text-[12.5px]">{c.name}</b>
                {c.name === "saves" && <small>Tus mundos</small>}
                {c.name === "servers.dat" && <small>Tu lista de servidores</small>}
              </label>
            ))}
          </div>
        </fieldset>
      </div>
    </Modal>
  );
}
