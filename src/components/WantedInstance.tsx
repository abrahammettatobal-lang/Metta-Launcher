import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { listen } from "@tauri-apps/api/event";
import { accountsList, instancesList } from "../services/bridge";
import { takeWantedInstance } from "../services/api/shortcut";
import { launchInstance } from "../services/launchInstance";
import { getRunningGames } from "../services/runningGames";
import { tap, toastInfo, toastWarn } from "../utils/tap";

/** Abre la instancia que pide un acceso directo del escritorio. */
export function WantedInstance() {
  const nav = useNavigate();
  useEffect(() => {
    const open = () =>
      tap("Abrir la instancia", async () => {
        const id = await takeWantedInstance();
        if (!id) return;
        const [rows, accounts] = await Promise.all([instancesList(), accountsList()]);
        const row = rows.find((r) => r.id === id);
        if (!row) return toastWarn("Esa instancia ya no existe", "Puedes borrar el acceso directo.");
        localStorage.setItem("metta.selectedInstance", id);
        window.dispatchEvent(new CustomEvent("metta-select-instance", { detail: id }));
        if (!accounts.some((a) => a.isActive)) {
          toastWarn("Elige con qué perfil juegas", "Después pulsa Jugar en Inicio.");
          return nav("/accounts");
        }
        nav("/");
        if (getRunningGames().some((g) => g.instanceId === id)) return toastInfo(`${row.name} ya está abierta`);
        await launchInstance(id, {});
      });
    void open();
    const off = listen("metta://play", () => void open());
    return () => void off.then((f) => f());
  }, [nav]);
  return null;
}
