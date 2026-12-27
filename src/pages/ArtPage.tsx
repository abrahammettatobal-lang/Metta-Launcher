import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { artAddPainting, artAddSong, artRead, artSave, type Art, type Painting, type Song } from "../services/api/art";
import { EXPERIMENTAL, givePainting, giveSong, lengthText, nextDisc, titleFrom } from "../services/art/art";
import { useItemIcons } from "../services/game/gameFiles";
import { PaintingDialog } from "../components/art/PaintingDialog";
import { ItemPicture } from "../components/game/ItemSearch";
import { Switch } from "../components/making/bits";
import { errorText, useAsync } from "../hooks/useAsync";
import { SAVE_TEXT, useAutosave } from "../hooks/useAutosave";
import { ask } from "../ui/dialogs/ask";
import { Card } from "../ui/Card";
import { Empty } from "../ui/Empty";
import { IconArrowLeft, IconCopy, IconImage, IconPlus, IconRefresh, IconTrash } from "../ui/icons";
import { LoadError, Notice, Skeleton } from "../ui/Status";
import { Topbar } from "../ui/Topbar";
import { copyText } from "../utils/copy";
import { toastOk, toastWarn } from "../utils/tap";
import "../styles/player.css";
import "../styles/making.css";
import "../styles/art.css";
import { t } from "../i18n";

const SOUNDS = ["mp3", "ogg", "m4a", "flac", "wav", "opus", "aac", "wma"];

