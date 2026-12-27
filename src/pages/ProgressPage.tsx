import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { worldProgress, type PlayerProgress } from "../services/api/progress";
import { GameSource, useGameNames, useItemIcons, gameName, type GameNames } from "../services/game/gameFiles";
import { achieved, branches, creatureName, pending, ranking, RANKINGS, statTopics, type Goal } from "../services/progress/progress";
import { ItemPicture } from "../components/game/ItemSearch";
import { useAsync } from "../hooks/useAsync";
import { Card } from "../ui/Card";
import { cx } from "../ui/cx";
import { Empty } from "../ui/Empty";
import { IconArrowLeft, IconCheck } from "../ui/icons";
import { LoadError, Skeleton } from "../ui/Status";
import { Tabs } from "../ui/Tabs";
import { Topbar } from "../ui/Topbar";
import { relativeTime } from "../utils/format";
import "../styles/player.css";
import "../styles/lists.css";
import "../styles/progress.css";
import { locale } from "../i18n";

/** Los nombres y dibujos salen también de los mods de ese mundo. */
export function ProgressPage() {
  const [params] = useSearchParams();
  return (
    <GameSource.Provider value={params.get("world")}>
      <ProgressOfWorld />
    </GameSource.Provider>
  );
}

function ProgressOfWorld() {
  const [params] = useSearchParams();
  const world = params.get("world") ?? "";
  const { data, error, reload } = useAsync(() => worldProgress(world, params.get("version")), [world]);
  const names = useGameNames();
  const [tab, setTab] = useState<"logros" | "numeros">("logros");
  const [who, setWho] = useState("");
  const player = data?.players.find((p) => p.uuid === who) ?? data?.players[0] ?? null;
  return (
    <div className="space-y-6">
      <Topbar
        title={
          <span className="flex items-center gap-3">
            <Link to="/worlds" className="btn-ghost !p-2" aria-label="Volver a los mundos">
              <IconArrowLeft width={17} height={17} />
            </Link>
            {params.get("name") ?? "Mundo"}
          </span>
        }
        actions={
          <>
            {data && data.players.length > 1 && (
              <select className="field !w-auto" aria-label="Jugador" value={player?.uuid} onChange={(e) => setWho(e.target.value)}>
                {data.players.map((p, i) => (
                  <option key={p.uuid} value={p.uuid}>
                    {p.name ?? `Jugador ${i + 1}`}
                  </option>
                ))}
              </select>
            )}
            <Tabs
              label="Qué ver"
              value={tab}
              onChange={setTab}
              items={[
                { value: "logros", label: "Logros" },
                { value: "numeros", label: "Estadísticas" },
              ]}
            />
          </>
        }
      />
      {error ? (
        <LoadError message={error} onRetry={() => void reload()} />
      ) : !data ? (
        <Skeleton rows={5} className="h-20" />
      ) : !player ? (
        <Empty title="Aún no hay nada que contar" description="Entra en este mundo, juega un rato y sal al menú para que el juego lo guarde." />
      ) : tab === "numeros" ? (
        <Numbers player={player} names={names} />
      ) : data.advancements.length ? (
        <Goals all={data.advancements} player={player} names={names} />
      ) : (
        <Empty title="Falta descargar el juego" description="Abre una instancia una vez para que el launcher conozca los logros de esa versión." />
      )}
    </div>
  );
}

