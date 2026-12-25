import { useState } from "react";
import { cx } from "./cx";

interface AvatarProps {
  name: string;
  src?: string;
  size?: number;
  className?: string;
}

/** Los minerales codifican loaders; las personas llevan un tono neutro. */
function mineralFor(name: string): string {
  const palette = ["#3a3b3e", "#45403b", "#3b4044"];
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
        "flex shrink-0 items-center justify-center rounded-sm text-xs font-semibold text-white",
        className,
      )}
      style={{
        width: size,
        height: size,
        background: mineralFor(name),
      }}
    >
      {initials || "?"}
    </div>
  );
}
