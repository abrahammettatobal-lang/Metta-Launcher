import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { open } from "@tauri-apps/plugin-dialog";
import { appPaths, instanceSave, logAppend, settingGet, type InstanceRow, type LoaderType, systemMemory } from "../services/bridge";
import { optionsCopy } from "../services/api/library";
import { installStarterMods, starterModsFor, suggestName } from "../services/create/starterMods";
import { listForgeVersions, listNeoForgeVersions, prepareNewInstancePaths } from "../services/launchInstance";
import { fetchFabricLoaderVersionsForMc } from "../services/minecraft/fabricMeta";
import { defaultVersionId, fetchVersionCatalog } from "../services/minecraft/versionCatalogService";
import { MemorySlider } from "../components/instances/MemorySlider";
import { VersionSelector } from "../components/minecraft/VersionSelector";
import { ModpackImportProgressBar, useModpackImport } from "../components/modpack/ModpackImport";
import { useAsync } from "../hooks/useAsync";
import { useInstances } from "../hooks/useInstances";
import { Card } from "../ui/Card";
import { Field, FieldSelect } from "../ui/Field";
import { LoadError, Notice } from "../ui/Status";
import { Topbar } from "../ui/Topbar";
import { cx } from "../ui/cx";
import { IconCubes } from "../ui/icons";
import { loaderLabel } from "../utils/format";
import { tap, toastOk, toastWarn } from "../utils/tap";

const LOADERS: { id: LoaderType; label: string; description: string }[] = [
  { id: "vanilla", label: "Vanilla", description: "Minecraft puro, sin mods." },
  { id: "fabric", label: "Fabric", description: "Ligero y al día. El mejor para mejorar el rendimiento." },
  { id: "forge", label: "Forge", description: "El clásico, con miles de mods para versiones antiguas." },
  { id: "neoforge", label: "NeoForge", description: "El sucesor de Forge, para 1.20.1 y posteriores." },
  { id: "custom", label: "Client modificado", description: "Tu propio client.jar. No se cambia por el oficial." },
];

const GROUPS = [
  ["rendimiento", "Rendimiento"],
  ["comodidad", "Comodidad"],
  ["aspecto", "Aspecto"],
] as const;

const hasVersions = (loader: LoaderType) => loader !== "vanilla" && loader !== "custom";

const loaderVersionsFor = (loader: LoaderType, mc: string): Promise<string[]> =>
  (loader === "forge" ? listForgeVersions : loader === "neoforge" ? listNeoForgeVersions : fetchFabricLoaderVersionsForMc)(mc);

