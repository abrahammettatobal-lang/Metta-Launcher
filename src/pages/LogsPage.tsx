import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { logsClear, logsQuery } from "../services/bridge";
import {
  onNativeEvent,
  subscribeGameExit,
  type GameExit,
} from "../services/downloads/downloadEvents";
import {
  diagnoseLaunchFailure,
  type LaunchDiagnosis,
} from "../services/minecraft/errorDiagnostics";
import {
  clearGameConsole,
  gameConsoleText,
  useGameConsole,
  type ConsoleLine,
} from "../services/gameConsole";
import { Topbar } from "../ui/Topbar";
import { IconCopy, IconDownload, IconTrash, IconX } from "../ui/icons";
import { tap } from "../utils/tap";
import { cx } from "../ui/cx";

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
  const [tab, setTab] = useState<"game" | "launcher">("game");
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [follow, setFollow] = useState(true);
  const [diagnosis, setDiagnosis] = useState<LaunchDiagnosis | null>(null);
  const [db, setDb] = useState<DbEntry[] | null>(null);
  const box = useRef<HTMLDivElement>(null);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    const out = lines.filter((l) => {
      if (l.divider) return !q && filter === "all";
      if (filter === "error" && l.level !== "error") return false;
      if (filter === "warn" && l.level !== "warn" && l.level !== "error") return false;
      return !q || l.text.toLowerCase().includes(q);
    });
    return out.length > VISIBLE ? out.slice(out.length - VISIBLE) : out;
  }, [lines, filter, search]);

  // Seguir el final mientras llegan líneas.
  useLayoutEffect(() => {
    if (follow && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [shown, follow, tab]);

  useEffect(
    () =>
      onNativeEvent(
        subscribeGameExit((e: GameExit) => {
          if (e.success) return setDiagnosis(null);
          const tail = lines.slice(-200).map((l) => l.text);
          setDiagnosis(diagnoseLaunchFailure([...tail, ...(e.logTail ?? e.stderrTail ?? [])], e.code));
        }),
      ),
    [lines],
  );

  const loadDb = useCallback(async () => {
    const rows = await logsQuery(500);
    setDb(rows.map((x) => ({ id: x.id, ts: x.createdAt, level: x.level, source: x.source, message: x.message })));
  }, []);
  useEffect(() => {
    if (tab === "launcher") void loadDb();
  }, [tab, loadDb]);

  const text = () =>
    tab === "game"
      ? gameConsoleText(shown)
      : (db ?? []).map((l) => `${l.ts} [${l.source}/${l.level}] ${l.message}`).join("\n");

  const exportText = () => {
    const blob = new Blob([text()], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `metta-${tab === "game" ? "juego" : "launcher"}-${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}.log`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="logs-page">
      <Topbar
        title="Registros"
        subtitle="La salida del juego en directo, línea a línea, como en una consola."
        actions={
          <>
            <button type="button" className="btn" onClick={() => void navigator.clipboard.writeText(text())}>
              <IconCopy width={14} height={14} /> Copiar
            </button>
            <button type="button" className="btn" onClick={exportText}>
              <IconDownload width={14} height={14} /> Exportar
            </button>
            <button
              type="button"
              className="btn"
              onClick={() =>
                tab === "game"
                  ? (clearGameConsole(), setDiagnosis(null))
                  : void tap("Vaciar registros", async () => {
                      if (!confirm("¿Borrar todos los registros del launcher?")) return;
                      await logsClear();
                      await loadDb();
                    })
              }
            >
              <IconTrash width={14} height={14} /> Limpiar
            </button>
          </>
        }
      />

      <AnimatePresence>
        {diagnosis && tab === "game" && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.25 }}
            className="mb-4"
          >
            <DiagnosisPanel diagnosis={diagnosis} onClose={() => setDiagnosis(null)} />
          </motion.div>
        )}
      </AnimatePresence>

      <div className="console-bar">
        <div className="seg" role="tablist" aria-label="Origen">
          {(["game", "launcher"] as const).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} className={cx(tab === t && "on")} onClick={() => setTab(t)}>
              {tab === t && <motion.span layoutId="logs-tab" className="seg-on" />}
              <span>{t === "game" ? "Juego" : "Launcher"}</span>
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
                <time>{new Date(l.ts).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</time>
                <span>
                  [{l.source}] {l.message}
                </span>
              </div>
            ))
        ) : (
          <p className="console-empty">El launcher no ha registrado nada todavía.</p>
        )}
      </div>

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
        <span>{line.text}</span>
      </div>
    );
  return (
    <div className={cx("c-line", line.level)}>
      <span>{line.text}</span>
    </div>
  );
}

function DiagnosisPanel({
  diagnosis,
  onClose,
}: {
  diagnosis: LaunchDiagnosis;
  onClose: () => void;
}) {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-red-900/50 bg-red-950/25 p-5">
      <button
        type="button"
        onClick={onClose}
        className="absolute right-4 top-4 rounded-lg p-1 text-ink-faint hover:text-ink"
      >
        <IconX width={14} height={14} />
      </button>
      <div className="flex items-start gap-4">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-red-900/40">
          <span className="text-[16px]">⚠</span>
        </div>
        <div className="min-w-0 flex-1">
          <p className="mb-0.5 text-[13px] font-semibold text-red-200">{diagnosis.title}</p>
          <p className="mb-3 text-[12px] text-red-300/80">{diagnosis.cause}</p>
          <ul className="space-y-1">
            {diagnosis.suggestions.map((s, i) => (
              <li key={i} className="flex items-start gap-2 text-[11.5px] text-ink-muted">
                <span className="mt-0.5 h-1.5 w-1.5 shrink-0 rounded-full bg-gold/60" />
                {s}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
