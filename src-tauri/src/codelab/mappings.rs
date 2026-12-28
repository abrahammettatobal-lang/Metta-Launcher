//! Nombres legibles del código. Mojang publica, para cada versión hasta la 1.21,
//! la lista que traduce los nombres ofuscados (`bfz.h`) a los de verdad
//! (`LivingEntity.travel`). Desde la 26 el juego ya no va ofuscado.

use std::collections::HashMap;

#[derive(Debug, Default)]
pub struct MethodName {
  pub name: String,
  pub obf: String,
  /// Descriptor ofuscado, para distinguir métodos con el mismo nombre.
  pub desc: String,
}

#[derive(Debug, Default)]
pub struct ClassNames {
  /// Nombre real con puntos.
  pub name: String,
  pub obf: String,
  pub methods: Vec<MethodName>,
  /// Ofuscado → real.
  pub fields: HashMap<String, String>,
}

#[derive(Debug, Default)]
pub struct Mappings {
  pub classes: Vec<ClassNames>,
  by_name: HashMap<String, usize>,
  by_obf: HashMap<String, usize>,
}

/// `net.a.B[]` → `[Lxyz;`, traduciendo la clase si está en la lista.
fn descriptor(java: &str, translate: &dyn Fn(&str) -> String) -> String {
  let base = java.trim_end_matches("[]");
  let mut out = "[".repeat((java.len() - base.len()) / 2);
  match base {
    "void" => out.push('V'),
    "boolean" => out.push('Z'),
    "byte" => out.push('B'),
    "char" => out.push('C'),
    "short" => out.push('S'),
    "int" => out.push('I'),
    "long" => out.push('J'),
    "float" => out.push('F'),
    "double" => out.push('D'),
    other => out.push_str(&format!("L{};", translate(other).replace('.', "/"))),
  }
  out
}

impl Mappings {
  /// Lee el formato de ProGuard.
  pub fn parse(text: &str) -> Self {
    let mut out = Self::default();
    // Primero las clases: los descriptores de los métodos las necesitan todas.
    for line in text.lines() {
      if line.starts_with([' ', '#', '\t']) {
        continue;
      }
      if let Some((name, obf)) = line.trim_end().strip_suffix(':').and_then(|l| l.split_once(" -> ")) {
        let at = out.classes.len();
        out.by_name.insert(name.into(), at);
        out.by_obf.insert(obf.replace('.', "/"), at);
        out.classes.push(ClassNames { name: name.into(), obf: obf.replace('.', "/"), ..Default::default() });
      }
    }
    let mut at = None;
    let mut found: Vec<(usize, MethodName)> = Vec::new();
    let translate = |name: &str| out.by_name.get(name).map_or_else(|| name.to_string(), |i| out.classes[*i].obf.clone());
    let mut fields: Vec<(usize, String, String)> = Vec::new();
    for line in text.lines() {
      if line.starts_with('#') {
        continue;
      }
      let Some(member) = line.strip_prefix("    ") else {
        at = line.split_once(" -> ").and_then(|(name, _)| out.by_name.get(name).copied());
        continue;
      };
      let (Some(class), Some((left, obf))) = (at, member.trim_end().split_once(" -> ")) else { continue };
      // `12:34:void travel(net.minecraft.Vec3)`: los números son líneas.
      let left = left.trim_start_matches(|c: char| c.is_ascii_digit() || c == ':');
      let Some((kind, rest)) = left.split_once(' ') else { continue };
      match rest.split_once('(') {
        Some((name, args)) => {
          let args = args.split(')').next().unwrap_or("");
          let args: String = args.split(',').filter(|a| !a.is_empty()).map(|a| descriptor(a, &translate)).collect();
          found.push((
            class,
            MethodName { name: name.into(), obf: obf.into(), desc: format!("({args}){}", descriptor(kind, &translate)) },
          ));
        }
        None => fields.push((class, obf.into(), rest.into())),
      }
    }
    for (class, m) in found {
      out.classes[class].methods.push(m);
    }
    for (class, obf, name) in fields {
      out.classes[class].fields.insert(obf, name);
    }
    out
  }

  /// Versiones sin ofuscar: cada clase se llama como parece.
  pub fn plain(class_files: impl Iterator<Item = String>) -> Self {
    let mut out = Self::default();
    for path in class_files {
      let at = out.classes.len();
      let name = path.replace('/', ".");
      out.by_name.insert(name.clone(), at);
      out.by_obf.insert(path.clone(), at);
      out.classes.push(ClassNames { name, obf: path, ..Default::default() });
    }
    out
  }

