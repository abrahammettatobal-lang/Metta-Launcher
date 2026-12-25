/** Escuchar un sonido con el volumen y el tono que tendrá en el juego. */
import type { Clip } from "../api/sounds";

let context: AudioContext | null = null;
let current: AudioBufferSourceNode | null = null;

export function stopSound(): void {
  const old = current;
  current = null;
  try {
    old?.stop();
  } catch {
    /* ya había terminado */
  }
}

/** Empieza a sonar; avisa al terminar o al empezar otro. */
export async function playClip(clip: Clip, onEnd: () => void): Promise<void> {
  stopSound();
  context ??= new AudioContext();
  await context.resume();
  const raw = Uint8Array.from(atob(clip.data), (c) => c.charCodeAt(0));
  const buffer = await context.decodeAudioData(raw.buffer).catch(() => {
    throw new Error("Este equipo no sabe reproducir OGG aquí. En el juego sonará igualmente.");
  });
  stopSound();
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = clip.pitch;
  const gain = context.createGain();
  gain.gain.value = Math.min(1, clip.volume);
  source.connect(gain).connect(context.destination);
  source.onended = () => {
    if (current === source) current = null;
    onEnd();
  };
  current = source;
  source.start();
}
