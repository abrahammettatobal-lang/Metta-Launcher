import { useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { useNavigate } from "react-router-dom";
import { isTauri } from "@tauri-apps/api/core";
import { backpack, destinations } from "./navigation";
import { IconFolder, IconPlay, IconSliders, IconX } from "./icons";
import { Sprite } from "./sprites";
import { openPath } from "@tauri-apps/plugin-opener";
import { instancesList, type InstanceRow } from "../services/bridge";
import { launchInstance } from "../services/launchInstance";
import { fullPath } from "../utils/full-path";
import { rank, type Rankable } from "../utils/rank";
import { tap } from "../utils/tap";

interface Command extends Rankable {
  id: string;
  hint: string;
  icon: ReactNode;
  run: () => unknown;
}

const small = { width: 16, height: 16 };

export interface BackpackHandle {
  open: () => void;
}

/** Mochila: las secciones que no caben en la barra y un buscador de todo. */
export function Backpack({ ref }: { ref: Ref<BackpackHandle> }) {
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
        icon: <IconPlay {...small} />,
        run: () => tap("Iniciar Minecraft", () => launchInstance(r.id)),
      })),
      ...destinations.map((d) => ({ id: d.to, label: d.label, hint: "Sección", icon: <Sprite name={d.sprite} size={16} />, run: () => nav(d.to) })),
      ...rows.map((r) => ({
        id: "edit:" + r.id,
        label: r.name,
        hint: "Editar",
        icon: <IconSliders {...small} />,
        run: () => nav(`/instances/${encodeURIComponent(r.id)}/edit`),
      })),
      ...rows.map((r) => ({
        id: "folder:" + r.id,
        label: `Abrir la carpeta de ${r.name}`,
        hint: "Carpeta",
        icon: <IconFolder {...small} />,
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
  useImperativeHandle(ref, () => ({ open }));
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
  const close = () => dialog.current?.close();
  return (
    <dialog
      ref={dialog}
      className="backpack"
      aria-label="Mochila"
      onClick={(e) => {
        if (e.target === dialog.current) close();
      }}
    >
      <div
        className="backpack-inner"
        onKeyDown={(e) => {
          if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
          const items = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>(".backpack-results button"));
          if (!items.length) return;
          e.preventDefault();
          const at = items.indexOf(document.activeElement as HTMLButtonElement);
          const next = e.key === "ArrowDown" ? at + 1 : at <= 0 ? items.length - 1 : at - 1;
          items[next % items.length]!.focus();
        }}
      >
        <header>
          <h2>Mochila</h2>
          <input
            ref={field}
            className="field"
            aria-label="Buscar una sección o una instancia"
            placeholder="Busca una sección o una instancia"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && query.trim() && matches[0]) select(matches[0]);
            }}
          />
          <button type="button" className="btn-ghost !px-2.5" aria-label="Cerrar la mochila" onClick={close}>
            <IconX />
          </button>
        </header>
        {!query.trim() ? (
          <div className="backpack-body scrollbar-thin">
            {backpack.map((group) => (
              <section key={group.label}>
                <h3>{group.label}</h3>
                <ul>
                  {group.items.map((d) => (
                    <li key={d.to}>
                      <button
                        type="button"
                        onClick={() => {
                          close();
                          void nav(d.to);
                        }}
                      >
                        <Sprite name={d.sprite} />
                        <span>{d.label}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        ) : (
          <div className="backpack-body backpack-results scrollbar-thin">
            {matches.length ? (
              matches.map((m) => (
                <button type="button" key={m.id} onClick={() => select(m)}>
                  {m.icon}
                  {m.label}
                  <span>{m.hint}</span>
                </button>
              ))
            ) : (
              <p>Nada coincide con «{query}».</p>
            )}
          </div>
        )}
      </div>
    </dialog>
  );
}
