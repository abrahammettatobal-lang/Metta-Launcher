import { useEffect, useRef, useState } from "react";
import { hostCreate, onHostInstall, onHostMods, type HostInfo, type HostKind } from "../../services/api/hosting";
import { worldsList } from "../../services/api/worlds";
import { accountsList, systemMemory, type InstanceRow } from "../../services/bridge";
import { subscribeDownloadProgress } from "../../services/downloads/downloadEvents";
import { installerJava, KIND_NAMES, modsSummary, usesMods } from "../../services/hosting/hostActions";
import { compareVersions, storedValue, suggestedMemory } from "../../services/hosting/properties";
import { fetchVersionCatalog } from "../../services/minecraft/versionCatalogService";
import { MemorySlider } from "../instances/MemorySlider";
import { useAsync } from "../../hooks/useAsync";
import { Card } from "../../ui/Card";
import { Field, FieldSelect } from "../../ui/Field";
import { Progress } from "../../ui/Progress";
import { LoadError, Notice } from "../../ui/Status";
import { Toggle } from "../../ui/Toggle";
import { cx } from "../../ui/cx";
import { formatBytes } from "../../utils/format";
import { tap, toastOk, toastWarn } from "../../utils/tap";
import { t } from "../../i18n";

const KINDS: { value: HostKind; title: string; help: string }[] = [
  { value: "vanilla", title: "Normal", help: "El servidor oficial de Minecraft, tal cual." },
  { value: "paper", title: "Paper", help: "Más fluido con varias personas y admite plugins." },
  { value: "fabric", title: "Fabric", help: "Para jugar con mods de Fabric." },
  { value: "forge", title: "Forge", help: "Para jugar con mods de Forge." },
  { value: "neoforge", title: "NeoForge", help: "Para mods de NeoForge, desde la 1.20.2." },
];

interface Props {
  rows: InstanceRow[];
  onDone: (host: HostInfo) => void;
  onCancel?: () => void;
}

