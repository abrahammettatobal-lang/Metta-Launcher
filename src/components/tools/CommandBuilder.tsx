import { useMemo, useState } from "react";
import { CREATURES } from "../../services/making/base";
import { fieldsFor, inBlock, kindsFor, optionsFor, startOf, type FieldDef, type Values } from "../../services/tools/builder";
import { CHAT_LIMIT, type Favourite } from "../../services/tools/favourites";
import { gameName, pretty, useItemIcons, type Findable, type GameNames } from "../../services/game/gameFiles";
import { copyText } from "../../utils/copy";
import { COLORS } from "../../services/texts/texts";
import { Card } from "../../ui/Card";
import { cx } from "../../ui/cx";
import { Field, FieldSelect } from "../../ui/Field";
import { IconCopy, IconStar } from "../../ui/icons";
import { Menu } from "../../ui/Menu";
import { Notice } from "../../ui/Status";
import { ItemPicture, ItemSearch } from "../game/ItemSearch";
import { Num, Switch } from "../making/bits";
import { locale } from "../../i18n";

interface Props {
  version: string;
  names: GameNames;
  items: string[];
  onSave: (f: Favourite) => void;
}

const byName = (a: Findable, b: Findable) => a.name.localeCompare(b.name, locale());
const creatureName = (names: GameNames, id: string) => names[`entity.${id.replace(/[:/]/g, ".")}`] ?? pretty(id);

export function CommandBuilder({ version, names, items, onSave }: Props) {
  const kinds = useMemo(() => kindsFor(version), [version]);
  const [id, setId] = useState("give");
  const [all, setAll] = useState<Record<string, Values>>({});
  const icon = useItemIcons(kinds.map((k) => `minecraft:${k.icon}`));
  const kind = kinds.find((k) => k.id === id) ?? kinds[0]!;
  const v = { ...startOf(kind), ...all[kind.id] };
  const set = (key: string, value: string | number | boolean) => setAll((old) => ({ ...old, [kind.id]: { ...old[kind.id], [key]: value } }));
  const pools = useMemo(() => {
    const known = new Set(items);
    const block = items.filter((i) => names[`block.${i.replace(/[:/]/g, ".")}`]).map((i) => ({ id: i, name: gameName(names, "block", i) }));
    const creature = Object.keys(CREATURES)
      .map((c) => `minecraft:${c}`)
      .filter((c) => !known.size || known.has(`${c}_spawn_egg`) || ["giant", "illusioner"].some((x) => c.endsWith(x)))
      .map((c) => ({ id: c, name: creatureName(names, c) }));
    const biome = Object.keys(names).filter((k) => k.startsWith("biome.minecraft.")).map((k) => ({ id: `minecraft:${k.slice(16)}`, name: names[k]! }));
    return { block: block.sort(byName), creature: creature.sort(byName), biome: biome.sort(byName) };
  }, [items, names]);
  const text = kind.make(version, v);
  const problem = kind.problem?.(v) ?? null;
  const long = text.length > CHAT_LIMIT;
  const fields = fieldsFor(kind, version, v);
  const plain = fields.filter((f) => f.kind !== "switch");
  const switches = fields.filter((f) => f.kind === "switch");
  return (
    <Card title="Crear un comando">
      <div className="builder-kinds" role="group" aria-label="Qué quieres hacer">
        {kinds.map((k) => (
          <button key={k.id} type="button" className={cx("option-card", k.id === kind.id && "on")} aria-pressed={k.id === kind.id} onClick={() => setId(k.id)}>
            <ItemPicture src={icon(`minecraft:${k.icon}`)} name={k.title} />
            <b>{k.title}</b>
          </button>
        ))}
      </div>
      <div className="builder-fields">
        {plain.map((f) => (
          <Input key={`${kind.id}.${f.key}`} field={f} value={v[f.key]!} version={version} names={names} items={items} pools={pools} onChange={(x) => set(f.key, x)} />
        ))}
      </div>
      {switches.length > 0 && (
        <div className="making-switches mt-3">
          {switches.map((f) => (
            <Switch key={`${kind.id}.${f.key}`} label={f.label} hint={f.hint} checked={!!v[f.key]} onChange={(x) => set(f.key, x)} />
          ))}
        </div>
      )}
      <div className="builder-out">
        <code>{text}</code>
        <div>
          <button type="button" className="btn-gold" disabled={!!problem} onClick={() => void copyText(text, "Comando copiado")}>
            <IconCopy width={14} height={14} /> Copiar
          </button>
          <button type="button" className="btn-ghost" disabled={!!problem} onClick={() => onSave({ text, name: kind.title })}>
            <IconStar width={14} height={14} /> Guardar en los míos
          </button>
          <Menu
            label="Más formas de copiarlo"
            items={[
              { label: "En un bloque de comandos", icon: <IconCopy width={14} height={14} />, disabled: !!problem, onSelect: () => void copyText(inBlock(version, text, false), "Copiado: te dará un bloque que lo hace al pulsar un botón") },
              { label: "En un bloque que lo repite sin parar", icon: <IconCopy width={14} height={14} />, disabled: !!problem, onSelect: () => void copyText(inBlock(version, text, true), "Copiado: te dará un bloque que lo repite sin parar") },
            ]}
          />
        </div>
      </div>
      {problem && <Notice tone="warn">{problem}</Notice>}
      {!problem && long && <Notice tone="warn">Tiene {text.length} letras y en el chat solo caben {CHAT_LIMIT}. Ponlo a mano dentro de un bloque de comandos o usa la consola del servidor.</Notice>}
    </Card>
  );
}

