//! Listas completas del Laboratorio: todos los bloques, objetos, criaturas,
//! atributos… con los números que el juego les da al arrancar.
//!
//! No hay una lista escrita a mano: se sigue el código que registra cada cosa y
//! se apunta a qué función llega cada número. Así salen también los de versiones
//! nuevas, siempre que Mojang no cambie el nombre de esas funciones.

use super::classfile::{ClassFile, Code, Value};
use super::mappings::{simple, split_descriptor};
use super::Lab;
use crate::codelab::readable::Names;
use serde::Serialize;
use std::collections::HashMap;

/// Un número del juego que se puede cambiar.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Dial {
  /// A qué pertenece: `STONE`, `MAX_HEALTH`, `Zombie`…
  pub entry: String,
  /// Nombre interno que se registra, si está escrito al lado.
  pub id: Option<String>,
  /// Qué mide: `hardness`, `max`, `stack`…
  pub role: &'static str,
  /// Atributo al que se refiere, en criaturas y efectos.
  pub about: Option<String>,
  /// Es un sí o no, aunque el código escriba 1 o 0.
  pub switch: bool,
  pub class: String,
  pub method: String,
  pub signature: String,
  pub index: usize,
  pub value: Value,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Section {
  Attributes,
  Rules,
  Categories,
  Stats,
  Creatures,
  Blocks,
  Items,
  Foods,
  Tools,
  Armor,
  Effects,
}

const SECTIONS: [(&str, Section, &[&str]); 11] = [
  ("attributes", Section::Attributes, &["net.minecraft.world.entity.ai.attributes.Attributes"]),
  ("rules", Section::Rules, &["net.minecraft.world.level.gamerules.GameRules", "net.minecraft.world.level.GameRules"]),
  ("categories", Section::Categories, &["net.minecraft.world.entity.MobCategory"]),
  ("stats", Section::Stats, &[]),
  ("creatures", Section::Creatures, &["net.minecraft.world.entity.EntityTypes", "net.minecraft.world.entity.EntityType"]),
  ("blocks", Section::Blocks, &["net.minecraft.world.level.block.Blocks"]),
  ("items", Section::Items, &["net.minecraft.world.item.Items"]),
  ("foods", Section::Foods, &["net.minecraft.world.food.Foods"]),
  ("tools", Section::Tools, &["net.minecraft.world.item.ToolMaterial", "net.minecraft.world.item.Tiers"]),
  ("armor", Section::Armor, &["net.minecraft.world.item.equipment.ArmorMaterials"]),
  ("effects", Section::Effects, &["net.minecraft.world.effect.MobEffects"]),
];

const STATS_PACKAGE: &str = "net.minecraft.world.entity.";

/// `createAttributes`, `createMonsterAttributes`…
fn builds_stats(method: &str) -> bool {
  method.starts_with("create") && method.ends_with("Attributes")
}

