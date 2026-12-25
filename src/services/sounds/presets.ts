/** Arreglos de un clic para los sonidos que más molestan. */
import { NO_CHANGE, type Sound, type SoundChange } from "../api/sounds";

export interface Preset {
  id: string;
  label: string;
  help: string;
  /** Volumen que se les deja, en %. */
  volume: number;
  match: (id: string) => boolean;
}

const mob = (name: string) => (id: string) => id.startsWith(`entity.${name}.`);
const oneOf = (...ids: string[]) => (id: string) => ids.includes(id);

export const PRESETS: Preset[] = [
  { id: "rain", label: "Lluvia más suave", help: "La lluvia, al 30 %.", volume: 30, match: (id) => id.startsWith("weather.rain") },
  { id: "thunder", label: "Truenos más suaves", help: "Los rayos, al 40 %.", volume: 40, match: mob("lightning_bolt") },
  { id: "cave", label: "Sin sustos en las cuevas", help: "Calla los ruidos extraños que suenan a oscuras.", volume: 0, match: (id) => id === "ambient.cave" || (id.startsWith("ambient.") && id.endsWith(".mood")) },
  { id: "portal", label: "Portales callados", help: "El zumbido de los portales, al 15 %.", volume: 15, match: oneOf("block.portal.ambient") },
  { id: "ghast", label: "Ghasts más bajos", help: "Sus gritos, al 25 %.", volume: 25, match: mob("ghast") },
  { id: "phantom", label: "Fantasmas más bajos", help: "Los que salen si no duermes, al 25 %.", volume: 25, match: mob("phantom") },
  { id: "enderman", label: "Endermans más bajos", help: "También el sonido de cuando los miras.", volume: 25, match: mob("enderman") },
  { id: "farm", label: "Granja tranquila", help: "Vacas, cerdos, ovejas y gallinas, al 30 %.", volume: 30, match: (id) => ["cow", "pig", "sheep", "chicken", "goat"].some((m) => id === `entity.${m}.ambient` || id === `entity.${m}.step`) },
  { id: "villager", label: "Aldeanos más bajos", help: "Sus murmullos, al 30 %.", volume: 30, match: mob("villager") },
  { id: "piston", label: "Pistones más bajos", help: "Para quien vive junto a una granja automática.", volume: 30, match: (id) => id.startsWith("block.piston.") },
  { id: "minecart", label: "Vagonetas más bajas", help: "El traqueteo, al 30 %.", volume: 30, match: (id) => id.startsWith("entity.minecart.") },
  { id: "boss", label: "Jefes sin sobresaltos", help: "El wither al aparecer y el dragón al morir se oyen en todo el mundo: al 30 %.", volume: 30, match: oneOf("entity.wither.spawn", "entity.ender_dragon.death", "block.end_portal.spawn") },
];

const sounds = (p: Preset, all: Sound[]) => all.filter((s) => p.match(s.id)).map((s) => s.id);

/** Los que esta versión tiene, y si ya están puestos. */
export function presetState(p: Preset, all: Sound[], changes: Record<string, SoundChange>): { ids: string[]; on: boolean } {
  const ids = sounds(p, all);
  return { ids, on: ids.length > 0 && ids.every((id) => changes[id]?.volume === p.volume) };
}

/** Cambios al ponerlo o quitarlo; respeta el tono o el sonido que ya hubieras elegido. */
export function presetChanges(p: Preset, ids: string[], on: boolean, changes: Record<string, SoundChange>): Record<string, SoundChange> {
  return Object.fromEntries(ids.map((id) => [id, { ...(changes[id] ?? NO_CHANGE), volume: on ? p.volume : 100 }]));
}

/** «Volumen al 30 % · más grave · suena: Vaca» */
export function changeText(c: SoundChange, nameOf: (id: string) => string): string {
  return [
    c.file ? `suena «${c.file.name}»` : c.from ? `suena «${nameOf(c.from)}»` : "",
    c.volume === 0 ? "en silencio" : c.volume !== 100 ? `volumen al ${c.volume} %` : "",
    c.pitch < 100 ? "más grave" : c.pitch > 100 ? "más agudo" : "",
  ]
    .filter(Boolean)
    .join(" · ")
    .replace(/^./, (l) => l.toUpperCase());
}