export function ArtPage() {
  const [params] = useSearchParams();
  const world = params.get("world") ?? "";
  const version = params.get("version") ?? "";
  const name = params.get("name") ?? "este mundo";
  const { data, error, reload } = useAsync(() => artRead(world, version), [world, version]);
  const [made, setMade] = useState<Art | null>(null);
  const [images, setImages] = useState<Record<string, string>>({});
  const [draft, setDraft] = useState<{ image: ImageBitmap; title: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!data) return;
    setMade(data.art);
    setImages(data.images);
  }, [data]);
  const { state, touch, settle } = useAutosave<Art>((a) => artSave(world, version, a));
  const icon = useItemIcons(data?.discs ?? []);
  const change = (next: Art) => {
    setMade(next);
    touch(next);
  };
  const choose = async (file: File | undefined) => {
    if (!file) return;
    try {
      setDraft({ image: await createImageBitmap(file), title: titleFrom(file.name) });
    } catch {
      toastWarn("No se pudo abrir la imagen", "Prueba con un PNG o un JPG.");
    }
  };
  const addSongs = async () => {
    const picked = await openDialog({ multiple: true, filters: [{ name: t("Música"), extensions: SOUNDS }] });
    const files = picked === null ? [] : [picked].flat();
    if (!files.length || !made) return;
    await settle();
    let art = made;
    for (const [i, file] of files.entries()) {
      setBusy(files.length > 1 ? `Preparando ${i + 1} de ${files.length}…` : "Preparando la canción…");
      try {
        const song = await artAddSong(world, version, file, nextDisc(data?.discs ?? [], art.songs));
        art = { ...art, songs: [...art.songs, song] };
        setMade(art);
      } catch (e) {
        toastWarn(file.replace(/^.*[/\\]/, ""), errorText(e));
      }
    }
    setBusy(null);
  };
  const drop = async (kind: "paintings" | "songs", thing: Painting | Song) => {
    if (!made || !(await ask.confirm({ title: `¿Quitar «${thing.name}»?`, message: kind === "songs" ? "Los discos que ya tengas con esta canción dejarán de sonar." : "Los que ya estén colgados desaparecerán de la pared.", confirmLabel: "Quitar", danger: true }))) return;
    change({ ...made, [kind]: (made[kind] as { id: string }[]).filter((x) => x.id !== thing.id) });
  };
  const edit = (kind: "paintings" | "songs", id: string, part: object) => made && change({ ...made, [kind]: (made[kind] as { id: string }[]).map((x) => (x.id === id ? { ...x, ...part } : x)) });

  return (
    <div className="space-y-6">
      <Topbar
        title={
          <span className="flex items-center gap-3">
            <Link to="/worlds" className="btn-ghost !p-2" aria-label="Volver a los mundos">
              <IconArrowLeft width={17} height={17} />
            </Link>
            Cuadros y música
          </span>
        }
        subtitle={`Cuelga tus fotos y pon tus canciones en «${name}», sin mods.`}
        actions={
          made && (made.paintings.length > 0 || made.songs.length > 0) && (
            <span className="text-[13px] text-ink-muted" role="status">
              {busy ?? SAVE_TEXT[state]}
            </span>
          )
        }
      />
      <input
        ref={picker}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          void choose(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {error ? (
        <LoadError message={error} onRetry={() => void reload()} />
      ) : !data || !made ? (
        <Skeleton rows={2} className="h-48" />
      ) : !data.available ? (
        <Notice tone="warn">Este mundo es de la {version}. Los cuadros y las canciones propias funcionan desde la 1.21.</Notice>
      ) : (
        <>
          {(made.paintings.length > 0 || made.songs.length > 0) && (
            <Notice>
              En el juego, pon un cuadro cualquiera en el cortapiedras y elige el tuyo. Con un disco, igual, salen tus canciones. {EXPERIMENTAL}
            </Notice>
          )}
          <Card
            title="Cuadros"
            action={
              made.paintings.length > 0 && (
                <button type="button" className="btn-ghost" onClick={() => picker.current?.click()}>
                  <IconPlus width={14} height={14} /> Añadir
                </button>
              )
            }
          >
            {made.paintings.length ? (
              <>
                <ul className="art-gallery">
                  {made.paintings.map((p) => (
                    <li key={p.id}>
                      <div>{images[p.id] ? <img src={images[p.id]} alt={p.name} /> : <IconImage width={24} height={24} />}</div>
                      <input className="art-name" aria-label="Título del cuadro" value={p.name} maxLength={80} onChange={(e) => edit("paintings", p.id, { name: e.target.value })} />
                      <small>
                        {p.width} × {p.height} bloques{p.author && ` · ${p.author}`}
                      </small>
                      <span>
                        <button type="button" className="btn-ghost" onClick={() => void copyText(givePainting(version, p), "Comando copiado")}>
                          <IconCopy width={13} height={13} /> Comando
                        </button>
                        <button type="button" className="btn-ghost" aria-label={`Quitar ${p.name}`} onClick={() => void drop("paintings", p)}>
                          <IconTrash width={13} height={13} />
                        </button>
                      </span>
                    </li>
                  ))}
                </ul>
                <Switch label="Que salgan también al azar" hint="Al colgar un cuadro normal, puede tocar uno de los tuyos." checked={made.wild} onChange={(wild) => change({ ...made, wild })} />
              </>
            ) : (
              <Empty
                icon={<IconImage width={22} height={22} />}
                title="Tus fotos en la pared"
                description="Elige una imagen y el tamaño que tendrá, desde 1 bloque hasta 16."
                action={
                  <button type="button" className="btn-gold" onClick={() => picker.current?.click()}>
                    Elegir imagen
                  </button>
                }
              />
            )}
          </Card>
          <Card
            title="Música"
            action={
              made.songs.length > 0 && (
                <button type="button" className="btn-ghost" disabled={!!busy} onClick={() => void addSongs()}>
                  <IconPlus width={14} height={14} /> {busy ?? "Añadir"}
                </button>
              )
            }
          >
            {made.songs.length ? (
              <ul className="art-songs">
                {made.songs.map((s) => {
                  const discs = data.discs;
                  const other = discs[(discs.indexOf(s.disc) + 1) % Math.max(1, discs.length)] ?? s.disc;
                  return (
                    <li key={s.id}>
                      <button type="button" className="art-disc" title="Cambiar el aspecto del disco" aria-label={`Cambiar el disco de ${s.name}`} onClick={() => edit("songs", s.id, { disc: other })}>
                        <ItemPicture src={icon(s.disc)} name={s.name} />
                        <IconRefresh width={11} height={11} />
                      </button>
                      <input className="art-name" aria-label="Título de la canción" value={s.name} maxLength={80} onChange={(e) => edit("songs", s.id, { name: e.target.value })} />
                      <input className="art-name" aria-label="Autor de la canción" placeholder="Autor" value={s.author} maxLength={80} onChange={(e) => edit("songs", s.id, { author: e.target.value })} />
                      <small>{lengthText(s.seconds)}</small>
                      <button type="button" className="btn-ghost" onClick={() => void copyText(giveSong(version, s), "Comando copiado")}>
                        <IconCopy width={13} height={13} /> Comando
                      </button>
                      <button type="button" className="btn-ghost" aria-label={`Quitar ${s.name}`} onClick={() => void drop("songs", s)}>
                        <IconTrash width={13} height={13} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <Empty
                icon={<ItemPicture src={icon("minecraft:music_disc_cat")} name="Disco" />}
                title="Tus canciones en el tocadiscos"
                description="Elige archivos de música y se convierten en discos. Suenan más flojo al alejarse, como los del juego."
                action={
                  <button type="button" className="btn-gold" disabled={!!busy} onClick={() => void addSongs()}>
                    {busy ?? "Elegir canciones"}
                  </button>
                }
              />
            )}
          </Card>
        </>
      )}
      {draft && made && (
        <PaintingDialog
          image={draft.image}
          title={draft.title}
          onClose={() => setDraft(null)}
          onDone={async ({ image, ...p }) => {
            await settle();
            try {
              const painting = await artAddPainting(world, version, p, image);
              setImages((all) => ({ ...all, [painting.id]: image }));
              setMade((a) => a && { ...a, paintings: [...a.paintings, painting] });
              setDraft(null);
              toastOk("Cuadro añadido", "Sal y vuelve a entrar en el mundo para verlo.");
            } catch (e) {
              toastWarn("No se añadió", errorText(e));
            }
          }}
        />
      )}
    </div>
  );
}