/// Qué significa el argumento `arg` de una llamada. `None`: no interesa.
fn role(section: Section, owner: &str, call: &str, params: &[String], arg: usize) -> Option<&'static str> {
  let is = |i: usize, t: &str| params.get(i).is_some_and(|p| p == t);
  // Puesto entre los argumentos de ese mismo tipo.
  let nth = |t: &str, from: usize| params[from.min(arg)..arg].iter().filter(|p| *p == t).count();
  match section {
    Section::Attributes => {
      let ranged = call == "<init>" && params.len() == 4 && (1..4).all(|i| is(i, "D"));
      ranged.then(|| ["", "base", "min", "max"][arg]).filter(|r| !r.is_empty())
    }
    Section::Rules => {
      if !matches!(call, "create" | "registerBoolean" | "registerInteger") {
        return None;
      }
      if is(arg, "Z") {
        return (nth("Z", 0) == 0).then_some("value");
      }
      is(arg, "I").then(|| ["value", "min", "max"].get(nth("I", 0)).copied()).flatten()
    }
    Section::Categories => {
      // Los dos primeros son el nombre y el número de orden que añade Java.
      if owner != "MobCategory" || call != "<init>" || arg < 2 {
        return None;
      }
      if is(arg, "Z") {
        return ["friendly", "persistent"].get(nth("Z", 2)).copied();
      }
      is(arg, "I").then(|| ["cap", "despawn"].get(nth("I", 2)).copied()).flatten()
    }
    Section::Stats => (call == "add" && params.len() == 2 && arg == 1 && is(1, "D")).then_some("stat"),
    Section::Creatures => match call {
      "sized" => ["width", "height"].get(arg).copied(),
      "eyeHeight" => Some("eyes"),
      "clientTrackingRange" => Some("tracking"),
      "updateInterval" => Some("interval"),
      _ => None,
    },
    Section::Blocks => match call {
      "strength" if params.len() == 1 => Some("strength"),
      "strength" => ["hardness", "resistance"].get(arg).copied(),
      "destroyTime" => Some("hardness"),
      "explosionResistance" => Some("resistance"),
      "friction" => Some("friction"),
      "speedFactor" => Some("speed"),
      "jumpFactor" => Some("jump"),
      _ => None,
    },
    Section::Items => match call {
      "stacksTo" => Some("stack"),
      "durability" | "defaultDurability" => Some("durability"),
      "enchantable" => Some("enchantable"),
      "sword" | "pickaxe" | "axe" | "shovel" | "hoe" | "createAttributes" if params.len() == 3 => ["", "damage", "attackSpeed"].get(arg).copied().filter(|r| !r.is_empty()),
      _ => None,
    },
    Section::Foods => match call {
      "nutrition" => Some("nutrition"),
      "saturationModifier" | "saturationMod" => Some("saturation"),
      _ => None,
    },
    Section::Tools => {
      if !matches!(owner, "ToolMaterial" | "Tiers") || call != "<init>" {
        return None;
      }
      let at = params.windows(4).position(|w| w == ["I", "F", "F", "I"])?;
      ["durability", "mining", "damage", "enchantable"].get(arg.checked_sub(at)?).copied()
    }
    Section::Armor => match (owner, call) {
      ("ArmorMaterial", "<init>") if is(arg, "I") => ["durability", "enchantable"].get(nth("I", 0)).copied(),
      ("ArmorMaterial", "<init>") if is(arg, "F") => ["toughness", "knockback"].get(nth("F", 0)).copied(),
      (_, "makeDefense") if params.len() == 5 => ["feet", "legs", "chest", "head", "body"].get(arg).copied(),
      _ => None,
    },
    Section::Effects if owner == "AttackDamageMobEffect" => (call == "<init>" && is(arg, "D")).then_some("perLevel"),
    Section::Effects => (call == "addAttributeModifier" && is(arg, "D")).then_some("perLevel"),
  }
}

/// Lo que se sabe de cada hueco de la pila de Java.
#[derive(Clone)]
enum Slot {
  /// Número de orden de una constante.
  Constant(usize),
  /// Campo fijo de otra clase, como `Attributes.MAX_HEALTH`.
  Field(String),
  Unknown,
}

struct Reader<'a> {
  lab: &'a Lab,
  class: &'a ClassFile,
  section: Section,
  stack: Vec<Slot>,
  id: Option<String>,
  /// Encontrados desde que se guardó la última pieza.
  open: Vec<Dial>,
  done: Vec<Dial>,
}

