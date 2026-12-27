import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { blueprintList } from "../../services/api/blueprints";
import { terrainAddBuild, type BuildPlace, type Land, type OwnBuild, type TerrainPlan } from "../../services/api/terrain";
import { useGameNames } from "../../services/game/gameFiles";
import { tableName } from "../../services/loot/loot";
import { biomeName, biomesFor, BUILD_PLACES, buildWarnings, FREQUENCIES, locateCommand, mobName } from "../../services/terrain/terrain";
import { useAsync } from "../../hooks/useAsync";
import { ask } from "../../ui/dialogs/ask";
import { Card } from "../../ui/Card";
import { cx } from "../../ui/cx";
import { Empty } from "../../ui/Empty";
import { FieldSelect } from "../../ui/Field";
import { IconBlueprint, IconCopy, IconPlus, IconTrash, IconX } from "../../ui/icons";
import { Notice } from "../../ui/Status";
import { copyText } from "../../utils/copy";
import { tap, toastOk } from "../../utils/tap";
import { Num, Switch } from "../making/bits";
import { locale } from "../../i18n";

interface Props {
  land: Land;
  plan: TerrainPlan;
  world: string;
  version: string;
  instance: string;
  /** Espera a que termine de guardarse lo anterior. */
  settle: () => Promise<void>;
  onChange: (p: TerrainPlan) => void;
}

export function Builds({ land, plan, world, version, instance, settle, onChange }: Props) {
  const files = useAsync(async () => (instance ? blueprintList(instance) : []), [instance]);
  const [busy, setBusy] = useState(false);
  const plans = `/blueprints`;
  const add = async () => {
    const file = await ask.choose({
      title: "¿Qué construcción?",
      message: "Aparecerá sola en las zonas nuevas del mundo.",
      options: (files.data ?? []).map((f) => ({ value: f.file, label: f.name })),
    });
    if (!file) return;
    setBusy(true);
    await tap("Añadir la construcción", async () => {
      await settle();
      const made = await terrainAddBuild(world, version, instance, file);
      onChange({ ...plan, builds: [...plan.builds, made] });
      toastOk("Construcción añadida", made.name);
    });
    setBusy(false);
  };
  const edit = (b: OwnBuild) => onChange({ ...plan, builds: plan.builds.map((x) => (x.id === b.id ? b : x)) });
  const none = files.data && !files.data.length;
  const button = (
    <button type="button" className="btn-gold" disabled={busy || !files.data?.length} onClick={() => void add()}>
      <IconPlus width={14} height={14} /> {busy ? "Añadiendo…" : "Añadir construcción"}
    </button>
  );
  if (!plan.builds.length) {
    return (
      <Empty
        icon={<IconBlueprint width={22} height={22} />}
        title="Tus casas, por todo el mundo"
        description={
          none
            ? "Primero hace falta un plano: importa uno o recorta algo que hayas construido, desde «Planos»."
            : "Elige un plano y el mundo lo colocará solo, como hace con las aldeas y los templos: con su botín y con quien lo guarde."
        }
        action={
          none ? (
            <Link className="btn-gold" to={plans}>
              Ir a Planos
            </Link>
          ) : (
            button
          )
        }
      />
    );
  }
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13.5px] text-ink-muted">Se colocan en las zonas que aún no se han visitado.</p>
        {button}
      </div>
      <div className="grid items-start gap-6 xl:grid-cols-2">
        {plan.builds.map((b) => (
          <BuildCard key={b.id} land={land} build={b} onChange={edit} onRemove={() => onChange({ ...plan, builds: plan.builds.filter((x) => x.id !== b.id) })} />
        ))}
      </div>
    </div>
  );
}

