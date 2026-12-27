import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { logsClear, logsQuery } from "../services/bridge";
import { textExport } from "../services/api/culprits";
import { clearLastCrash, useLastCrash } from "../services/lastCrash";
import {
  clearGameConsole,
  gameConsoleText,
  useGameConsole,
  type ConsoleLine,
} from "../services/gameConsole";
import { save } from "@tauri-apps/plugin-dialog";
import { DiagnosisPanel } from "../components/logs/DiagnosisPanel";
import { LogFiles } from "../components/logs/LogFiles";
import { useInstances } from "../hooks/useInstances";
import { ask } from "../ui/dialogs/ask";
import { InstancePicker } from "../ui/InstancePicker";
import { Topbar } from "../ui/Topbar";
import { IconCopy, IconDownload, IconTrash } from "../ui/icons";
import { tap, toastOk } from "../utils/tap";
import { cx } from "../ui/cx";
import { locale, t } from "../i18n";

type Filter = "all" | "warn" | "error";
const VISIBLE = 3000;

interface DbEntry {
  id: number;
  ts: string;
  level: string;
  source: string;
  message: string;
}

export function LogsPage() {
  const { lines, live } = useGameConsole();
  const [tab, setTab] = useState<"game" | "files" | "launcher">("game");
  const { rows, current, select } = useInstances();
  const [only, setOnly] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [follow, setFollow] = useState(true);
  const crash = useLastCrash();
  const [db, setDb] = useState<DbEntry[] | null>(null);
  const box = useRef<HTMLDivElement>(null);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    const out = lines.filter((l) => {
      // Lo que escribe el launcher no lleva instancia y se ve siempre.
      if (only && l.instanceId && l.instanceId !== only) return false;
      if (l.divider) return !q && filter === "all";
      if (filter === "error" && l.level !== "error") return false;
      if (filter === "warn" && l.level !== "warn" && l.level !== "error") return false;
      return !q || l.text.toLowerCase().includes(q);
    });
    return out.length > VISIBLE ? out.slice(out.length - VISIBLE) : out;
  }, [lines, filter, search, only]);

  // Seguir el final mientras llegan líneas.
  useLayoutEffect(() => {
    if (follow && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [shown, follow, tab]);

  const loadDb = useCallback(async () => {
    const rows = await logsQuery(500);
    setDb(rows.map((x) => ({ id: x.id, ts: x.createdAt, level: x.level, source: x.source, message: x.message })));
  }, []);
  useEffect(() => {
    if (tab === "launcher") void tap("Leer los registros", loadDb);
  }, [tab, loadDb]);

  // Instancias con salida en la consola, para poder separarlas.
  const talking = useMemo(() => {
    const ids = new Set(lines.map((l) => l.instanceId).filter(Boolean));
    return rows.filter((r) => ids.has(r.id));
  }, [lines, rows]);

  const text = () =>
    tab === "game"
      ? gameConsoleText(shown)
      : (db ?? []).map((l) => `${l.ts} [${l.source}/${l.level}] ${l.message}`).join("\n");

  const exportText = () =>
    tap("Exportar registro", async () => {
      const stamp = new Date().toISOString().slice(0, 19).replace(/:/g, "-");
      const dest = await save({ defaultPath: `metta-${tab === "game" ? "juego" : "launcher"}-${stamp}.log`, filters: [{ name: t("Registro"), extensions: ["log", "txt"] }] });
      if (!dest) return;
      await textExport(dest, text());
      toastOk("Registro guardado", dest);
    });

  return (
    <div className="logs-page">
      <Topbar
        title="Registros"
        subtitle="La salida del juego en directo, línea a línea, como en una consola."
        actions={
          tab === "files" ? (
            <InstancePicker rows={rows} current={current} onSelect={select} />
          ) : (
          <>
            <button type="button" className="btn" onClick={() => void tap("Copiar registro", async () => {
                await navigator.clipboard.writeText(text());
                toastOk("Registro copiado");
              })}>
              <IconCopy width={14} height={14} /> Copiar
            </button>
            <button type="button" className="btn" onClick={() => void exportText()}>
              <IconDownload width={14} height={14} /> Exportar
            </button>
            <button
              type="button"
              className="btn"
              onClick={() =>
                tab === "game"
                  ? (clearGameConsole(), clearLastCrash())
                  : void tap("Vaciar registros", async () => {
                      const yes = await ask.confirm({
                        title: "¿Borrar los registros del launcher?",
                        confirmLabel: "Borrar",
                        danger: true,
                      });
                      if (!yes) return;
                      await logsClear();
                      await loadDb();
                    })
              }
            >
              <IconTrash width={14} height={14} /> Limpiar
            </button>
          </>
          )
        }
      />

      <AnimatePresence>
        {crash && tab === "game" && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.25 }}
            className="mb-4"
          >
            <DiagnosisPanel
              diagnosis={crash.diagnosis}
              instance={rows.find((r) => r.id === crash.instanceId)}
              text={crash.text}
              onClose={clearLastCrash}
            />
          </motion.div>
        )}
      </AnimatePresence>

      <div className="console-bar">
        <div className="seg" role="tablist" aria-label="Origen">
          {(["game", "files", "launcher"] as const).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} className={cx(tab === t && "on")} onClick={() => setTab(t)}>
              {tab === t && <motion.span layoutId="logs-tab" className="seg-on" />}
              <span>{{ game: "En directo", files: "Archivos", launcher: "Launcher" }[t]}</span>
            </button>
          ))}
        </div>
        {tab === "game" && (
          <>
            <div className="seg" aria-label="Nivel">
              {([
                ["all", "Todo"],
                ["warn", "Avisos"],
                ["error", "Errores"],
              ] as const).map(([v, label]) => (
                <button key={v} className={cx(filter === v && "on")} onClick={() => setFilter(v)}>
                  {filter === v && <motion.span layoutId="logs-filter" className="seg-on" />}
                  <span>{label}</span>
                </button>
              ))}
            </div>
            {talking.length > 1 && (
              <select className="field w-auto" aria-label="Instancia" value={only} onChange={(e) => setOnly(e.target.value)}>
                <option value="">Todas</option>
                {talking.map((r) => (
                  <option translate="no" key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            )}
            <input
              className="field console-search"
              placeholder="Buscar en la consola…"
              aria-label="Buscar en la consola"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </>
        )}
        <span className={cx("live-dot", live && "on")}>{live ? "En vivo" : "Sin juego abierto"}</span>
      </div>

      {tab === "files" ? (
        current && <LogFiles key={current.id} instance={current} />
      ) : (
      <div
        ref={box}
        className="console scrollbar-thin"
        onScroll={(e) => {
          const el = e.currentTarget;
          setFollow(el.scrollHeight - el.scrollTop - el.clientHeight < 32);
        }}
      >
        {tab === "game" ? (
          shown.length ? (
            shown.map((l) => <Row key={l.id} line={l} />)
          ) : (
            <p className="console-empty">
              {search || filter !== "all"
                ? "Nada coincide con el filtro."
                : "Pulsa Jugar y aquí verás todo lo que escribe Minecraft, al momento."}
            </p>
          )
        ) : db === null ? (
          <p className="console-empty">Cargando…</p>
        ) : db.length ? (
          db
            .slice()
            .reverse()
            .map((l) => (
              <div key={l.id} className={cx("c-line", l.level === "error" ? "error" : l.level === "warn" ? "warn" : "")}>
                <time>{new Date(l.ts).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</time>
                <span>
                  [{l.source}] {l.message}
                </span>
              </div>
            ))
        ) : (
          <p className="console-empty">El launcher no ha registrado nada todavía.</p>
        )}
      </div>
      )}

      <AnimatePresence>
        {!follow && tab === "game" && (
          <motion.button
            className="console-jump"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            onClick={() => setFollow(true)}
          >
            Ir al final
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}

function Row({ line }: { line: ConsoleLine }) {
  if (line.divider)
    return (
      <div className="c-divider">
        <span translate="no">{line.text}</span>
      </div>
    );
  return (
    <div className={cx("c-line", line.level)}>
      <span translate="no">{line.text}</span>
    </div>
  );
}