impl Reader<'_> {
  fn pop(&mut self, n: usize) -> Vec<Slot> {
    let mut out: Vec<Slot> = (0..n).map(|_| self.stack.pop().unwrap_or(Slot::Unknown)).collect();
    out.reverse();
    out
  }

  fn close(&mut self, entry: &str) {
    let id = self.id.take();
    self.done.extend(self.open.drain(..).map(|d| Dial { entry: entry.into(), id: id.clone(), ..d }));
  }

  fn call(&mut self, op: u8, at: u16, constants: &[(usize, Value)], place: &(String, String, String)) {
    let Some((owner, name, desc)) = self.class.member_ref(at) else { return self.stack.clear() };
    let (params, returns) = split_descriptor(&desc);
    let args = self.pop(params.len());
    // `invokestatic` e `invokedynamic` no llevan objeto delante.
    if !matches!(op, 0xb8 | 0xba) {
      self.pop(1);
    }
    if returns != "V" {
      self.stack.push(Slot::Unknown);
    }
    if op == 0xba {
      return;
    }
    let text = |s: &Slot| match s {
      Slot::Constant(i) => match &constants[*i].1 {
        Value::String(t) => Some(t.clone()),
        _ => None,
      },
      _ => None,
    };
    if self.id.is_none() {
      self.id = args.iter().find_map(text);
    }
    if !args.iter().any(|a| matches!(a, Slot::Constant(_))) {
      return;
    }
    let real = if name.starts_with('<') { name.clone() } else { self.lab.method(&owner, &name, &desc) };
    let owner = self.lab.class(&owner);
    let about = args.iter().find_map(|a| match a {
      Slot::Field(f) => Some(f.clone()),
      _ => None,
    });
    for (arg, slot) in args.iter().enumerate() {
      let Slot::Constant(index) = slot else { continue };
      let value = &constants[*index].1;
      if matches!(value, Value::String(_)) {
        continue;
      }
      let Some(role) = role(self.section, simple(&owner), &real, &params, arg) else { continue };
      let (class, method, signature) = place.clone();
      self.open.push(Dial {
        entry: String::new(),
        id: None,
        role,
        about: about.clone().filter(|_| matches!(self.section, Section::Stats | Section::Effects) && name != "<init>"),
        switch: params[arg] == "Z",
        class,
        method,
        signature,
        index: *index,
        value: value.clone(),
      });
    }
  }

  fn run(&mut self, code: &Code, place: (String, String, String), entry: &str) {
    let constants = self.class.constants(code);
    let by_pc: HashMap<usize, usize> = constants.iter().enumerate().map(|(i, (pc, _))| (*pc, i)).collect();
    let b = &code.bytes;
    // Hasta dónde se salta el código y hasta dónde no se sabe qué rama se usa.
    let (mut skip, mut doubt) = (0, 0);
    for i in code.instructions() {
      if i.pc < skip {
        continue;
      }
      if i.pc < doubt && by_pc.contains_key(&i.pc) {
        self.stack.push(Slot::Unknown);
        continue;
      }
      if let Some(index) = by_pc.get(&i.pc) {
        self.stack.push(Slot::Constant(*index));
        continue;
      }
      let jump = |by: u16| i.pc.saturating_add_signed(by as i16 as isize);
      let u2 = || u16::from_be_bytes([b.get(i.pc + 1).copied().unwrap_or(0), b.get(i.pc + 2).copied().unwrap_or(0)]);
      match b[i.pc] {
        0x00 | 0x84 | 0xc0 => {}
        0x01 | 0x12 | 0x13 | 0x15..=0x2d | 0xbb => self.stack.push(Slot::Unknown),
        0xb2 => {
          let field = self.class.member_ref(u2()).map(|(c, n, _)| self.lab.field(&c, &n));
          self.stack.push(field.map_or(Slot::Unknown, Slot::Field));
        }
        0xb3 => {
          self.pop(1);
          let name = self.class.member_ref(u2()).map(|(c, n, _)| self.lab.field(&c, &n)).unwrap_or_default();
          self.close(&name);
        }
        0x36..=0x4e | 0x57 | 0x58 => {
          self.pop(1);
        }
        0x4f..=0x56 => {
          self.pop(3);
        }
        0x59 => {
          let top = self.stack.last().cloned().unwrap_or(Slot::Unknown);
          self.stack.push(top);
        }
        0xb4 | 0xbc | 0xbd | 0xbe | 0xc1 => {
          self.pop(1);
          self.stack.push(Slot::Unknown);
        }
        0xb5 => {
          self.pop(2);
        }
        op @ 0xb6..=0xba => self.call(op, u2(), &constants, &place),
        // `!SharedConstants.DEBUG_…`: esos interruptores de Mojang están apagados.
        op @ (0x99 | 0x9a) if matches!(self.stack.last(), Some(Slot::Field(f)) if f.starts_with("DEBUG")) => {
          self.pop(1);
          if op == 0x99 {
            skip = jump(u2());
          }
        }
        0xa7 if matches!(self.stack.last(), Some(Slot::Constant(_))) => skip = jump(u2()),
        0x99..=0xa7 | 0xc6 | 0xc7 => {
          self.stack.clear();
          doubt = doubt.max(jump(u2()));
        }
        // Un cálculo o un salto: ya no se sabe qué hay en la pila.
        _ => self.stack.clear(),
      }
    }
    self.stack.clear();
    self.close(entry);
  }
}

