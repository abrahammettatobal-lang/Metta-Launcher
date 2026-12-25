import { hostLocalAddress, type HostInfo } from "../../services/api/hosting";
import { KIND_NAMES, isPrivateAddress, isVpnAddress, shareAddress } from "../../services/hosting/hostActions";
import { serverStatus } from "../../services/api/library";
import { useAsync } from "../../hooks/useAsync";
import { Card } from "../../ui/Card";
import { Notice } from "../../ui/Status";
import { IconCopy } from "../../ui/icons";
import { tap, toastOk } from "../../utils/tap";

export function InviteTab({ host }: { host: HostInfo }) {
  const running = host.state.phase === "running";
  const { data: ip } = useAsync(hostLocalAddress, []);
  const { data: check, reload } = useAsync(async () => (running ? await serverStatus(`127.0.0.1:${host.port}`) : null), [running, host.port]);
  const address = ip ? shareAddress(ip, host.port) : null;
  return (
    <div className="space-y-6">
      {!running && <Notice>Enciende el servidor para que puedan entrar.</Notice>}
      {running && check && !check.online && (
        <Notice tone="warn">
          El servidor está encendido, pero no contesta en el puerto {host.port}. Puede que el cortafuegos lo bloquee.{" "}
          <button type="button" className="link" onClick={() => void reload()}>
            Comprobar otra vez
          </button>
        </Notice>
      )}
      <Card title="Desde este equipo">
        <Address value={shareAddress("localhost", host.port)} />
      </Card>
      <Card title="En la misma casa">
        {address ? (
          <>
            <Address value={address} />
            <p className="mt-3 text-[13px] text-ink-muted">
              Vale para quien esté conectado al mismo wifi o router. En Minecraft: Multijugador → Añadir servidor.
              {ip && isVpnAddress(ip) && " Esta dirección parece de una red privada (VPN): sirve también para quien esté en ella."}
            </p>
          </>
        ) : (
          <p className="text-[13px] text-ink-muted">Este equipo no está conectado a ninguna red.</p>
        )}
      </Card>
      <Card title="Desde otra casa">
        <div className="host-ways">
          <section>
            <h3>Con una red privada</h3>
            <p>Lo más fácil y seguro. Todos instaláis el mismo programa (Tailscale, ZeroTier o Radmin VPN) y os unís a la misma red. Tus amigos entran con la dirección que ese programa le da a tu equipo.</p>
          </section>
          <section>
            <h3>Abriendo el puerto</h3>
            <p>
              En la página de tu router, redirige el puerto <b className="num">{host.port}</b> (TCP) a {ip && isPrivateAddress(ip) ? <b className="num">{ip}</b> : "este equipo"}. Tus amigos entran con tu IP pública. Cualquiera en internet podrá
              intentar entrar, así que activa «Solo invitados».
            </p>
          </section>
        </div>
        {!host.onlineMode && (
          <div className="mt-4">
            <Notice tone="warn">Este servidor no comprueba las cuentas. No abras el puerto a internet sin activar antes «Solo invitados»; aun así, alguien que sepa el nombre de un invitado podría hacerse pasar por él.</Notice>
          </div>
        )}
      </Card>
      <Card title="Qué necesitan tus amigos">
        <ul className="host-needs">
          <li>Minecraft Java {host.version}, exactamente la misma versión.</li>
          <li>{host.onlineMode ? "Una cuenta de Microsoft con Minecraft comprado." : "Cualquier cuenta: este servidor también acepta las locales."}</li>
          {host.kind === "fabric" && <li>Si has puesto mods que añaden bloques, objetos o criaturas, los mismos mods.</li>}
          {(host.kind === "forge" || host.kind === "neoforge") && <li>{KIND_NAMES[host.kind]} y los mismos mods que el servidor. Lo más fácil es pasarles tu instancia: Instancias → ⋯ → Exportar modpack.</li>}
        </ul>
      </Card>
    </div>
  );
}

function Address({ value }: { value: string }) {
  return (
    <div className="host-address">
      <code>{value}</code>
      <button
        type="button"
        className="btn"
        onClick={() =>
          void tap("Copiar", async () => {
            await navigator.clipboard.writeText(value);
            toastOk("Dirección copiada", value);
          })
        }
      >
        <IconCopy width={14} height={14} /> Copiar
      </button>
    </div>
  );
}
