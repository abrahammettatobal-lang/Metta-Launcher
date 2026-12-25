import { hostRules, hostRulesSave, type HostInfo } from "../../services/api/hosting";
import { useAsync } from "../../hooks/useAsync";
import { Empty } from "../../ui/Empty";
import { LoadError, Notice, Skeleton } from "../../ui/Status";
import { tap } from "../../utils/tap";
import { RulesPanel } from "../rules/RulesPanel";

export function RulesTab({ host }: { host: HostInfo }) {
  const { data, error, reload, setData } = useAsync(async () => (host.hasWorld ? await hostRules(host.id) : null), [host.id, host.hasWorld]);
  if (!host.hasWorld) {
    return <Empty title="Todavía no hay mundo" description="Las reglas se crean con él: enciende el servidor una vez." />;
  }
  if (error) return <LoadError message={error} onRetry={() => void reload()} />;
  if (!data) return <Skeleton rows={5} className="h-14" />;
  const busy = host.state.phase === "starting" || host.state.phase === "stopping";
  return (
    <div className="space-y-5">
      <Notice>
        {host.state.phase === "running" ? "Los cambios se notan al momento, sin apagar nada." : busy ? "Espera a que el servidor termine." : "Se aplicarán cuando lo enciendas."}
      </Notice>
      <fieldset disabled={busy}>
        <RulesPanel
          rules={data.rules}
          onChange={(changes) =>
            void tap("Cambiar la regla", async () => {
              await hostRulesSave(host.id, changes);
              setData((d) => d && { ...d, rules: { ...d.rules, ...changes } });
            })
          }
        />
      </fieldset>
    </div>
  );
}
