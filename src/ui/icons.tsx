import type { SVGProps } from "react";

type Props = SVGProps<SVGSVGElement>;

const base = {
  width: 18,
  height: 18,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "square" as const,
  strokeLinejoin: "miter" as const,
};

export function IconHome(p: Props) {
  return (
    <svg {...base} {...p}>
      <path d="M4 11l8-7 8 7" />
      <path d="M6 10v9a1 1 0 0 0 1 1h3v-6h4v6h3a1 1 0 0 0 1-1v-9" />
    </svg>
  );
}

export function IconCubes(p: Props) {
  return (
    <svg {...base} {...p}>
      <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z" />
      <path d="M4 7.5l8 4.5 8-4.5" />
      <path d="M12 12v9" />
    </svg>
  );
}

export function IconPuzzle(p: Props) {
  return (
    <svg {...base} {...p}>
      <path d="M14.5 4a2 2 0 1 1 4 0v1H21v3h-1a2 2 0 0 0 0 4h1v3H17a2 2 0 1 0-4 0H10a2 2 0 1 1-4 0H3v-3a2 2 0 1 1 0-4V5a1 1 0 0 1 1-1h4a2 2 0 1 1 4 0h2.5z" />
    </svg>
  );
}

export function IconUser(p: Props) {
  return (
    <svg {...base} {...p}>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c1-4 4-6 8-6s7 2 8 6" />
    </svg>
  );
}

export function IconTerminal(p: Props) {
  return (
    <svg {...base} {...p}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M7 9l3 3-3 3" />
      <path d="M13 15h4" />
    </svg>
  );
}

export function IconSliders(p: Props) {
  return (
    <svg {...base} {...p}>
      <path d="M4 6h11" />
      <path d="M4 12h7" />
      <path d="M4 18h13" />
      <circle cx="17" cy="6" r="2" />
      <circle cx="13" cy="12" r="2" />
      <circle cx="19" cy="18" r="2" />
    </svg>
  );
}

export function IconPlus(p: Props) {
  return (
    <svg {...base} {...p}>
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </svg>
  );
}

export function IconPlay(p: Props) {
  return (
    <svg {...base} {...p} fill="currentColor" stroke="none">
      <path d="M8 5.5v13a1 1 0 0 0 1.55.83l10-6.5a1 1 0 0 0 0-1.66l-10-6.5A1 1 0 0 0 8 5.5z" />
    </svg>
  );
}

export function IconFolder(p: Props) {
  return (
    <svg {...base} {...p}>
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" />
    </svg>
  );
}

export function IconCopy(p: Props) {
  return (
    <svg {...base} {...p}>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15V6a2 2 0 0 1 2-2h9" />
    </svg>
  );
}

export function IconTrash(p: Props) {
  return (
    <svg {...base} {...p}>
      <path d="M4 7h16" />
      <path d="M9 7V4h6v3" />
      <path d="M6 7l1 13a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-13" />
    </svg>
  );
}

export function IconRam(p: Props) {
  return (
    <svg {...base} {...p}>
      <rect x="2.5" y="8" width="19" height="9" rx="1.6" />
      <path d="M6 12v3" />
      <path d="M10 12v3" />
      <path d="M14 12v3" />
      <path d="M18 12v3" />
    </svg>
  );
}

export function IconBolt(p: Props) {
  return (
    <svg {...base} {...p}>
      <path d="M13 3 4 14h7l-1 7 9-11h-7l1-7z" />
    </svg>
  );
}

