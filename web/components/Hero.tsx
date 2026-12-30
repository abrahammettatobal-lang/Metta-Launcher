"use client";

import { useEffect, useState } from "react";
import { detectPlatform, type Platform } from "@/lib/detectPlatform";
import { downloads, RELEASE_VERSION } from "@/data/downloads";
import { IconApple, IconDownload, IconLinux, IconWindows } from "./Icons";
import { PixelScene } from "./PixelScene";
import { Shot } from "./Shot";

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
      <PixelScene id="tranquilo-9" className="absolute inset-0 h-full w-full" />
      <div className="container-page relative grid items-center gap-12 pb-44 pt-16 lg:grid-cols-[420px_minmax(0,1fr)] lg:gap-14 lg:pt-20">
        <div className="relative z-10">
          <h1 className="h1 text-balance">Todo Minecraft, en una sola app.</h1>
          <p className="lead mt-6 max-w-[36ch] text-pretty !text-ink-soft">
            Mods y modpacks en un clic, un servidor para tus amigos y un
            Laboratorio para cambiar el juego sin saber programar. Gratis, en
            once idiomas.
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

          <dl className="mt-10 grid max-w-[400px] grid-cols-3 border-t border-line-strong pt-5 text-[13px]">
            <div>
              <dt className="text-ink-soft">Versión</dt>
              <dd className="mt-1 font-mono">v{RELEASE_VERSION}</dd>
            </div>
            <div>
              <dt className="text-ink-soft">Precio</dt>
              <dd className="mt-1 font-mono">gratis</dd>
            </div>
            <div>
              <dt className="text-ink-soft">Código</dt>
              <dd className="mt-1 font-mono">abierto</dd>
            </div>
          </dl>
        </div>

        <div className="relative min-w-0">
          <Shot name="inicio" eager alt="Pantalla de Inicio de Metta Launcher: el paisaje pixelado de una instancia, el botón Jugar y la barra de nueve secciones." />
          <p className="mt-3 text-[12.5px] text-ink-soft">La app de verdad, con instancias de ejemplo.</p>
        </div>
      </div>
    </section>
  );
}