impl Lab {
  fn read_section(&self, section: Section, class: &ClassFile, wanted: impl Fn(&str) -> bool) -> Vec<Dial> {
    let mut reader = Reader { lab: self, class, section, stack: vec![], id: None, open: vec![], done: vec![] };
    let own = self.class(&class.name());
    for at in 0..class.methods.len() {
      let (name, signature, _) = self.describe(class, at);
      if class.methods[at].access & 0x1040 != 0 || !wanted(&name) {
        continue;
      }
      let Some(code) = class.code(at) else { continue };
      // Lo que no se guarda en un campo pertenece al método que lo prepara.
      let entry = if section == Section::Stats { simple(&own).to_string() } else { name.clone() };
      reader.run(&code, (own.clone(), name, signature), &entry);
    }
    reader.done
  }

  /// Todos los números de una lista. Vacía si esta versión no la tiene.
  pub fn catalogue(&self, section: &str) -> Vec<Dial> {
    let Some((_, section, classes)) = SECTIONS.iter().find(|(id, ..)| *id == section) else { return Vec::new() };
    if *section != Section::Stats {
      let class = classes.iter().find_map(|name| self.load_named(name).ok());
      // En las reglas, lo que hay en las funciones de ayuda no es de ninguna.
      return class.map(|c| self.read_section(*section, &c, |m| *section != Section::Rules || m == "<clinit>")).unwrap_or_default();
    }
    let mut out = Vec::new();
    for c in &self.map.classes {
      // Sin nombres ofuscados no hay lista de métodos: hay que abrir la clase.
      let maybe = c.methods.is_empty() || c.methods.iter().any(|m| builds_stats(&m.name));
      if c.name.starts_with(STATS_PACKAGE) && maybe {
        if let Ok(class) = self.load(&c.obf) {
          out.extend(self.read_section(*section, &class, builds_stats));
        }
      }
    }
    out
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use crate::codelab::{write_jar, Change, Edit};
  use std::path::{Path, PathBuf};

  fn fake() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("fixtures/lab/lab.jar")
  }

  /// `entrada.papel=valor`, con el atributo delante si lo hay.
  fn brief(lab: &Lab, section: &str) -> Vec<String> {
    let show = |d: &Dial| {
      let value = crate::codelab::readable::show(&d.value);
      format!("{}{}.{}={value}", d.entry, d.about.as_ref().map(|a| format!("/{a}")).unwrap_or_default(), d.role)
    };
    lab.catalogue(section).iter().map(show).collect()
  }

