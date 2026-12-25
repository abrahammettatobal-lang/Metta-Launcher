import { pretty } from "../game/gameFiles";

/** Nombres en español y grupos de lo que aparece en el mapa. */

export interface StructureKind {
  key: string;
  label: string;
  color: string;
  /** Hay tantas que tapan el mapa: empiezan ocultas. */
  common?: boolean;
  match: RegExp;
}

/** Se prueban en orden: lo específico antes que lo general. */
export const STRUCTURES: StructureKind[] = [
  { key: "village", label: "Aldeas", color: "#e0b04a", match: /village/ },
  { key: "outpost", label: "Puestos de saqueadores", color: "#b0563f", match: /outpost/ },
  { key: "mansion", label: "Mansiones", color: "#8c5a34", match: /mansion/ },
  { key: "stronghold", label: "Fortalezas del End", color: "#7fd3a3", match: /stronghold/ },
  { key: "trial", label: "Cámaras de los desafíos", color: "#d98a5b", match: /trial_chambers/ },
  { key: "ancient", label: "Ciudades antiguas", color: "#3bb3b8", match: /ancient_city/ },
  { key: "monument", label: "Monumentos oceánicos", color: "#5aa7a0", match: /monument/ },
  { key: "pyramid", label: "Templos", color: "#e8d28c", match: /pyramid|temple|igloo|swamp_hut|witch/ },
  { key: "fortress", label: "Fortalezas del Nether", color: "#b8444a", match: /fortress/ },
  { key: "bastion", label: "Bastiones", color: "#8d8a94", match: /bastion/ },
  { key: "endcity", label: "Ciudades del End", color: "#cfa0dd", match: /end_?city/ },
  { key: "trail", label: "Ruinas de senderos", color: "#c98f62", match: /trail_ruins/ },
  { key: "portal", label: "Portales en ruinas", color: "#a377e0", match: /ruined_portal/ },
  { key: "ruin", label: "Ruinas oceánicas", color: "#6d93a6", match: /ocean_ruin/, common: true },
  { key: "ship", label: "Barcos hundidos", color: "#a8794f", match: /shipwreck/, common: true },
  { key: "treasure", label: "Tesoros enterrados", color: "#ffd84d", match: /treasure/, common: true },
  { key: "mine", label: "Minas abandonadas", color: "#9a8468", match: /mineshaft/, common: true },
  { key: "fossil", label: "Fósiles", color: "#d9d4c5", match: /fossil/, common: true },
  { key: "other", label: "Otras estructuras", color: "#9fb4c8", match: /./ },
];

const known = new Map<string, StructureKind>();
export function structureKind(id: string): StructureKind {
  let kind = known.get(id);
  if (!kind) {
    const name = id.toLowerCase();
    kind = STRUCTURES.find((s) => s.match.test(name)) ?? STRUCTURES[STRUCTURES.length - 1];
    known.set(id, kind);
  }
  return kind;
}

const STRUCTURE_NAMES: Record<string, string> = {
  village_plains: "Aldea de la llanura",
  village_desert: "Aldea del desierto",
  village_savanna: "Aldea de la sabana",
  village_snowy: "Aldea nevada",
  village_taiga: "Aldea de la taiga",
  village: "Aldea",
  pillager_outpost: "Puesto de saqueadores",
  mansion: "Mansión del bosque",
  stronghold: "Fortaleza con portal al End",
  trial_chambers: "Cámara de los desafíos",
  ancient_city: "Ciudad antigua",
  monument: "Monumento oceánico",
  desert_pyramid: "Templo del desierto",
  jungle_pyramid: "Templo de la jungla",
  jungle_temple: "Templo de la jungla",
  igloo: "Iglú",
  swamp_hut: "Cabaña de bruja",
  fortress: "Fortaleza del Nether",
  bastion_remnant: "Bastión en ruinas",
  end_city: "Ciudad del End",
  endcity: "Ciudad del End",
  trail_ruins: "Ruinas de sendero",
  ocean_ruin_cold: "Ruina oceánica fría",
  ocean_ruin_warm: "Ruina oceánica cálida",
  shipwreck: "Barco hundido",
  shipwreck_beached: "Barco encallado",
  buried_treasure: "Tesoro enterrado",
  mineshaft: "Mina abandonada",
  mineshaft_mesa: "Mina de las tierras baldías",
  nether_fossil: "Fósil del Nether",
};

export function structureName(id: string): string {
  const name = id.slice(id.indexOf(":") + 1).toLowerCase();
  return STRUCTURE_NAMES[name] ?? (name.startsWith("ruined_portal") ? "Portal en ruinas" : pretty(id));
}

export function dimensionName(id: string): string {
  const names: Record<string, string> = {
    "minecraft:overworld": "Superficie",
    "minecraft:the_nether": "Nether",
    "minecraft:the_end": "El End",
  };
  return names[id] ?? pretty(id);
}
