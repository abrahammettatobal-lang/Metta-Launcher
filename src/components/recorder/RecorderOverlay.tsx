import type { RecorderSettings, RecorderStatus } from "../../services/recorder/recorderService";
import { formatDuration } from "../../services/recorder/recorderService";
import { locale } from "../../i18n";

interface RecorderOverlayProps {
  settings: RecorderSettings;
  status: RecorderStatus;
}

export function RecorderOverlay({ settings, status }: RecorderOverlayProps) {
  const show =
    status.phase === "recording" &&
    (settings.overlayFps ||
      settings.overlayDuration ||
      settings.overlayLogo ||
      settings.overlayDate ||
      settings.overlayTime);

  if (!show) return null;

  const now = new Date();

  return (
    <div className="pointer-events-none always-night fixed bottom-28 right-6 z-[9999] bg-canvas-card px-4 py-3">
      <div className="flex flex-col gap-1 text-[11px] text-ink">
        {settings.overlayLogo && (
          <div className="text-[11.5px] font-bold text-gold-300">
            Metta Launcher
          </div>
        )}
        {settings.overlayDuration && (
          <div>{formatDuration(status.elapsedSecs)}</div>
        )}
        {settings.overlayFps && (
          <div>
            {status.fps} FPS · {Math.round(status.bitrateKbps / 1000)} Mbps
          </div>
        )}
        {settings.overlayDate && (
          <div>
            {now.toLocaleDateString(locale(), {
              day: "2-digit",
              month: "short",
              year: "numeric",
            })}
          </div>
        )}
        {settings.overlayTime && (
          <div>
            {now.toLocaleTimeString(locale(), {
              hour: "2-digit",
              minute: "2-digit",
              second: "2-digit",
            })}
          </div>
        )}
      </div>
    </div>
  );
}
