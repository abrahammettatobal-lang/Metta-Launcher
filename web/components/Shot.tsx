/** Captura real de la app. `alt` cuenta lo que se ve. */
export function Shot({ name, alt, className = "", eager = false }: { name: string; alt: string; className?: string; eager?: boolean }) {
  return (
    <figure className={`shot ${className}`}>
      <img
        src={`/app/${name}.webp`}
        srcSet={`/app/${name}-900.webp 900w, /app/${name}.webp 1800w`}
        sizes="(min-width: 1024px) 760px, 100vw"
        width={1800}
        height={1125}
        alt={alt}
        loading={eager ? "eager" : "lazy"}
        decoding="async"
      />
    </figure>
  );
}
