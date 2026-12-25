//! Busca dónde quedaron las cosas de un mundo: cofres, mascotas, carteles y generadores.

use crate::nbt::{Compound, Tag};
use crate::players::{self, Item};
use crate::worldmap::{self, region};
use crate::{resolve_under_launcher_root, AppState};
use serde::Serialize;
use std::collections::BTreeMap;
use std::path::Path;
use tauri::State;

type Result<T> = std::result::Result<T, String>;

/// Más resultados que estos no aportan nada y harían lenta la ventana.
const LIMIT: usize = 40_000;

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
  /// Guarda objetos: cofres, hornos, marcos, vagonetas…
  Container,
  /// Cofre de una estructura que nadie ha abierto.
  Unopened,
  Pet,
  /// Criatura con nombre propio.
  Named,
  Sign,
  Spawner,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Stored {
  pub id: String,
  pub count: i64,
  pub name: Option<String>,
  pub enchantments: Vec<(String, i64)>,
  /// Dentro de otra caja: su identificador.
  pub inside: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Found {
  pub kind: Kind,
  /// Bloque o criatura. En los generadores, lo que generan.
  pub id: String,
  pub at: [i32; 3],
  pub dimension: String,
  pub name: Option<String>,
  pub text: Option<String>,
  pub owner: Option<String>,
  pub items: Vec<Stored>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Search {
  pub found: Vec<Found>,
  /// Había más de los que se devuelven.
  pub cut: bool,
  /// Zonas que no se pudieron leer.
  pub damaged: usize,
}

fn compounds(tag: Option<&Tag>) -> impl Iterator<Item = &Compound> {
  tag.and_then(Tag::as_list).unwrap_or(&[]).iter().filter_map(Tag::as_compound)
}

fn full_id(id: &str) -> String {
  if id.contains(':') { id.into() } else { format!("minecraft:{id}") }
}

/// Apunta un objeto y lo que lleve dentro, si es una caja o una bolsa.
fn note(c: &Compound, inside: Option<&str>, depth: u8, out: &mut Vec<Stored>) {
  let Some(Item { id, count, name, enchantments, .. }) = players::item(c, 0) else { return };
  let same = |s: &Stored| s.id == id && s.name == name && s.enchantments == enchantments && s.inside.as_deref() == inside;
  match out.iter().position(same) {
    Some(i) => out[i].count += count,
    None => out.push(Stored { id: id.clone(), count, name, enchantments, inside: inside.map(String::from) }),
  }
  if depth >= 4 {
    return;
  }
  if let Some(k) = c.get("components").and_then(Tag::as_compound) {
    for slot in compounds(k.get("minecraft:container")) {
      if let Some(i) = slot.get("item").and_then(Tag::as_compound) {
        note(i, Some(&id), depth + 1, out);
      }
    }
    compounds(k.get("minecraft:bundle_contents")).for_each(|i| note(i, Some(&id), depth + 1, out));
  } else if let Some(t) = c.get("tag").and_then(Tag::as_compound) {
    compounds(t.path(&["BlockEntityTag", "Items"])).chain(compounds(t.get("Items"))).for_each(|i| note(i, Some(&id), depth + 1, out));
  }
}

/// Todo lo que guarda un bloque o una criatura, esté en la clave que esté.
fn contents(c: &Compound) -> Vec<Stored> {
  let mut out = Vec::new();
  for list in ["Items", "ArmorItems", "HandItems"] {
    compounds(c.get(list)).for_each(|i| note(i, None, 0, &mut out));
  }
  for one in ["item", "Item", "Book", "RecordItem", "SaddleItem", "ArmorItem"] {
    if let Some(i) = c.get(one).and_then(Tag::as_compound) {
      note(i, None, 0, &mut out);
    }
  }
  for (_, i) in c.get("equipment").and_then(Tag::as_compound).into_iter().flat_map(Compound::entries) {
    if let Some(i) = i.as_compound() {
      note(i, None, 0, &mut out);
    }
  }
  out
}

fn sign_text(c: &Compound) -> Option<String> {
  let mut lines: Vec<String> = Vec::new();
  for side in ["front_text", "back_text"] {
    let messages = c.path(&[side, "messages"]).and_then(Tag::as_list).unwrap_or(&[]);
    lines.extend(messages.iter().filter_map(players::plain));
  }
  lines.extend(["Text1", "Text2", "Text3", "Text4"].iter().filter_map(|k| players::plain(c.get(k)?)));
  (!lines.is_empty()).then(|| lines.join(" / "))
}

fn block_entity(c: &Compound, dimension: &str) -> Option<Found> {
  let n = |k: &str| c.get(k).and_then(Tag::as_i64).map(|n| n as i32);
  let id = full_id(c.get("id")?.as_str()?);
  let mut found = Found {
    kind: Kind::Container,
    at: [n("x")?, n("y")?, n("z")?],
    dimension: dimension.into(),
    name: c.get("CustomName").and_then(players::plain),
    text: None,
    owner: None,
    items: contents(c),
    id,
  };
  if found.id.ends_with("sign") || found.id == "minecraft:Sign" {
    found.kind = Kind::Sign;
    found.text = Some(sign_text(c)?);
  } else if found.id.ends_with("mob_spawner") || found.id == "minecraft:MobSpawner" {
    found.kind = Kind::Spawner;
    let data = c.get("SpawnData").and_then(Tag::as_compound);
    let what = data.and_then(|d| d.path(&["entity", "id"]).or_else(|| d.get("id"))).or_else(|| c.get("EntityId"));
    found.id = full_id(what?.as_str()?);
  } else if found.items.is_empty() {
    // Se llena la primera vez que alguien lo abre.
    c.get("LootTable")?;
    found.kind = Kind::Unopened;
  }
  Some(found)
}

fn entity(c: &Compound, dimension: &str, names: &BTreeMap<String, String>) -> Option<Found> {
  let id = full_id(c.get("id")?.as_str()?);
  if id == "minecraft:player" {
    return None;
  }
  let pos: Vec<f64> = c
    .get("Pos")?
    .as_list()?
    .iter()
    .filter_map(|t| match t {
      Tag::Double(v) => Some(*v),
      _ => None,
    })
    .collect();
  let [x, y, z] = pos[..] else { return None };
  let alive = c.get("Health").is_some() && id != "minecraft:item";
  let owner = players::uuid_of(c.get("Owner")).or_else(|| c.get("OwnerUUID").and_then(Tag::as_str).filter(|s| !s.is_empty()).map(str::to_lowercase));
  let tame = owner.is_some() || c.get("Tame").and_then(Tag::as_bool) == Some(true);
  let name = c.get("CustomName").and_then(players::plain);
  let items = contents(c);
  let kind = if alive && tame {
    Kind::Pet
  } else if alive && name.is_some() && id != "minecraft:armor_stand" {
    Kind::Named
  } else if !items.is_empty() && (!alive || id == "minecraft:armor_stand") {
    // Lo que llevan encima los monstruos no interesa.
    Kind::Container
  } else if c.get("LootTable").is_some() {
    Kind::Unopened
  } else {
    return None;
  };
  let owner = owner.filter(|_| kind == Kind::Pet).and_then(|o| names.get(&o).cloned());
  Some(Found { kind, id, at: [x, y, z].map(|v| v.floor() as i32), dimension: dimension.into(), name, text: None, owner, items })
}

/// Lee una región, de bloques o de criaturas. `None` si está dañada.
fn scan(path: &Path, dimension: &str, names: &BTreeMap<String, String>) -> Option<Vec<Found>> {
  let region = region::Region::open(path).ok()?;
  let mut out = Vec::new();
  for (cz, cx) in (0..32).flat_map(|z| (0..32).map(move |x| (z, x))) {
    let Some(Ok(doc)) = region.chunk(cx, cz) else { continue };
    let c = doc.root.get("Level").and_then(Tag::as_compound).unwrap_or(&doc.root);
    for key in ["block_entities", "TileEntities"] {
      out.extend(compounds(c.get(key)).filter_map(|b| block_entity(b, dimension)));
    }
    out.extend(compounds(c.get("Entities")).filter_map(|e| entity(e, dimension, names)));
  }
  Some(out)
}

fn search(world: &Path) -> Search {
  let names = players::known_names(world);
  let files: Vec<_> = worldmap::dimension_dirs(world)
    .into_iter()
    .flat_map(|(id, dir)| ["region", "entities"].map(|sub| (id.clone(), dir.join(sub))))
    .flat_map(|(id, dir)| region::list(&dir).into_iter().map(move |(_, _, path)| (id.clone(), path)))
    .collect();
  let results = worldmap::parallel(files.len(), |i| scan(&files[i].1, &files[i].0, &names));
  let damaged = results.iter().filter(|r| r.is_none()).count();
  let mut found: Vec<Found> = results.into_iter().flatten().flatten().collect();
  let cut = found.len() > LIMIT;
  // Si hay que recortar, que sea lo menos útil.
  found.sort_by_key(|f| f.kind);
  found.truncate(LIMIT);
  Search { found, cut, damaged }
}

#[tauri::command(async)]
pub fn world_find(state: State<'_, AppState>, world: String) -> Result<Search> {
  let world = resolve_under_launcher_root(&state.db, &world)?;
  if !world.is_dir() {
    return Err("Ese mundo ya no existe.".into());
  }
  Ok(search(&world))
}

#[cfg(test)]
mod tests {
  use super::*;

  fn c(pairs: Vec<(&str, Tag)>) -> Compound {
    let mut out = Compound::new();
    for (k, v) in pairs {
      out.set(k, v);
    }
    out
  }
  fn list(items: Vec<Compound>) -> Tag {
    Tag::List(items.into_iter().map(Tag::Compound).collect())
  }
  fn s(v: &str) -> Tag {
    Tag::String(v.into())
  }
  fn thing(id: &str, count: i32) -> Compound {
    c(vec![("Slot", Tag::Byte(0)), ("id", s(id)), ("count", Tag::Int(count))])
  }
  fn block(id: &str, mut extra: Vec<(&str, Tag)>) -> Compound {
    extra.extend([("id", s(id)), ("x", Tag::Int(5)), ("y", Tag::Int(-12)), ("z", Tag::Int(-7))]);
    c(extra)
  }
  fn beast(id: &str, mut extra: Vec<(&str, Tag)>) -> Compound {
    extra.extend([("id", s(id)), ("Pos", Tag::List(vec![Tag::Double(1.9), Tag::Double(64.0), Tag::Double(-0.1)]))]);
    c(extra)
  }

  #[test]
  fn counts_what_is_inside_boxes() {
    let mut boxed = thing("minecraft:red_shulker_box", 1);
    let slot = |i| c(vec![("slot", Tag::Int(0)), ("item", Tag::Compound(i))]);
    boxed.set("components", Tag::Compound(c(vec![("minecraft:container", list(vec![slot(thing("minecraft:diamond", 3))]))])));
    let f = block_entity(&block("minecraft:chest", vec![("Items", list(vec![thing("minecraft:diamond", 64), thing("minecraft:diamond", 10), boxed]))]), "d").unwrap();
    let got: Vec<_> = f.items.iter().map(|i| (i.id.as_str(), i.count, i.inside.as_deref())).collect();
    assert_eq!(got, [("minecraft:diamond", 74, None), ("minecraft:red_shulker_box", 1, None), ("minecraft:diamond", 3, Some("minecraft:red_shulker_box"))]);
    assert_eq!((f.kind, f.at), (Kind::Container, [5, -12, -7]));
    // Formato de antes de la 1.20.5.
    let mut old = c(vec![("id", s("shulker_box")), ("Count", Tag::Byte(1))]);
    old.set("tag", Tag::Compound(c(vec![("BlockEntityTag", Tag::Compound(c(vec![("Items", list(vec![c(vec![("id", s("minecraft:apple")), ("Count", Tag::Byte(5))])]))])))])));
    let f = block_entity(&block("Chest", vec![("Items", list(vec![old]))]), "d").unwrap();
    assert_eq!((f.items[1].id.as_str(), f.items[1].count), ("minecraft:apple", 5));
  }

  #[test]
  fn tells_containers_signs_and_spawners_apart() {
    let kind = |b: Compound| block_entity(&b, "d").map(|f| f.kind);
    assert_eq!(kind(block("minecraft:chest", vec![])), None);
    assert_eq!(kind(block("minecraft:chest", vec![("LootTable", s("x"))])), Some(Kind::Unopened));
    assert_eq!(kind(block("minecraft:lectern", vec![("Book", Tag::Compound(thing("minecraft:written_book", 1)))])), Some(Kind::Container));
    let text = c(vec![("messages", Tag::List(vec![s("\"Mina\""), s("{\"text\":\"abajo\"}"), s("\"\"")]))]);
    let sign = block_entity(&block("minecraft:sign", vec![("front_text", Tag::Compound(text))]), "d").unwrap();
    assert_eq!((sign.kind, sign.text.as_deref()), (Kind::Sign, Some("Mina / abajo")));
    assert_eq!(kind(block("minecraft:sign", vec![("Text1", s("\"\""))])), None);
    let data = c(vec![("entity", Tag::Compound(c(vec![("id", s("minecraft:zombie"))])))]);
    let cage = block_entity(&block("minecraft:mob_spawner", vec![("SpawnData", Tag::Compound(data))]), "d").unwrap();
    assert_eq!((cage.kind, cage.id.as_str()), (Kind::Spawner, "minecraft:zombie"));
  }

  #[test]
  fn pets_belong_to_someone() {
    let me = Tag::IntArray(vec![0, 0, 0, 7]);
    let names = BTreeMap::from([("00000000-0000-0000-0000-000000000007".to_string(), "Eva".to_string())]);
    let see = |e: Compound| entity(&e, "d", &names);
    let wolf = see(beast("minecraft:wolf", vec![("Owner", me.clone()), ("Health", Tag::Float(20.0)), ("CustomName", s("\"Toby\""))])).unwrap();
    assert_eq!((wolf.kind, wolf.owner.as_deref(), wolf.name.as_deref(), wolf.at), (Kind::Pet, Some("Eva"), Some("Toby"), [1, 64, -1]));
    // Una flecha también tiene dueño, pero no es una mascota.
    assert!(see(beast("minecraft:arrow", vec![("Owner", me)])).is_none());
    // El arco de un esqueleto no es algo que hayas guardado.
    let armed = vec![("Health", Tag::Float(20.0)), ("HandItems", list(vec![thing("minecraft:bow", 1)]))];
    assert!(see(beast("minecraft:skeleton", armed)).is_none());
    assert_eq!(see(beast("minecraft:item_frame", vec![("Item", Tag::Compound(thing("minecraft:map", 1)))])).unwrap().kind, Kind::Container);
    assert_eq!(see(beast("minecraft:villager", vec![("Health", Tag::Float(20.0)), ("CustomName", s("Paco"))])).unwrap().kind, Kind::Named);
  }

  #[test]
  fn searches_blocks_and_creatures_of_every_dimension() {
    let world = std::env::temp_dir().join(format!("metta-buscar-{}", uuid::Uuid::new_v4()));
    let chest = block("minecraft:barrel", vec![("Items", list(vec![thing("minecraft:bread", 2)]))]);
    region::tests::write_region(&world.join("region/r.0.0.mca"), &[(3, 4, c(vec![("block_entities", list(vec![chest.clone()]))]))]);
    region::tests::write_region(&world.join("DIM-1/region/r.0.0.mca"), &[(0, 0, c(vec![("Level", Tag::Compound(c(vec![("TileEntities", list(vec![chest]))])))]))]);
    let cat = beast("minecraft:cat", vec![("Tame", Tag::Byte(1)), ("Health", Tag::Float(10.0))]);
    region::tests::write_region(&world.join("entities/r.0.0.mca"), &[(0, 0, c(vec![("Entities", list(vec![cat]))]))]);
    let r = search(&world);
    let got: Vec<_> = r.found.iter().map(|f| (f.kind, f.dimension.as_str())).collect();
    assert_eq!(got, [(Kind::Container, "minecraft:overworld"), (Kind::Container, "minecraft:the_nether"), (Kind::Pet, "minecraft:overworld")]);
    assert!(!r.cut && r.damaged == 0);
    std::fs::remove_dir_all(world).unwrap();
  }

  /// Busca en mundos reales, solo leyendo: `METTA_WORLDS=carpeta/instances`.
  #[test]
  #[ignore]
  fn live_find() {
    for i in std::fs::read_dir(std::env::var("METTA_WORLDS").unwrap()).unwrap().flatten() {
      for w in std::fs::read_dir(i.path().join("saves")).into_iter().flatten().flatten() {
        let started = std::time::Instant::now();
        let r = search(&w.path());
        let n = |k| r.found.iter().filter(|f| f.kind == k).count();
        println!(
          "mundo {:?}: {} guardan cosas, {} sin abrir, {} mascotas, {} con nombre, {} carteles, {} generadores, {} dañadas, {} KB en {:?}",
          w.file_name(), n(Kind::Container), n(Kind::Unopened), n(Kind::Pet), n(Kind::Named), n(Kind::Sign), n(Kind::Spawner), r.damaged,
          serde_json::to_vec(&r).unwrap().len() / 1024, started.elapsed()
        );
      }
    }
  }
}
