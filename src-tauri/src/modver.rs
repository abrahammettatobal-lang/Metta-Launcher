//! Versiones y rangos de los mods: sintaxis de Fabric/Quilt y rangos Maven de Forge/NeoForge.

use std::cmp::Ordering;

#[derive(Debug, PartialEq)]
enum Part {
  Number(u64),
  Text(String),
}

/// `1.21.1-rc2+build` → números y pre-publicación; lo que va tras `+` no cuenta.
fn split(version: &str) -> (Vec<Part>, Option<Vec<Part>>) {
  let v = version.trim().trim_start_matches(['v', 'V']);
  let v = v.split('+').next().unwrap_or(v);
  let (core, pre) = match v.split_once('-') {
    Some((c, p)) => (c, Some(p)),
    None => (v, None),
  };
  // Como Maven: también se corta entre letras y números (`1rc2` → 1, rc, 2).
  let parts = |s: &str| {
    let mut out = Vec::new();
    for piece in s.split(['.', '-', '_']) {
      let mut rest = piece;
      while let Some(first) = rest.chars().next() {
        let digits = first.is_ascii_digit();
        let end = rest.find(|c: char| c.is_ascii_digit() != digits).unwrap_or(rest.len());
        let (word, after) = rest.split_at(end);
        out.push(word.parse().map(Part::Number).unwrap_or_else(|_| Part::Text(word.to_lowercase())));
        rest = after;
      }
    }
    out
  };
  (parts(core), pre.map(parts))
}

fn compare_parts(a: &[Part], b: &[Part]) -> Ordering {
  // `0.5.1.f` es posterior a `0.5.1`, pero `1.0.rc1` es anterior a `1.0`.
  let against_nothing = |parts: &[Part], i: usize| match &parts[i] {
    Part::Number(0) => Ordering::Equal,
    Part::Text(_) if early(parts, i) => Ordering::Less,
    _ => Ordering::Greater,
  };
  for i in 0..a.len().max(b.len()) {
    let order = match (a.get(i), b.get(i)) {
      (Some(Part::Number(x)), Some(Part::Number(y))) => x.cmp(y),
      (Some(Part::Text(x)), Some(Part::Text(y))) => early(b, i).cmp(&early(a, i)).then_with(|| x.cmp(y)),
      (Some(Part::Number(0)), Some(Part::Text(_))) => against_nothing(b, i).reverse(),
      (Some(Part::Text(_)), Some(Part::Number(0))) => against_nothing(a, i),
      (Some(Part::Number(_)), Some(Part::Text(_))) => Ordering::Greater,
      (Some(Part::Text(_)), Some(Part::Number(_))) => Ordering::Less,
      (Some(_), None) => against_nothing(a, i),
      (None, Some(_)) => against_nothing(b, i).reverse(),
      (None, None) => Ordering::Equal,
    };
    if order != Ordering::Equal {
      return order;
    }
  }
  Ordering::Equal
}

/// ¿Esta palabra anuncia una versión de prueba? `a1` y `b2` son alfa y beta; una `a` suelta, no.
fn early(parts: &[Part], i: usize) -> bool {
  let Some(Part::Text(word)) = parts.get(i) else { return false };
  ["alpha", "beta", "rc", "pre", "snapshot", "dev", "milestone"].iter().any(|k| word.starts_with(k))
    || (matches!(word.as_str(), "a" | "b" | "m" | "cr") && matches!(parts.get(i + 1), Some(Part::Number(_))))
}

pub fn compare(a: &str, b: &str) -> Ordering {
  let ((ca, pa), (cb, pb)) = (split(a), split(b));
  compare_parts(&ca, &cb).then_with(|| match (pa, pb) {
    (None, None) => Ordering::Equal,
    (Some(p), None) if !is_prerelease(&p) => Ordering::Equal,
    (None, Some(p)) if !is_prerelease(&p) => Ordering::Equal,
    (Some(_), None) => Ordering::Less,
    (None, Some(_)) => Ordering::Greater,
    (Some(x), Some(y)) => compare_parts(&x, &y),
  })
}

/// `-beta.2` es anterior a la final; `-fabric` o `-1.21` solo son una etiqueta.
fn is_prerelease(parts: &[Part]) -> bool {
  parts.is_empty() || (0..parts.len()).any(|i| early(parts, i))
}