  pub fn by_name(&self, name: &str) -> Option<&ClassNames> {
    self.by_name.get(name).map(|i| &self.classes[*i])
  }

  /// La clase con ese nombre o, si Mojang la ha cambiado de carpeta, la única del
  /// juego que se llama igual (sin contar mayúsculas: `EnderMan` pasó a `Enderman`).
  pub fn by_name_anywhere(&self, name: &str) -> Option<&ClassNames> {
    self.by_name(name).or_else(|| {
      let mut same = self.classes.iter().filter(|c| c.name.starts_with("net.minecraft.") && simple(&c.name).eq_ignore_ascii_case(simple(name)));
      same.next().filter(|_| same.next().is_none())
    })
  }

  pub fn by_obf(&self, obf: &str) -> Option<&ClassNames> {
    self.by_obf.get(obf).map(|i| &self.classes[*i])
  }

  /// Nombre real, con puntos, de una clase del código.
  pub fn class(&self, obf: &str) -> String {
    self.by_obf(obf).map_or_else(|| obf.replace('/', "."), |c| c.name.clone())
  }

  pub fn method<'a>(&'a self, class: &str, name: &str, desc: &str) -> Option<&'a str> {
    let list = &self.by_obf(class)?.methods;
    list.iter().find(|m| m.obf == name && m.desc == desc).map(|m| m.name.as_str())
  }

  /// Firma legible: `(Vec3, int) → float`.
  pub fn signature(&self, desc: &str) -> (Vec<String>, String) {
    let (args, ret) = split_descriptor(desc);
    (args.iter().map(|a| self.type_name(a)).collect(), self.type_name(&ret))
  }

  pub fn type_name(&self, desc: &str) -> String {
    let base = desc.trim_start_matches('[');
    let name = match base {
      "V" => "void".into(),
      "Z" => "boolean".into(),
      "B" => "byte".into(),
      "C" => "char".into(),
      "S" => "short".into(),
      "I" => "int".into(),
      "J" => "long".into(),
      "F" => "float".into(),
      "D" => "double".into(),
      other => simple(&self.class(other.trim_start_matches('L').trim_end_matches(';'))).to_string(),
    };
    name + &"[]".repeat(desc.len() - base.len())
  }
}

/// Último tramo del nombre: `net.minecraft.world.entity.Entity` → `Entity`.
pub fn simple(name: &str) -> &str {
  name.rsplit(['.', '$', '/']).next().unwrap_or(name)
}

/// Tipos de los argumentos y del resultado.
pub fn split_descriptor(desc: &str) -> (Vec<String>, String) {
  let (inside, ret) = desc.strip_prefix('(').and_then(|d| d.split_once(')')).unwrap_or(("", desc));
  let mut args = Vec::new();
  let mut rest = inside;
  while !rest.is_empty() {
    let arrays = rest.len() - rest.trim_start_matches('[').len();
    let len = arrays + if rest[arrays..].starts_with('L') { rest[arrays..].find(';').map_or(rest.len() - arrays, |i| i + 1) } else { 1 };
    let len = len.min(rest.len());
    args.push(rest[..len].to_string());
    rest = &rest[len..];
  }
  (args, ret.to_string())
}

#[cfg(test)]
mod tests {
  use super::*;

  const TEXT: &str = "# comentario\nnet.minecraft.world.Entity -> bfz:\n    double gravity -> aa\n    12:14:void travel(net.minecraft.Vec3,int[]) -> a\n    20:20:float travel(int) -> a\n    void <init>() -> <init>\nnet.minecraft.Vec3 -> ftm:\n    double x -> d\n";

  #[test]
  fn reads_the_official_list() {
    let m = Mappings::parse(TEXT);
    assert_eq!(m.class("bfz"), "net.minecraft.world.Entity");
    assert_eq!(m.class("java/util/List"), "java.util.List");
    assert_eq!(m.method("bfz", "a", "(Lftm;[I)V"), Some("travel"));
    assert_eq!(m.method("bfz", "a", "(I)F"), Some("travel"));
    assert_eq!(m.method("bfz", "a", "()V"), None);
    assert_eq!(m.by_name("net.minecraft.Vec3").unwrap().fields["d"], "x");
  }

  #[test]
  fn signatures_are_readable() {
    let m = Mappings::parse(TEXT);
    assert_eq!(m.signature("(Lftm;[IJ)Z"), (vec!["Vec3".into(), "int[]".into(), "long".into()], "boolean".into()));
    assert_eq!(split_descriptor("()V"), (vec![], "V".into()));
    assert_eq!(simple("a.b.C$D"), "D");
  }
}
