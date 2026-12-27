import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { save as saveDialog } from "@tauri-apps/plugin-dialog";
import { NewSkin } from "../components/skins/NewSkin";
import { SkinEditor } from "../components/skins/SkinEditor";
import { SkinStage } from "../components/skins/SkinStage";
import { accountsList, instancesList, type AccountRow } from "../services/bridge";
import { dropSkin, exportSkin, installSkin, keepSkin, loadSkins, newSkin, openSkin, skinFromFile, skinFromPlayer, takeOff, toPng, toUrl, wear, worn, type SavedSkin } from "../services/skins/wardrobe";
import type { Picture } from "../services/textures/pixels";
import { useAsync } from "../hooks/useAsync";
import { Card } from "../ui/Card";
import { ask } from "../ui/dialogs/ask";
import { Empty } from "../ui/Empty";
import { IconBrush, IconCheck, IconCopy, IconDownload, IconPencil, IconPlus, IconTrash, IconUpload, IconUser, IconX } from "../ui/icons";
import { Menu } from "../ui/Menu";
import { LoadError, Skeleton } from "../ui/Status";
import { Topbar } from "../ui/Topbar";
import { tap, toastOk } from "../utils/tap";
import "../styles/textures.css";
import "../styles/skins.css";

/** Abre los píxeles de una skin guardada. */
function usePicture(png: string | undefined) {
  const [got, setGot] = useState<{ png: string; picture: Picture | null } | null>(null);
  useEffect(() => {
    if (!png) return;
    let live = true;
    openSkin(toUrl(png)).then(
      (picture) => live && setGot({ png, picture }),
      () => live && setGot({ png, picture: null }),
    );
    return () => {
      live = false;
    };
  }, [png]);
  return got && got.png === png ? got : null;
}

function Figure({ skin, width, height, walk, yaw }: { skin: SavedSkin; width: number; height: number; walk?: boolean; yaw?: number }) {
  const got = usePicture(skin.png);
  return got?.picture ? <SkinStage picture={got.picture} model={skin.model} {...{ width, height, walk, yaw }} label={`Skin ${skin.name}`} /> : <div style={{ width, height }} />;
}

