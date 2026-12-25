import { pieces } from "../../services/texts/texts";

/** Un texto con sus códigos `§` ya pintados, como se verá en el juego. */
export function Rich({ text }: { text: string }) {
  return (
    <>
      {pieces(text).map((p, i) => (
        <span
          key={i}
          style={{
            color: p.color ?? undefined,
            fontWeight: p.bold ? 700 : undefined,
            fontStyle: p.italic ? "italic" : undefined,
            textDecoration: [p.underline && "underline", p.strike && "line-through"].filter(Boolean).join(" ") || undefined,
          }}
        >
          {p.text}
        </span>
      ))}
    </>
  );
}
