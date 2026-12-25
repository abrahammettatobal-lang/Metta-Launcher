import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useNavigate } from "react-router-dom";
import { isTauri } from "@tauri-apps/api/core";
import { destinations } from "./navigation";
import { IconCubes, IconFolder, IconPlay, IconX } from "./icons";
import type { SidebarStatus } from "./Sidebar";
import { openPath } from "@tauri-apps/plugin-opener";
import { instancesList, type InstanceRow } from "../services/bridge";
import { launchInstance } from "../services/launchInstance";
import { fullPath } from "../utils/full-path";
import { rank, type Rankable } from "../utils/rank";
import { tap } from "../utils/tap";

interface Command extends Rankable {
  id: string;
  hint: string;
  icon: typeof IconCubes;
  run: () => unknown;
}

function SearchIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      aria-hidden
    >
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m16 16 5 5" />
    </svg>
  );
}
export function CommandBar({ status }: { status: SidebarStatus }) {
  const nav = useNavigate();
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<InstanceRow[]>([]);
  const commands = useMemo<Command[]>(
    () => [
      ...rows.map((r) => ({
        id: "play:" + r.id,
        label: `Jugar a ${r.name}`,
        hint: "Jugar",
        icon: IconPlay,
        run: () => tap("Iniciar Minecraft", () => launchInstance(r.id)),
      })),
      ...destinations.map((d) => ({ id: d.to, label: d.label, hint: "Sección", icon: d.icon, run: () => nav(d.to) })),
      ...rows.map((r) => ({
        id: "edit:" + r.id,
        label: r.name,
        hint: "Editar",
        icon: IconCubes,
        run: () => nav(`/instances/${encodeURIComponent(r.id)}/edit`),
      })),
      ...rows.map((r) => ({
        id: "folder:" + r.id,
        label: `Abrir la carpeta de ${r.name}`,
        hint: "Carpeta",
        icon: IconFolder,
        run: () => tap("Abrir carpeta", async () => openPath(await fullPath(r.instancePath))),
      })),
    ],
    [rows, nav],
  );
  const matches = rank(commands, query);
  const open = () => {
    if (dialog.current?.open) return;
    setQuery("");
    dialog.current?.showModal();
    field.current?.focus();
    if (isTauri())
      void instancesList()
        .then((all) => setRows([...all].sort((a, b) => (b.lastPlayedAt ?? "").localeCompare(a.lastPlayedAt ?? ""))))
        .catch(() => {});
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (dialog.current?.open) dialog.current.close();
        else open();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const select = (command: Command) => {
    dialog.current?.close();
    void command.run();
  };
  return (
    <>
      <AnimatePresence>
        {status.variant !== "idle" && (
          <motion.div
            className={"status-float " + status.variant}
            role="status"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            title={status.text}
          >
            <i />
            {status.text}
          </motion.div>
        )}
      </AnimatePresence>
      <dialog
        ref={dialog}
        className="command-dialog"
        aria-label="Buscar en Metta"
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current.close();
        }}
      >
        <div
          className="command-inner"
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              const items = Array.from(
                e.currentTarget.querySelectorAll<HTMLButtonElement>(
                  ".command-results button",
                ),
              );
              if (!items.length) return;
              e.preventDefault();
              const at = items.indexOf(
                document.activeElement as HTMLButtonElement,
              );
              const next =
                e.key === "ArrowDown"
                  ? at + 1
                  : at <= 0
                    ? items.length - 1
                    : at - 1;
              items[next % items.length].focus();
            }
          }}
        >
          <div className="command-input">
            <SearchIcon />
            <input
              ref={field}
              aria-label="Buscar o hacer algo"
              placeholder="Buscar o hacer algo…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && matches[0]) select(matches[0]);
              }}
            />
            <button
              aria-label="Cerrar búsqueda"
              onClick={() => dialog.current?.close()}
            >
              <IconX />
            </button>
          </div>
          <div className="command-results scrollbar-thin">
            {matches.length ? (
              matches.map((m) => (
                <button key={m.id} onClick={() => select(m)}>
                  <m.icon width={16} height={16} />
                  {m.label}
                  <span>{m.hint}</span>
                </button>
              ))
            ) : (
              <p>Sin resultados para «{query}».</p>
            )}
          </div>
        </div>
      </dialog>
    </>
  );
}
