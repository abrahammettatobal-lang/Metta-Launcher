import { Link } from "react-router-dom";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  accountAddOffline,
  accountDelete,
  accountLogout,
  accountSetActive,
  accountsList,
  logAppend,
  microsoftDevicePoll,
  microsoftDeviceStart,
} from "../services/bridge";
import type { AccountRow } from "../services/bridge";
import { Topbar } from "../ui/Topbar";
import { Card } from "../ui/Card";
import { Field } from "../ui/Field";
import { Avatar } from "../ui/Avatar";
import { Empty } from "../ui/Empty";
import {
  IconCheck,
  IconLink,
  IconLoader,
  IconShield,
  IconTrash,
  IconUser,
  IconX,
} from "../ui/icons";
import { tap, toastOk } from "../utils/tap";
import { cx } from "../ui/cx";
import { relativeTime } from "../utils/format";
import { locale } from "../i18n";

interface AuthLog {
  at: string;
  level: "info" | "warn" | "error";
  message: string;
}

export function AccountsPage() {
  const [rows, setRows] = useState<AccountRow[]>([]);
  const [off, setOff] = useState("");
  const [dc, setDc] = useState<{
    userCode: string;
    uri: string;
    deviceCode: string;
    interval: number;
  } | null>(null);
  const [msBusy, setMsBusy] = useState(false);
  const [authLogs, setAuthLogs] = useState<AuthLog[]>([]);
  /** Intento de inicio de sesión en curso; 0 si no hay. Un intento viejo no sigue preguntando. */
  const pollRef = useRef(0);

  const activeAccount = useMemo(() => rows.find((r) => r.isActive), [rows]);
  const pushAuthLog = useCallback((level: AuthLog["level"], message: string) => {
    setAuthLogs((prev) =>
      [{ at: new Date().toISOString(), level, message }, ...prev].slice(0, 8),
    );
    void logAppend("auth", level, message);
  }, []);

  const load = useCallback(async () => {
    setRows(await accountsList());
    window.dispatchEvent(new Event("metta-accounts-changed"));
  }, []);

  useEffect(() => {
    void load();
    return () => {
      pollRef.current = 0;
    };
  }, [load]);

  const cancelPoll = () => {
    pollRef.current = 0;
    setDc(null);
    setMsBusy(false);
    pushAuthLog("info", "Inicio de sesión cancelado.");
  };

  const startMicrosoftLogin = () =>
    tap("Microsoft", async () => {
      const attempt = Date.now();
      pollRef.current = attempt;
      setMsBusy(true);
      pushAuthLog("info", "Solicitando código de dispositivo…");
      try {
        const s = await microsoftDeviceStart();
        if (pollRef.current !== attempt) return;
        setDc({
          userCode: s.userCode,
          uri: s.verificationUri,
          deviceCode: s.deviceCode,
          interval: s.interval || 5,
        });
        pushAuthLog("info", `Código generado: ${s.userCode}`);
        try {
          await openUrl(s.verificationUri);
          pushAuthLog("info", "Navegador abierto para autorizar.");
        } catch {
          pushAuthLog("warn", "No se pudo abrir el navegador. Usa el enlace manual.");
        }
        const deadline = attempt + (s.expiresIn || 900) * 1000;
        const tick = async () => {
          if (pollRef.current !== attempt) return;
          try {
            if (Date.now() > deadline) throw new Error("El código expiró. Vuelve a intentarlo.");
            const r = await microsoftDevicePoll(s.deviceCode);
            // Se canceló o se salió de la pantalla mientras Microsoft respondía.
            if (pollRef.current !== attempt) {
              if (r.kind === "success") window.dispatchEvent(new Event("metta-accounts-changed"));
              return;
            }
            if (r.kind === "success") {
              pollRef.current = 0;
              setDc(null);
              pushAuthLog("info", `Sesión iniciada como ${r.username}.`);
              toastOk("Sesión iniciada", r.username);
              await load();
              setMsBusy(false);
            } else if (r.kind === "error") {
              pollRef.current = 0;
              setDc(null);
              pushAuthLog("error", r.message);
              setMsBusy(false);
            } else {
              setTimeout(tick, (s.interval || 5) * 1000);
            }
          } catch (e) {
            if (pollRef.current !== attempt) return;
            pollRef.current = 0;
            setDc(null);
            pushAuthLog("error", e instanceof Error ? e.message : String(e));
            setMsBusy(false);
          }
        };
        setTimeout(tick, (s.interval || 5) * 1000);
      } catch (e) {
        pushAuthLog("error", String(e));
        setMsBusy(false);
      }
    });

  return (
    <div className="space-y-6">
      <Topbar
        eyebrow="Cuentas"
        title="Perfiles de juego"
        actions={<Link to="/setup" className="btn">Configuración inicial</Link>}
        subtitle="Microsoft para servidores Premium o perfil local para modo offline."
      />

      {activeAccount && (
        <Card padding="none" className="overflow-hidden">
          <div className="relative flex flex-col gap-4 p-6 sm:flex-row sm:items-center">
            <Avatar
              name={activeAccount.username}
              src={
                activeAccount.kind === "microsoft"
                  ? `https://minotar.net/body/${activeAccount.username}/128.png`
                  : undefined
              }
              size={72}
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 translate="no" className="text-xl font-bold tracking-tight text-ink">
                  {activeAccount.username}
                </h2>
                <span className="pill-gold">activa</span>
                <span className="pill">
                  {activeAccount.kind === "microsoft" ? "Microsoft" : "Local"}
                </span>
              </div>
              <p className="mt-1 truncate font-mono text-[11px] text-ink-faint">
                {activeAccount.uuid}
              </p>
              <p className="mt-2 text-[12px] text-ink-muted">
                Sesión lista para lanzar instancias.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {activeAccount.kind === "microsoft" && (
                <button
                  type="button"
                  className="btn"
                  disabled={msBusy}
                  onClick={() => startMicrosoftLogin()}
                >
                  Cambiar cuenta
                </button>
              )}
              {activeAccount.kind === "microsoft" && (
                <button
                  type="button"
                  className="btn-danger"
                  onClick={() =>
                    tap("Cerrar sesión", async () => {
                      await accountLogout(activeAccount.id);
                      pushAuthLog("info", "Sesión Microsoft cerrada.");
                      await load();
                    })
                  }
                >
                  Cerrar sesión
                </button>
              )}
            </div>
          </div>
        </Card>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card
          eyebrow="Premium"
          title="Microsoft"
          action={
            <span className="pill-gold">
              <IconShield width={11} height={11} /> Recomendado
            </span>
          }
        >
          <p className="text-[12.5px] leading-relaxed text-ink-muted">
            Autoriza en{" "}
            <span className="font-mono text-ink-soft">microsoft.com/link</span>.
            Las credenciales se guardan en el llavero del sistema, nunca la
            contraseña.
          </p>
          <motion.button
            type="button"
            whileTap={{ scale: 0.99 }}
            className="btn-gold mt-4"
            disabled={msBusy}
            onClick={() => startMicrosoftLogin()}
          >
            {msBusy ? (
              <IconLoader width={14} height={14} className="animate-spin" />
            ) : (
              <IconUser width={14} height={14} />
            )}
            {msBusy ? "Esperando autorización…" : "Iniciar con Microsoft"}
          </motion.button>

          {dc && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              className="mt-5 overflow-hidden rounded-sm border border-line-strong bg-canvas-deep p-5"
            >
              <div className="text-[12.5px] font-medium text-ink-muted">
                Código de dispositivo
              </div>
              <div className="mt-2 font-mono text-3xl font-bold text-ink">
                {dc.userCode}
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-[12px] text-ink-muted">
                <span>Introduce el código en el navegador para continuar.</span>
                <button
                  type="button"
                  className="btn-ghost !text-gold-300 hover:!text-gold-200"
                  onClick={() => tap("Abrir enlace", async () => openUrl(dc.uri))}
                >
                  <IconLink width={13} height={13} /> Abrir enlace
                </button>
              </div>
              <button
                type="button"
                onClick={cancelPoll}
                className="btn-ghost mt-2 !text-ink-faint hover:!text-ink"
              >
                <IconX width={12} height={12} /> Cancelar
              </button>
            </motion.div>
          )}

          {authLogs.length > 0 && (
            <div className="mt-4 rounded-xl border border-line bg-canvas-deep/50 p-3">
              <div className="mb-2 text-[11.5px] font-semibold text-ink-faint">
                Registro de autenticación
              </div>
              <ul className="space-y-1">
                {authLogs.map((l) => (
                  <li
                    key={l.at + l.message}
                    className={cx(
                      "font-mono text-[11.5px]",
                      l.level === "error"
                        ? "text-red-300"
                        : l.level === "warn"
                          ? "text-amber-200"
                          : "text-ink-muted",
                    )}
                  >
                    {new Date(l.at).toLocaleTimeString(locale())} · {l.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>

        <Card eyebrow="Local" title="Cuenta offline">
          <p className="text-[12.5px] leading-relaxed text-ink-muted">
            Para servidores offline o partidas en solitario sin verificación
            Premium.
          </p>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <Field
              className="flex-1"
              placeholder="Nombre de jugador"
              value={off}
              onChange={(e) => setOff(e.target.value)}
            />
            <button
              type="button"
              className="btn"
              disabled={!off.trim()}
              onClick={() =>
                tap("Cuenta offline", async () => {
                  await accountAddOffline(off);
                  setOff("");
                  toastOk("Cuenta local añadida", off.trim());
                  await load();
                })
              }
            >
              <IconCheck width={14} height={14} /> Añadir
            </button>
          </div>
        </Card>
      </div>

      <Card eyebrow="Perfiles" title="Todas las cuentas">
        {rows.length === 0 ? (
          <Empty
            icon={<IconUser width={22} height={22} />}
            title="Sin cuentas"
            description="Inicia sesión con Microsoft o crea un perfil local."
          />
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((a) => (
              <li
                key={a.id}
                className="flex flex-wrap items-center gap-3 py-3 first:pt-1 last:pb-1"
              >
                <Avatar
                  name={a.username}
                  src={
                    a.kind === "microsoft"
                      ? `https://minotar.net/helm/${a.username}/64.png`
                      : undefined
                  }
                  size={42}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span translate="no" className="text-[14px] font-semibold tracking-tight text-ink">
                      {a.username}
                    </span>
                    <span
                      className={cx(
                        "pill",
                        a.kind === "microsoft"
                          ? "!border-mineral-lapis/60 !text-gold-300"
                          : "border-line bg-canvas-raised text-ink-muted",
                      )}
                    >
                      {a.kind === "microsoft" ? "Microsoft" : "Local"}
                    </span>
                    {a.isActive && <span className="pill-gold">activa</span>}
                  </div>
                  <div className="mt-0.5 truncate font-mono text-[11.5px] text-ink-faint">
                    {a.uuid} · {relativeTime(a.createdAt)}
                  </div>
                </div>
                <div className="flex gap-2">
                  {!a.isActive && (
                    <button
                      type="button"
                      className="btn-ghost text-[11.5px] !text-gold-300 hover:!text-gold-200"
                      onClick={() =>
                        tap("Activar cuenta", async () => {
                          await accountSetActive(a.id);
                          await load();
                        })
                      }
                    >
                      <IconCheck width={13} height={13} /> Usar
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn-danger"
                    onClick={() =>
                      tap("Eliminar cuenta", async () => {
                        if (a.kind === "microsoft") await accountLogout(a.id);
                        await accountDelete(a.id);
                        await load();
                      })
                    }
                  >
                    <IconTrash width={13} height={13} /> Quitar
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card
        title="Skin"
        action={
          <Link to="/skins" className="btn">
            Abrir el armario
          </Link>
        }
      >
        <p className="text-[12.5px] leading-relaxed text-ink-muted">Pinta tu skin en 3D, abre un PNG o copia la de otro jugador, y póntela con un clic.</p>
      </Card>
    </div>
  );
}
