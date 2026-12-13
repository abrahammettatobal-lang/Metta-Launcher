import { NavLink, useLocation } from "react-router-dom";
import { Fragment, useEffect, useState } from "react";
import { motion } from "framer-motion";
import { isTauri } from "@tauri-apps/api/core";
import { accountsList, type AccountRow } from "../services/bridge";
import { IconUser, MettaMark } from "./icons";
import { sections } from "./navigation";
import { Avatar } from "./Avatar";

export interface SidebarStatus {
  text: string;
  variant: "idle" | "playing" | "busy" | "error";
}

/** Riel de iconos: sin textos fijos; el nombre aparece al pasar el ratón. */
export function Sidebar() {
  const { pathname } = useLocation();
  const [account, setAccount] = useState<AccountRow>();
  useEffect(() => {
    if (!isTauri()) return;
    let live = true;
    const refresh = () =>
      void accountsList()
        .then((rows) => {
          if (live) setAccount(rows.find((row) => row.isActive));
        })
        .catch(() => {});
    refresh();
    window.addEventListener("metta-accounts-changed", refresh);
    return () => {
      live = false;
      window.removeEventListener("metta-accounts-changed", refresh);
    };
  }, [pathname]);

  const isCurrent = (to: string) =>
    to === "/" ? pathname === "/" : pathname.startsWith(to);

  return (
    <aside className="rail">
      <NavLink to="/" className="rail-logo" aria-label="Metta Launcher, inicio">
        <MettaMark size={30} />
      </NavLink>
      <nav aria-label="Navegación principal" className="rail-nav">
        {sections.map((group, gi) => (
          <Fragment key={group.label}>
            {gi > 0 && <span className="rail-gap" aria-hidden />}
            {group.items.map(({ to, label, icon: Icon }) => (
              <NavLink
                to={to}
                end={to === "/"}
                key={to}
                aria-label={label}
                className="rail-link"
              >
                {isCurrent(to) && (
                  <motion.span
                    layoutId="rail-active"
                    className="rail-active"
                    transition={{ type: "spring", stiffness: 420, damping: 34 }}
                  />
                )}
                <Icon width={19} height={19} />
                <span className="rail-tip">{label}</span>
              </NavLink>
            ))}
          </Fragment>
        ))}
      </nav>
      <NavLink
        to="/accounts"
        className="rail-link rail-profile"
        aria-label={account ? `Perfil: ${account.username}` : "Elegir perfil"}
      >
        {account ? (
          <Avatar name={account.username} size={34} />
        ) : (
          <IconUser width={19} height={19} />
        )}
        <span className="rail-tip">{account?.username ?? "Elegir perfil"}</span>
      </NavLink>
    </aside>
  );
}
