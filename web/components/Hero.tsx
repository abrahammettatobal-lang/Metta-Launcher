"use client";

import { useEffect, useState } from "react";
import { detectPlatform, type Platform } from "@/lib/detectPlatform";
import { downloads, RELEASE_VERSION } from "@/data/downloads";
import { IconApple, IconDownload, IconLinux, IconWindows } from "./Icons";
import { LauncherPreview } from "./LauncherPreview";

const PLATFORM_META: Record<
  Exclude<Platform, "unknown">,
  { label: string; icon: React.ComponentType<{ width?: number; height?: number }> }
> = {
  windows: { label: "Windows", icon: IconWindows },
  macos: { label: "macOS", icon: IconApple },
  linux: { label: "Linux", icon: IconLinux },
};

export function Hero() {
  const [platform, setPlatform] = useState<Platform>("unknown");

  useEffect(() => {
    setPlatform(detectPlatform().os);
  }, []);

  const group = platform === "unknown" ? downloads.windows : downloads[platform];
  const primary = group.assets[0];
  const PlatformIcon = platform !== "unknown" ? PLATFORM_META[platform].icon : IconDownload;
  const platformLabel = platform !== "unknown" ? PLATFORM_META[platform].label : "Windows";

  return (
    <section id="top" className="relative overflow-hidden">
      <div className="container-page grid min-h-[calc(100svh-64px)] items-center gap-12 py-16 lg:grid-cols-[440px_minmax(0,1fr)] lg:gap-16 lg:py-0">
        <div className="relative z-10">
          <h1 className="h1 text-balance">
            Todo Minecraft, en una sola app.
          </h1>
          <p className="lead mt-6 max-w-[34ch] text-pretty">
            Java y Bedrock, mods y modpacks, skins sin Premium y entrar directo
            al servidor de tus amigos. Gratis, ligero y hecho en español.
          </p>

          <div className="mt-9 flex flex-col gap-3 sm:flex-row sm:items-center">
            <a
              href={primary.url}
              download={primary.filename}
              className="btn-gold"
              aria-label={`Descargar Metta Launcher para ${platformLabel}`}
            >
              <PlatformIcon width={16} height={16} />
              Descargar para {platformLabel}
            </a>
            <a href="#downloads" className="btn-ghost">
              Otras descargas
            </a>
          </div>

          <dl className="mt-10 grid max-w-[400px] grid-cols-3 border-t border-line pt-5 text-[13px]">
            <div>
              <dt className="text-ink-faint">Versión</dt>
              <dd className="mt-1 font-mono">v{RELEASE_VERSION}</dd>
            </div>
            <div>
              <dt className="text-ink-faint">Precio</dt>
              <dd className="mt-1 font-mono">gratis</dd>
            </div>
            <div>
              <dt className="text-ink-faint">Código</dt>
              <dd className="mt-1 font-mono">abierto</dd>
            </div>
          </dl>
        </div>

        <div className="relative min-w-0 -mr-5 sm:-mr-8 lg:-mr-[max(32px,calc((100vw-1200px)/2+32px))]">
          <div className="[zoom:0.6] sm:[zoom:0.8] lg:[zoom:1]">
            <LauncherPreview />
          </div>
          <p className="mt-3 text-[12px] text-ink-faint">
            Pantalla de Inicio de Metta Launcher. Instancias de ejemplo.
          </p>
        </div>
      </div>
    </section>
  );
}
