---
version: 1
slug: "src-app-tsx"
primary_target: "src/App.tsx"
related_targets: ["src/index.css"]
---

# Launcher de escritorio (src/)

Mode: operate. Audiencia mixta: jugador casual hispanohablante que quiere entrar a jugar ya, y avanzado que gestiona muchas instancias. Tarea principal: elegir instancia → Jugar (o Jugar y entrar a un servidor); secundarias: cuentas/skins, mods, grabaciones, logs, ajustes.
Restricciones del usuario (vinculantes): minimalista; combinación de bordes redondeados y cuadrados; nada de neón; que no parezca hecho por IA. Logo y nombre Metta se conservan.

## Direction contract

THESIS: Cada instancia es un ejemplar catalogado de una colección de minerales; el loader es su mineral y ese color solo codifica identidad y estado. Rechaza el launcher "gamer" oscuro con hero de imagen, glow y tarjetas redondeadas iguales.

OWN-WORLD: Fondo de basalto neutro (#121314 / paneles #191a1c, líneas #2a2b2e), tinta #ececea, secundaria #a3a5a8. Minerales planos, sin degradado ni brillo: amatista #8f6ad8 (Fabric), esmeralda #2fa56a (Vanilla), redstone #c8423a (Forge), cobre #c87a45 (NeoForge), lapislázuli #3f6fc4 (Bedrock), oro #c9a23f (aviso). Paneles y contenedores cuadrados (2 px); controles redondeados (botones/inputs 8 px, chips y switches píldora). Geist para UI y Geist Mono solo para cifras, versiones y rutas (tabular). Retícula de 8 px.

STORY: El jugador ve qué instancia está lista y con qué mineral, pulsa Jugar o Jugar y entrar, y la etiqueta de lanzamiento le dice qué está pasando en español claro; los avanzados encuentran todo en el rail.

FIRST VIEWPORT: Rail lateral fijo (232 px) con logo, navegación y cuenta activa abajo. Área principal: arriba la vitrina de la instancia activa en un panel cuadrado: muestra de mineral (bloque sólido 96 px) + nombre grande (32 px, 700) + campos versión/loader/mods/última partida en mono + fila de acciones (Jugar redondeado en color del mineral, campo "Entrar a servidor" con recientes). A la derecha la etiqueta de lanzamiento (pasos con estado). Debajo, la colección: filas compactas de ejemplares a la misma escala con su chip de mineral.

FORM: Gabinete de minerales (candidato 6 de 7 de la lista propia, asignado por la tirada). seed:f0045cf977e90f96

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

Raises: misma escala y fondo para todos los ejemplares (de Folio botánico); numeración de catálogo solo donde informa (Nº de instancia/sesión); retícula de 8 px como armadura (de Crouwel); cifras en celdas tabulares (de split-flap).
