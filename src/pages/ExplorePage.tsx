import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { modrinthSearch, contentRecords, type ProjectType, type SearchHit, type SortOrder } from "../services/api/content";
import { errorText, useAsync, useDebounced } from "../hooks/useAsync";
import { useInstances } from "../hooks/useInstances";
import { ProjectDialog } from "../components/content/ProjectDialog";
import { InstancePicker } from "../ui/InstancePicker";
import { LoadError, Notice, Skeleton } from "../ui/Status";
import { Tabs } from "../ui/Tabs";
import { Topbar } from "../ui/Topbar";
import { Empty } from "../ui/Empty";
import { IconCheck, IconCompass, IconDownload, IconPuzzle } from "../ui/icons";
import { categoryLabel, categoriesFor } from "../services/content/categories";
import { compactNumber, relativeTime } from "../utils/format";
import { cx } from "../ui/cx";

const PAGE = 20;
const TYPES: { value: ProjectType; label: string }[] = [
  { value: "mod", label: "Mods" },
  { value: "modpack", label: "Modpacks" },
  { value: "resourcepack", label: "Recursos" },
  { value: "shader", label: "Shaders" },
];
const SORTS: { value: SortOrder; label: string }[] = [
  { value: "relevance", label: "Relevancia" },
  { value: "downloads", label: "Más descargados" },
  { value: "follows", label: "Más seguidos" },
  { value: "updated", label: "Actualizados" },
  { value: "newest", label: "Nuevos" },
];

const isType = (v: string | null): v is ProjectType => TYPES.some((t) => t.value === v);