export function SkinsPage() {
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const skins = useAsync(loadSkins, []);
  const accounts = useAsync(accountsList, []);
  const account = useMemo(() => accounts.data?.find((a) => a.isActive), [accounts.data]);
  const now = useAsync(() => worn(account), [account?.id]);
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState<SavedSkin | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const chosen = params.get("s");
  const open = (id: string | null) => setParams(id ? { s: id } : {});
  const editing = chosen ? (skins.data?.find((s) => s.id === chosen) ?? (draft?.id === chosen ? draft : null)) : null;
  // La skin con la que se abrió el editor: guardar no debe volver a empezarlo.
  const [session, setSession] = useState<{ skin: SavedSkin; fresh: boolean } | null>(null);
  useEffect(() => {
    if (!chosen) setSession(null);
    else if (editing && session?.skin.id !== chosen) setSession({ skin: editing, fresh: editing === draft });
    else if (!editing && skins.data) setParams({}, { replace: true });
  }, [chosen, editing, session, draft, skins.data, setParams]);
  const picture = usePicture(session?.skin.png);

  const work = (what: string, run: () => Promise<void>) =>
    tap(what, async () => {
      setBusy(true);
      try {
        await run();
      } finally {
        setBusy(false);
      }
    });
  const add = async (skin: SavedSkin) => {
    const list = await keepSkin(skin);
    skins.setData(() => list);
  };
  const put = (who: AccountRow, skin: SavedSkin) =>
    work("Ponerse la skin", async () => {
      await wear(who, skin);
      now.setData(() => skin);
      toastOk(`${who.username} lleva «${skin.name}»`, who.kind === "microsoft" ? "La verán todos. Si estás jugando, vuelve a entrar." : "Se pone sola al pulsar Jugar.");
    });
  const fromPlayer = async () => {
    const name = await ask.text({ title: "Copiar la skin de un jugador", label: "Nombre del jugador", placeholder: "Notch", confirmLabel: "Copiar", validate: (v) => (/^\w{2,16}$/.test(v.trim()) ? null : "Entre 2 y 16 letras, números o guiones bajos.") });
    if (name) await work("Copiar skin", async () => add(await skinFromPlayer(name.trim())));
  };
  const install = async (skin: SavedSkin) => {
    const rows = await instancesList();
    const id = await ask.choose({ title: "Poner solo en una instancia", message: "Se instala como paquete de recursos y la verás solo tú.", confirmLabel: "Poner", options: rows.map((r) => ({ value: r.id, label: r.name, detail: r.minecraftVersion })) });
    const row = rows.find((r) => r.id === id);
    if (row) await work("Poner en la instancia", async () => installSkin(row.instancePath, row.minecraftVersion, skin).then(() => toastOk("Skin puesta", row.name)));
  };
  const toFile = (skin: SavedSkin) =>
    tap("Exportar skin", async () => {
      const dest = await saveDialog({ defaultPath: `${skin.name.replace(/[\\/:*?"<>|]/g, "-")}.png`, filters: [{ name: "Skin", extensions: ["png"] }] });
      if (!dest) return;
      await exportSkin(dest, skin);
      toastOk("Skin exportada");
    });
  const remove = async (skin: SavedSkin) => {
    if (!(await ask.confirm({ title: `¿Borrar «${skin.name}»?`, message: "Se quita del armario. Si la llevas puesta, la sigues llevando.", confirmLabel: "Borrar", danger: true }))) return;
    await work("Borrar skin", async () => {
      const list = await dropSkin(skin.id);
      skins.setData(() => list);
    });
  };

  if (session && chosen === session.skin.id)
    return picture ? (
      picture.picture ? (
        <SkinEditor
          key={session.skin.id}
          skin={session.skin}
          initial={picture.picture}
          fresh={session.fresh}
          onBack={() => open(null)}
          onSaved={() => {
            setDraft(null);
            void skins.reload();
          }}
        />
      ) : (
        <LoadError message="Esta skin está dañada y no se puede abrir." onRetry={() => open(null)} />
      )
    ) : (
      <Skeleton rows={1} className="h-96" />
    );

  const mine = now.data;
  return (
    <div className="space-y-6">
      <Topbar
        title="Skins"
        subtitle="Tu aspecto en el juego: píntalo, guárdalo y cámbialo cuando quieras."
        actions={
          <>
            <button type="button" className="btn" disabled={busy} onClick={() => input.current?.click()}>
              <IconUpload width={14} height={14} /> Abrir PNG
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => void fromPlayer()}>
              <IconUser width={14} height={14} /> Copiar de un jugador
            </button>
            <button type="button" className="btn-gold" onClick={() => setCreating(true)}>
              <IconPlus width={14} height={14} /> Nueva skin
            </button>
          </>
        }
      />
      <input
        ref={input}
        type="file"
        accept="image/png"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void work("Abrir skin", async () => add(await skinFromFile(file)));
          e.target.value = "";
        }}
      />
      <Card>
        {!account ? (
          accounts.data && (
            <p className="text-[13px] text-ink-muted">
              Para ponerte una skin necesitas un perfil.{" "}
              <Link className="link" to="/accounts">
                Crear o elegir uno
              </Link>
            </p>
          )
        ) : (
          <div className="skin-worn">
            {mine ? <Figure skin={mine} width={150} height={230} walk /> : <div className="skin-none">{now.loading ? "" : <IconUser width={34} height={34} />}</div>}
            <div>
              <h2 translate="no">{account.username}</h2>
              <p>{mine ? `Lleva «${mine.name}».` : now.loading ? "Mirando qué lleva…" : account.kind === "microsoft" ? "No se pudo ver qué skin lleva ahora." : "Lleva la que le da el juego."}</p>
              <p>{account.kind === "microsoft" ? "La skin que te pongas la verán todos los jugadores." : "Con un perfil local solo ves tú la skin. Otros la ven si el servidor tiene un plugin de skins."}</p>
              <div className="mt-4 flex flex-wrap gap-2">
                {mine && !skins.data?.some((s) => s.png === mine.png) && (
                  <button type="button" className="btn" disabled={busy} onClick={() => void work("Guardar skin", () => add(newSkin(mine.name, mine.model, mine.png)))}>
                    Guardar en el armario
                  </button>
                )}
                {(mine || account.kind === "microsoft") && (
                  <button
                    type="button"
                    className="btn-ghost"
                    disabled={busy}
                    onClick={() =>
                      void work("Quitar skin", async () => {
                        await takeOff(account);
                        now.setData(() => null);
                        toastOk("Skin quitada", "Vuelve la que da el juego.");
                      })
                    }
                  >
                    <IconX width={13} height={13} /> Quitar
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </Card>
      {skins.error ? (
        <LoadError message={skins.error} onRetry={() => void skins.reload()} />
      ) : !skins.data ? (
        <Skeleton rows={1} className="h-64" />
      ) : skins.data.length ? (
        <ul className="skin-grid">
          {skins.data.map((s) => {
            const on = mine?.png === s.png && mine.model === s.model;
            return (
              <li key={s.id}>
                <button type="button" className="skin-open" aria-label={`Editar ${s.name}`} onClick={() => open(s.id)}>
                  <Figure skin={s} width={120} height={186} />
                </button>
                <div className="skin-title">
                  <span translate="no" title={s.name}>{s.name}</span>
                  <Menu
                    label={`Más sobre ${s.name}`}
                    items={[
                      { label: "Editar", icon: <IconPencil width={14} height={14} />, onSelect: () => open(s.id) },
                      { label: "Duplicar", icon: <IconCopy width={14} height={14} />, onSelect: () => void work("Duplicar skin", () => add(newSkin(`${s.name} (copia)`, s.model, s.png))) },
                      { label: "Guardar como PNG", icon: <IconDownload width={14} height={14} />, onSelect: () => void toFile(s) },
                      { label: "Poner solo en una instancia", icon: <IconBrush width={14} height={14} />, onSelect: () => void install(s) },
                      null,
                      { label: "Borrar", icon: <IconTrash width={14} height={14} />, danger: true, onSelect: () => void remove(s) },
                    ]}
                  />
                </div>
                <button type="button" className="btn w-full" disabled={busy || on || !account} title={account ? undefined : "Primero elige un perfil"} onClick={() => account && void put(account, s)}>
                  {on ? (
                    <>
                      <IconCheck width={13} height={13} /> Puesta
                    </>
                  ) : (
                    "Ponérmela"
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <Empty
          icon={<IconBrush />}
          title="Tu armario está vacío"
          description="Haz una skin desde cero, abre un PNG que tengas o copia la de otro jugador."
          action={
            <button type="button" className="btn-gold" onClick={() => setCreating(true)}>
              Hacer una skin
            </button>
          }
        />
      )}
      {creating && (
        <NewSkin
          onClose={() => setCreating(false)}
          onReady={(p, model) => {
            const skin = newSkin("Mi skin", model, toPng(p));
            setCreating(false);
            setDraft(skin);
            nav(`/skins?s=${skin.id}`);
          }}
        />
      )}
    </div>
  );
}
