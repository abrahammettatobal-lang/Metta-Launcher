import { useState } from "react";
import { cx } from "./cx";

interface AvatarProps {
  name: string;
  src?: string;
  size?: number;
  className?: string;
}

/** Un color fijo por nombre, para reconocer cada perfil de un vistazo. */
function colorFor(name: string): string {
  const palette = ["#2769a8", "#2f7434", "#a22e2e", "#6d3fb3"];
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return palette[h % palette.length];
}

export function Avatar({ name, src, size = 40, className }: AvatarProps) {
  const [err, setErr] = useState(false);
  const initials = (name || "?")
    .split(/\s+/)
    .map((s) => s[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  if (src && !err) {
    return (
      <img
        src={src}
        alt={name}
        width={size}
        height={size}
        onError={() => setErr(true)}
        className={cx(
          "shrink-0 rounded-sm border border-line object-cover",
          className,
        )}
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <div
      className={cx(
        "flex shrink-0 items-center justify-center rounded-sm font-display text-[30px] leading-none text-white",
        className,
      )}
      style={{
        width: size,
        height: size,
        background: colorFor(name),
      }}
    >
      {initials || "?"}
    </div>
  );
}
