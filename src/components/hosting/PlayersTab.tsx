import { useEffect, useState } from "react";
import { hostPlayers, hostPlayerSet, hostPropertiesSave, hostProperties, hostSend, type HostInfo, type HostPlayer, type PlayerList } from "../../services/api/hosting";
import { useAsync } from "../../hooks/useAsync";
import { ask } from "../../ui/dialogs/ask";
import { Empty } from "../../ui/Empty";
import { LoadError, Notice, Skeleton } from "../../ui/Status";
import { Toggle } from "../../ui/Toggle";
import { IconUser } from "../../ui/icons";
import { cx } from "../../ui/cx";
import { formatDuration } from "../../utils/format";
import { tap, toastOk } from "../../utils/tap";

const NAME = /^[.*]?[A-Za-z0-9_]{1,16}$/;

export function PlayersTab({ host }: { host: HostInfo }) {
  const on = host.state.phase === "running";
  const names = host.state.players.map((p) => p.name).join(",");
  const { data, error, reload } = useAsync(async () => {
    const [players, props] = await Promise.all([hostPlayers(host.id), hostProperties(host.id)]);
    return { players, whitelist: props["white-list"] === "true" };
  }, [host.id, names, host.state.phase]);
  const [name, setName] = useState("");
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);

  const change = (label: string, list: PlayerList, player: string, add: boolean, reason?: string) =>
    tap(label, async () => {
      await hostPlayerSet(host.id, list, player, add, reason);
      // Encendido lo escribe el propio servidor, un instante después de la orden.
      if (on) await new Promise((r) => setTimeout(r, 600));
      await reload();
    });
  const ban = async (p: HostPlayer) => {
    if (p.banned) return change("Perdonar", "ban", p.name, false);
    const reason = await ask.text({
      title: `¿Expulsar a ${p.name} para siempre?`,
      message: "No podrá volver a entrar hasta que lo perdones.",
      label: "Motivo (lo verá al intentar entrar)",
      placeholder: "Opcional",
      confirmLabel: "Expulsar",
    });
    if (reason !== null) await change("Expulsar", "ban", p.name, true, reason);
  };
  const setWhitelist = (v: boolean) =>
    tap("Cambiar la lista de invitados", async () => {
      await hostPropertiesSave(host.id, { "white-list": String(v), "enforce-whitelist": String(v) });
      if (on) await hostSend(host.id, `whitelist ${v ? "on" : "off"}`);
      await reload();
      toastOk(v ? "Solo entran los invitados" : "Puede entrar cualquiera que tenga la dirección");
    });

  const online = new Map(host.state.players.map((p) => [p.name.toLowerCase(), p.since]));
  const all = (data?.players ?? []).slice();
  for (const p of host.state.players) {
    if (!all.some((x) => x.name.toLowerCase() === p.name.toLowerCase())) {
      all.push({ name: p.name, uuid: null, op: false, whitelisted: false, banned: false, banReason: null });
    }
  }
  all.sort((a, b) => Number(online.has(b.name.toLowerCase())) - Number(online.has(a.name.toLowerCase())) || a.name.localeCompare(b.name));

  return (
    <div className="space-y-5">
      {error && <LoadError message={error} onRetry={() => void reload()} />}
      {!data && !error && <Skeleton rows={3} className="h-14" />}
      {data && (
        <>
          <ul className="rule-list">
            <li>
              <div className="min-w-0">
                <b>Solo invitados</b>
                <p>Entran únicamente las personas marcadas como invitadas.</p>
              </div>
              <Toggle label="Solo invitados" checked={data.whitelist} onChange={(v) => void setWhitelist(v)} />
            </li>
          </ul>
          {!host.onlineMode && !data.whitelist && (
            <Notice tone="warn">
              Este servidor acepta cuentas locales: cualquiera que tenga la dirección puede entrar con el nombre que quiera. Activa «Solo invitados» para
              limitarlo.
            </Notice>
          )}
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!NAME.test(name.trim())) return;
              void change("Invitar", "whitelist", name.trim(), true).then(() => setName(""));
            }}
          >
            <input className="field" placeholder="Nombre del jugador" aria-label="Nombre del jugador" spellCheck={false} value={name} onChange={(e) => setName(e.target.value)} />
            <button type="submit" className="btn-gold shrink-0" disabled={!NAME.test(name.trim())}>
              Invitar
            </button>
          </form>
          {all.length === 0 && (
            <Empty icon={<IconUser width={22} height={22} />} title="Todavía no ha entrado nadie" description="Cuando alguien entre aparecerá aquí. También puedes invitar por su nombre." />
          )}
          <ul className="host-players">
            {all.map((p) => {
              const since = online.get(p.name.toLowerCase());
              return (
                <li key={p.name}>
                  <span className={cx("host-dot", since !== undefined && "running")} />
                  <div className="min-w-0 flex-1">
                    <b translate="no" className="truncate">{p.name}</b>
                    <p>
                      {since !== undefined
                        ? `Jugando · ${formatDuration(Math.max(60, Math.round((now - since) / 1000)))}`
                        : p.banned
                          ? `Expulsado${p.banReason ? ` · ${p.banReason}` : ""}`
                          : "Desconectado"}
                    </p>
                  </div>
                  <div className="chips">
                    <button type="button" className={cx("chip", p.op && "on")} aria-pressed={p.op} title="Puede usar todos los comandos" onClick={() => void change("Cambiar permisos", "op", p.name, !p.op)}>
                      Operador
                    </button>
                    <button type="button" className={cx("chip", p.whitelisted && "on")} aria-pressed={p.whitelisted} title="Puede entrar cuando está activo «Solo invitados»" onClick={() => void change("Cambiar invitados", "whitelist", p.name, !p.whitelisted)}>
                      Invitado
                    </button>
                    {since !== undefined && (
                      <button type="button" className="chip" title="Lo saca, pero puede volver" onClick={() => void tap("Sacar", () => hostSend(host.id, `kick ${p.name}`))}>
                        Sacar
                      </button>
                    )}
                    <button type="button" className={cx("chip", p.banned && "on")} onClick={() => void ban(p)}>
                      {p.banned ? "Perdonar" : "Expulsar"}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
