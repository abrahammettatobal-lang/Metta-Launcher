import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { modGameData } from "../services/api/gameData";
import { newWorld, newWorldChoices, type Layer, type NewWorld } from "../services/api/newWorld";
import { GameSource, gameName, useGameNames, useItemIcons, type GameNames } from "../services/game/gameFiles";
import { launchInstance } from "../services/launchInstance";
import { ensureGameFiles } from "../services/minecraft/gameFilesDownload";
import { supportsQuickPlay } from "../services/minecraft/serverJoin";
import { applyIdea, BOTTOM, DIFFICULTIES, EMPTY_WORLD, hasRule, ideasFor, LANDS, MODES, moveLayer, START_RULES, surface, toggleRule, totalHeight, worldProblem, worldWarnings } from "../services/newworld/newworld";
import { terrainLink } from "../services/terrain/terrain";
import { ItemPicture, ItemSearch } from "../components/game/ItemSearch";
import { Num, Switch } from "../components/making/bits";
import { useAsync } from "../hooks/useAsync";
import { useInstances } from "../hooks/useInstances";
import { Card } from "../ui/Card";
import { cx } from "../ui/cx";
import { Empty } from "../ui/Empty";
import { Field, FieldSelect } from "../ui/Field";
import { IconArrowLeft, IconChevronDown, IconPlay, IconX } from "../ui/icons";
import { InstancePicker } from "../ui/InstancePicker";
import { LoadError, Notice, Skeleton } from "../ui/Status";
import { Topbar } from "../ui/Topbar";
import { tap, toastOk } from "../utils/tap";
import "../styles/player.css";
import "../styles/loot.css";
import "../styles/making.css";
import "../styles/newworld.css";
import { locale, t } from "../i18n";

export function NewWorldPage() {
  const { rows, current, select, loaded } = useInstances();
  const nav = useNavigate();
  const version = current?.minecraftVersion ?? "";
  const { data, error, reload } = useAsync(async () => {
    if (!current) return null;
    const [choices, game] = await Promise.all([newWorldChoices(version), modGameData(current.id, version)]);
    return { ...choices, items: game?.data.items ?? [] };
  }, [current?.id, version]);
  const [w, setW] = useState<NewWorld>(() => ({ ...EMPTY_WORLD, name: t(EMPTY_WORLD.name) }));
  const [busy, setBusy] = useState(false);
  const back = current ? `/worlds?i=${current.id}` : "/worlds";

  const create = async (then: "stay" | "play" | "terrain") => {
    const play = then === "play";
    if (!current) return;
    setBusy(true);
    await tap("Crear el mundo", async () => {
      const folder = await newWorld(current.instancePath, version, w);
      toastOk("Mundo creado", play ? "Abriendo Minecraft…" : then === "terrain" ? "Ahora elige cómo será." : "El terreno se genera la primera vez que entres.");
      nav(then === "terrain" ? terrainLink({ world: `${current.instancePath}/saves/${folder}`, name: w.name, version, instance: current.instancePath }) : back);
      if (play) await launchInstance(current.id, { joinWorld: folder });
    });
    setBusy(false);
  };
  const download = async () => {
    setBusy(true);
    await tap(`Descargar Minecraft ${version}`, () => ensureGameFiles(version, ["client"]));
    setBusy(false);
    void reload();
  };
  const problem = worldProblem(w);
  const missing = error?.includes("Abre una vez");

  return (
    <div className="space-y-6">
      <Topbar
        title={
          <span className="flex items-center gap-3">
            <Link to={back} className="btn-ghost !p-2" aria-label="Volver a los mundos">
              <IconArrowLeft width={17} height={17} />
            </Link>
            Nuevo mundo
          </span>
        }
        subtitle="Con opciones que el juego no enseña: el mar, la roca, un solo bioma o capa a capa."
        actions={
          <>
            <InstancePicker rows={rows} current={current} onSelect={select} />
            <button type="button" className="btn" disabled={busy || !data || !!problem} onClick={() => void create("stay")}>
              Crear
            </button>
            {supportsQuickPlay(version) && (
              <button type="button" className="btn-gold" disabled={busy || !data || !!problem} onClick={() => void create("play")}>
                <IconPlay width={13} height={13} /> Crear y jugar
              </button>
            )}
          </>
        }
      />
      {loaded && !current ? (
        <Empty title="Primero crea una instancia" description="Los mundos se guardan dentro de cada instancia." />
      ) : missing ? (
        <Empty
          title={`Falta descargar Minecraft ${version}`}
          description="Hace falta para saber cómo son sus mundos. Son unos 30 MB."
          action={
            <button type="button" className="btn-gold" disabled={busy} onClick={() => void download()}>
              {busy ? "Descargando…" : "Descargar"}
            </button>
          }
        />
      ) : error ? (
        <LoadError message={error} onRetry={() => void reload()} />
      ) : !data ? (
        <Skeleton rows={3} className="h-40" />
      ) : (
        <GameSource.Provider value={current?.id ?? null}>
          <Form w={w} setW={setW} lands={data.lands} biomes={data.biomes} items={data.items} problem={problem} busy={busy} onTerrain={() => void create("terrain")} />
        </GameSource.Provider>
      )}
    </div>
  );
}