function Goals({ all, player, names }: { all: Parameters<typeof branches>[0]; player: PlayerProgress; names: GameNames }) {
  const list = useMemo(() => branches(all, player, names), [all, player, names]);
  const [branch, setBranch] = useState("");
  const [show, setShow] = useState<"left" | "done">("left");
  const goals = useMemo(() => list.filter((b) => !branch || b.id === branch).flatMap((b) => b.goals), [list, branch]);
  const rows = show === "left" ? pending(goals) : achieved(goals);
  const icon = useItemIcons(all.map((a) => a.icon));
  const done = list.reduce((n, b) => n + b.done, 0);
  const total = list.reduce((n, b) => n + b.goals.length, 0);
  return (
    <>
      <section className="goal-total">
        <p>
          <b>{done}</b> de {total} logros
        </p>
        <Bar value={done / total} />
      </section>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="chips">
          <button type="button" className={cx("chip", !branch && "on")} aria-pressed={!branch} onClick={() => setBranch("")}>
            Todos
          </button>
          {list.map((b) => (
            <button key={b.id} type="button" className={cx("chip", branch === b.id && "on")} aria-pressed={branch === b.id} onClick={() => setBranch(b.id)}>
              {b.title} {b.done}/{b.goals.length}
            </button>
          ))}
        </div>
        <Tabs
          label="Cuáles"
          value={show}
          onChange={setShow}
          items={[
            { value: "left", label: "Por conseguir" },
            { value: "done", label: "Conseguidos" },
          ]}
        />
      </div>
      {rows.length ? (
        <ul className="goals">
          {rows.map((g) => (
            <GoalRow key={g.advancement.id} goal={g} icon={icon(g.advancement.icon)} />
          ))}
        </ul>
      ) : (
        <Empty title={show === "left" ? "¡Lo tienes todo!" : "Todavía no has conseguido ninguno"} />
      )}
    </>
  );
}

function GoalRow({ goal: g, icon }: { goal: Goal; icon: string | null }) {
  const a = g.advancement;
  return (
    <li className={cx(!g.done && !g.open && !g.have && "far")}>
      <ItemPicture src={icon} name={a.title} />
      <div className="min-w-0 flex-1">
        <h3>
          {a.title}
          {a.frame === "challenge" && <em>Desafío</em>}
        </h3>
        <p>{a.description}</p>
        {g.done && g.date && <small>{relativeTime(g.date.toISOString())}</small>}
        {!g.done && g.total > 1 && (
          <>
            <div className="goal-part">
              <Bar value={g.have / g.total} />
              <small>
                {g.have} de {g.total}
              </small>
            </div>
            <details>
              <summary>Te {g.missing.length === 1 ? "falta 1" : `faltan ${g.missing.length}`}</summary>
              <p>{g.missing.join(" · ")}</p>
            </details>
          </>
        )}
      </div>
      {g.done && <IconCheck width={17} height={17} className="goal-done" />}
    </li>
  );
}

function Bar({ value }: { value: number }) {
  return (
    <span className="goal-bar" aria-hidden>
      <i style={{ width: `${Math.round(value * 100)}%` }} />
    </span>
  );
}

function Numbers({ player, names }: { player: PlayerProgress; names: GameNames }) {
  const { main, topics } = useMemo(() => statTopics(player.stats, names), [player, names]);
  const tops = RANKINGS.map((r) => ({ ...r, rows: ranking(player.stats, r.stat) })).filter((r) => r.rows.length);
  const icon = useItemIcons(tops.filter((t) => !t.creature).flatMap((t) => t.rows.map(([id]) => id)));
  if (!topics.length) return <Empty title="Este jugador no tiene estadísticas" />;
  return (
    <>
      <dl className="stat-main">
        {main.map((m) => (
          <div key={m.id}>
            <dd>{m.value}</dd>
            <dt>{m.name}</dt>
          </div>
        ))}
      </dl>
      <div className="stat-cards">
        {tops.map((t) => (
          <Card key={t.stat} title={t.title}>
            <ul className="stat-top">
              {t.rows.map(([id, n]) => {
                const name = t.creature ? creatureName(names, id) : gameName(names, "item", id);
                return (
                  <li key={id}>
                    {!t.creature && <ItemPicture src={icon(id)} name={name} />}
                    <span>{name}</span>
                    <b>{n.toLocaleString(locale())}</b>
                  </li>
                );
              })}
            </ul>
          </Card>
        ))}
        {topics.map((t) => (
          <Card key={t.title} title={t.title}>
            <ul className="stat-top">
              {t.rows.map((r) => (
                <li key={r.id}>
                  <span>{r.name}</span>
                  <b>{r.value}</b>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
    </>
  );
}
