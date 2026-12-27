import { useMemo, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { diaryRead, type DiaryEvent } from "../../services/api/diary";
import { asText, dimensionIn, worldAt, eventText, FILTERS, find, isTalk, lasted, placeIn, placesOf, summary, totals, type DiaryFilter, type Shown } from "../../services/diary/diary";
import { textExport } from "../../services/api/culprits";
import { worldsList, type WorldInfo } from "../../services/api/worlds";
import { addMark } from "../../services/map/marks";
import { ask } from "../../ui/dialogs/ask";
import { useAsync, useDebounced } from "../../hooks/useAsync";
import { useInstances } from "../../hooks/useInstances";
import { cx } from "../../ui/cx";
import { Empty } from "../../ui/Empty";
import { IconBook, IconUpload } from "../../ui/icons";
import { InstancePicker } from "../../ui/InstancePicker";
import { LoadError, Notice, Skeleton } from "../../ui/Status";
import { copyText } from "../../utils/copy";
import { formatDuration } from "../../utils/format";
import { fullPath } from "../../utils/full-path";
import { tap, toastOk } from "../../utils/tap";
import "../../styles/diary.css";
import { locale, t } from "../../i18n";

const PAGE = 15;
/** Una conversación de horas en un servidor tardaría en dibujarse. */
const MAX_LINES = 400;

/** Qué pasó en cada partida y buscador de todo lo que se dijo; pestaña de Actividad. */
export function Diary() {
  const { rows, current, select, loaded, error: failed, reload: again } = useInstances();
  if (failed) return <LoadError message={failed} onRetry={() => void again()} />;
  if (!loaded) return <Skeleton rows={4} className="h-24" />;
  if (!current) return <Empty icon={<IconBook width={22} height={22} />} title="Aún no hay nada que contar" description="Crea una instancia y juega: lo que pase aparecerá aquí." />;
  return (
    <div className="space-y-5">
      <InstancePicker rows={rows} current={current} onSelect={select} />
      <Sessions key={current.id} path={current.instancePath} name={current.name} />
    </div>
  );
}

function Sessions({ path, name }: { path: string; name: string }) {
  const { data, error, reload } = useAsync(async () => {
    const [diary, folder, worlds] = await Promise.all([diaryRead(path), fullPath(`${path}/screenshots`), worldsList(path).catch(() => [])]);
    return { ...diary, folder, worlds };
  }, [path]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<DiaryFilter>("all");
  const [page, setPage] = useState(1);
  const wanted = useDebounced(query, 200);
  const shown = useMemo(() => find(data?.sessions ?? [], wanted, filter), [data, wanted, filter]);
  const all = useMemo(() => totals(data?.sessions ?? []), [data]);
  if (error) return <LoadError message={error} onRetry={() => void reload()} />;
  if (!data) return <Skeleton rows={5} className="h-24" />;
  if (!all.sessions) return <Empty icon={<IconBook width={22} height={22} />} title="Aún no hay nada que contar" description="El diario sale de los registros del juego. Entra en un mundo y vuelve." />;

  const searching = !!wanted.trim() || filter !== "all";
  const found = shown.reduce((n, s) => n + s.events.length, 0);
  const pick = (next: DiaryFilter) => {
    setFilter(next);
    setPage(1);
  };
  const exportText = () =>
    tap("Guardar el diario", async () => {
      const dest = await save({ defaultPath: `${t(`Diario de ${name.replace(/[/\\:*?"<>|]/g, "_")}`)}.txt`, filters: [{ name: t("Texto"), extensions: ["txt"] }] });
      if (!dest) return;
      await textExport(dest, asText(`Diario de ${name}`, [...shown].reverse()));
      toastOk("Diario guardado");
    });

  return (
    <>
      <dl className="diary-totals">
        <Total value={all.sessions} label={all.sessions === 1 ? "partida" : "partidas"} />
        <Total value={all.advancements} label={all.advancements === 1 ? "logro" : "logros"} />
        <Total value={all.deaths} label={all.deaths === 1 ? "muerte" : "muertes"} />
        {all.worst && (
          <p>
            Lo que más te pasa: {all.worst.text} <small>({all.worst.count} veces)</small>
          </p>
        )}
      </dl>
      <div className="toolbar">
        <input
          className="field grow"
          type="search"
          placeholder="Buscar en todas las conversaciones…"
          aria-label="Buscar en el diario"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(1);
          }}
        />
        <button type="button" className="btn-ghost" disabled={!shown.length} onClick={() => void exportText()}>
          <IconUpload width={14} height={14} /> Guardar como texto
        </button>
      </div>
      <div className="chips" role="group" aria-label="Qué ver">
        {FILTERS.map((f) => (
          <button key={f.value} type="button" className={cx("chip", filter === f.value && "on")} aria-pressed={filter === f.value} onClick={() => pick(f.value)}>
            {f.label}
          </button>
        ))}
      </div>
      {data.cut && <Notice>Hay partidas más antiguas que no caben aquí. Sus registros siguen en la carpeta de la instancia.</Notice>}
      {searching && shown.length > 0 && (
        <p className="text-[13px] text-ink-muted" role="status">
          {found === 1 ? "1 coincidencia" : `${found.toLocaleString(locale())} coincidencias`} en {shown.length === 1 ? "1 partida" : `${shown.length} partidas`}
        </p>
      )}
      {!shown.length && <Empty title="Nada coincide" description={filter === "place" ? "Nadie ha escrito coordenadas en el chat." : "Prueba con otra palabra o con «Todo»."} />}
      <div className="space-y-3">
        {shown.slice(0, page * PAGE).map((s) => (
          <SessionCard key={s.session.id} shown={s} open={searching} folder={data.folder} worlds={data.worlds} />
        ))}
      </div>
      {shown.length > page * PAGE && (
        <div className="text-center">
          <button type="button" className="btn" onClick={() => setPage((n) => n + 1)}>
            Ver más antiguas
          </button>
        </div>
      )}
    </>
  );
}

function Total({ value, label }: { value: number; label: string }) {
  return (
    <div>
      <dd>{value.toLocaleString(locale())}</dd>
      <dt>{label}</dt>
    </div>
  );
}

/** Deja en el mapa del mundo las coordenadas que alguien escribió. */
const toMap = (world: WorldInfo, event: DiaryEvent, place: string) =>
  tap("Guardar en el mapa", async () => {
    const name = await ask.text({ title: `Guardar en el mapa de «${world.name}»`, message: place, label: "Nombre del sitio", placeholder: "Aldea, mina, portal…", confirmLabel: "Guardar" });
    if (!name?.trim()) return;
    const [x, y, z] = place.split(" ").map(Number) as [number, number, number];
    addMark(world.path, { name: name.trim(), x, y, z, dimension: dimensionIn(event.text) });
    toastOk("Sitio guardado", "Lo verás en Mundos → Mapa.");
  });

function SessionCard({ shown: { session, events }, open, folder, worlds }: { shown: Shown; open: boolean; folder: string; worlds: WorldInfo[] }) {
  const [talk, setTalk] = useState(false);
  const said = events.filter(isTalk).length;
  const visible = open || talk ? events : events.filter((e) => !isTalk(e));
  const lines = visible.slice(0, MAX_LINES);
  const start = new Date(session.start);
  const places = placesOf(session);
  return (
    <article className="glass p-5">
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-[15px] font-semibold first-letter:uppercase">
          {start.toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long", ...(start.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) })}
        </h2>
        <span className="text-[12.5px] text-ink-faint">
          {session.start.slice(11, 16)} · {formatDuration(lasted(session))}
        </span>
      </header>
      <p className="mt-1 text-[13px] text-ink-muted">{[places.join(", "), summary(session)].filter(Boolean).join(" · ") || "Sin entrar en ningún mundo"}</p>
      {lines.length > 0 && (
        <ol className="diary-lines">
          {lines.map((e, i) => (
            <Line key={i} event={e} folder={folder} world={isTalk(e) ? worlds.find((w) => w.name === worldAt(session, e)) : undefined} />
          ))}
        </ol>
      )}
      {visible.length > MAX_LINES && <p className="mt-2 text-[12.5px] text-ink-faint">Y {(visible.length - MAX_LINES).toLocaleString(locale())} líneas más: búscalas arriba o guarda el diario como texto.</p>}
      {!open && said > 0 && (
        <button type="button" className="btn-ghost mt-3" aria-expanded={talk} onClick={() => setTalk((v) => !v)}>
          {talk ? "Ocultar el chat" : `Ver el chat (${said.toLocaleString(locale())})`}
        </button>
      )}
    </article>
  );
}

function Line({ event: e, folder, world }: { event: DiaryEvent; folder: string; world: WorldInfo | undefined }) {
  const [gone, setGone] = useState(false);
  const place = isTalk(e) ? placeIn(e.text) : null;
  return (
    <li className={`is-${e.kind}`}>
      <time>{e.at.slice(11, 16)}</time>
      <span className="diary-text">
        {e.kind === "chat" ? (
          <>
            <b translate="no" className={cx(e.mine && "mine")}>{e.who}</b> <span translate="no">{e.text}</span>
          </>
        ) : e.kind === "screenshot" && !gone && /^[\w.-]+\.png$/.test(e.text) ? (
          <img src={convertFileSrc(`${folder}/${e.text}`)} alt={`Captura ${e.text}`} loading="lazy" decoding="async" onError={() => setGone(true)} />
        ) : (
          eventText(e)
        )}
        {place && (
          <button type="button" className="diary-place" title="Copiar coordenadas" onClick={() => void copyText(place, "Coordenadas copiadas")}>
            {place}
          </button>
        )}
        {place && world && (
          <button type="button" className="diary-place" onClick={() => void toMap(world, e, place)}>
            Guardar en el mapa
          </button>
        )}
      </span>
    </li>
  );
}
