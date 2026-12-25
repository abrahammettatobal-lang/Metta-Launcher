//! «Comodidades»: pequeñas mejoras para un mundo, como un paquete de datos y sin mods.

use crate::worldpack::{self, jar_of, valid_id, world_at, Format};
use crate::{paths, AppState};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use tauri::State;

type Result<T> = std::result::Result<T, String>;

const PACK: &str = "metta-comodidades";
const SAVED: &str = "metta.json";
const SPACE: &str = "metta_comodo";
/// Las órdenes con datos variables llegaron con la 1.20.2.
const FIRST: u32 = 18;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Perk {
  Home,
  Back,
  Spawn,
  Hud,
  DeathNote,
  Magnet,
  Xp,
  Vision,
  Step,
  Reach,
  Hearts,
  Deaths,
  Heads,
  Endermen,
  Silence,
  Arms,
  Kit,
  Welcome,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Stack {
  pub item: String,
  pub count: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Perks {
  pub on: BTreeSet<Perk>,
  /// Bloques desde los que se atraen los objetos.
  pub magnet: u32,
  pub kit: Vec<Stack>,
  pub welcome: String,
  /// Las que se quitaron: lo que dejaron en cada jugador se deshace al entrar.
  pub undo: BTreeSet<Perk>,
}

impl Default for Perks {
  fn default() -> Self {
    Perks { on: BTreeSet::new(), magnet: 6, kit: Vec::new(), welcome: String::new(), undo: BTreeSet::new() }
  }
}

impl Perks {
  fn check(&self) -> Result<()> {
    if !(1..=32).contains(&self.magnet) {
      return Err("El imán llega de 1 a 32 bloques.".into());
    }
    if self.kit.len() > 36 || self.kit.iter().any(|s| !valid_id(&s.item) || s.item.starts_with('#') || !(1..=64).contains(&s.count)) {
      return Err("El kit lleva algo que el juego no entiende.".into());
    }
    if self.welcome.chars().count() > 120 || self.welcome.contains(['\n', '\r']) {
      return Err("El saludo tiene que caber en una línea.".into());
    }
    Ok(())
  }

  fn has(&self, p: Perk) -> bool {
    self.on.contains(&p)
  }
}

/// Las órdenes del paquete: al cargar el mundo, en cada instante y las que se llaman aparte.
#[derive(Default)]
struct Code {
  load: Vec<String>,
  tick: Vec<String>,
  parts: BTreeMap<&'static str, Vec<String>>,
}

impl Code {
  fn part<const N: usize>(&mut self, name: &'static str, lines: [&str; N]) {
    self.parts.insert(name, lines.map(String::from).into());
  }

  /// Algo que cualquiera puede pedir con `/trigger`, aunque no tenga permisos.
  fn button(&mut self, name: &str, run: &str) {
    self.load.push(format!("scoreboard objectives add {name} trigger"));
    self.tick.extend([
      format!("scoreboard players enable @a {name}"),
      format!("execute as @a[scores={{{name}=1..}}] at @s run {run}"),
      format!("scoreboard players set @a[scores={{{name}=1..}}] {name} 0"),
    ]);
  }

  /// Un botón que enciende y apaga una etiqueta del jugador.
  fn switch(&mut self, name: &'static str, tag: &str) {
    self.button(name, &format!("function {SPACE}:{name}"));
    self.parts.insert(name, vec![
      format!("tag @s[tag={tag}] add metta_quita"),
      format!("tag @s[tag=!metta_quita] add {tag}"),
      format!("tag @s[tag=metta_quita] remove {tag}"),
      "tag @s remove metta_quita".into(),
    ]);
  }
}

fn say(text: &str, color: &str) -> String {
  format!("tellraw @s {}", json!({"text": text, "color": color}))
}

/// Dónde está cada jugador, en números que se pueden enseñar.
const LOCATE: [&str; 3] = [
  "execute store result score @s metta_x run data get entity @s Pos[0]",
  "execute store result score @s metta_y run data get entity @s Pos[1]",
  "execute store result score @s metta_z run data get entity @s Pos[2]",
];

fn score(of: &str) -> Value {
  json!({"score": {"name": "@s", "objective": of}})
}

fn attribute(perk: Perk, f: Format) -> (String, f64, f64) {
  // Los nombres perdieron su primera parte en la 1.21.2.
  let old = f.data < 57;
  if perk == Perk::Step {
    (format!("minecraft:{}step_height", if old { "generic." } else { "" }), 1.0, 0.6)
  } else {
    (format!("minecraft:{}block_interaction_range", if old { "player." } else { "" }), 7.0, 4.5)
  }
}

fn tag_of(perk: Perk) -> Option<&'static str> {
  match perk {
    Perk::Step => Some("metta_paso"),
    Perk::Reach => Some("metta_alcance"),
    _ => None,
  }
}

fn code(p: &Perks, f: Format, spawn: Option<[i64; 3]>) -> Code {
  let mut c = Code::default();
  let travels = p.has(Perk::Home) || p.has(Perk::Back) || p.has(Perk::Spawn);
  if travels {
    c.part("ir", ["$execute in $(dim) run tp @s $(x) $(y) $(z)", "execute at @s run playsound minecraft:entity.enderman.teleport player @s ~ ~ ~ 0.6 1.2"]);
  }
  if p.has(Perk::Hud) || p.has(Perk::DeathNote) {
    c.load.extend(["x", "y", "z"].map(|a| format!("scoreboard objectives add metta_{a} dummy")));
    c.part("sitio", LOCATE);
  }
  if p.has(Perk::Home) {
    c.load.push("scoreboard objectives add metta_id dummy".into());
    c.tick.push(format!("execute as @a unless score @s metta_id matches 1.. run function {SPACE}:numero"));
    c.part("numero", ["scoreboard players add #ultimo metta_id 1", "scoreboard players operation @s metta_id = #ultimo metta_id"]);
    c.button("poner_casa", &format!("function {SPACE}:poner_casa"));
    c.button("casa", &format!("function {SPACE}:casa"));
    let who = "execute store result storage metta:comodo ahora.id int 1 run scoreboard players get @s metta_id";
    c.part("poner_casa", [who, "function metta_comodo:casa_guarda with storage metta:comodo ahora", &say("Esta es ahora tu casa. Vuelve con /trigger casa", "green")]);
    c.part("casa_guarda", [
      "$data modify storage metta:comodo casas.p$(id).x set from entity @s Pos[0]",
      "$data modify storage metta:comodo casas.p$(id).y set from entity @s Pos[1]",
      "$data modify storage metta:comodo casas.p$(id).z set from entity @s Pos[2]",
      "$data modify storage metta:comodo casas.p$(id).dim set from entity @s Dimension",
    ]);
    c.part("casa", [who, "function metta_comodo:casa_ir with storage metta:comodo ahora"]);
    c.part("casa_ir", [
      &format!("$execute unless data storage metta:comodo casas.p$(id) run {}", say("Aún no tienes casa. Ve a ella y escribe /trigger poner_casa", "yellow")),
      "$execute if data storage metta:comodo casas.p$(id) run function metta_comodo:ir with storage metta:comodo casas.p$(id)",
    ]);
  }
  if p.has(Perk::Back) {
    c.button("volver", &format!("function {SPACE}:volver"));
    c.part("volver", [
      &format!("execute unless data entity @s LastDeathLocation run {}", say("Todavía no has muerto en este mundo.", "yellow")),
      "execute if data entity @s LastDeathLocation run function metta_comodo:volver_ir",
    ]);
    c.part("volver_ir", [
      "data modify storage metta:comodo muerte.dim set from entity @s LastDeathLocation.dimension",
      "data modify storage metta:comodo muerte.x set from entity @s LastDeathLocation.pos[0]",
      "data modify storage metta:comodo muerte.y set from entity @s LastDeathLocation.pos[1]",
      "data modify storage metta:comodo muerte.z set from entity @s LastDeathLocation.pos[2]",
      "function metta_comodo:ir with storage metta:comodo muerte",
    ]);
  }
  if let (true, Some([x, y, z])) = (p.has(Perk::Spawn), spawn) {
    c.button("inicio", &format!("function {SPACE}:ir {{dim:\"minecraft:overworld\",x:{x},y:{y},z:{z}}}"));
  }
  if p.has(Perk::Hud) {
    c.switch("coordenadas", "metta_hud");
    c.load.extend([("mil", 1000), ("sesenta", 60), ("dia", 24)].map(|(n, v)| format!("scoreboard players set #{n} metta_x {v}")));
    c.tick.extend([format!("function {SPACE}:reloj"), format!("execute as @a[tag=metta_hud] run function {SPACE}:pantalla")]);
    // Desde las 26, cada dimensión tiene su reloj y la orden es otra.
    let (hour, day) = if f.data > 94 { ("of minecraft:overworld query minecraft:day", "of minecraft:overworld query minecraft:day repetition") } else { ("query daytime", "query day") };
    c.part("reloj", [
      &format!("execute store result score #hora metta_x run time {hour}"),
      "scoreboard players operation #minuto metta_x = #hora metta_x",
      "scoreboard players operation #minuto metta_x *= #sesenta metta_x",
      "scoreboard players operation #minuto metta_x /= #mil metta_x",
      "scoreboard players operation #minuto metta_x %= #sesenta metta_x",
      "scoreboard players operation #hora metta_x /= #mil metta_x",
      "scoreboard players add #hora metta_x 6",
      "scoreboard players operation #hora metta_x %= #dia metta_x",
      &format!("execute store result score #dias metta_x run time {day}"),
      "scoreboard players add #dias metta_x 1",
    ]);
    let fixed = |name: &str| json!({"score": {"name": name, "objective": "metta_x"}});
    let line = |gap: &str| {
      let all = json!([{"text": "", "color": "white"}, score("metta_x"), "  ", score("metta_y"), "  ", score("metta_z"), {"text": "   día ", "color": "gray"}, fixed("#dias"), "  ", fixed("#hora"), format!(":{gap}"), fixed("#minuto")]);
      format!("run title @s actionbar {all}")
    };
    c.part("pantalla", ["function metta_comodo:sitio", &format!("execute if score #minuto metta_x matches ..9 {}", line("0")), &format!("execute if score #minuto metta_x matches 10.. {}", line(""))]);
  }
  if p.has(Perk::DeathNote) {
    c.load.push("scoreboard objectives add metta_muere deathCount".into());
    c.tick.push(format!("execute as @a[scores={{metta_muere=1..}}] run function {SPACE}:muerte"));
    let text = json!([{"text": "Has muerto en ", "color": "yellow"}, score("metta_x"), ", ", score("metta_y"), ", ", score("metta_z")]);
    c.part("muerte", ["function metta_comodo:sitio", &format!("tellraw @s {text}"), "scoreboard players set @s metta_muere 0"]);
  }
  if p.has(Perk::Magnet) {
    c.switch("iman", "metta_iman");
    // Los que alguien acaba de soltar esperan un momento, como siempre.
    c.tick.push(format!("execute as @a[tag=metta_iman] at @s as @e[type=minecraft:item,distance=..{},nbt={{PickupDelay:0s}}] run tp @s ~ ~ ~", p.magnet));
  }
  if p.has(Perk::Xp) {
    c.tick.push("execute as @a[gamemode=!spectator] at @s as @e[type=minecraft:experience_orb,distance=..24] run tp @s ~ ~0.5 ~".into());
  }
  if p.has(Perk::Vision) {
    c.switch("vision", "metta_vision");
    c.tick.push("effect give @a[tag=metta_vision] minecraft:night_vision infinite 0 true".into());
    c.parts.entry("vision").or_default().push("effect clear @s[tag=!metta_vision] minecraft:night_vision".into());
  }
  for perk in [Perk::Step, Perk::Reach] {
    let Some(tag) = tag_of(perk) else { continue };
    // Desde la 1.20.5.
    if f.data < 41 {
      continue;
    }
    let (name, more, usual) = attribute(perk, f);
    if p.has(perk) {
      c.tick.extend([format!("tag @a add {tag}"), format!("execute as @a run attribute @s {name} base set {more}")]);
    } else if p.undo.contains(&perk) {
      c.tick.extend([format!("execute as @a[tag={tag}] run attribute @s {name} base set {usual}"), format!("tag @a[tag={tag}] remove {tag}")]);
    }
  }
  if p.has(Perk::Hearts) {
    c.load.extend(["scoreboard objectives add metta_vida health {\"text\":\"❤\",\"color\":\"red\"}".into(), "scoreboard objectives setdisplay below_name metta_vida".into()]);
  }
  if p.has(Perk::Deaths) {
    c.load.extend(["scoreboard objectives add metta_muertes deathCount".to_string(), "scoreboard objectives setdisplay list metta_muertes".into()]);
  }
  if p.has(Perk::Silence) {
    c.tick.push("execute as @e[type=!minecraft:player,name=silencio,tag=!metta_callado] run function metta_comodo:callar".into());
    c.part("callar", ["data merge entity @s {Silent:1b}", "tag @s add metta_callado"]);
  }
  if p.has(Perk::Arms) {
    c.tick.push("execute as @e[type=minecraft:armor_stand,tag=!metta_brazos] run function metta_comodo:brazos".into());
    c.part("brazos", ["data merge entity @s {ShowArms:1b}", "tag @s add metta_brazos"]);
  }
  if p.has(Perk::Kit) && !p.kit.is_empty() {
    c.tick.push(format!("execute as @a[tag=!metta_kit] run function {SPACE}:kit"));
    let mut lines = vec!["tag @s add metta_kit".to_string()];
    lines.extend(p.kit.iter().map(|s| format!("give @s {} {}", s.item, s.count)));
    c.parts.insert("kit", lines);
  }
  if p.has(Perk::Welcome) && !p.welcome.trim().is_empty() {
    c.load.push("scoreboard objectives add metta_sale minecraft.custom:minecraft.leave_game".into());
    // La primera vez aún no se ha salido nunca.
    c.tick.extend([format!("execute as @a[tag=!metta_saludado] run function {SPACE}:saludo"), format!("execute as @a[scores={{metta_sale=1..}}] run function {SPACE}:saludo")]);
    c.part("saludo", [
      "tag @s add metta_saludado",
      "scoreboard players set @s metta_sale 0",
      "title @s times 10 70 20",
      &format!("title @s subtitle {}", json!({"text": p.welcome.trim(), "color": "gold"})),
      "title @s title {\"selector\":\"@s\"}",
    ]);
  }
  // Lo que quedaría a la vista de una comodidad que ya no está.
  for (perk, objective) in [(Perk::Hearts, "metta_vida"), (Perk::Deaths, "metta_muertes")] {
    if p.undo.contains(&perk) {
      c.load.push(format!("scoreboard objectives remove {objective}"));
    }
  }
  if p.undo.contains(&Perk::Vision) {
    c.tick.extend(["effect clear @a[tag=metta_vision] minecraft:night_vision".to_string(), "tag @a[tag=metta_vision] remove metta_vision".into()]);
  }
  c
}

fn pack_dir(world: &Path) -> PathBuf {
  world.join("datapacks").join(PACK)
}

fn saved(world: &Path) -> Perks {
  std::fs::read(pack_dir(world).join(SAVED)).ok().and_then(|raw| serde_json::from_slice(&raw).ok()).unwrap_or_default()
}

/// Dónde aparece quien entra por primera vez.
fn spawn_of(world: &Path) -> Option<[i64; 3]> {
  use crate::nbt::{Document, Tag};
  let doc = Document::read_file(&world.join("level.dat")).ok()?;
  let data = doc.root.get("Data")?.as_compound()?;
  // Desde la 1.21.9 va todo junto en `spawn.pos`.
  if let Some(Tag::IntArray(pos)) = data.get("spawn").and_then(Tag::as_compound).and_then(|s| s.get("pos")) {
    return Some([*pos.first()?, *pos.get(1)?, *pos.get(2)?].map(i64::from));
  }
  let n = |k: &str| data.get(k).and_then(Tag::as_i64);
  Some([n("SpawnX")?, n("SpawnY")?, n("SpawnZ")?])
}

fn write(world: &Path, f: Format, next: &Perks) -> Result<Perks> {
  next.check()?;
  if f.data < FIRST {
    return Err("Hace falta la 1.20.2 o una más nueva.".into());
  }
  let before = saved(world);
  let mut p = next.clone();
  // Solo hay que deshacer lo que deja rastro en el mundo.
  let leaves = [Perk::Step, Perk::Reach, Perk::Hearts, Perk::Deaths, Perk::Vision];
  p.undo = before.on.union(&before.undo).copied().filter(|x| leaves.contains(x) && !p.on.contains(x)).collect();
  let empty = p.on.is_empty() && p.undo.is_empty() && p.kit.is_empty() && p.welcome.is_empty();
  let c = code(&p, f, spawn_of(world));
  let folder = |one: &str| if f.singular() { one.to_string() } else { format!("{one}s") };
  worldpack::replace(world, PACK, empty, |part| {
    worldpack::put(&part.join("pack.mcmeta"), &json!({"pack": f.meta("Comodidades, hechas con Metta Launcher")}))?;
    worldpack::put(&part.join(SAVED), &serde_json::to_value(&p).map_err(|e| e.to_string())?)?;
    let (own, game) = (part.join("data").join(SPACE), part.join("data/minecraft"));
    let functions = own.join(folder("function"));
    std::fs::create_dir_all(&functions).map_err(|e| e.to_string())?;
    let main = [("load", &c.load), ("tick", &c.tick)];
    for (name, lines) in main.into_iter().chain(c.parts.iter().map(|(n, l)| (*n, l))) {
      std::fs::write(functions.join(format!("{name}.mcfunction")), lines.join("\n") + "\n").map_err(|e| format!("No se pudo guardar en el mundo: {e}"))?;
    }
    for (name, _) in main {
      worldpack::put(&game.join("tags").join(folder("function")).join(format!("{name}.json")), &json!({"values": [format!("{SPACE}:{name}")]}))?;
    }
    if p.has(Perk::Endermen) {
      worldpack::put(&game.join("tags").join(folder("block")).join("enderman_holdable.json"), &json!({"replace": true, "values": []}))?;
    }
    if p.has(Perk::Heads) {
      let head = json!({"type": "minecraft:item", "name": "minecraft:player_head", "functions": [{"function": "minecraft:fill_player_head", "entity": "this"}]});
      let table = json!({"type": "minecraft:entity", "pools": [{"rolls": 1, "entries": [head], "conditions": [{"condition": "minecraft:killed_by_player"}]}]});
      worldpack::put(&game.join(folder("loot_table")).join("entities/player.json"), &table)?;
    }
    Ok(())
  })?;
  Ok(p)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PerksRead {
  perks: Perks,
  /// Las que esta versión del juego admite.
  available: Vec<Perk>,
}

fn available(f: Format, spawn: bool) -> Vec<Perk> {
  use Perk::*;
  let all = [Home, Back, Spawn, Hud, DeathNote, Magnet, Xp, Vision, Step, Reach, Hearts, Deaths, Heads, Endermen, Silence, Arms, Kit, Welcome];
  all.into_iter().filter(|p| f.data >= FIRST && (f.data >= 41 || !matches!(p, Step | Reach)) && (spawn || *p != Spawn)).collect()
}

#[tauri::command(async)]
pub fn perks_read(state: State<'_, AppState>, world: String, version: String) -> Result<PerksRead> {
  let world = world_at(&state, &world)?;
  let (_, f) = jar_of(&state, &version)?;
  let spawn = spawn_of(&world);
  Ok(PerksRead { perks: saved(&world), available: available(f, spawn.is_some()) })
}

#[tauri::command(async)]
pub fn perks_save(state: State<'_, AppState>, world: String, version: String, perks: Perks) -> Result<Perks> {
  let (_, f) = jar_of(&state, &version)?;
  write(&world_at(&state, &world)?, f, &perks)
}

#[tauri::command(async)]
pub fn perks_export(state: State<'_, AppState>, world: String, dest: String) -> Result<()> {
  let dir = pack_dir(&world_at(&state, &world)?);
  if !dir.is_dir() {
    return Err("Este mundo todavía no tiene comodidades que exportar.".into());
  }
  paths::zip_tree(&dir, Path::new(&dest), "", &[])
}

#[cfg(test)]
mod tests {
  use super::*;

  fn all() -> Perks {
    Perks { on: available(Format { data: 94 }, true).into_iter().collect(), kit: vec![Stack { item: "minecraft:bread".into(), count: 8 }], welcome: "¡Hola \"otra vez\"!".into(), ..Perks::default() }
  }

  fn world() -> PathBuf {
    let dir = std::env::temp_dir().join(format!("metta-comodo-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    dir
  }

  #[test]
  fn every_called_function_exists() {
    for data in [18, 41, 48, 57, 94, 121] {
      let mut p = all();
      p.on.retain(|x| available(Format { data }, true).contains(x));
      let c = code(&p, Format { data }, Some([1, 64, -3]));
      let lines: Vec<&String> = c.load.iter().chain(&c.tick).chain(c.parts.values().flatten()).collect();
      for line in &lines {
        for call in line.match_indices("function metta_comodo:").map(|(i, m)| &line[i + m.len()..]) {
          let name: String = call.chars().take_while(|c| c.is_ascii_lowercase() || *c == '_').collect();
          assert!(c.parts.contains_key(name.as_str()), "{data}: {line}");
        }
        // Una línea con variables tiene que empezar por el signo del dólar.
        assert_eq!(line.contains("$("), line.starts_with('$'), "{line}");
        assert!(!line.contains('\n'));
      }
      assert_eq!(lines.iter().any(|l| l.contains("generic.step_height")), data == 41 || data == 48);
      assert_eq!(lines.iter().any(|l| l.contains(" minecraft:step_height")), data >= 57);
      assert_eq!(lines.iter().any(|l| l.contains("time query daytime")), data <= 94);
    }
  }

  #[test]
  fn turning_one_off_cleans_up() {
    let (dir, f) = (world(), Format { data: 94 });
    let step = Perks { on: [Perk::Step, Perk::Hearts, Perk::Endermen].into(), ..Perks::default() };
    write(&dir, f, &step).unwrap();
    let data = pack_dir(&dir).join("data");
    let read = |name: &str| std::fs::read_to_string(data.join(format!("metta_comodo/function/{name}.mcfunction"))).unwrap();
    assert!(read("tick").contains("minecraft:step_height base set 1\n") && data.join("minecraft/tags/block/enderman_holdable.json").is_file());
    let off = write(&dir, f, &Perks::default()).unwrap();
    assert_eq!(off.undo, [Perk::Step, Perk::Hearts].into());
    assert!(read("tick").contains("[tag=metta_paso] run attribute @s minecraft:step_height base set 0.6"));
    assert!(read("load").contains("objectives remove metta_vida") && !data.join("minecraft/tags/block").exists());
    // Volver a ponerla ya no la deshace.
    assert_eq!(write(&dir, f, &step).unwrap().undo, BTreeSet::new());
    std::fs::remove_dir_all(dir).unwrap();
  }

  #[test]
  fn nothing_on_leaves_no_pack() {
    let dir = world();
    write(&dir, Format { data: 48 }, &Perks { on: [Perk::Home].into(), ..Perks::default() }).unwrap();
    assert!(pack_dir(&dir).is_dir());
    write(&dir, Format { data: 48 }, &Perks::default()).unwrap();
    assert!(!pack_dir(&dir).exists());
    assert!(write(&dir, Format { data: 15 }, &all()).is_err());
    std::fs::remove_dir_all(dir).unwrap();
  }

  #[test]
  fn bad_values_are_refused() {
    let kit = |item: &str, count| Perks { kit: vec![Stack { item: item.into(), count }], ..Perks::default() };
    for bad in [kit("minecraft:bread\nop a", 1), kit("#minecraft:logs", 1), kit("minecraft:bread", 0), Perks { magnet: 0, ..Perks::default() }, Perks { welcome: "a\nop b".into(), ..Perks::default() }] {
      assert!(bad.check().is_err());
    }
    assert!(all().check().is_ok());
  }

  /// Para que las lea el juego de verdad: METTA_WORLDS es una carpeta con mundos.
  #[test]
  #[ignore]
  fn perks_for_the_real_game() {
    for e in std::fs::read_dir(std::env::var("METTA_WORLDS").unwrap()).unwrap().flatten() {
      write(&e.path(), Format { data: 94 }, &all()).unwrap();
      println!("{} {:?}", e.path().display(), spawn_of(&e.path()));
    }
  }
}