function BuildCard({ land, build: b, onChange, onRemove }: { land: Land; build: OwnBuild; onChange: (b: OwnBuild) => void; onRemove: () => void }) {
  const names = useGameNames();
  const set = (part: Partial<OwnBuild>) => onChange({ ...b, ...part });
  const biomes = useMemo(() => biomesFor(land, b.place).map((x) => ({ id: x.id, name: biomeName(names, x.id) })).sort((x, y) => x.name.localeCompare(y.name, locale())), [land, b.place, names]);
  const loot = useMemo(() => land.loot.map((id) => ({ id, name: tableName(names, id) })).sort((x, y) => x.name.localeCompare(y.name, locale())), [land, names]);
  const mobs = useMemo(() => Object.keys(land.mobs).map((id) => ({ id, name: mobName(names, id) })).sort((x, y) => x.name.localeCompare(y.name, locale())), [land, names]);
  const inside = b.guards === null ? "usual" : b.guards.length ? "own" : "none";
  const every = FREQUENCIES.some((f) => f.every === b.every) ? b.every : 28;
  const remove = async () => {
    if (await ask.confirm({ title: `¿Quitar «${b.name}»?`, message: "Las que ya se hayan colocado se quedan. Tu plano no se borra.", confirmLabel: "Quitar", danger: true })) onRemove();
  };
  return (
    <Card
      title={b.name}
      action={
        <button type="button" className="btn-ghost" aria-label={`Quitar ${b.name}`} onClick={() => void remove()}>
          <IconTrash width={14} height={14} />
        </button>
      }
    >
      <div className="space-y-5">
        <p className="text-[13px] text-ink-muted">
          {b.size.join(" × ")} bloques
          {b.chests > 0 && ` · ${b.chests} ${b.chests === 1 ? "cofre" : "cofres"}`}
        </p>
        <div className="world-lands" role="group" aria-label="Dónde aparece">
          {BUILD_PLACES.map((p) => (
            <button key={p.id} type="button" className={cx("option-card", p.id === b.place && "on")} aria-pressed={p.id === b.place} onClick={() => set({ place: p.id as BuildPlace, biomes: [] })}>
              <b>{p.label}</b>
              <span>{p.what}</span>
            </button>
          ))}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <FieldSelect label="Cada cuánto" value={every} onChange={(e) => set({ every: Number(e.target.value) })}>
            {FREQUENCIES.map((f) => (
              <option key={f.every} value={f.every}>
                {f.label}
              </option>
            ))}
          </FieldSelect>
          <FieldSelect label="En qué biomas" value="" onChange={(e) => e.target.value && set({ biomes: [...b.biomes, e.target.value] })}>
            <option value="">{b.biomes.length ? "Añadir otro…" : "En todos los que encajen"}</option>
            {biomes.filter((x) => !b.biomes.includes(x.id)).map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </FieldSelect>
        </div>
        <Chips items={b.biomes.map((id) => ({ id, name: biomeName(names, id) }))} onRemove={(id) => set({ biomes: b.biomes.filter((x) => x !== id) })} />
        <div>
          {b.place !== "underground" && b.place !== "sky" && (
            <div className="making-switch">
              <span>
                <b>Hundirla en el suelo</b>
                <small>Con 0, su primera capa queda a ras de tierra. En negativo, se levanta.</small>
              </span>
              <Num label="Bloques que se hunde" value={b.sink} min={-64} max={64} suffix="bloques" onChange={(n) => set({ sink: Math.round(n) })} />
            </div>
          )}
          {b.place !== "sky" && <Switch label="Que el terreno se amolde" hint={b.place === "underground" ? "Se rodea de roca, aunque caiga en una cueva." : "Rellena por debajo y despeja alrededor."} checked={b.fit} onChange={(fit) => set({ fit })} />}
          <Switch label="Vaciarla por dentro" hint="Sin tierra ni piedra bajo sus techos." checked={b.clear} onChange={(clear) => set({ clear })} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {b.chests > 0 && (
            <FieldSelect label="Qué hay en los cofres" value={b.loot ?? ""} onChange={(e) => set({ loot: e.target.value || null })}>
              <option value="">Nada</option>
              {loot.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </FieldSelect>
          )}
          <FieldSelect label="Quién sale dentro" value={inside} onChange={(e) => set({ guards: e.target.value === "usual" ? null : e.target.value === "none" ? [] : [{ id: "minecraft:pillager" in land.mobs ? "minecraft:pillager" : "minecraft:zombie", weight: 10 }] })}>
            <option value="usual">Los de siempre</option>
            <option value="none">Ningún monstruo</option>
            <option value="own">Quien yo diga</option>
          </FieldSelect>
        </div>
        {inside === "own" && (
          <div>
            <Chips items={b.guards!.map((g) => ({ id: g.id, name: mobName(names, g.id) }))} onRemove={(id) => set({ guards: b.guards!.filter((g) => g.id !== id) })} />
            <FieldSelect label="Añadir guardián" value="" onChange={(e) => e.target.value && set({ guards: [...b.guards!, { id: e.target.value, weight: 10 }] })}>
              <option value="">Elegir…</option>
              {mobs.filter((m) => !b.guards!.some((g) => g.id === m.id)).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </FieldSelect>
          </div>
        )}
        {buildWarnings(b).map((w) => (
          <Notice key={w} tone="warn">
            {w}
          </Notice>
        ))}
        <button type="button" className="terrain-command" title="Copiar" onClick={() => void copyText(locateCommand(b), "Orden copiada")}>
          <code>{locateCommand(b)}</code>
          <span>Con trucos, dice dónde está la más cercana</span>
          <IconCopy width={13} height={13} />
        </button>
      </div>
    </Card>
  );
}

function Chips({ items, onRemove }: { items: { id: string; name: string }[]; onRemove: (id: string) => void }) {
  if (!items.length) return null;
  return (
    <div className="chips mb-3">
      {items.map((i) => (
        <button key={i.id} type="button" className="chip" aria-label={`Quitar ${i.name}`} onClick={() => onRemove(i.id)}>
          {i.name} <IconX width={11} height={11} />
        </button>
      ))}
    </div>
  );
}
