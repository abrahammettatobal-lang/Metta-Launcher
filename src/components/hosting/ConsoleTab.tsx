import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { hostSend, type HostInfo } from "../../services/api/hosting";
import { parseLine, QUICK_ACTIONS, suggest } from "../../services/hosting/commands";
import { loadConsole, useConsole } from "../../services/hosting/hostStore";
import { cx } from "../../ui/cx";
import { tap, toastOk } from "../../utils/tap";

const TONE: Record<string, string> = { error: "error", warn: "warn", metta: "launcher", chat: "chat", join: "join", info: "" };

export function ConsoleTab({ host }: { host: HostInfo }) {
  const lines = useConsole(host.id);
  const on = host.state.phase === "running" || host.state.phase === "starting";
  const [text, setText] = useState("");
  const [past, setPast] = useState<string[]>([]);
  const [at, setAt] = useState(-1);
  const [pick, setPick] = useState(0);
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [follow, setFollow] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void loadConsole(host.id).catch(console.warn);
  }, [host.id]);

  const parsed = useMemo(() => lines.map((l) => ({ seq: l.seq, ...parseLine(l.text, l.at) })), [lines]);
  const shown = onlyProblems ? parsed.filter((l) => l.tone === "error" || l.tone === "warn") : parsed;
  useLayoutEffect(() => {
    if (follow && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [shown, follow]);

  const hints = on ? suggest(text, host.state.players.map((p) => p.name)) : [];
  const chosen = Math.min(pick, hints.length - 1);
  const run = (command: string) =>
    tap("Enviar la orden", async () => {
      if (!command.trim()) return;
      await hostSend(host.id, command);
      setPast((p) => [command, ...p.filter((x) => x !== command)].slice(0, 50));
      setText("");
      setAt(-1);
      setFollow(true);
    });
  const complete = (value: string) => {
    setText(value);
    setPick(0);
    input.current?.focus();
  };

  return (
    <div className="space-y-3">
      <div className="toolbar">
        <div className="chips">
          {QUICK_ACTIONS.map((q) => (
            <button key={q.command} type="button" className="chip" disabled={host.state.phase !== "running"} title={q.command} onClick={() => void run(q.command)}>
              {q.label}
            </button>
          ))}
        </div>
        <span className="grow" />
        <button type="button" className={cx("chip", onlyProblems && "on")} aria-pressed={onlyProblems} onClick={() => setOnlyProblems(!onlyProblems)}>
          Solo avisos y errores
        </button>
        <button
          type="button"
          className="chip"
          disabled={!lines.length}
          onClick={() =>
            void tap("Copiar la consola", async () => {
              await navigator.clipboard.writeText(lines.map((l) => l.text).join("\n"));
              toastOk("Consola copiada");
            })
          }
        >
          Copiar
        </button>
      </div>
      <div className="relative">
        <div
          ref={box}
          className="console host-console"
          role="log"
          aria-label="Consola del servidor"
          tabIndex={0}
          onScroll={(e) => {
            const el = e.currentTarget;
            setFollow(el.scrollHeight - el.scrollTop - el.clientHeight < 40);
          }}
        >
          {shown.length === 0 && (
            <p className="console-empty">
              {onlyProblems && lines.length ? "Ningún aviso ni error." : on ? "Encendiendo…" : "Enciende el servidor para ver aquí lo que pasa."}
            </p>
          )}
          {shown.map((l) => (
            <div key={l.seq} className={cx("c-line", TONE[l.tone])}>
              <time>{l.time}</time>
              <span translate="no">{l.text}</span>
            </div>
          ))}
        </div>
        {!follow && (
          <button type="button" className="console-jump" onClick={() => setFollow(true)}>
            Ir al final
          </button>
        )}
      </div>
      <form
        className="host-prompt"
        onSubmit={(e) => {
          e.preventDefault();
          void run(text);
        }}
      >
        {hints.length > 0 && (
          <ul role="listbox" aria-label="Sugerencias" id="host-hints">
            {hints.map((h, i) => (
              <li key={h.value} role="option" aria-selected={i === chosen}>
                <button type="button" tabIndex={-1} className={cx(i === chosen && "on")} onClick={() => complete(h.value)}>
                  <b>{h.value.trim()}</b>
                  <span>{h.hint}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <input
          ref={input}
          className="field"
          spellCheck={false}
          autoComplete="off"
          role="combobox"
          aria-expanded={hints.length > 0}
          aria-controls="host-hints"
          aria-label="Orden para el servidor"
          disabled={!on}
          placeholder={on ? "Escribe una orden. Por ejemplo: say Hola a todos" : "El servidor está apagado"}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setPick(0);
            setAt(-1);
          }}
          onKeyDown={(e) => {
            if (e.key === "Tab" && hints[chosen]) {
              e.preventDefault();
              complete(hints[chosen].value);
            } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              const step = e.key === "ArrowUp" ? 1 : -1;
              e.preventDefault();
              // Con sugerencias se eligen; sin ellas (o ya en el historial), órdenes anteriores.
              if (hints.length && at < 0) return setPick((chosen - step + hints.length) % hints.length);
              const next = Math.max(-1, Math.min(past.length - 1, at + step));
              setAt(next);
              setText(next < 0 ? "" : past[next]!);
            }
          }}
        />
        <button type="submit" className="btn-gold" disabled={!on || !text.trim()}>
          Enviar
        </button>
      </form>
    </div>
  );
}
