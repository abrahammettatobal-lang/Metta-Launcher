import { Fragment, memo, useMemo, type ReactNode } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { tap } from "../../utils/tap";
import { parseMarkdown, type Block, type Inline } from "./parse";

function inline(nodes: Inline[]): ReactNode {
  return nodes.map((n, i) => {
    switch (n.t) {
      case "text":
        return <Fragment key={i}>{n.v}</Fragment>;
      case "code":
        return <code key={i}>{n.v}</code>;
      case "strong":
        return <strong key={i}>{inline(n.c)}</strong>;
      case "em":
        return <em key={i}>{inline(n.c)}</em>;
      case "del":
        return <del key={i}>{inline(n.c)}</del>;
      case "br":
        return <br key={i} />;
      case "image":
        return (
          <img
            key={i}
            src={n.src}
            alt={n.alt}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={(e) => (e.currentTarget.style.display = "none")}
          />
        );
      case "link":
        return (
          <a
            key={i}
            href={n.href}
            title={n.href}
            onClick={(e) => {
              e.preventDefault();
              void tap("Abrir enlace", () => openUrl(n.href));
            }}
          >
            {inline(n.c)}
          </a>
        );
    }
  });
}

function blocks(list: Block[]): ReactNode {
  return list.map((b, i) => {
    switch (b.t) {
      case "heading": {
        // El título de la ventana ya es un h2.
        const Tag = `h${Math.min(6, b.level + 2)}` as "h3" | "h4" | "h5" | "h6";
        return <Tag key={i}>{inline(b.c)}</Tag>;
      }
      case "p":
        return <p key={i}>{inline(b.c)}</p>;
      case "code":
        return <pre key={i}>{b.v}</pre>;
      case "quote":
        return <blockquote key={i}>{blocks(b.c)}</blockquote>;
      case "hr":
        return <hr key={i} />;
      case "list": {
        const items = b.items.map((item, j) => <li key={j}>{blocks(item)}</li>);
        return b.ordered ? (
          <ol key={i} start={b.start}>
            {items}
          </ol>
        ) : (
          <ul key={i}>{items}</ul>
        );
      }
      case "table":
        return (
          <div key={i} className="md-table">
            <table>
              <thead>
                <tr>
                  {b.head.map((c, j) => (
                    <th key={j}>{inline(c)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {b.rows.map((r, j) => (
                  <tr key={j}>
                    {r.map((c, k) => (
                      <td key={k}>{inline(c)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
    }
  });
}

export const Markdown = memo(function Markdown({ source }: { source: string }) {
  const tree = useMemo(() => parseMarkdown(source), [source]);
  return <div className="md">{blocks(tree)}</div>;
});