fn is_maven(range: &str) -> bool {
  range.starts_with(['[', '('])
}

/// ¿Entra `version` en `range`? Un rango que no se entiende no bloquea nada.
pub fn matches(range: &str, version: &str) -> bool {
  let range = range.trim();
  if range.is_empty() || range == "*" || version.contains("${") {
    return true;
  }
  if is_maven(range) {
    return maven(range, version);
  }
  range.split("||").any(|group| {
    group.split_whitespace().all(|term| term_matches(term, version))
  })
}

fn term_matches(term: &str, version: &str) -> bool {
  let ops = [">=", "<=", ">", "<", "=", "~", "^"];
  let (op, value) = ops
    .iter()
    .find_map(|op| term.strip_prefix(op).map(|v| (*op, v.trim())))
    .unwrap_or(("", term));
  if value.is_empty() || value == "*" {
    return true;
  }
  // `1.21-` es la forma de Fabric de incluir también las pre-publicaciones.
  let base = value.trim_end_matches('-');
  let order = compare(version, base);
  match op {
    ">=" => order.is_ge() || (value.ends_with('-') && same_core(version, base)),
    "<=" => order.is_le(),
    ">" => order.is_gt(),
    "<" => order.is_lt() && !(value.ends_with('-') && same_core(version, base)),
    "~" => order.is_ge() && prefix_matches(base, version, 2),
    "^" => order.is_ge() && prefix_matches(base, version, 1),
    _ => match value.find(['x', 'X', '*']) {
      Some(at) if value[..at].ends_with('.') => {
        let fixed = value[..at].trim_end_matches('.');
        prefix_matches(fixed, version, fixed.split('.').count())
      }
      _ => order.is_eq(),
    },
  }
}

fn same_core(a: &str, b: &str) -> bool {
  compare_parts(&split(a).0, &split(b).0).is_eq()
}

/// Los primeros `count` componentes coinciden.
fn prefix_matches(base: &str, version: &str, count: usize) -> bool {
  let (a, b) = (split(base).0, split(version).0);
  let zero = Part::Number(0);
  (0..count).all(|i| a.get(i).unwrap_or(&zero) == b.get(i).unwrap_or(&zero))
}

/// `[1.20,1.21)`, `[47,)`, `[1.20.1]` y uniones como `[1,2),[3,)`.
fn maven(range: &str, version: &str) -> bool {
  let mut rest = range;
  let mut understood = false;
  while let Some(start) = rest.find(['[', '(']) {
    let Some(end) = rest[start..].find([']', ')']).map(|e| e + start) else { return true };
    let low_inclusive = rest.as_bytes()[start] == b'[';
    let high_inclusive = rest.as_bytes()[end] == b']';
    let body = &rest[start + 1..end];
    rest = &rest[end + 1..];
    understood = true;
    let ok = match body.split_once(',') {
      None => compare(version, body).is_eq(),
      Some((low, high)) => {
        let (low, high) = (low.trim(), high.trim());
        let above = low.is_empty() || {
          let o = compare(version, low);
          o.is_gt() || (low_inclusive && o.is_eq())
        };
        let below = high.is_empty() || {
          let o = compare(version, high);
          o.is_lt() || (high_inclusive && o.is_eq())
        };
        above && below
      }
    };
    if ok {
      return true;
    }
  }
  !understood
}