interface InputProps {
  field: FieldDef;
  value: string | number | boolean;
  version: string;
  names: GameNames;
  items: string[];
  pools: Record<"block" | "creature" | "biome", Findable[]>;
  onChange: (v: string | number | boolean) => void;
}

function Input({ field: f, value, version, names, items, pools, onChange }: InputProps) {
  if (f.kind === "number") {
    return (
      <div>
        <span className="field-label">{f.label}</span>
        <Num label={f.label} value={Number(value)} min={f.min} max={f.max} suffix={f.suffix} onChange={onChange} />
        {f.hint && <p className="mt-1.5 text-[12.5px] text-ink-muted">{f.hint}</p>}
      </div>
    );
  }
  if (f.kind === "text") return <Field label={f.label} value={String(value)} maxLength={f.max} placeholder={f.placeholder} onChange={(e) => onChange(e.target.value)} />;
  if (f.kind === "choice") {
    return (
      <FieldSelect label={f.label} value={String(value)} onChange={(e) => onChange(e.target.value)}>
        {optionsFor(f, version).map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </FieldSelect>
    );
  }
  if (f.kind === "color") {
    return (
      <div>
        <span className="field-label">{f.label}</span>
        <div className="making-colors">
          {COLORS.filter((c) => c.code !== "0").map((c) => (
            <button key={c.code} type="button" className={c.hex === value ? "on" : ""} style={{ background: c.hex }} aria-label={c.name} title={c.name} aria-pressed={c.hex === value} onClick={() => onChange(c.hex)} />
          ))}
          <input type="color" aria-label={`${f.label}: otro color`} title="Otro color" value={String(value)} onChange={(e) => onChange(e.target.value)} />
        </div>
      </div>
    );
  }
  if (f.kind === "switch") return null;
  if (f.kind === "biome") {
    return (
      <FieldSelect label={f.label} value={String(value)} onChange={(e) => onChange(e.target.value)}>
        {pools.biome.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name}
          </option>
        ))}
      </FieldSelect>
    );
  }
  return <Thing key={String(value)} label={f.label} id={String(value)} among={f.kind === "item" ? undefined : pools[f.kind]} creature={f.kind === "creature"} names={names} items={items} onPick={onChange} />;
}

/** Lo elegido, con su dibujo; al pulsarlo se busca otro. */
function Thing({ label, id, among, creature, names, items, onPick }: { label: string; id: string; among?: Findable[]; creature: boolean; names: GameNames; items: string[]; onPick: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const picture = (x: string) => (creature ? `${x}_spawn_egg` : x);
  const icon = useItemIcons([picture(id)]);
  const name = creature ? creatureName(names, id) : gameName(names, "item", id);
  if (open) return <ItemSearch names={names} ids={items} among={among} picture={picture} label={label} max={6} placeholder={creature ? "Gato, zombi, aldeano…" : undefined} onPick={(i) => (i.id === id ? setOpen(false) : onPick(i.id))} />;
  return (
    <div>
      <span className="field-label">{label}</span>
      <button type="button" className="builder-thing" title="Cambiar" onClick={() => setOpen(true)}>
        <ItemPicture src={icon(picture(id))} name={name} />
        {name}
      </button>
    </div>
  );
}
