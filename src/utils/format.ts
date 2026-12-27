import { locale } from "../i18n";

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v >= 10 || i === 0 ? 0 : 1)} ${units[i]}`;
}

const relative = new Map<string, Intl.RelativeTimeFormat>();
function ago(n: number, unit: Intl.RelativeTimeFormatUnit): string {
  const id = locale();
  let f = relative.get(id);
  if (!f) relative.set(id, (f = new Intl.RelativeTimeFormat(id, { numeric: "auto" })));
  return f.format(n, unit);
}

export function relativeTime(iso: string | null | undefined): string {
  if (!iso) return "Nunca";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const diffMs = d.getTime() - Date.now();
  const diffSec = Math.round(diffMs / 1000);
  const abs = Math.abs(diffSec);
  if (abs < 60) return ago(diffSec, "second");
  if (abs < 3600) return ago(Math.round(diffSec / 60), "minute");
  if (abs < 86400) return ago(Math.round(diffSec / 3600), "hour");
  if (abs < 86400 * 7) return ago(Math.round(diffSec / 86400), "day");
  return d.toLocaleDateString(locale(), { day: "2-digit", month: "short" });
}

export function loaderLabel(loader: string, version?: string): string {
  const name =
    loader === "vanilla"
      ? "Vanilla"
      : loader === "fabric"
        ? "Fabric"
        : loader === "forge"
          ? "Forge"
          : loader === "neoforge"
            ? "NeoForge"
            : loader === "custom"
              ? "Client modificado"
              : loader;
  if (loader === "custom") return "Client modificado";
  return version && loader !== "vanilla" ? `${name} ${version}` : name;
}

export const compactNumber = (n: number): string => new Intl.NumberFormat(locale(), { notation: "compact", maximumFractionDigits: 1 }).format(n);

/** Tiempo jugado: «45 s», «12 min», «3 h 20 min». */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} s`;
  const minutes = Math.round(s / 60);
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m && h < 100 ? `${h} h ${m} min` : `${h} h`;
}