export function CreateHost({ rows, onDone, onCancel }: Props) {
  const { data: catalog, error, reload } = useAsync(fetchVersionCatalog, []);
  const { data: total } = useAsync(systemMemory, []);
  const { data: account } = useAsync(async () => (await accountsList()).find((a) => a.isActive) ?? null, []);
  /** Instancia a la que se parece el servidor: mismo Minecraft, mismo cargador, mismos mods. */
  const [like, setLike] = useState("");
  const [name, setName] = useState(() => t("Mi servidor"));
  const [kind, setKind] = useState<HostKind>("vanilla");
  const [version, setVersion] = useState("");
  const [memory, setMemory] = useState<number | null>(null);
  const [gamemode, setGamemode] = useState("survival");
  const [difficulty, setDifficulty] = useState("normal");
  const [online, setOnline] = useState<boolean | null>(null);
  const [source, setSource] = useState("");
  const [world, setWorld] = useState("");
  const [seed, setSeed] = useState("");
  const [step, setStep] = useState<{ percent: number | null; text: string } | null>(null);
  const id = useRef(crypto.randomUUID().replace(/-/g, "").slice(0, 12));

  const { data: worlds } = useAsync(async () => (source ? await worldsList(source) : []), [source]);
  const chosen = worlds?.find((w) => w.folder === world);
  const releases = catalog?.all.filter((v) => v.category === "release" && compareVersions(v.id, "1.7.10") >= 0) ?? [];
  const modded = rows.filter((r) => usesMods(r.loaderType) && compareVersions(r.minecraftVersion, "1.7.10") >= 0);
  const base = modded.find((r) => r.id === like) ?? null;
  const copyFrom = (id: string) => {
    setLike(id);
    const r = modded.find((x) => x.id === id);
    if (!r || !usesMods(r.loaderType)) return;
    setKind(r.loaderType);
    setVersion(r.minecraftVersion);
    if (name === "Mi servidor" || modded.some((x) => x.name === name)) setName(r.name.slice(0, 60));
  };
  useEffect(() => {
    // La versión de su última instancia es con la que va a entrar.
    if (!version && catalog) {
      const mine = rows.map((r) => r.minecraftVersion).find((v) => releases.some((x) => x.id === v));
      setVersion(mine ?? catalog.latestRelease);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalog, rows]);
  useEffect(() => {
    const off = subscribeDownloadProgress((p) => {
      if (p.id !== `host-${id.current}` || p.state !== "downloading") return;
      setStep({ percent: p.total ? Math.min(100, Math.round((p.received / p.total) * 100)) : null, text: `Descargando · ${formatBytes(p.received)}` });
    });
    const steps = onHostInstall((e) => e.id === id.current && setStep({ percent: null, text: e.text }));
    const mods = onHostMods((e) => {
      if (e.id !== id.current) return;
      const { title, detail } = modsSummary(e.result);
      (e.result.unsure ? toastWarn : toastOk)(title, detail);
    });
    return () => [off, steps, mods].forEach((o) => void o.then((f) => f()));
  }, []);

  const offline = account?.kind === "offline";
  const onlineMode = online ?? !offline;
  const memoryMb = memory ?? suggestedMemory(kind, total ?? null);
  // Abrir un mundo en una versión anterior a la suya lo estropea.
  const tooOld = !!chosen?.version && compareVersions(version, chosen.version) < 0;
  const noNeo = kind === "neoforge" && !!version && compareVersions(version, "1.20.2") < 0;
  const ready = !!name.trim() && !!version && !step && (!source || !!world) && !tooOld && !noNeo;
  const create = () =>
    tap("Crear el servidor", async () => {
      setStep({ percent: null, text: "Buscando la descarga oficial…" });
      try {
        const java = await installerJava(kind, version, () => setStep({ percent: null, text: "Preparando Java…" }));
        const host = await hostCreate(id.current, {
          name: name.trim(),
          kind,
          version,
          memoryMb,
          world: source && world ? { instancePath: source, folder: world } : null,
          properties: {
            motd: name.trim(),
            gamemode: storedValue("gamemode", gamemode, version),
            difficulty: storedValue("difficulty", difficulty, version),
            "online-mode": String(onlineMode),
            // Sin esto, las cuentas locales no pueden escribir en el chat.
            ...(onlineMode ? {} : { "enforce-secure-profile": "false" }),
            ...(source ? {} : { "level-seed": seed.trim() }),
            // Muchos mods dan alas o mochilas, y el servidor echa a quien cree que vuela.
            ...(usesMods(kind) ? { "allow-flight": "true" } : {}),
          },
          ...(base ? { loader: base.loaderVersion, modsFrom: base.instancePath } : {}),
        }, java);
        toastOk("Servidor creado", host.name);
        onDone(host);
      } finally {
        setStep(null);
      }
    });

  return (
    <form
      className="host-create"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) void create();
      }}
    >
      <Card title="Servidor">
        <div className="space-y-5">
          {error && <LoadError message={error} onRetry={() => void reload()} />}
          <Field label="Nombre" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
          {modded.length > 0 && (
            <FieldSelect label="Para jugar con" value={like} onChange={(e) => copyFrom(e.target.value)}>
              <option value="">Lo que elija abajo</option>
              {modded.map((r) => (
                <option key={r.id} value={r.id}>
                  Los mods de «{r.name}» ({KIND_NAMES[r.loaderType as HostKind]} {r.minecraftVersion})
                </option>
              ))}
            </FieldSelect>
          )}
          {base ? (
            <Notice>
              El servidor será igual que «{base.name}»: {KIND_NAMES[kind]} para Minecraft {version}, con sus mods y sus ajustes. Los mods que solo cambian el juego en tu pantalla se quedan fuera.
            </Notice>
          ) : (
            <>
              <div>
                <span className="field-label">Tipo</span>
                <div className="host-kinds" role="radiogroup" aria-label="Tipo de servidor">
                  {KINDS.map((k) => (
                    <button key={k.value} type="button" role="radio" aria-checked={kind === k.value} className={cx(kind === k.value && "on")} onClick={() => setKind(k.value)}>
                      <b>{k.title}</b>
                      <span>{k.help}</span>
                    </button>
                  ))}
                </div>
              </div>
              <FieldSelect label="Versión de Minecraft" hint="La misma que usarán los jugadores." value={version} disabled={!catalog} onChange={(e) => setVersion(e.target.value)}>
                {!catalog && <option value="">Cargando versiones…</option>}
                {releases.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.id}
                  </option>
                ))}
              </FieldSelect>
              {noNeo && <Notice tone="bad">NeoForge empieza en la 1.20.2. Para la {version}, elige Forge.</Notice>}
            </>
          )}
          <MemorySlider label="Memoria para el servidor" hideReserve min={512} max={memoryMb} total={total ?? null} modded={usesMods(kind)} onChange={(_, max) => setMemory(max)} />
          <p className="text-[12.5px] text-ink-faint">Si vas a jugar en este mismo equipo, cuenta también con la memoria del juego.</p>
        </div>
      </Card>
      <Card title="Mundo y jugadores">
        <div className="space-y-5">
          <FieldSelect
            label="Mundo"
            value={source}
            onChange={(e) => {
              setSource(e.target.value);
              setWorld("");
            }}
          >
            <option value="">Crear uno nuevo</option>
            {rows.map((r) => (
              <option key={r.id} value={r.instancePath}>
                Copiar uno de «{r.name}»
              </option>
            ))}
          </FieldSelect>
          {source ? (
            <FieldSelect label="¿Cuál?" value={world} onChange={(e) => setWorld(e.target.value)} hint="Se usa una copia: el original no se toca.">
              <option value="">{worlds?.length === 0 ? "Esa instancia no tiene mundos" : "Elige un mundo"}</option>
              {worlds?.map((w) => (
                <option key={w.folder} value={w.folder}>
                  {w.name} {w.version ? `(${w.version})` : ""}
                </option>
              ))}
            </FieldSelect>
          ) : (
            <Field label="Semilla" placeholder="Al azar" value={seed} onChange={(e) => setSeed(e.target.value)} />
          )}
          {tooOld && <Notice tone="bad">Ese mundo es de la {chosen?.version}. Elige esa versión o una más nueva: abrirlo con una anterior lo estropearía.</Notice>}
          <div className="grid gap-4 sm:grid-cols-2">
            <FieldSelect label="Modo de juego" value={gamemode} onChange={(e) => setGamemode(e.target.value)}>
              <option value="survival">Supervivencia</option>
              <option value="creative">Creativo</option>
              <option value="adventure">Aventura</option>
            </FieldSelect>
            <FieldSelect label="Dificultad" value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
              <option value="peaceful">Pacífico</option>
              <option value="easy">Fácil</option>
              <option value="normal">Normal</option>
              <option value="hard">Difícil</option>
            </FieldSelect>
          </div>
          <ul className="rule-list">
            <li>
              <div className="min-w-0">
                <b>Solo cuentas de Microsoft</b>
                <p>Comprueba que cada jugador es quien dice ser.</p>
              </div>
              <Toggle label="Solo cuentas de Microsoft" checked={onlineMode} onChange={setOnline} />
            </li>
          </ul>
          {offline && onlineMode && <Notice tone="warn">Tu cuenta «{account?.username}» es local: con esto activado no podrás entrar a tu propio servidor.</Notice>}
          {!onlineMode && <Notice tone="warn">Podrá entrar cualquiera con cualquier nombre. Comparte la dirección solo con gente de confianza y activa «Solo invitados» en Jugadores.</Notice>}
          {step && <Progress value={step.percent} detail={step.text} />}
          <div className="flex justify-end gap-2">
            {onCancel && (
              <button type="button" className="btn" disabled={!!step} onClick={onCancel}>
                Cancelar
              </button>
            )}
            <button type="submit" className="btn-gold" disabled={!ready}>
              {step ? "Creando…" : "Crear servidor"}
            </button>
          </div>
        </div>
      </Card>
    </form>
  );
}
