import { useEffect, useMemo, useState } from "react";
import { keyNames, type OptionsMap } from "../../services/api/library";
import { bindings, keyLabel, minecraftKey, minecraftMouse, proposeFixes, storedKey, UNBOUND, type Binding, type Fix } from "../../services/options/keys";
import { useAsync } from "../../hooks/useAsync";
import { plainText } from "../../services/game/gameFiles";
import { Card } from "../../ui/Card";
import { cx } from "../../ui/cx";
import { ask } from "../../ui/dialogs/ask";
import { Modal } from "../../ui/dialogs/Modal";
import { IconWarning } from "../../ui/icons";
import { Menu } from "../../ui/Menu";
import { toastOk, toastWarn } from "../../utils/tap";
import { KeyboardMap } from "./KeyboardMap";
import { t } from "../../i18n";

interface Props {
  instanceId: string;
  options: OptionsMap;
  /** Forge y NeoForge admiten Ctrl, Mayús o Alt con otra tecla. */
  combos: boolean;
  onWrite: (changes: [string, string][]) => Promise<unknown>;
  onReset: (keys: string[]) => Promise<unknown>;
}

const NO_NAMES = { names: {}, mods: {} };

export function KeysPanel({ instanceId, options, combos, onWrite, onReset }: Props) {
  const ids = Object.keys(options).filter((k) => k.startsWith("key_")).map((k) => k.slice(4));
  // Sin nombres se ven igual, solo que con el identificador del mod.
  const { data: info } = useAsync(() => keyNames(instanceId, ids).catch(() => NO_NAMES), [instanceId, ids.join()]);
  const list = useMemo(() => bindings(options, info ?? NO_NAMES), [options, info]);
  const [query, setQuery] = useState("");
  const [only, setOnly] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [waiting, setWaiting] = useState<string | null>(null);
  const [fixing, setFixing] = useState(false);
  const conflicts = list.filter((b) => b.conflicts.length);
  const q = plainText(query).trim();
  const shown = list.filter((b) => (!only || b.conflicts.length) && (!picked || b.named.split(":")[0] === picked) && (!q || plainText(`${t(b.action)} ${t(b.keyLabel)} ${t(b.owner)}`).includes(q)));

  const set = (b: Binding, named: string) => {
    const value = storedKey(named, options);
    if (value === null) return toastWarn("Esta versión no admite esa tecla", "Prueba con otra.");
    const others = named === UNBOUND ? [] : list.filter((o) => o.key !== b.key && o.named === named && o.context === b.context);
    void onWrite([[b.key, value]]);
    if (others.length) toastWarn(`${keyLabel(named)} ya se usaba`, `También: ${others.map((o) => o.action).join(", ")}.`);
  };
  useCapture(waiting !== null, combos, (named) => {
    const b = list.find((x) => x.key === waiting);
    if (b && named) set(b, named);
    setWaiting(null);
  });
  const resetAll = async () => {
    if (await ask.confirm({ title: "¿Volver a las teclas de fábrica?", message: `Se olvidan las ${list.length} teclas de esta instancia. El juego pondrá las suyas al abrirse.`, confirmLabel: "Restablecer", danger: true })) await onReset(list.map((b) => b.key));
  };
  if (!list.length) return null;
  const owners = [...new Set(shown.map((b) => b.owner))];
  return (
    <Card
      title="Teclas"
      action={
        <div className="flex items-center gap-2">
          {conflicts.length > 0 && (
            <>
              <button type="button" className={cx("chip", only && "on")} aria-pressed={only} onClick={() => setOnly((v) => !v)}>
                <IconWarning width={12} height={12} /> {conflicts.length} chocan
              </button>
              <button type="button" className="chip" onClick={() => setFixing(true)}>
                Arreglarlas…
              </button>
            </>
          )}
          <Menu label="Más opciones de teclas" items={[{ label: "Volver a las de fábrica", danger: true, onSelect: () => void resetAll() }]} />
        </div>
      }
    >
      <KeyboardMap list={list} picked={picked} onPick={(k) => setPicked(k === picked ? null : k)} />
      <div className="my-4 flex flex-wrap items-center gap-3">
        <input className="field !w-72" type="search" placeholder="Buscar acción, tecla o mod…" aria-label="Buscar tecla" value={query} onChange={(e) => setQuery(e.target.value)} />
        {picked && (
          <button type="button" className="chip on" onClick={() => setPicked(null)}>
            Solo {keyLabel(picked)} ×
          </button>
        )}
      </div>
      {owners.map((owner) => (
        <section key={owner} className="mb-4">
          {(owners.length > 1 || owner !== "Minecraft") && <h4 className="mb-1 text-[12.5px] text-ink-muted">{owner}</h4>}
          <div className="keys">
            {shown
              .filter((b) => b.owner === owner)
              .map((b) => (
                <KeyRow key={b.key} binding={b} waiting={waiting === b.key} onAsk={() => setWaiting(b.key)} onClear={() => set(b, UNBOUND)} onReset={() => void onReset([b.key])} />
              ))}
          </div>
        </section>
      ))}
      {!shown.length && <p className="py-4 text-center text-ink-faint">{picked ? "Esa tecla está libre." : "Nada coincide."}</p>}
      {fixing && (
        <FixDialog
          fixes={proposeFixes(list, combos)}
          total={conflicts.length}
          onClose={() => setFixing(false)}
          onApply={async (fixes) => {
            await onWrite(fixes.flatMap((f) => {
              const value = storedKey(f.named, options);
              return value === null ? [] : [[f.key, value] as [string, string]];
            }));
            setFixing(false);
            setOnly(false);
            toastOk(fixes.length === 1 ? "1 tecla cambiada" : `${fixes.length} teclas cambiadas`);
          }}
        />
      )}
    </Card>
  );
}

