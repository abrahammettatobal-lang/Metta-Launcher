/** Pociones de Java. Todas parten de una botella de agua en el soporte. */
export interface Potion {
  id: string;
  name: string;
  effect: string;
  /** Ingredientes en orden, desde la botella de agua. */
  steps: string[];
  time: string | null;
  /** Con redstone. */
  long?: string;
  /** Con polvo de piedra luminosa. */
  strong?: string;
  since?: string;
  bad?: boolean;
}

const WART = "nether_wart";
const EYE = "fermented_spider_eye";

export const POTIONS: Potion[] = [
  { id: "healing", name: "Curación", effect: "Cura 2 corazones al momento. A los no muertos les hace daño.", steps: [WART, "glistering_melon_slice"], time: null, strong: "Cura 4 corazones" },
  { id: "regeneration", name: "Regeneración", effect: "Recupera vida poco a poco.", steps: [WART, "ghast_tear"], time: "0:45", long: "1:30", strong: "El doble de rápido, 0:22" },
  { id: "strength", name: "Fuerza", effect: "Tus golpes hacen 1,5 corazones más de daño.", steps: [WART, "blaze_powder"], time: "3:00", long: "8:00", strong: "3 corazones más, 1:30" },
  { id: "swiftness", name: "Rapidez", effect: "Corres un 20 % más.", steps: [WART, "sugar"], time: "3:00", long: "8:00", strong: "Un 40 % más, 1:30" },
  { id: "fire_resistance", name: "Resistencia al fuego", effect: "Ni el fuego ni la lava te hacen daño.", steps: [WART, "magma_cream"], time: "3:00", long: "8:00" },
  { id: "water_breathing", name: "Respiración acuática", effect: "No te ahogas bajo el agua.", steps: [WART, "pufferfish"], time: "3:00", long: "8:00" },
  { id: "night_vision", name: "Visión nocturna", effect: "Ves todo iluminado, también bajo el agua.", steps: [WART, "golden_carrot"], time: "3:00", long: "8:00" },
  { id: "invisibility", name: "Invisibilidad", effect: "No se te ve, salvo la armadura y lo que lleves en la mano.", steps: [WART, "golden_carrot", EYE], time: "3:00", long: "8:00" },
  { id: "leaping", name: "Salto", effect: "Saltas medio bloque más y las caídas duelen menos.", steps: [WART, "rabbit_foot"], time: "3:00", long: "8:00", strong: "Saltas aún más, 1:30" },
  { id: "slow_falling", name: "Caída lenta", effect: "Caes despacio y sin hacerte daño.", steps: [WART, "phantom_membrane"], time: "1:30", long: "4:00" },
  { id: "turtle_master", name: "Maestro tortuga", effect: "Aguantas mucho más daño, pero caminas muy despacio.", steps: [WART, "turtle_helmet"], time: "0:20", long: "0:40", strong: "Aguantas más y caminas aún menos, 0:20" },
  { id: "poison", name: "Veneno", effect: "Quita vida poco a poco, pero nunca mata.", steps: [WART, "spider_eye"], time: "0:45", long: "1:30", strong: "El doble de rápido, 0:21", bad: true },
  { id: "harming", name: "Daño", effect: "Quita 3 corazones al momento. A los no muertos los cura.", steps: [WART, "spider_eye", EYE], time: null, strong: "Quita 6 corazones", bad: true },
  { id: "slowness", name: "Lentitud", effect: "Se camina un 15 % más despacio.", steps: [WART, "sugar", EYE], time: "1:30", long: "4:00", strong: "Un 60 % más despacio, 0:20", bad: true },
  { id: "weakness", name: "Debilidad", effect: "Los golpes hacen 2 corazones menos de daño. Arrojadiza y con una manzana dorada, cura a un aldeano zombi.", steps: [EYE], time: "1:30", long: "4:00", bad: true },
  { id: "wind_charged", name: "Carga de viento", effect: "Al morir, la criatura suelta una ráfaga de viento.", steps: [WART, "breeze_rod"], time: "3:00", since: "1.21", bad: true },
  { id: "weaving", name: "Tejido", effect: "Al morir, la criatura deja telarañas alrededor.", steps: [WART, "cobweb"], time: "3:00", since: "1.21", bad: true },
  { id: "oozing", name: "Supuración", effect: "Al morir, la criatura suelta dos slimes.", steps: [WART, "slime_block"], time: "3:00", since: "1.21", bad: true },
  { id: "infested", name: "Infestación", effect: "Al recibir daño, a veces salen lepismas.", steps: [WART, "stone"], time: "3:00", since: "1.21", bad: true },
];