/// El rango en palabras: «1.20.1 o superior», «entre 1.20 y 1.21».
pub fn describe(range: &str) -> String {
  let r = range.trim();
  if is_maven(r) && r.matches(['[', '(']).count() == 1 {
    let body = &r[1..r.len().saturating_sub(1).max(1)];
    return match body.split_once(',') {
      None => body.to_string(),
      Some((low, "")) => format!("{} o superior", low.trim()),
      Some(("", high)) if r.ends_with(')') => format!("anterior a {}", high.trim()),
      Some(("", high)) => format!("{} o anterior", high.trim()),
      Some((low, high)) if low.trim() == high.trim() => low.trim().to_string(),
      Some((low, high)) if r.ends_with(')') => format!("desde {} y anterior a {}", low.trim(), high.trim()),
      Some((low, high)) => format!("entre {} y {}", low.trim(), high.trim()),
    };
  }
  r.split("||")
    .map(|group| {
      let terms: Vec<String> = group
        .split_whitespace()
        .map(|t| {
          let clean = |s: &str| s.trim_end_matches('-').to_string();
          if let Some(v) = t.strip_prefix(">=") {
            format!("{} o superior", clean(v))
          } else if let Some(v) = t.strip_prefix("<=") {
            format!("{} o anterior", clean(v))
          } else if let Some(v) = t.strip_prefix('>') {
            format!("posterior a {}", clean(v))
          } else if let Some(v) = t.strip_prefix('<') {
            format!("anterior a {}", clean(v))
          } else if let Some(v) = t.strip_prefix(['~', '^']) {
            format!("{} o compatible", clean(v))
          } else {
            clean(t.trim_start_matches('='))
          }
        })
        .collect();
      terms.join(" y ")
    })
    .collect::<Vec<_>>()
    .join(" o bien ")
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn ordering() {
    for (a, b) in [("1.20.1", "1.20.2"), ("1.9", "1.10"), ("1.21-rc1", "1.21"), ("1.0-beta.2", "1.0-beta.10"), ("1.21.11", "26.1"), ("0.5.1", "0.5.1.f"), ("0.5.1.e", "0.5.1.f"), ("0.5.1f", "0.5.2"), ("1.0rc1", "1.0"), ("1.0.0b3", "1.0.0"), ("1.0.0", "1.0.0b"), ("1.0-rc1", "1.0-rc12"), ("2.0.0-alpha9", "2.0.0-beta1")] {
      assert!(compare(a, b).is_lt(), "{a} < {b}");
      assert!(compare(b, a).is_gt(), "{b} > {a}");
    }
    for (a, b) in [("1.21", "1.21.0"), ("0.6.13+mc1.21", "0.6.13"), ("v1.2", "1.2"), ("1.2-fabric", "1.2")] {
      assert!(compare(a, b).is_eq(), "{a} = {b}");
    }
  }

  #[test]
  fn fabric_ranges() {
    let yes = [
      ("*", "1"), (">=1.21", "1.21.8"), (">=1.21 <1.22", "1.21.8"), ("~1.21.1", "1.21.4"), ("^1.2.3", "1.9"),
      ("1.21.x", "1.21.8"), ("1.20.1 || 1.21.1", "1.21.1"), (">=1.21-", "1.21-rc1"), ("=1.21.1", "1.21.1"), (">=0.14.0", "0.17.2"),
    ];
    for (range, v) in yes {
      assert!(matches(range, v), "{range} debe admitir {v}");
    }
    let no = [
      (">=1.21", "1.20.6"), ("~1.21.1", "1.22"), ("~1.21.4", "1.21.1"), ("1.21.x", "1.20.1"), ("1.21.1", "1.21.2"),
      ("<2", "2.0"), ("^1.2", "2.0"), ("<1.21-", "1.21-rc1"),
    ];
    for (range, v) in no {
      assert!(!matches(range, v), "{range} no debe admitir {v}");
    }
  }

  #[test]
  fn maven_ranges() {
    assert!(matches("[1.20.1,1.21)", "1.20.4"));
    assert!(!matches("[1.20.1,1.21)", "1.21"));
    assert!(matches("[47,)", "47.4.0"));
    assert!(matches("[0.5.1,0.5.2)", "0.5.1.f") && !matches("[0.5.1.g,)", "0.5.1.f"));
    assert!(!matches("(47,)", "47"));
    assert!(matches("[1.20.1]", "1.20.1"));
    assert!(!matches("[1.20.1]", "1.20.2"));
    assert!(matches("[1.0,1.1),[1.5,)", "1.6"));
    assert!(!matches("[1.0,1.1),[1.5,)", "1.2"));
    assert!(matches("[roto", "1"));
  }

  #[test]
  fn readable_ranges() {
    assert_eq!(describe("[47,)"), "47 o superior");
    assert_eq!(describe("[1.20,1.21)"), "desde 1.20 y anterior a 1.21");
    assert_eq!(describe(">=1.21- <1.22-"), "1.21 o superior y anterior a 1.22");
    assert_eq!(describe("1.20.1 || 1.21.1"), "1.20.1 o bien 1.21.1");
    for odd in ["[", "(", "[]", "ñ", ""] {
      describe(odd);
    }
  }
}