export function ExplorePage() {
  const { rows, current, select, loaded } = useInstances();
  const [params, setParams] = useSearchParams();
  const urlType = params.get("tipo");
  const type: ProjectType = isType(urlType) ? urlType : "mod";
  const [query, setQuery] = useState(params.get("q") ?? "");
  const [sort, setSort] = useState<SortOrder>("relevance");
  const [categories, setCategories] = useState<string[]>([]);
  const [compatible, setCompatible] = useState(true);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [offset, setOffset] = useState(0);
  const [open, setOpen] = useState<string | null>(params.get("proyecto"));
  const settled = useDebounced(query);

  // Los modpacks crean su propia instancia: no se filtran por la elegida.
  const target = type === "modpack" ? null : current;
  const filterVersion = compatible ? target?.minecraftVersion : undefined;
  const filterLoader = compatible ? target?.loaderType : undefined;
  const search = useMemo(
    () => ({ type, query: settled, sort, categories, filterVersion, filterLoader, attempt }),
    [type, settled, sort, categories, filterVersion, filterLoader, attempt],
  );

  useEffect(() => setOffset(0), [search]);
  useEffect(() => {
    if (!loaded) return;
    let live = true;
    setLoading(true);
    modrinthSearch({
      query: search.query,
      projectType: search.type,
      gameVersion: search.filterVersion,
      loader: search.filterLoader,
      categories: search.categories,
      sort: search.sort,
      offset,
      limit: PAGE,
    })
      .then((page) => {
        if (!live) return;
        // Entre página y página el orden puede moverse: sin repetidos.
        setHits((prev) =>
          offset === 0
            ? page.hits
            : [...prev, ...page.hits.filter((h) => !prev.some((p) => p.projectId === h.projectId))],
        );
        setTotal(page.totalHits);
        setError(null);
      })
      .catch((e) => {
        if (live) setError(errorText(e));
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [search, offset, loaded]);

  const records = useAsync(
    async () => (current ? await contentRecords(current.instancePath) : {}),
    [current?.instancePath],
  );
  const installed = useMemo(
    () => new Set(Object.values(records.data ?? {}).map((r) => r.projectId)),
    [records.data],
  );

  const changeType = (next: ProjectType) => {
    setCategories([]);
    setHits([]);
    setParams(
      (prev) => {
        prev.set("tipo", next);
        return prev;
      },
      { replace: true },
    );
  };
  const toggleCategory = (c: string) =>
    setCategories((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]));
  const vanillaMods = type === "mod" && current?.loaderType === "vanilla";
  const first = loading && offset === 0;

  return (
    <div className="space-y-5">
      <Topbar
        title="Explorar"
        subtitle="Mods, modpacks, recursos y shaders de Modrinth. Se instalan con lo que necesitan."
        actions={type !== "modpack" && <InstancePicker rows={rows} current={current} onSelect={select} />}
      />
      <div className="toolbar">
        <Tabs label="Tipo de contenido" items={TYPES} value={type} onChange={changeType} />
        <input
          className="field grow"
          type="search"
          autoFocus
          placeholder="Buscar en Modrinth…"
          aria-label="Buscar en Modrinth"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select className="field w-auto" aria-label="Ordenar" value={sort} onChange={(e) => setSort(e.target.value as SortOrder)}>
          {SORTS.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
      </div>
      <div className="chips">
        {target && (
          <button type="button" className={cx("chip", compatible && "on")} aria-pressed={compatible} onClick={() => setCompatible((v) => !v)}>
            {compatible && <IconCheck width={12} height={12} />} Compatible con {target.minecraftVersion}
          </button>
        )}
        {categoriesFor(type).map((c) => (
          <button
            key={c}
            type="button"
            className={cx("chip", categories.includes(c) && "on")}
            aria-pressed={categories.includes(c)}
            onClick={() => toggleCategory(c)}
          >
            {categoryLabel(c)}
          </button>
        ))}
      </div>
      {vanillaMods && (
        <Notice tone="warn">
          «{current.name}» es Vanilla y no carga mods. Elige una instancia con Fabric, Forge o NeoForge.
        </Notice>
      )}
      {error && <LoadError message={error} onRetry={() => setAttempt((n) => n + 1)} />}
      {first ? (
        <Skeleton rows={6} className="h-24" />
      ) : hits.length === 0 && !error ? (
        <Empty
          icon={<IconCompass width={22} height={22} />}
          title="No hay resultados"
          description="Prueba con otra palabra o quita algún filtro."
        />
      ) : (
        <div className="result-list">
          {hits.map((h) => (
            <button key={h.projectId} type="button" className="result" onClick={() => setOpen(h.projectId)}>
              <ContentIcon url={h.iconUrl} />
              <span className="result-text">
                <span className="result-title">
                  <b translate="no">{h.title}</b>
                  <small>de {h.author}</small>
                  {installed.has(h.projectId) && (
                    <span className="pill-live">
                      <IconCheck width={11} height={11} /> Instalado
                    </span>
                  )}
                </span>
                <span translate="no" className="result-desc">{h.description}</span>
                <span className="result-tags">
                  {h.displayCategories.slice(0, 4).map((c) => (
                    <span key={c}>{categoryLabel(c)}</span>
                  ))}
                </span>
              </span>
              <span className="result-side">
                <span>
                  <IconDownload width={13} height={13} /> {compactNumber(h.downloads)}
                </span>
                <span>{relativeTime(h.dateModified)}</span>
              </span>
            </button>
          ))}
        </div>
      )}
      {!first && hits.length > 0 && hits.length < total && (
        <div className="text-center">
          <button type="button" className="btn" disabled={loading} onClick={() => setOffset(hits.length)}>
            {loading ? "Cargando…" : "Cargar más"}
          </button>
        </div>
      )}
      {open && (
        <ProjectDialog
          projectId={open}
          type={type}
          instance={target}
          installed={installed.has(open)}
          onClose={() => setOpen(null)}
          onInstalled={() => void records.reload()}
        />
      )}
    </div>
  );
}

export function ContentIcon({ url, size = 56 }: { url: string | null | undefined; size?: number }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [url]);
  return (
    <span className="content-icon" style={{ width: size, height: size }}>
      {url && !broken ? (
        <img src={url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
      ) : (
        <IconPuzzle width={size / 2.5} height={size / 2.5} />
      )}
    </span>
  );
}
