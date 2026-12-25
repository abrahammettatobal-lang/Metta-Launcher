/** Comandos útiles de Java, explicados. Comprobados con el árbol de comandos de la 1.21.11. */
export interface CommandHelp {
  text: string;
  does: string;
}

export const COMMANDS: { group: string; items: CommandHelp[] }[] = [
  {
    group: "Hora y tiempo",
    items: [
      { text: "/time set day", does: "Hace que sea de día." },
      { text: "/time set night", does: "Hace que sea de noche." },
      { text: "/time add 6000", does: "Adelanta el reloj un cuarto de día." },
      { text: "/weather clear", does: "Quita la lluvia." },
      { text: "/weather rain 600s", does: "Pone a llover durante 600 segundos." },
      { text: "/weather thunder", does: "Empieza una tormenta con rayos." },
    ],
  },
  {
    group: "Moverte",
    items: [
      { text: "/tp @s 100 70 -200", does: "Te lleva a esas coordenadas: X, altura y Z." },
      { text: "/tp @s ~ ~20 ~", does: "Te sube 20 bloques. La ~ significa «desde donde estoy»." },
      { text: "/tp @s Eva", does: "Te lleva junto a otra persona. Cambia Eva por su nombre." },
      { text: "/spawnpoint", does: "Guarda este sitio como tu punto de reaparición." },
      { text: "/setworldspawn", does: "Hace que todo el mundo empiece aquí." },
      { text: "/locate structure minecraft:village_plains", does: "Dice dónde está la aldea de llanura más cercana." },
      { text: "/locate structure minecraft:stronghold", does: "Encuentra la fortaleza con el portal del End." },
      { text: "/locate structure minecraft:trial_chambers", does: "Encuentra las cámaras de desafío. Desde la 1.21." },
      { text: "/locate biome minecraft:cherry_grove", does: "Encuentra la arboleda de cerezos más cercana." },
      { text: "/execute in minecraft:the_nether run tp @s ~ ~ ~", does: "Te pasa al Nether sin portal." },
    ],
  },
  {
    group: "Jugadores",
    items: [
      { text: "/gamemode creative", does: "Pone el modo creativo." },
      { text: "/gamemode survival", does: "Vuelve a supervivencia." },
      { text: "/gamemode spectator", does: "Vuelas y atraviesas paredes sin que nadie te vea." },
      { text: "/xp add @s 30 levels", does: "Te da 30 niveles de experiencia." },
      { text: "/clear @s minecraft:dirt", does: "Quita toda la tierra de tu inventario. Sin objeto, lo vacía entero." },
      { text: "/effect give @s minecraft:night_vision 600", does: "Te da visión nocturna 600 segundos." },
      { text: "/effect give @s minecraft:saturation 5", does: "Llena la barra de comida." },
      { text: "/effect clear @s", does: "Te quita todos los efectos." },
      { text: "/kill @s", does: "Tu personaje muere. Suelta lo que lleve encima." },
      { text: "/ride @s mount @n[type=minecraft:horse]", does: "Te monta en el caballo más cercano. Desde la 1.21." },
    ],
  },
  {
    group: "Objetos y encantamientos",
    items: [
      { text: "/give @s minecraft:diamond 5", does: "Te da 5 diamantes." },
      { text: "/enchant @s minecraft:mending", does: "Encanta lo que llevas en la mano." },
      { text: "/give @s minecraft:light", does: "Un bloque de luz invisible, para iluminar sin antorchas." },
      { text: "/give @s minecraft:barrier", does: "Un bloque invisible que nadie puede atravesar." },
      { text: "/loot give @s loot minecraft:chests/end_city_treasure", does: "Te da el botín de un cofre de ciudad del End." },
    ],
  },
  {
    group: "Criaturas",
    items: [
      { text: "/summon minecraft:allay", does: "Hace aparecer un allay donde estás." },
      { text: "/summon minecraft:lightning_bolt ~10 ~ ~", does: "Lanza un rayo a 10 bloques de ti." },
      { text: "/kill @e[type=minecraft:creeper]", does: "Elimina todos los creepers de las zonas activas. Cambia creeper por otra criatura." },
      { text: "/kill @e[type=minecraft:item]", does: "Borra los objetos tirados por el suelo. Quita tirones." },
      { text: "/tp @e[type=minecraft:villager,distance=..50] @s", does: "Trae a los aldeanos que estén a menos de 50 bloques." },
      { text: "/effect give @e[distance=..30] minecraft:glowing 30", does: "Marca con un contorno todo lo que haya cerca." },
    ],
  },
  {
    group: "Construir",
    items: [
      { text: "/fill ~-5 ~-1 ~-5 ~5 ~-1 ~5 minecraft:stone", does: "Pone un suelo de piedra de 11 por 11 bajo tus pies." },
      { text: "/fill ~-5 ~ ~-5 ~5 ~5 ~5 minecraft:air", does: "Vacía el espacio a tu alrededor. No se puede deshacer." },
      { text: "/fill ~-10 ~-10 ~-10 ~10 ~10 ~10 minecraft:air replace minecraft:water", does: "Quita el agua cercana." },
      { text: "/clone 0 64 0 10 74 10 100 64 100", does: "Copia una zona: dos esquinas y dónde ponerla." },
      { text: "/setblock ~ ~-1 ~ minecraft:diamond_block", does: "Cambia el bloque que pisas." },
      { text: "/place structure minecraft:igloo", does: "Genera un iglú donde estás." },
      { text: "/fillbiome ~-16 ~-16 ~-16 ~16 ~16 ~16 minecraft:cherry_grove", does: "Cambia el bioma de la zona." },
    ],
  },
  {
    group: "Mundo y partida",
    items: [
      { text: "/seed", does: "Muestra la semilla del mundo." },
      { text: "/difficulty peaceful", does: "Pone el modo pacífico: sin monstruos ni hambre." },
      { text: "/worldborder set 2000", does: "Limita el mundo a 2000 bloques de lado." },
      { text: "/tick freeze", does: "Congela el mundo. Con /tick unfreeze sigue. Desde la 1.20.3." },
      { text: "/tick sprint 1d", does: "Hace pasar un día entero lo más rápido posible. Desde la 1.20.3." },
      { text: "/forceload add ~ ~", does: "Mantiene activa esta zona aunque te alejes." },
      { text: "/scoreboard objectives add muertes deathCount", does: "Empieza a contar las muertes de cada uno." },
      { text: "/scoreboard objectives setdisplay sidebar muertes", does: "Muestra ese contador en la pantalla." },
    ],
  },
  {
    group: "Servidor",
    items: [
      { text: "/op Eva", does: "Da permisos de administrador. Solo a gente de confianza." },
      { text: "/whitelist on", does: "Solo pueden entrar las personas de la lista." },
      { text: "/whitelist add Eva", does: "Añade a alguien a la lista." },
      { text: "/kick Eva", does: "Echa a alguien, pero puede volver a entrar." },
      { text: "/ban Eva", does: "Echa a alguien y no le deja volver. Se deshace con /pardon." },
      { text: "/save-all", does: "Guarda el mundo ahora mismo." },
    ],
  },
];