  #[test]
  fn every_list_is_read_from_the_code() {
    let lab = Lab::open(&fake(), None).unwrap();
    assert_eq!(
      brief(&lab, "attributes"),
      ["MAX_HEALTH.base=20.0", "MAX_HEALTH.min=1.0", "MAX_HEALTH.max=1024.0", "SCALE.base=1.0", "SCALE.min=0.0625", "SCALE.max=16.0"]
    );
    assert_eq!(brief(&lab, "rules"), ["RULE_KEEPINVENTORY.value=0", "RULE_DAYLIGHT.value=1", "RULE_WEATHER.value=0", "RULE_MAX_ENTITY_CRAMMING.value=24"]);
    assert_eq!(
      brief(&lab, "categories"),
      ["MONSTER.cap=70", "MONSTER.friendly=0", "MONSTER.persistent=0", "MONSTER.despawn=128", "CREATURE.cap=10", "CREATURE.friendly=1", "CREATURE.persistent=1", "CREATURE.despawn=128"]
    );
    assert_eq!(brief(&lab, "stats"), ["Zombie/MAX_HEALTH.stat=35.0"]);
    assert_eq!(brief(&lab, "creatures"), ["ZOMBIE.width=0.6f", "ZOMBIE.height=1.95f", "ZOMBIE.eyes=1.74f", "ZOMBIE.tracking=8"]);
    assert_eq!(
      brief(&lab, "blocks"),
      ["leavesProperties.strength=0.2f", "STONE.hardness=1.5f", "STONE.resistance=6.0f", "ICE.friction=0.98f", "ICE.strength=0.5f"]
    );
    assert_eq!(brief(&lab, "items"), ["ENDER_PEARL.stack=16", "IRON_SWORD.damage=3.0f", "IRON_SWORD.attackSpeed=-2.4f"]);
    assert_eq!(brief(&lab, "tools"), ["IRON.durability=250", "IRON.mining=6.0f", "IRON.damage=2.0f", "IRON.enchantable=14"]);
    // Lo que esta versión no tiene sale vacío, sin fallar.
    assert!(brief(&lab, "foods").is_empty() && brief(&lab, "otra cosa").is_empty());
    let rules = lab.catalogue("rules");
    assert!(rules[0].switch && !rules[3].switch);
    assert_eq!(rules[3].id.as_deref(), Some("maxEntityCramming"));
  }

  /// Si hay Java, comprueba que el juego cambiado acepta la escala gigante.
  #[test]
  fn a_removed_cap_really_works() {
    let lab = Lab::open(&fake(), None).unwrap();
    let edits: Vec<Edit> = lab
      .catalogue("attributes")
      .into_iter()
      .filter(|d| d.role != "base")
      .map(|d| {
        let value = Value::Double(if d.role == "max" { 1e12 } else { 1e-12 });
        let change = Change::Constant { index: d.index, original: d.value, value };
        Edit { source: "manual".into(), class: d.class, method: d.method, signature: d.signature, label: None, change }
      })
      .collect();
    let dest = std::env::temp_dir().join(format!("metta-lab-{}.jar", uuid::Uuid::new_v4()));
    write_jar(&fake(), &dest, &lab.patch(&edits).unwrap()).unwrap();
    let run = std::process::Command::new("java").arg("-cp").arg(&dest).arg("net.minecraft.client.Minecraft").output();
    let _ = std::fs::remove_file(&dest);
    if let Ok(out) = run {
      assert_eq!(String::from_utf8_lossy(&out.stdout).trim(), "1.0E10 1.0E-9", "{}", String::from_utf8_lossy(&out.stderr));
    }
  }

  /// Con el juego de verdad (`METTA_LAB_DIR`, como en `live_catalogue`): cuenta lo
  /// que sale en cada lista y comprueba que todo se puede reescribir.
  #[test]
  #[ignore]
  fn live_lists() {
    let dir = PathBuf::from(std::env::var("METTA_LAB_DIR").unwrap());
    let names = dir.join("names.txt");
    let lab = Lab::open(&dir.join("client.jar"), names.is_file().then_some(names.as_path())).unwrap();
    for (id, ..) in SECTIONS {
      let dials = lab.catalogue(id);
      let entries: std::collections::BTreeSet<_> = dials.iter().map(|d| (&d.class, &d.entry)).collect();
      println!("{id}: {} entradas, {} números. Por ejemplo: {:?}", entries.len(), dials.len(), brief(&lab, id).iter().take(6).collect::<Vec<_>>());
      let edits = dials.into_iter().map(|d| {
        let value = match d.value.clone() {
          Value::Int(v) => Value::Int(v ^ 1),
          Value::Float(v) => Value::Float(v + 0.25),
          Value::Double(v) => Value::Double(v + 0.25),
          other => other,
        };
        let change = Change::Constant { index: d.index, original: d.value, value };
        Edit { source: "manual".into(), class: d.class, method: d.method, signature: d.signature, label: None, change }
      });
      lab.patch(&edits.collect::<Vec<_>>()).unwrap();
    }
  }
}