export function IconClock(p: Props) {
  return (
    <svg {...base} {...p}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

export function IconRecord(p: Props) {
  return (
    <svg {...base} {...p}>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="3.5" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconDot(p: Props) {
  return (
    <svg {...base} {...p} fill="currentColor" stroke="none">
      <circle cx="12" cy="12" r="4" />
    </svg>
  );
}

export function IconRefresh(p: Props) {
  return (
    <svg {...base} {...p}>
      <path d="M20 11a8 8 0 1 0-2.34 6.04" />
      <path d="M20 4v6h-6" />
    </svg>
  );
}

export function IconLoader(p: Props) {
  return (
    <svg {...base} {...p}>
      <path d="M12 3a9 9 0 1 0 9 9" />
    </svg>
  );
}

export function IconActivity(p: Props) {
  return (
    <svg {...base} {...p}>
      <path d="M4 14h4l2-8 4 16 2-6h4" />
    </svg>
  );
}

export function IconDownload(p: Props) {
  return (
    <svg {...base} {...p}>
      <path d="M12 4v12" />
      <path d="M7 11l5 5 5-5" />
      <path d="M4 20h16" />
    </svg>
  );
}

export function IconCheck(p: Props) {
  return (
    <svg {...base} {...p}>
      <path d="M4 12.5l5 5L20 7" />
    </svg>
  );
}

export function IconX(p: Props) {
  return (
    <svg {...base} {...p}>
      <path d="M6 6l12 12" />
      <path d="M18 6L6 18" />
    </svg>
  );
}

export function IconShield(p: Props) {
  return (
    <svg {...base} {...p}>
      <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z" />
    </svg>
  );
}

export function IconSparkle(p: Props) {
  return (
    <svg {...base} {...p}>
      <path d="M12 3v4" />
      <path d="M12 17v4" />
      <path d="M5 12H3" />
      <path d="M21 12h-2" />
      <path d="M7 7l-2-2" />
      <path d="M19 19l-2-2" />
      <path d="M7 17l-2 2" />
      <path d="M19 5l-2 2" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export function IconBedrock(p: Props) {
  return (
    <svg {...base} {...p}>
      <path d="M4 7.5l8-4 8 4-8 4-8-4z" />
      <path d="M4 12l8 4 8-4" />
      <path d="M4 16.5l8 4 8-4" />
    </svg>
  );
}

export function IconLink(p: Props) {
  return (
    <svg {...base} {...p}>
      <path d="M10 14a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1.5 1.5" />
      <path d="M14 10a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1.5-1.5" />
    </svg>
  );
}

/** El logo se sirve desde /public: ruta relativa que también vale en las compilaciones de Tauri. */
const METTA_LOGO_SRC = "./metta-logo.png";

/** Logo oficial de Metta Launcher (sale de scripts/build-logo.py). */
export function MettaMark({
  size = 28,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <img
      src={METTA_LOGO_SRC}
      width={size}
      height={size}
      alt="Metta Launcher"
      draggable={false}
      className={className}
      style={{
        width: size,
        height: size,
        objectFit: "contain",
        imageRendering: "pixelated",
        userSelect: "none",
      }}
    />
  );
}

export function IconSearch(p: Props) {
  return (
    <svg {...base} {...p}>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m15.5 15.5 5 5" />
    </svg>
  );
}

export function IconStar({ filled, ...p }: Props & { filled?: boolean }) {
  return (
    <svg {...base} {...p} fill={filled ? "currentColor" : "none"}>
      <path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8L12 3.5z" />
    </svg>
  );
}

export function IconCompass(p: Props) {
  return (
    <svg {...base} {...p}>
      <circle cx="12" cy="12" r="9" />
      <path d="m15.5 8.5-2 5-5 2 2-5 5-2z" />
    </svg>
  );
}

export function IconGlobe(p: Props) {
  return (
    <svg {...base} {...p}>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" />
    </svg>
  );
}

export function IconServer(p: Props) {
  return (
    <svg {...base} {...p}>
      <rect x="4" y="4" width="16" height="7" rx="1.5" />
      <rect x="4" y="13" width="16" height="7" rx="1.5" />
      <path d="M8 7.5h.01M8 16.5h.01M12 7.5h4M12 16.5h4" />
    </svg>
  );
}

/** Una torre con antena: el servidor que tienes en casa. */
export function IconArrowLeft(p: Props) {
  return (
    <svg {...base} {...p}>
      <path d="M19 12H5M11 6l-6 6 6 6" />
    </svg>
  );
}

export function IconMap(p: Props) {
  return (
    <svg {...base} {...p}>
      <path d="M9 4.5 3.5 6.8v12.7L9 17.2l6 2.3 5.5-2.3V4.5L15 6.8z" />
      <path d="M9 4.5v12.7M15 6.8v12.7" />
    </svg>
  );
}

export function IconHost(p: Props) {
  return (
    <svg {...base} {...p}>
      <rect x="6" y="9" width="12" height="11.5" rx="1.5" />
      <path d="M9.5 13h5M9.5 16.5h.01" />
      <path d="M12 9V6.5M8.6 5.4a4.8 4.8 0 0 1 6.8 0M10.3 3.2a7.6 7.6 0 0 1 3.4 0" />
    </svg>
  );
}

export function IconImage(p: Props) {
  return (
    <svg {...base} {...p}>
      <rect x="3.5" y="5" width="17" height="14" rx="2" />
      <circle cx="9" cy="10" r="1.5" />
      <path d="m4 17 5-4 3 2.5 4-4 4.5 4" />
    </svg>
  );
}

export function IconChart(p: Props) {
  return (
    <svg {...base} {...p}>
      <path d="M4 20h16M7 16v-4M12 16V6M17 16V9" />
    </svg>
  );
}

export function IconDisk(p: Props) {
  return (
    <svg {...base} {...p}>
      <ellipse cx="12" cy="6" rx="8" ry="3" />
      <path d="M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" />
    </svg>
  );
}

export function IconWarning(p: Props) {
  return (
    <svg {...base} {...p}>
      <path d="M12 4 2.8 19.5h18.4L12 4zM12 10v4.5M12 17h.01" />
    </svg>
  );
}

export function IconStop(p: Props) {
  return (
    <svg {...base} {...p}>
      <rect x="6.5" y="6.5" width="11" height="11" rx="1.5" />
    </svg>
  );
}

export function IconPencil(p: Props) {
  return (
    <svg {...base} {...p}>
      <path d="m4 20 1-4.5L16 4.5 19.5 8 8.5 19 4 20zM13.5 7l3.5 3.5" />
    </svg>
  );
}

export function IconUpload(p: Props) {
  return (
    <svg {...base} {...p}>
      <path d="M12 16V4M7 9l5-5 5 5M5 20h14" />
    </svg>
  );
}

export function IconFlask(p: Props) {
  return (
    <svg {...base} {...p}>
      <path d="M9.5 3.5h5M10.5 3.5v6L5 18.6a1.3 1.3 0 0 0 1.1 1.9h11.8a1.3 1.3 0 0 0 1.1-1.9L13.5 9.5v-6M7.8 14.5h8.4" />
    </svg>
  );
}

export function IconBlueprint(p: Props) {
  return (
    <svg {...base} {...p}>
      <path d="M4 6.5 12 3l8 3.5v11L12 21l-8-3.5zM4 6.5l8 3.5 8-3.5M12 10v11M4 12l8 3.5 8-3.5" />
    </svg>
  );
}

export function IconBook(p: Props) {
  return (
    <svg {...base} {...p}>
      <path d="M12 6.5C10.4 5.2 7.8 4.5 4 4.5v13c3.8 0 6.4.7 8 2 1.6-1.3 4.2-2 8-2v-13c-3.8 0-6.4.7-8 2zM12 6.5v13" />
    </svg>
  );
}

export function IconArrowRight(p: Props) {
  return (
    <svg {...base} {...p}>
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

export function IconTrophy(p: Props) {
  return (
    <svg {...base} {...p}>
      <path d="M8 4h8v6a4 4 0 0 1-8 0V4zM8 6H4.5c0 3 1.2 4.6 3.7 5M16 6h3.5c0 3-1.2 4.6-3.7 5M12 14v3.5M8.5 20h7" />
    </svg>
  );
}

export function IconChevronDown(p: Props) {
  return (
    <svg {...base} {...p}>
      <path d="m6 9.5 6 6 6-6" />
    </svg>
  );
}

export function IconWand(p: Props) {
  return (
    <svg {...base} {...p}>
      <path d="M4.5 19.5 14.5 9.5M12.2 7.2l4.6 4.6M17 2.8v3.6M15.2 4.6h3.6M20 9.6v2.6M18.7 10.9h2.6M8.5 4v2.4M7.3 5.2h2.4" />
    </svg>
  );
}

export function IconFlag(p: Props) {
  return (
    <svg {...base} {...p}>
      <path d="M5.5 21V4M5.5 4.8c4-2 7 2 13 0v9.4c-6 2-9-2-13 0" />
    </svg>
  );
}

export function IconUndo(p: Props) {
  return (
    <svg {...base} {...p}>
      <path d="M8.5 5 4.5 9l4 4M4.5 9H14a5.5 5.5 0 0 1 0 11h-3.5" />
    </svg>
  );
}

export function IconRedo(p: Props) {
  return (
    <svg {...base} {...p}>
      <path d="M15.5 5l4 4-4 4M19.5 9H10a5.5 5.5 0 0 0 0 11h3.5" />
    </svg>
  );
}

export function IconEraser(p: Props) {
  return (
    <svg {...base} {...p}>
      <path d="M8.5 19.5 3.9 14.9a1.4 1.4 0 0 1 0-2l8.5-8.5a1.4 1.4 0 0 1 2 0l5.2 5.2a1.4 1.4 0 0 1 0 2l-7.9 7.9zM8.5 8.3l7.2 7.2M8.5 19.5H20" />
    </svg>
  );
}

export function IconBucket(p: Props) {
  return (
    <svg {...base} {...p}>
      <path d="M11 3.5 4.2 10.300a1.500 1.500 0 0 0 0 2.100l5.400 5.400a1.500 1.500 0 0 0 2.100 0L18.500 11 11 3.500zM4 11.500h14M20 15.500c1 1.400 1.500 2.300 1.500 3a1.500 1.500 0 0 1-3 0c0-.700.500-1.600 1.500-3z" />
    </svg>
  );
}

export function IconDropper(p: Props) {
  return (
    <svg {...base} {...p}>
      <path d="M11 8.500l4.500 4.500M14.500 7l2.300-2.300a1.750 1.750 0 0 1 2.500 2.500L17 9.500M12.500 10 5.500 17l-1 2.500 2.500-1 7-7" />
    </svg>
  );
}

export function IconBrush(p: Props) {
  return (
    <svg {...base} {...p}>
      <path d="M9.500 14.500 19 5c.500-.500 0-1-.500-.500L9 13M9.500 14.500c1.500 2-.500 5-5.500 4.500 1.500-1 1-2 1.500-3.500.500-1.300 2.500-2.500 4-1z" />
    </svg>
  );
}