export function CreateInstancePage() {
  const nav = useNavigate();
  const { rows } = useInstances();
  const catalog = useAsync(fetchVersionCatalog, []);
  const { data: totalMemory } = useAsync(systemMemory, []);
  const modpack = useModpackImport();
  const [customName, setCustomName] = useState<string | null>(null);
  const [mc, setMc] = useState("");
  const [loader, setLoader] = useState<LoaderType>("vanilla");
  const [pickedVersion, setPickedVersion] = useState("");
  const [customJar, setCustomJar] = useState("");
  const [ram, setRam] = useState({ min: 1024, max: 4096 });
  const [settingsFrom, setSettingsFrom] = useState("");
  const [mods, setMods] = useState<Set<string>>(new Set());
  const [progress, setProgress] = useState<string | null>(null);

  useEffect(() => {
    if (catalog.data) setMc((prev) => prev || defaultVersionId(catalog.data!));
  }, [catalog.data]);

  // Memoria elegida en Ajustes para las instancias nuevas.
  useEffect(() => {
    void Promise.all([settingGet("globalMinRamMb"), settingGet("globalMaxRamMb")]).then(([min, max]) =>
      setRam((prev) => ({ min: Number(min) || prev.min, max: Number(max) || prev.max })),
    );
  }, []);

  const versions = useAsync(async () => (mc && hasVersions(loader) ? loaderVersionsFor(loader, mc) : []), [mc, loader]);
  const loaderVersions = versions.data ?? [];
  const loaderVersion = loaderVersions.includes(pickedVersion) ? pickedVersion : (loaderVersions[0] ?? "");

  const starters = useMemo(() => starterModsFor(loader), [loader]);
  const chosen = starters.filter((m) => mods.has(m.slug));
  const suggested = useMemo(() => suggestName(loader, mc, rows.map((r) => r.name)), [loader, mc, rows]);
  const name = customName ?? suggested;
  const noLoader = hasVersions(loader) && !versions.loading && !versions.error && versions.data !== null && !loaderVersions.length;
  const ready =
    !!name.trim() && !!mc && (loader === "vanilla" || (loader === "custom" ? !!customJar.trim() : !versions.loading && !!loaderVersion));

  const create = () =>
    tap("Crear la instancia", async () => {
      setProgress("Creando…");
      const now = new Date().toISOString();
      const row: InstanceRow = await prepareNewInstancePaths((await appPaths()).launcherRoot, {
        id: crypto.randomUUID(),
        name: name.trim(),
        minecraftVersion: mc,
        loaderType: loader,
        loaderVersion: hasVersions(loader) ? loaderVersion : mc,
        instancePath: "",
        icon: "default",
        minRamMb: ram.min,
        maxRamMb: ram.max,
        javaPath: null,
        jvmArgs: "",
        gameArgs: "",
        gameResolution: null,
        customClientJar: loader === "custom" ? customJar.trim() : null,
        lastPlayedAt: null,
        createdAt: now,
        updatedAt: now,
      });
      await instanceSave(row);
      await logAppend("launcher", "info", `Instancia creada ${row.name}`, row.id);
      // Desde aquí la instancia ya existe: un fallo en los extras avisa, pero no la deshace.
      if (settingsFrom) {
        await optionsCopy(settingsFrom, row.instancePath, ["options", "servers"]).catch((e) =>
          toastWarn("No se copiaron los ajustes", String(e)),
        );
      }
      if (chosen.length) {
        const result = await installStarterMods(
          { instancePath: row.instancePath, loader, gameVersion: mc },
          chosen.map((m) => m.slug),
          (mod, done, total) => setProgress(`Instalando ${mod} (${done + 1} de ${total})…`),
        );
        if (result.skipped.length) toastWarn("Algunos mods no se instalaron", `Sin versión para ${mc}: ${result.skipped.join(", ")}`);
      }
      toastOk("Instancia creada", row.name);
      nav("/instances");
    }).finally(() => setProgress(null));

  const toggleMod = (slug: string) =>
    setMods((prev) => {
      const next = new Set(prev);
      if (!next.delete(slug)) next.add(slug);
      return next;
    });

  const pickLoader = (next: LoaderType) => {
    if (next === loader) return;
    setLoader(next);
    setMods(new Set(starterModsFor(next).filter((m) => m.recommended).map((m) => m.slug)));
  };

  return (
    <div className="space-y-5">
      <Topbar title="Nueva instancia" subtitle="Elige la versión y cómo quieres jugar. Los archivos se descargan al jugar." />
      <div className="grid items-start gap-4 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-4">
          <Card title="Versión">
            <div className="space-y-5">
              {catalog.error && <LoadError message={catalog.error} onRetry={() => void catalog.reload()} />}
              <VersionSelector catalog={catalog.data ?? null} value={mc} onChange={setMc} loading={catalog.loading} />
              <div>
                <span className="field-label">Tipo de juego</span>
                <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
                  {LOADERS.map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      className={cx("option-card", loader === l.id && "on")}
                      aria-pressed={loader === l.id}
                      onClick={() => pickLoader(l.id)}
                    >
                      <b>{l.label}</b>
                      <span>{l.description}</span>
                    </button>
                  ))}
                </div>
              </div>
              {hasVersions(loader) && versions.error && <LoadError message={versions.error} onRetry={() => void versions.reload()} />}
              {noLoader && (
                <Notice tone="warn">
                  {loaderLabel(loader)} no tiene versión para Minecraft {mc}. Elige otra versión u otro tipo de juego.
                </Notice>
              )}
              {hasVersions(loader) && !versions.error && !noLoader && (
                <FieldSelect
                  label={`Versión de ${loaderLabel(loader)}`}
                  value={loaderVersion}
                  disabled={versions.loading}
                  onChange={(e) => setPickedVersion(e.target.value)}
                >
                  {versions.loading && <option value="">Buscando versiones…</option>}
                  {loaderVersions.map((v, i) => (
                    <option key={v} value={v}>
                      {v}
                      {i === 0 ? " (recomendada)" : ""}
                    </option>
                  ))}
                </FieldSelect>
              )}
              {loader === "custom" && (
                <div className="space-y-2.5">
                  <Field
                    label="Archivo client.jar"
                    placeholder="shared/versions/26.2/26.2.jar"
                    hint="Se descargan las librerías y los sonidos de la versión elegida, pero se juega con tu archivo tal cual."
                    value={customJar}
                    onChange={(e) => setCustomJar(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn"
                    onClick={() =>
                      void tap("Elegir archivo", async () => {
                        const file = await open({ multiple: false, filters: [{ name: "JAR", extensions: ["jar"] }] });
                        if (typeof file === "string") setCustomJar(file);
                      })
                    }
                  >
                    Elegir archivo…
                  </button>
                </div>
              )}
            </div>
          </Card>
          {starters.length > 0 && !noLoader && (
            <Card
              title="Mods para empezar"
              action={
                chosen.length > 0 && (
                  <button type="button" className="btn-ghost" onClick={() => setMods(new Set())}>
                    Quitar todos
                  </button>
                )
              }
            >
              <p className="mb-3 text-[13px] text-ink-muted">Se descargan de Modrinth con lo que necesiten. Puedes cambiarlos después en Contenido.</p>
              {GROUPS.map(([id, label]) => {
                const group = starters.filter((m) => m.group === id);
                if (!group.length) return null;
                return (
                  <div key={id} className="mb-3" role="group" aria-label={label}>
                    <h3 className="group-title">{label}</h3>
                    <div className="grid sm:grid-cols-2">
                      {group.map((m) => (
                        <label key={m.slug} className="check-row !items-start">
                          <input type="checkbox" className="mt-0.5" checked={mods.has(m.slug)} onChange={() => toggleMod(m.slug)} />
                          <span>
                            <b>{m.name}</b>
                            <small>{m.what}</small>
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                );
              })}
            </Card>
          )}
        </div>
        <div className="space-y-4 lg:sticky lg:top-4">
          <Card title="Tu instancia">
            <div className="space-y-5">
              <Field label="Nombre" value={name} onChange={(e) => setCustomName(e.target.value)} onBlur={() => !name.trim() && setCustomName(null)} />
              <MemorySlider
                min={ram.min}
                max={ram.max}
                total={totalMemory}
                modded={hasVersions(loader)}
                onChange={(min, max) => setRam({ min, max })}
              />
              {rows.length > 0 && (
                <FieldSelect
                  label="Ajustes del juego"
                  value={settingsFrom}
                  hint={settingsFrom ? "Se copian los controles, el vídeo, el sonido y la lista de servidores." : undefined}
                  onChange={(e) => setSettingsFrom(e.target.value)}
                >
                  <option value="">Los de Minecraft</option>
                  {rows.map((r) => (
                    <option key={r.id} value={r.instancePath}>
                      Copiar de {r.name}
                    </option>
                  ))}
                </FieldSelect>
              )}
              <button type="button" className="btn-gold w-full !py-3" disabled={!ready || progress !== null} onClick={() => void create()}>
                <IconCubes width={15} height={15} />
                {progress ?? (chosen.length ? `Crear con ${chosen.length} ${chosen.length === 1 ? "mod" : "mods"}` : "Crear instancia")}
              </button>
            </div>
          </Card>
          <Card title="¿Tienes un modpack de CurseForge?">
            <p className="mb-3 text-[13px] text-ink-muted">Impórtalo desde su ZIP o su carpeta. Necesita una clave de CurseForge en Ajustes.</p>
            <ModpackImportProgressBar progress={modpack.progress} error={modpack.error} />
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className="btn" disabled={modpack.busy} onClick={() => void modpack.pickZip()}>
                Archivo ZIP
              </button>
              <button type="button" className="btn" disabled={modpack.busy} onClick={() => void modpack.pickFolder()}>
                Carpeta
              </button>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
