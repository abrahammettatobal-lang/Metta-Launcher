import Image from "next/image";
import { IconGithub } from "./Icons";
import { REPO_URL } from "@/data/downloads";

const links = [
  { href: "#laboratorio", label: "Laboratorio" },
  { href: "#crear", label: "Crear" },
  { href: "#amigos", label: "Con amigos" },
  { href: "#features", label: "Funciones" },
  { href: "#downloads", label: "Descargas" },
  { href: "#faq", label: "Preguntas" },
];

export function Navbar() {
  return (
    <header className="sticky top-0 z-50 border-b border-line bg-canvas/95 backdrop-blur-sm">
      <nav
        className="container-page flex h-16 items-center justify-between gap-6"
        aria-label="Navegación principal"
      >
        <a href="#top" className="flex items-center gap-2.5" aria-label="Metta Launcher, inicio">
          <Image
            src="/metta-logo.png"
            alt=""
            width={28}
            height={28}
            className="rounded-md"
            priority
          />
          <span className="text-[16px] font-bold tracking-[-0.02em]">Metta</span>
        </a>

        <div className="hidden items-center gap-1 md:flex">
          {links.map((l) => (
            <a
              key={l.href}
              href={l.href}
              className="rounded-lg px-3 py-2 text-[13.5px] font-medium text-ink-muted transition-colors hover:bg-canvas-lift hover:text-ink"
            >
              {l.label}
            </a>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <a
            href={REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-soft"
            aria-label="Código en GitHub"
          >
            <IconGithub width={15} height={15} />
            <span className="hidden sm:inline">GitHub</span>
          </a>
          <a href="#downloads" className="btn-gold !h-9 !px-4 !text-[13px]">
            Descargar
          </a>
        </div>
      </nav>
    </header>
  );
}
