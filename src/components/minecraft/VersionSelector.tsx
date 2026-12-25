import { useMemo, useState } from "react";
import {
  filterCatalog,
  type VersionCatalog,
  type VersionCategoryId,
} from "../../services/minecraft/versionCatalogService";
import { Field, FieldSelect } from "../../ui/Field";
import { cx } from "../../ui/cx";

const CATEGORY_TABS: { id: VersionCategoryId | "all"; label: string }[] = [
  { id: "all", label: "Todas" },
  { id: "release", label: "Estables" },
  { id: "prerelease", label: "Preliminares" },
  { id: "snapshot", label: "Snapshots" },
  { id: "beta", label: "Beta" },
  { id: "alpha", label: "Alpha" },
];

export function VersionSelector({
  catalog,
  value,
  onChange,
  loading,
}: {
  catalog: VersionCatalog | null;
  value: string;
  onChange: (versionId: string) => void;
  loading?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<VersionCategoryId | "all">("release");

  const groups = useMemo(() => {
    if (!catalog) return [];
    return filterCatalog(catalog, query, category);
  }, [catalog, query, category]);

  const totalVisible = groups.reduce((n, g) => n + g.versions.length, 0);

  return (
    <div className="space-y-3">
      <Field
        label="Buscar versión"
        placeholder="p. ej. 1.20.1, b1.7.3, 24w…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        disabled={loading || !catalog}
      />

      <div className="chips">
        {CATEGORY_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            disabled={loading || !catalog}
            onClick={() => {
              setCategory(tab.id);
              setQuery("");
            }}
            aria-pressed={category === tab.id}
            className={cx("chip", category === tab.id && !query.trim() && "on")}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <FieldSelect
        label="Versión de Minecraft"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={loading || !catalog}
      >
        {loading && (
          <option value="" className="bg-canvas-deep">
            Cargando versiones…
          </option>
        )}
        {value && !groups.some(g => g.versions.some(v => v.id === value)) && (
          <option value={value}>{value} (seleccionada)</option>
        )}
        {!loading && totalVisible === 0 && (
          <option value="" className="bg-canvas-deep">
            Sin coincidencias
          </option>
        )}
        {groups.map((group) => (
          <optgroup key={group.id} label={group.label}>
            {group.versions.map((v) => (
              <option key={v.id} value={v.id} className="bg-canvas-deep">
                {v.id}
              </option>
            ))}
          </optgroup>
        ))}
      </FieldSelect>

      {catalog && !loading && (
        <p className="text-[11.5px] text-ink-faint">
          {totalVisible} de {catalog.all.length} versiones
        </p>
      )}
    </div>
  );
}
