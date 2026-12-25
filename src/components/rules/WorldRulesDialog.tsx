import { useState } from "react";
import { worldRules, worldRulesSave, type RuleChanges, type WorldInfo } from "../../services/api/worlds";
import { useAsync } from "../../hooks/useAsync";
import { FieldSelect } from "../../ui/Field";
import { LoadError, Notice, Skeleton } from "../../ui/Status";
import { Toggle } from "../../ui/Toggle";
import { Modal } from "../../ui/dialogs/Modal";
import { tap, toastOk } from "../../utils/tap";
import { RulesPanel } from "./RulesPanel";
import "../../styles/hosting.css";

const NOTHING: RuleChanges = { rules: {}, gameMode: null, difficulty: null, hardcore: null, cheats: null };

interface Props {
  instancePath: string;
  world: WorldInfo;
  playing: boolean;
  onClose: () => void;
  onSaved: () => void;
}

/** Cambia un mundo ya creado: trucos, dificultad, modo de juego y todas sus reglas. */
export function WorldRulesDialog({ instancePath, world, playing, onClose, onSaved }: Props) {
  const { data, error, reload } = useAsync(() => worldRules(instancePath, world.folder), [instancePath, world.folder]);
  const [changes, setChanges] = useState<RuleChanges>(NOTHING);
  const [busy, setBusy] = useState(false);
  const count = Object.keys(changes.rules).length + (["gameMode", "difficulty", "hardcore", "cheats"] as const).filter((k) => changes[k] !== null).length;

  /** Volver al valor original deja de contar como cambio. */
  const set = <K extends "gameMode" | "difficulty" | "hardcore" | "cheats">(key: K, value: RuleChanges[K]) =>
    setChanges((c) => ({ ...c, [key]: data && data[key] === value ? null : value }));
  const setRules = (next: Record<string, string>) =>
    setChanges((c) => {
      const rules = { ...c.rules, ...next };
      for (const key of Object.keys(rules)) if (data?.rules[key] === rules[key]) delete rules[key];
      return { ...c, rules };
    });
  const save = () =>
    tap("Guardar los ajustes del mundo", async () => {
      setBusy(true);
      try {
        await worldRulesSave(instancePath, world.folder, changes);
        toastOk("Mundo actualizado", world.name);
        onSaved();
        onClose();
      } finally {
        setBusy(false);
      }
    });

  return (
    <Modal
      size="lg"
      title={`Reglas de «${world.name}»`}
      description="Cambia cómo se juega en este mundo sin empezar de nuevo."
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="btn-gold" disabled={!count || busy || playing} onClick={() => void save()}>
            {count ? `Guardar ${count === 1 ? "1 cambio" : `${count} cambios`}` : "Guardar"}
          </button>
        </>
      }
    >
      {error && <LoadError message={error} onRetry={() => void reload()} />}
      {!data && !error && <Skeleton rows={5} className="h-14" />}
      {data && (
        <div className="space-y-6">
          {playing && <Notice tone="warn">Cierra el juego para guardar: si no, Minecraft escribiría encima de tus cambios.</Notice>}
          <div className="grid gap-4 sm:grid-cols-2">
            {data.gameMode !== null && (
              <FieldSelect label="Modo de juego" value={changes.gameMode ?? data.gameMode} onChange={(e) => set("gameMode", Number(e.target.value))}>
                <option value={0}>Supervivencia</option>
                <option value={1}>Creativo</option>
                <option value={2}>Aventura</option>
                <option value={3}>Espectador</option>
              </FieldSelect>
            )}
            {data.difficulty !== null && (
              <FieldSelect label="Dificultad" value={changes.difficulty ?? data.difficulty} onChange={(e) => set("difficulty", Number(e.target.value))}>
                <option value={0}>Pacífico</option>
                <option value={1}>Fácil</option>
                <option value={2}>Normal</option>
                <option value={3}>Difícil</option>
              </FieldSelect>
            )}
          </div>
          <ul className="rule-list">
            {data.cheats !== null && (
              <li>
                <div className="min-w-0">
                  <b>Permitir comandos</b>
                  <p>Puedes usar /gamemode, /tp, /give… aunque el mundo se creara sin trucos.</p>
                </div>
                <Toggle label="Permitir comandos" checked={changes.cheats ?? data.cheats} onChange={(v) => set("cheats", v)} />
              </li>
            )}
            {data.hardcore !== null && (
              <li>
                <div className="min-w-0">
                  <b>Extremo</b>
                  <p>Una sola vida. Quítalo para rescatar un mundo extremo en el que has muerto y cambia el modo a Supervivencia.</p>
                </div>
                <Toggle label="Extremo" checked={changes.hardcore ?? data.hardcore} onChange={(v) => set("hardcore", v)} />
              </li>
            )}
          </ul>
          <RulesPanel rules={{ ...data.rules, ...changes.rules }} onChange={setRules} />
        </div>
      )}
    </Modal>
  );
}
