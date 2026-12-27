import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { NO_CHANGE, soundClip, soundFile, soundSave, type SoundChange } from "../../services/api/sounds";
import { findSounds, type NamedSound } from "../../services/sounds/names";
import { playClip, stopSound } from "../../services/sounds/player";
import { Slider } from "../textures/controls";
import { Modal } from "../../ui/dialogs/Modal";
import { IconPlay, IconStop } from "../../ui/icons";
import { Tabs } from "../../ui/Tabs";
import { tap, toastOk } from "../../utils/tap";
import { t } from "../../i18n";

interface Props {
  instance: string;
  version: string;
  sound: NamedSound;
  all: NamedSound[];
  saved: SoundChange | null;
  running: boolean;
  onClose: () => void;
  onSaved: () => void;
}

type Source = "original" | "other" | "file";
const sourceOf = (c: SoundChange): Source => (c.file ? "file" : c.from ? "other" : "original");

export function SoundDialog({ instance, version, sound, all, saved, running, onClose, onSaved }: Props) {
  const [change, setChange] = useState(saved ?? NO_CHANGE);
  const [source, setSource] = useState<Source>(sourceOf(change));
  const [busy, setBusy] = useState(false);
  const listen = usePlayer(instance, version);
  // Sin haber elegido todavía cuál, sigue siendo el original.
  const wanted: SoundChange = { ...change, from: source === "other" ? change.from : null, file: source === "file" ? change.file : null };
  const loudest = source === "file" ? 100 : (all.find((s) => s.id === (wanted.from ?? sound.id))?.loudest ?? 100);
  const volume = Math.min(change.volume, loudest);
  const final = { ...wanted, volume };
  const dirty = JSON.stringify(final) !== JSON.stringify(saved ?? NO_CHANGE);

  const store = (next: SoundChange | null, done: string) =>
    tap("Guardar el sonido", async () => {
      setBusy(true);
      try {
        await soundSave(instance, version, { [sound.id]: next });
        toastOk(done, running ? "Pulsa F3 + T dentro del juego para oírlo." : "Lo oirás la próxima vez que juegues.");
        onSaved();
        onClose();
      } finally {
        setBusy(false);
      }
    });
  const pickFile = () =>
    tap("Elegir el sonido", async () => {
      const path = await open({ filters: [{ name: t("Sonidos"), extensions: ["ogg", "mp3", "wav", "flac", "m4a", "opus", "aac"] }] });
      if (typeof path !== "string") return;
      setBusy(true);
      try {
        const file = await soundFile(instance, sound.id, path);
        setChange((c) => ({ ...c, file }));
      } finally {
        setBusy(false);
      }
    });

  return (
    <Modal
      title={sound.name}
      description={sound.text ? `Subtítulo en el juego: «${sound.text}»` : undefined}
      busy={busy}
      onClose={onClose}
      footer={
        <>
          {saved && (
            <button type="button" className="btn-ghost mr-auto" disabled={busy} onClick={() => void store(null, "Suena como al principio")}>
              Volver al original
            </button>
          )}
          <button type="button" className="btn" disabled={busy} onClick={() => void listen.toggle(sound.id, final)}>
            {listen.playing ? <IconStop width={14} height={14} /> : <IconPlay width={14} height={14} />}
            {listen.playing ? "Parar" : "Escuchar"}
          </button>
          <button type="button" className="btn-gold" disabled={busy || !dirty} onClick={() => void store(final, "Sonido guardado")}>
            Guardar
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <Tabs
          label="Qué suena"
          items={[
            { value: "original", label: "El original" },
            { value: "other", label: "Otro del juego" },
            { value: "file", label: "Un archivo tuyo" },
          ]}
          value={source}
          onChange={setSource}
        />
        {source === "other" && <SoundPicker all={all} except={sound.id} value={change.from} onChange={(from) => setChange((c) => ({ ...c, from }))} />}
        {source === "file" && (
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className="btn" disabled={busy} onClick={() => void pickFile()}>
              {change.file ? "Elegir otro…" : "Elegir archivo…"}
            </button>
            <span className="min-w-0 truncate text-[13px] text-ink-muted">{busy ? "Preparándolo…" : (change.file?.name ?? "MP3, OGG, WAV y otros, hasta 30 MB.")}</span>
          </div>
        )}
        <div>
          <Slider label="Volumen" min={0} max={loudest} value={volume} unit=" %" onChange={(v) => setChange((c) => ({ ...c, volume: v }))} />
          <Slider label="Tono" min={50} max={200} value={change.pitch} unit=" %" onChange={(pitch) => setChange((c) => ({ ...c, pitch }))} />
          <p className="mt-2 text-[12.5px] text-ink-faint">Con el tono por debajo de 100 % suena más grave y lento; por encima, más agudo y rápido.</p>
        </div>
        {sound.variants > 1 && source === "original" && <p className="text-[12.5px] text-ink-faint">Tiene {sound.variants} variantes: cada vez que lo escuchas suena una distinta.</p>}
      </div>
    </Modal>
  );
}

/** Reproduce y para; cada vez, la siguiente variante. */
export function usePlayer(instance: string, version: string) {
  const [playing, setPlaying] = useState<string | null>(null);
  const turn = useRef(0);
  useEffect(() => stopSound, []);
  const toggle = (id: string, change: SoundChange) =>
    tap("Escuchar", async () => {
      if (playing === id) {
        stopSound();
        return setPlaying(null);
      }
      const clip = await soundClip(instance, version, id, change, turn.current++);
      await playClip(clip, () => setPlaying((p) => (p === id ? null : p)));
      setPlaying(id);
    });
  return { playing, toggle };
}

function SoundPicker({ all, except, value, onChange }: { all: NamedSound[]; except: string; value: string | null; onChange: (id: string) => void }) {
  const [text, setText] = useState("");
  const query = useDeferredValue(text);
  const found = useMemo(() => findSounds(all, query).filter((s) => s.id !== except), [all, query, except]);
  const chosen = all.find((s) => s.id === value);
  return (
    <div>
      <input className="field" type="search" placeholder="Buscar: vaca, campana, cristal…" aria-label="Buscar otro sonido" value={text} onChange={(e) => setText(e.target.value)} />
      <ul className="sound-pick" aria-label="Sonidos">
        {(query.trim() || !chosen ? found.slice(0, 60) : [chosen]).map((s) => (
          <li key={s.id}>
            <button type="button" aria-pressed={s.id === value} onClick={() => onChange(s.id)}>
              {s.name}
              {s.text && <small>{s.text}</small>}
            </button>
          </li>
        ))}
        {!found.length && <li className="p-3 text-[13px] text-ink-muted">Ningún sonido se llama así.</li>}
      </ul>
    </div>
  );
}