const MODIFIERS: Record<string, string> = { Control: "CONTROL", Shift: "SHIFT", Alt: "ALT" };

/** Espera a que se pulse una tecla o un botón del ratón; Esc cancela. */
function useCapture(active: boolean, combos: boolean, done: (named: string | null) => void) {
  useEffect(() => {
    if (!active) return;
    const stop = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
    };
    const down = (e: KeyboardEvent) => {
      stop(e);
      if (e.code === "Escape") return done(null);
      // Con combinaciones, Ctrl puede ser la tecla o solo el principio: decide al soltar.
      if (combos && MODIFIERS[e.key]) return;
      const name = minecraftKey(e.code);
      if (!name) return;
      const held = combos ? (e.ctrlKey ? "CONTROL" : e.altKey ? "ALT" : e.shiftKey ? "SHIFT" : null) : null;
      done(held ? `${name}:${held}` : name);
    };
    const up = (e: KeyboardEvent) => {
      stop(e);
      if (combos && MODIFIERS[e.key]) done(minecraftKey(e.code));
    };
    const mouse = (e: MouseEvent) => {
      stop(e);
      done(minecraftMouse(e.button));
    };
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    window.addEventListener("mousedown", mouse, true);
    window.addEventListener("contextmenu", stop, true);
    return () => {
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up, true);
      window.removeEventListener("mousedown", mouse, true);
      // El menú contextual llega después de soltar el botón derecho.
      window.setTimeout(() => window.removeEventListener("contextmenu", stop, true), 200);
    };
  }, [active, combos, done]);
}

function KeyRow({ binding: b, waiting, onAsk, onClear, onReset }: { binding: Binding; waiting: boolean; onAsk: () => void; onClear: () => void; onReset: () => void }) {
  return (
    <div className="key-row">
      <span className="min-w-0 flex-1">
        <span className="block truncate" title={b.action}>
          {b.action}
        </span>
        {b.conflicts.length > 0 ? (
          <small className="block truncate text-amber-300">También: {b.conflicts.join(", ")}</small>
        ) : (
          b.context !== "game" && <small className="block text-ink-faint">{{ debug: "Con F3 pulsado", menu: "Con una pantalla abierta", spectator: "En modo espectador" }[b.context]}</small>
        )}
      </span>
      <button type="button" className={cx("keycap", waiting && "on")} aria-label={`Cambiar tecla de ${b.action}`} onClick={onAsk}>
        {waiting ? "Pulsa una tecla…" : b.keyLabel}
      </button>
      <Menu
        label={`Opciones de ${b.action}`}
        items={[
          { label: "Dejar sin tecla", disabled: b.named === UNBOUND, onSelect: onClear },
          { label: "Volver a la de fábrica", onSelect: onReset },
        ]}
      />
    </div>
  );
}

function FixDialog({ fixes, total, onClose, onApply }: { fixes: Fix[]; total: number; onClose: () => void; onApply: (f: Fix[]) => Promise<void> }) {
  const [off, setOff] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const chosen = fixes.filter((f) => !off.has(f.key));
  return (
    <Modal
      title="Arreglar teclas que chocan"
      description={fixes.length ? "Las de Minecraft se quedan donde están. A estas de los mods se les da una tecla libre:" : `Hay ${total} que chocan, pero no quedan teclas cómodas libres. Deja sin tecla las que no uses.`}
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className="btn-gold"
            disabled={busy || !chosen.length}
            onClick={() => {
              setBusy(true);
              void onApply(chosen).finally(() => setBusy(false));
            }}
          >
            {chosen.length === 1 ? "Cambiar 1 tecla" : `Cambiar ${chosen.length} teclas`}
          </button>
        </>
      }
    >
      <ul className="max-h-[46vh] overflow-y-auto">
        {fixes.map((f) => (
          <li key={f.key}>
            <label className="flex items-center gap-3 py-2 text-[13.5px]">
              <input
                type="checkbox"
                checked={!off.has(f.key)}
                onChange={() =>
                  setOff((old) => {
                    const next = new Set(old);
                    if (!next.delete(f.key)) next.add(f.key);
                    return next;
                  })
                }
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate">{f.action}</span>
                <small className="text-[12px] text-ink-faint">{f.owner}</small>
              </span>
              <span className="num whitespace-nowrap text-[13px] text-ink-muted">
                {f.from} → <b className="text-ink">{keyLabel(f.named)}</b>
              </span>
            </label>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