interface FormProps {
  w: NewWorld;
  setW: (w: NewWorld) => void;
  lands: NewWorld["land"][];
  biomes: string[];
  items: string[];
  problem: string | null;
  busy: boolean;
  /** Crea el mundo y pasa a cambiar sus minerales, estructuras y biomas. */
  onTerrain: () => void;
}

function Form({ w, setW, lands, biomes, items, problem, busy, onTerrain }: FormProps) {
  const names = useGameNames();
  const known = useMemo(() => new Set(items), [items]);
  const ideas = useMemo(() => ideasFor(lands, biomes, known), [lands, biomes, known]);
  const places = useMemo(() => biomes.map((id) => ({ id, name: gameName(names, "biome", id) })).sort((a, b) => a.name.localeCompare(b.name, locale())), [biomes, names]);
  const blocks = useMemo(() => items.filter((i) => names[`block.${i.replace(/[:/]/g, ".")}`]), [items, names]);
  const icon = useItemIcons([...ideas.map((i) => `minecraft:${i.icon}`), ...(w.stone ? [w.stone] : [])]);
  const set = (part: Partial<NewWorld>) => setW({ ...w, ...part });
  const flat = w.land === "flat";
  const warnings = worldWarnings(w);
  return (
    <>
      <Card title="Empieza con una idea">
        <ul className="loot-ideas world-ideas">
          {ideas.map((i) => (
            <li key={i.title}>
              <button type="button" className="option-card making-idea" onClick={() => setW(applyIdea(w, i))}>
                <ItemPicture src={icon(`minecraft:${i.icon}`)} name={i.title} />
                <span>
                  <b>{i.title}</b>
                  <span>{i.what}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </Card>
      {problem && <Notice tone="warn">{problem}</Notice>}
      {warnings.map((t) => (
        <Notice key={t} tone="info">
          {t}
        </Notice>
      ))}
      <div className="grid items-start gap-6 lg:grid-cols-[1fr_1.15fr]">
        <Card title="La partida">
          <div className="space-y-4">
            <Field label="Nombre" maxLength={60} value={w.name} onChange={(e) => set({ name: e.target.value })} />
            <Field label="Semilla" hint="Un número o una palabra. La misma semilla da siempre el mismo terreno." placeholder="Al azar" value={w.seed} onChange={(e) => set({ seed: e.target.value })} />
            <div className="grid grid-cols-2 gap-4">
              <FieldSelect label="Modo de juego" value={w.hardcore ? "hard" : w.mode} onChange={(e) => (e.target.value === "hard" ? set({ mode: 0, hardcore: true, cheats: false }) : set({ mode: Number(e.target.value), hardcore: false, cheats: e.target.value === "1" || w.cheats }))}>
                {MODES.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
                <option value="hard">Extremo (una sola vida)</option>
              </FieldSelect>
              <FieldSelect label="Dificultad" disabled={w.hardcore} value={w.hardcore ? 3 : w.difficulty} onChange={(e) => set({ difficulty: Number(e.target.value) })}>
                {DIFFICULTIES.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label}
                  </option>
                ))}
              </FieldSelect>
            </div>
            <div>
              <Switch label="Trucos" hint="Para usar comandos y las creaciones de Metta." checked={w.cheats} onChange={(cheats) => set({ cheats })} />
              <Switch label="Cofre de bonificación" hint="Con herramientas y comida para empezar." checked={w.bonusChest} onChange={(bonusChest) => set({ bonusChest })} />
              <Switch label={flat ? "Aldeas y fortalezas" : "Aldeas, templos y mazmorras"} checked={w.structures} onChange={(structures) => set({ structures })} />
              {START_RULES.map((r) => (
                <Switch key={r.legacy} label={r.label} hint={r.what} checked={hasRule(w, r.legacy)} onChange={() => setW(toggleRule(w, r.legacy))} />
              ))}
            </div>
          </div>
        </Card>
        <Card title="El terreno">
          <div className="space-y-5">
            <div className="world-lands" role="group" aria-label="Tipo de terreno">
              {LANDS.filter((l) => lands.includes(l.id)).map((l) => (
                <button key={l.id} type="button" className={cx("option-card", l.id === w.land && "on")} aria-pressed={l.id === w.land} onClick={() => set({ land: l.id })}>
                  <b>{l.label}</b>
                  <span>{l.what}</span>
                </button>
              ))}
            </div>
            <FieldSelect label="Bioma" value={w.biome ?? ""} onChange={(e) => set({ biome: e.target.value || null })}>
              <option value="">{flat ? "Llanura" : "Todos, como siempre"}</option>
              {places.map((b) => (
                <option key={b.id} value={b.id}>
                  {flat ? b.name : `Solo ${b.name}`}
                </option>
              ))}
            </FieldSelect>
            {flat ? (
              <>
                <Switch label="Árboles y minerales" hint="Lo que tenga ese bioma." checked={w.decorated} onChange={(decorated) => set({ decorated })} />
                <Layers list={w.layers} names={names} blocks={blocks} onChange={(layers) => set({ layers })} />
              </>
            ) : (
              <>
                <Switch label="Cambiar el mar" hint="Su altura y de qué está hecho." checked={!!w.sea} onChange={(v) => set({ sea: v ? { level: 63, fluid: "water" } : null })} />
                {w.sea && (
                  <div className="space-y-4">
                    <FieldSelect label="Lleno de" value={w.sea.fluid} onChange={(e) => set({ sea: { ...w.sea!, fluid: e.target.value as "water" } })}>
                      <option value="water">Agua</option>
                      <option value="lava">Lava</option>
                      <option value="air">Nada: está seco</option>
                    </FieldSelect>
                    <label className="block">
                      <span className="field-label">
                        Altura del mar: {w.sea.level} {w.sea.level === 63 && "(lo normal)"}
                      </span>
                      <input type="range" className="slider" min={-64} max={200} value={w.sea.level} onChange={(e) => set({ sea: { ...w.sea!, level: Number(e.target.value) } })} />
                    </label>
                  </div>
                )}
                <div>
                  <ItemSearch names={names} ids={blocks} label="De qué está hecha la tierra" placeholder="Piedra. Escribe otro bloque para cambiarlo…" max={6} onPick={(i) => set({ stone: i.id === "minecraft:stone" ? null : i.id })} />
                  {w.stone && (
                    <button type="button" className="chip mt-2" title="Volver a la piedra" onClick={() => set({ stone: null })}>
                      <ItemPicture src={icon(w.stone)} name={gameName(names, "item", w.stone)} /> {gameName(names, "item", w.stone)} <IconX width={12} height={12} />
                    </button>
                  )}
                </div>
                <button type="button" className="option-card w-full" disabled={busy || !!problem} onClick={onTerrain}>
                  <b>Crear y seguir con el terreno</b>
                  <span>Minerales, estructuras, biomas y tus propias construcciones por el mundo.</span>
                </button>
              </>
            )}
          </div>
        </Card>
      </div>
    </>
  );
}

/** Las capas de un mundo plano, dibujadas de arriba abajo como un corte del suelo. */
function Layers({ list, names, blocks, onChange }: { list: Layer[]; names: GameNames; blocks: string[]; onChange: (l: Layer[]) => void }) {
  const icon = useItemIcons(list.map((l) => l.block));
  const set = (i: number, part: Partial<Layer>) => onChange(list.map((l, j) => (j === i ? { ...l, ...part } : l)));
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <span className="field-label">Capas</span>
        <span className="text-[12.5px] text-ink-faint">
          {list.length ? `${totalHeight(list)} de alto · se camina a la altura ${surface(list)}` : `Nada desde la altura ${BOTTOM}`}
        </span>
      </div>
      <ul className="world-layers">
        {list.map((l, i) => ({ l, i })).reverse().map(({ l, i }) => {
          const name = gameName(names, "item", l.block);
          return (
            <li key={i} style={{ minHeight: Math.min(96, 46 + l.height) }}>
              <ItemPicture src={icon(l.block)} name={name} />
              <span>{name}</span>
              <Num label={`Alto de ${name}`} value={l.height} min={1} max={384} suffix={l.height === 1 ? "bloque" : "bloques"} onChange={(n) => set(i, { height: Math.round(n) })} />
              <button type="button" className="btn-ghost !p-1 rotate-180" aria-label={`Subir ${name}`} disabled={i === list.length - 1} onClick={() => onChange(moveLayer(list, i, 1))}>
                <IconChevronDown width={14} height={14} />
              </button>
              <button type="button" className="btn-ghost !p-1" aria-label={`Bajar ${name}`} disabled={i === 0} onClick={() => onChange(moveLayer(list, i, -1))}>
                <IconChevronDown width={14} height={14} />
              </button>
              <button type="button" className="btn-ghost !p-1" aria-label={`Quitar ${name}`} onClick={() => onChange(list.filter((_, j) => j !== i))}>
                <IconX width={13} height={13} />
              </button>
            </li>
          );
        })}
      </ul>
      <ItemSearch names={names} ids={blocks} label="Añadir una capa encima" placeholder="Tierra, cristal, lana…" max={6} onPick={(b) => onChange([...list, { block: b.id, height: 1 }])} />
    </div>
  );
}
