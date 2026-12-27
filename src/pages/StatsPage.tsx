import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Diary } from "../components/diary/Diary";
import { playStats, type PlayStats } from "../services/api/library";
import { useAsync } from "../hooks/useAsync";
import { BarChart, RankList, niceTop, type Bar } from "../ui/charts/BarChart";
import { Card } from "../ui/Card";
import { Empty } from "../ui/Empty";
import { LoadError, Skeleton } from "../ui/Status";
import { Tabs } from "../ui/Tabs";
import { Topbar } from "../ui/Topbar";
import { IconChart } from "../ui/icons";
import { formatDuration, relativeTime } from "../utils/format";
import { HistoryList } from "./HistoryPage";
import { weekTrend } from "../services/stats/format";
import { locale } from "../i18n";

type Range = "7" | "30" | "90" | "365";
const WEEKDAYS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];

/** Barras del periodo. A partir de 90 días se agrupan por semana para que se lean. */
export function dayBars(days: PlayStats["days"]): Bar[] {
  const date = (iso: string) => new Date(iso + "T12:00:00");
  const short = (d: Date) => d.toLocaleDateString(locale(), { day: "numeric", month: "short" });
  if (days.length <= 31) {
    const every = days.length > 10 ? 5 : 1;
    return days.map((d, i) => {
      const day = date(d.date);
      const last = days.length - 1 - i;
      return {
        key: d.date,
        tick: last % every ? "" : days.length > 10 ? short(day) : day.toLocaleDateString(locale(), { weekday: "short" }),
        label: day.toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long" }),
        value: d.seconds,
      };
    });
  }
  const weeks: PlayStats["days"][] = [];
  for (let end = days.length; end > 0; end -= 7) weeks.unshift(days.slice(Math.max(0, end - 7), end));
  const every = Math.ceil(weeks.length / 8);
  return weeks.map((w, i) => ({
    key: w[0]!.date,
    tick: (weeks.length - 1 - i) % every ? "" : short(date(w[0]!.date)),
    label: `${short(date(w[0]!.date))} – ${short(date(w.at(-1)!.date))}`,
    value: w.reduce((sum, d) => sum + d.seconds, 0),
  }));
}

type Tab = "stats" | "history" | "diary";

export function StatsPage() {
  const [params, setParams] = useSearchParams();
  const asked = params.get("tab");
  const [tab, setTabState] = useState<Tab>(asked === "diary" || asked === "history" ? asked : "stats");
  const setTab = (next: Tab) => {
    setTabState(next);
    setParams((prev) => (prev.set("tab", next), prev), { replace: true });
  };
  return (
    <div className="space-y-5">
      <Topbar title="Actividad" subtitle="Cuánto juegas, cuándo y a qué. Solo se guarda en este equipo." />
      <Tabs
        label="Vista"
        value={tab}
        onChange={setTab}
        items={[
          { value: "stats", label: "Resumen" },
          { value: "history", label: "Partidas" },
          { value: "diary", label: "Diario y chat" },
        ]}
      />
      {tab === "stats" ? <Summary /> : tab === "history" ? <HistoryList /> : <Diary />}
    </div>
  );
}

function Summary() {
  const [range, setRange] = useState<Range>("30");
  const { data, error, loading, reload } = useAsync(() => playStats(Number(range)), [range]);
  const bars = useMemo(() => (data ? dayBars(data.days) : []), [data]);
  if (error) return <LoadError message={error} onRetry={() => void reload()} />;
  if (!data) return loading ? <Skeleton rows={3} className="h-40" /> : null;
  if (!data.sessions)
    return (
      <Empty
        icon={<IconChart width={22} height={22} />}
        title="Todavía no hay partidas"
        description="Juega un rato y aquí verás tu tiempo por día, por hora y por instancia."
      />
    );
  const busiest = data.weekdays.indexOf(Math.max(...data.weekdays));
  return (
    <div className="space-y-4">
      <dl className="figures">
        <Figure label="Tiempo total" value={formatDuration(data.totalSeconds)} hint={`${data.sessions} partidas`} />
        <Figure label="Esta semana" value={formatDuration(data.weekSeconds)} hint={weekTrend(data.weekSeconds, data.previousWeekSeconds)} />
        <Figure label="Racha" value={`${data.currentStreak} ${data.currentStreak === 1 ? "día" : "días"}`} hint={`La mejor: ${data.bestStreak}`} />
        <Figure label="Partida media" value={formatDuration(data.averageSeconds)} hint={`La más larga: ${formatDuration(data.longestSeconds)}`} />
      </dl>
      <Card
        title={Number(range) > 31 ? "Tiempo por semana" : "Tiempo por día"}
        action={
          <Tabs<Range>
            label="Periodo"
            value={range}
            onChange={setRange}
            items={[
              { value: "7", label: "7 días" },
              { value: "30", label: "30 días" },
              { value: "90", label: "3 meses" },
              { value: "365", label: "1 año" },
            ]}
          />
        }
      >
        <BarChart title="Tiempo jugado" bars={bars} top={niceTop(Math.max(...bars.map((b) => b.value)))} format={formatDuration} />
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="A qué hora juegas">
          <BarChart
            title="Tiempo por hora del día"
            height={120}
            format={formatDuration}
            top={niceTop(Math.max(...data.hours))}
            bars={data.hours.map((value, h) => ({
              key: String(h),
              tick: h % 6 ? "" : `${h}:00`,
              label: `De ${h}:00 a ${(h + 1) % 24}:00`,
              value,
            }))}
          />
        </Card>
        <Card title={`Tu día fuerte es el ${WEEKDAYS[busiest]}`}>
          <BarChart
            title="Tiempo por día de la semana"
            height={120}
            format={formatDuration}
            top={niceTop(Math.max(...data.weekdays))}
            bars={data.weekdays.map((value, d) => ({ key: String(d), tick: WEEKDAYS[d]!.slice(0, 3), label: WEEKDAYS[d]!, value }))}
          />
        </Card>
      </div>
      <Card title="Por instancia">
        <RankList
          format={formatDuration}
          items={data.instances.slice(0, 12).map((i) => ({
            key: i.instanceId,
            label: i.name ?? "Instancia eliminada",
            value: i.seconds,
            detail: [
              `${i.sessions} ${i.sessions === 1 ? "partida" : "partidas"}`,
              i.crashes > 0 && `${i.crashes} con error`,
              `última ${relativeTime(i.lastPlayed)}`,
            ]
              .filter(Boolean)
              .join(" · "),
          }))}
        />
      </Card>
    </div>
  );
}

function Figure({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="glass">
      <dt>{label}</dt>
      <dd>{value}</dd>
      <small>{hint}</small>
    </div>
  );
}
