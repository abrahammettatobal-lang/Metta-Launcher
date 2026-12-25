import type { Perk, Perks } from "../api/perks";

export const perksLink = (p: { world: string; name: string; version: string }) => `/perks?${new URLSearchParams(p)}`;

export interface PerkInfo {
  id: Perk;
  label: string;
  what: string;
  icon: string;
  /** Lo que escribe cada jugador en el chat. */
  say?: { text: string; does: string }[];
}

export const PERK_GROUPS: { title: string; perks: PerkInfo[] }[] = [
  {
    title: "Moverse",
    perks: [
      { id: "home", label: "Casa", what: "Cada jugador marca su casa y vuelve a ella cuando quiera.", icon: "red_bed", say: [{ text: "/trigger poner_casa", does: "marca la casa donde estás" }, { text: "/trigger casa", does: "te lleva" }] },
      { id: "back", label: "Volver a donde morí", what: "Para recuperar tus cosas antes de que desaparezcan.", icon: "recovery_compass", say: [{ text: "/trigger volver", does: "te lleva" }] },
      { id: "spawn", label: "Volver al inicio", what: "Al punto donde empieza el mundo.", icon: "compass", say: [{ text: "/trigger inicio", does: "te lleva" }] },
      { id: "step", label: "Subir bloques sin saltar", what: "Se sube un bloque entero andando.", icon: "leather_boots" },
    ],
  },
  {
    title: "Recoger y construir",
    perks: [
      { id: "magnet", label: "Imán", what: "Lo que hay por el suelo viene hacia ti.", icon: "iron_ingot", say: [{ text: "/trigger iman", does: "lo enciende o lo apaga para ti" }] },
      { id: "xp", label: "Experiencia al momento", what: "Los orbes van directos al jugador más cercano.", icon: "experience_bottle" },
      { id: "reach", label: "Llegar más lejos", what: "Se ponen y se pican bloques a 7 de distancia, en vez de a 4 y medio.", icon: "stick" },
      { id: "arms", label: "Soportes con brazos", what: "Los soportes para armaduras pueden sujetar objetos.", icon: "armor_stand" },
    ],
  },
  {
    title: "Ver",
    perks: [
      { id: "hud", label: "Coordenadas y hora", what: "Dónde estás, qué día es y qué hora, encima de la barra de objetos.", icon: "clock", say: [{ text: "/trigger coordenadas", does: "las muestra o las esconde" }] },
      { id: "vision", label: "Ver a oscuras", what: "Visión nocturna sin pociones, para quien la quiera.", icon: "golden_carrot", say: [{ text: "/trigger vision", does: "la enciende o la apaga" }] },
      { id: "deathNote", label: "Dónde moriste", what: "Al morir, el chat te dice las coordenadas.", icon: "paper" },
      { id: "hearts", label: "Vida bajo el nombre", what: "Se ve cuánta vida le queda a cada jugador.", icon: "golden_apple" },
      { id: "deaths", label: "Contador de muertes", what: "En la lista de jugadores, la que sale con Tab.", icon: "skeleton_skull" },
    ],
  },
  {
    title: "El mundo",
    perks: [
      { id: "endermen", label: "Endermans sin robar", what: "Dejan de llevarse bloques.", icon: "ender_pearl" },
      { id: "silence", label: "Callar animales", what: "Una criatura llamada «silencio», con una etiqueta, deja de hacer ruido.", icon: "name_tag" },
      { id: "heads", label: "Cabezas de jugadores", what: "Quien vence a otro jugador se lleva su cabeza.", icon: "player_head" },
      { id: "kit", label: "Kit de bienvenida", what: "Cada jugador lo recibe la primera vez que entra.", icon: "chest" },
      { id: "welcome", label: "Saludo al entrar", what: "Un cartel grande con su nombre y tu mensaje.", icon: "oak_sign" },
    ],
  },
];

export const ALL_PERKS = PERK_GROUPS.flatMap((g) => g.perks);

export const setPerk = (p: Perks, id: Perk, on: boolean): Perks => ({ ...p, on: on ? [...p.on.filter((x) => x !== id), id] : p.on.filter((x) => x !== id) });

/** Lo que hay que apuntarse para usar las que están encendidas. */
export const phrases = (p: Perks) => ALL_PERKS.filter((x) => p.on.includes(x.id)).flatMap((x) => x.say ?? []);

/** Encendidas que no harán nada hasta que se rellenen. */
export function missing(p: Perks): string[] {
  return [
    p.on.includes("kit") && !p.kit.length && "El kit de bienvenida está vacío: añade algún objeto.",
    p.on.includes("welcome") && !p.welcome.trim() && "Falta escribir el saludo.",
  ].filter((x): x is string => !!x);
}

export const PRESETS: { title: string; what: string; icon: string; on: Perk[] }[] = [
  { title: "Más cómodo", what: "Casa, volver a donde moriste, experiencia al momento y subir sin saltar.", icon: "red_bed", on: ["home", "back", "xp", "step", "deathNote"] },
  { title: "Para construir", what: "Más alcance, visión nocturna y coordenadas.", icon: "bricks", on: ["reach", "vision", "hud", "arms", "step", "endermen"] },
  { title: "Con amigos", what: "Vida, muertes, cabezas y volver al inicio.", icon: "player_head", on: ["hearts", "deaths", "heads", "spawn", "home"] },
];
