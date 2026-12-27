import { useEffect, useRef, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { isTauri } from "@tauri-apps/api/core";
import { accountsList, type AccountRow } from "../services/bridge";
import { Ground } from "../scenery/Scenery";
import { Avatar } from "./Avatar";
import { hotbar } from "./navigation";
import { Sprite } from "./sprites";
import { cx } from "./cx";

export interface AppStatus {
  text: string;
  variant: "idle" | "playing" | "busy" | "error";
}

/** Con el foco en un campo o una ventana abierta, las teclas son de ellos. */
const typing = (e: KeyboardEvent) => {
  const el = e.target instanceof HTMLElement ? e.target : null;
  return (
    e.defaultPrevented ||
    e.ctrlKey ||
    e.metaKey ||
    e.altKey ||
    e.repeat ||
    !!el?.closest("input, textarea, select, [contenteditable], [tabindex='0']:not(button)") ||
    !!document.querySelector("dialog[open], [role='menu']")
  );
};

/** Barra principal: nueve huecos, apoyada en el suelo del paisaje. */
export function Hotbar({ status, onBackpack }: { status: AppStatus; onBackpack: () => void }) {
  const nav = useNavigate();
  const { pathname } = useLocation();
  const [account, setAccount] = useState<AccountRow>();
  const openBackpack = useRef(onBackpack);
  openBackpack.current = onBackpack;

  useEffect(() => {
    if (!isTauri()) return;
    let live = true;
    const refresh = () =>
      void accountsList()
        .then((rows) => live && setAccount(rows.find((row) => row.isActive)))
        .catch(() => {});
    refresh();
    window.addEventListener("metta-accounts-changed", refresh);
    return () => {
      live = false;
      window.removeEventListener("metta-accounts-changed", refresh);
    };
  }, [pathname]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (typing(e)) return;
      if (/^[1-9]$/.test(e.key)) nav(hotbar[Number(e.key) - 1]!.to);
      // En los editores la E puede ser una herramienta: allí manda el editor.
      else if (e.key.toLowerCase() === "e" && !document.querySelector(".studio")) {
        e.preventDefault();
        openBackpack.current();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [nav]);

  const known = hotbar.some((d) => (d.to === "/" ? pathname === "/" : pathname.startsWith(d.to)));

  return (
    <footer className="hotbar">
      <Ground />
      <NavLink to="/accounts" className="hotbar-me" title="Perfiles">
        {account ? <Avatar name={account.username} size={40} /> : <Sprite name="accounts" size={32} />}
        <span>
          <b>{account?.username ?? "Elegir perfil"}</b>
          <small role="status" className={status.variant} title={status.text}>
            {status.text}
          </small>
        </span>
      </NavLink>
      <nav aria-label="Navegación principal" className="hotbar-slots">
        {hotbar.map(({ to, label, sprite }, i) => (
          <NavLink key={to} to={to} end={to === "/"} className="slot-link" aria-keyshortcuts={String(i + 1)} title={`${label} (tecla ${i + 1})`}>
            <Sprite name={sprite} />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
      <button type="button" className={cx("slot-link", "hotbar-pack", !known && "active")} aria-haspopup="dialog" aria-keyshortcuts="e" title="Mochila: todo lo demás y el buscador (tecla E)" onClick={onBackpack}>
        <Sprite name="backpack" />
        <span>Mochila</span>
      </button>
    </footer>
  );
}
