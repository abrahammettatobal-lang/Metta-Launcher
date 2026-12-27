import { useMemo, useState } from "react";
import { COMMANDS } from "../../services/tools/commands";
import { CHAT_LIMIT, has, MINE, move, put, READY, remove, type Favourite } from "../../services/tools/favourites";
import type { GameNames } from "../../services/game/gameFiles";
import { useStored } from "../../hooks/useStored";
import { rankBy } from "../../utils/rank";
import { copyText } from "../../utils/copy";
import { toastOk } from "../../utils/tap";
import { Card } from "../../ui/Card";
import { Modal } from "../../ui/dialogs/Modal";
import { Field, FieldTextarea } from "../../ui/Field";
import { IconChevronDown, IconCopy, IconPencil, IconPlus, IconStar, IconTrash } from "../../ui/icons";
import { Menu } from "../../ui/Menu";
import { Switch } from "../making/bits";
import { CommandBuilder } from "./CommandBuilder";
import { t } from "../../i18n";

export function CommandsTab({ version, names, items }: { version: string; names: GameNames; items: string[] }) {
  const [text, setText] = useState("");
  const [mine, setMine] = useStored<Favourite[]>(MINE, []);
  const [ready, setReady] = useStored(READY, true);
  const [editing, setEditing] = useState<Favourite | null>(null);
  const groups = useMemo(() => {
    if (!text.trim()) return COMMANDS;
    const found = rankBy(COMMANDS.flatMap((g) => g.items), text, (c) => `${t(c.does)} ${c.text}`);
    return found.length ? [{ group: "Resultados", items: found }] : [];
  }, [text]);
  const save = (f: Favourite) => {
    setMine((list) => put(list, f));
    toastOk("Guardado en tus comandos", f.name);
  };
  return (
    <div className="space-y-6">
      <p className="text-[13.5px] leading-relaxed text-ink-muted">Abre el chat con T, pega el comando y pulsa Intro. En tu mundo hacen falta los trucos activados; en un servidor, ser administrador.</p>
      <Card
        title="Mis comandos"
        action={
          <button type="button" className="btn-ghost" onClick={() => setEditing({ text: "", name: "" })}>
            <IconPlus width={14} height={14} /> Añadir
          </button>
        }
      >
        {mine.length ? (
          <>
            <ul className="commands">
              {mine.map((c, i) => (
                <li key={c.text}>
                  <div>
                    <p>{c.name || c.text}</p>
                    {c.name && <code>{c.text}</code>}
                  </div>
                  <span className="flex flex-none items-center gap-1">
                    <button type="button" className="btn-ghost" aria-label={`Copiar ${c.text}`} onClick={() => void copyText(c.text, "Comando copiado")}>
                      <IconCopy width={14} height={14} /> Copiar
                    </button>
                    <Menu
                      label={`Opciones de ${c.name || c.text}`}
                      items={[
                        { label: "Editar", icon: <IconPencil width={14} height={14} />, onSelect: () => setEditing(c) },
                        { label: "Subir", icon: <IconChevronDown width={14} height={14} className="rotate-180" />, disabled: i === 0, onSelect: () => setMine((l) => move(l, c.text, -1)) },
                        { label: "Bajar", icon: <IconChevronDown width={14} height={14} />, disabled: i === mine.length - 1, onSelect: () => setMine((l) => move(l, c.text, 1)) },
                        null,
                        { label: "Quitar", icon: <IconTrash width={14} height={14} />, danger: true, onSelect: () => setMine((l) => remove(l, c.text)) },
                      ]}
                    />
                  </span>
                </li>
              ))}
            </ul>
            <div className="mt-3 border-t border-line pt-2">
              <Switch label="Tenerlos a mano en el juego" hint="Al jugar, abre el chat y pulsa la flecha ↑: salen en este orden. Desde la 1.20.2." checked={ready} onChange={setReady} />
            </div>
          </>
        ) : (
          <p className="text-[13.5px] text-ink-muted">Guarda aquí los que más uses, con la estrella o creándolos abajo. En el juego saldrán en el chat con la flecha ↑, sin tener que escribirlos.</p>
        )}
      </Card>
      {version && <CommandBuilder key={version} version={version} names={names} items={items} onSave={save} />}
      <Field label="¿Qué quieres hacer?" type="search" placeholder="De día, encontrar una aldea, quitar la lluvia…" value={text} onChange={(e) => setText(e.target.value)} />
      {groups.map((g) => (
        <Card key={g.group} title={g.group}>
          <ul className="commands">
            {g.items.map((c) => {
              const saved = has(mine, c.text);
              return (
                <li key={c.text}>
                  <div>
                    <p>{c.does}</p>
                    <code>{c.text}</code>
                  </div>
                  <span className="flex flex-none items-center gap-1">
                    <button
                      type="button"
                      className={saved ? "btn-ghost command-star on" : "btn-ghost command-star"}
                      aria-pressed={saved}
                      aria-label={saved ? `Quitar ${c.text} de mis comandos` : `Guardar ${c.text} en mis comandos`}
                      title={saved ? "Quitar de mis comandos" : "Guardar en mis comandos"}
                      onClick={() => (saved ? setMine((l) => remove(l, c.text)) : save({ text: c.text, name: c.does.replace(/\.$/, "") }))}
                    >
                      <IconStar width={14} height={14} />
                    </button>
                    <button type="button" className="btn-ghost" aria-label={`Copiar ${c.text}`} onClick={() => void copyText(c.text, "Comando copiado")}>
                      <IconCopy width={14} height={14} /> Copiar
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        </Card>
      ))}
      {!groups.length && <p className="text-[13.5px] text-ink-muted">No hay ningún comando para «{text}».</p>}
      {editing && (
        <EditDialog
          start={editing}
          onClose={() => setEditing(null)}
          onSave={(f) => {
            setMine((l) => put(l, f, editing.text || undefined));
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}

function EditDialog({ start, onClose, onSave }: { start: Favourite; onClose: () => void; onSave: (f: Favourite) => void }) {
  const [f, setF] = useState(start);
  return (
    <Modal
      title={start.text ? "Editar comando" : "Añadir un comando"}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="btn-gold" disabled={f.text.trim().length < 2} onClick={() => onSave(f)}>
            Guardar
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Para qué sirve" value={f.name} maxLength={80} placeholder="Volver a la base" onChange={(e) => setF({ ...f, name: e.target.value })} />
        <FieldTextarea
          label="Comando"
          rows={3}
          spellCheck={false}
          value={f.text}
          placeholder="/tp @s 120 70 -300"
          hint={f.text.trim().length > CHAT_LIMIT ? `Tiene más de ${CHAT_LIMIT} letras: no cabe en el chat, así que no saldrá con la flecha ↑.` : undefined}
          onChange={(e) => setF({ ...f, text: e.target.value })}
        />
      </div>
    </Modal>
  );
}
